"""Repositories of the core GitHub integration: the ones it follows, the ones it offers, and changing them.

The GitHub integration keeps one config subentry per followed repository. The repositories it offers come
from its own "Add repository" flow (your repositories and your starred ones, read with its token), so this
integration needs no token of its own: it opens that flow, reads the choices, and aborts it.

Adding or removing a subentry reloads the GitHub entry (its update listener). Following 40 repositories
one by one would reload it 40 times, each reload refreshing every repository: ``async_apply`` unloads
the entry once, adds and removes the subentries, and sets it up again.
"""

from __future__ import annotations

import asyncio
import fnmatch
import logging
import re
import time
from collections.abc import Iterable
from dataclasses import dataclass, field
from types import MappingProxyType
from typing import Any

import aiohttp
from homeassistant.config_entries import SOURCE_USER, ConfigEntry, ConfigEntryState, ConfigSubentry
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .account import access_token
from .archived import async_archived
from .const import (
    CONF_FILTER,
    CONF_IGNORE_ARCHIVED,
    CONF_REPOSITORY,
    CONF_SUGGEST_STARRED,
    DEFAULTS,
    DOMAIN,
    GITHUB_DOMAIN,
    SUBENTRY_TYPE,
)

_LOGGER = logging.getLogger(__name__)

# The repositories the GitHub integration offers, read from the API by its flow: kept a few minutes
OFFERED_CACHE_SECONDS = 600
OFFERED_CACHE = "offered"
OFFERED_PENDING = "offered_pending"


def github_entry(hass: HomeAssistant) -> ConfigEntry | None:
    """The GitHub integration's entry (it allows a single one), if it is set up."""
    entries = hass.config_entries.async_entries(GITHUB_DOMAIN)
    return entries[0] if entries else None


def followed(entry: ConfigEntry) -> dict[str, str]:
    """Followed repositories: full name → subentry id."""
    return {
        sub.data[CONF_REPOSITORY]: sub.subentry_id
        for sub in entry.subentries.values()
        if sub.subentry_type == SUBENTRY_TYPE and sub.data.get(CONF_REPOSITORY)
    }


# Sensors of a followed repository shown by the panel (it reads their live states): the counters of its row, and
# the counters and latest activity of its unfolded details
ROW_KEYS = (
    "stargazers_count",
    "forks_count",
    "subscribers_count",
    "issues_count",
    "pulls_count",
    "merged_pulls_count",
    "discussions_count",
    "latest_release_downloads",
    "latest_release",
    "latest_tag",
    "latest_commit",
    "latest_pull_request",
    "latest_issue",
    "latest_discussion",
)

# Counters of the GitHub account (disabled by default in the GitHub integration)
ACCOUNT_KEYS = ("followers", "following", "public_repos", "public_gists")


def sensors(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, dict[str, str]]:
    """Entity ids of the row sensors of each followed repository: full name → translation key → entity id.

    The GitHub integration makes one device per repository, named after its full name.
    """
    devices = {d.id: d.name for d in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id) if d.name}
    out: dict[str, dict[str, str]] = {}
    for e in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id):
        repo = devices.get(e.device_id)
        if repo and "/" in repo and e.translation_key in ROW_KEYS and not e.disabled_by:
            out.setdefault(repo, {})[e.translation_key] = e.entity_id
    return out


def account_sensors(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, str]:
    """Entity ids of the enabled account counters: translation key → entity id (the device that is not owner/repo)."""
    devices = {
        d.id
        for d in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id)
        if d.name and "/" not in d.name
    }
    return {
        e.translation_key: e.entity_id
        for e in er.async_entries_for_config_entry(er.async_get(hass), entry.entry_id)
        if e.device_id in devices and e.translation_key in ACCOUNT_KEYS and not e.disabled_by
    }


def login(hass: HomeAssistant, entry: ConfigEntry) -> str | None:
    """Login of the GitHub account: the name of the entry's device that is not a repository (owner/repo)."""
    for device in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id):
        if device.name and "/" not in device.name:
            return device.name
    return None


VIEWER_LOGIN = "viewer_login"


async def async_account_login(hass: HomeAssistant, entry: ConfigEntry) -> str | None:
    """Login of the GitHub integration's account: its device, else asked once from GitHub with its token (kept until
    the token changes). None when neither can say."""
    if owner := login(hass, entry):
        return owner
    # The token first: the login of another account is forgotten before being read
    token = access_token(hass, entry)
    cache = hass.data.setdefault(DOMAIN, {})
    cached = cache.get(VIEWER_LOGIN)
    if cached and cached[0] == entry.entry_id:
        return cached[1]
    if not token:
        return None
    try:
        async with async_get_clientsession(hass).post(
            f"{API_URL}/graphql",
            json={"query": "query { viewer { login } }"},
            headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
            timeout=aiohttp.ClientTimeout(total=20),
        ) as resp:
            if resp.status >= 400:
                return None
            body = await resp.json()
    except (aiohttp.ClientError, TimeoutError, ValueError) as err:
        _LOGGER.debug("Could not read the GitHub login: %s", err)
        return None
    owner = ((body.get("data") or {}).get("viewer") or {}).get("login")
    if owner:
        cache[VIEWER_LOGIN] = (entry.entry_id, owner)
    return owner


async def async_offered(hass: HomeAssistant, entry: ConfigEntry) -> list[str] | None:
    """Repositories the GitHub integration offers to add (not followed yet), or None if it cannot say.

    Opens its "Add repository" flow, reads the options of the repository field, and aborts the flow.
    """
    try:
        result = await hass.config_entries.subentries.async_init(
            (entry.entry_id, SUBENTRY_TYPE), context={"source": SOURCE_USER}
        )
    except Exception:  # noqa: BLE001 - an unknown handler, a flow that fails: no list, the panel says so
        _LOGGER.exception("Could not open the GitHub integration's repository flow")
        return None
    if result.get("type") is not FlowResultType.FORM:
        return None
    try:
        for key, selector in result["data_schema"].schema.items():
            if str(key) == CONF_REPOSITORY:
                options = getattr(selector, "config", {}).get("options", [])
                return [o["value"] if isinstance(o, dict) else str(o) for o in options]
        return None
    finally:
        hass.config_entries.subentries.async_abort(result["flow_id"])


async def async_offered_cached(hass: HomeAssistant, entry: ConfigEntry) -> list[str] | None:
    """`async_offered`, kept `OFFERED_CACHE_SECONDS`: its flow reads the repositories from the GitHub API, which
    held the panel's Repositories tab for seconds at each opening.

    The cache is dropped when the followed repositories change (here or elsewhere: the key holds them) and after a
    follow / unfollow; panels opened at the same time share one flow; a failure is not kept.
    """
    cache = hass.data.setdefault(DOMAIN, {})
    key = (entry.entry_id, frozenset(followed(entry)))
    cached = cache.get(OFFERED_CACHE)
    if cached and cached[0] == key and time.monotonic() - cached[1] < OFFERED_CACHE_SECONDS:
        return cached[2]
    pending = cache.get(OFFERED_PENDING)
    if pending is None or pending[0] != key:
        task = hass.async_create_task(async_offered(hass, entry), "github_card offered repositories")
        pending = cache[OFFERED_PENDING] = (key, task)
    try:
        offered = await asyncio.shield(pending[1])
    finally:
        if cache.get(OFFERED_PENDING) is pending and pending[1].done():
            del cache[OFFERED_PENDING]
    if offered is not None:
        cache[OFFERED_CACHE] = (key, time.monotonic(), offered)
    return offered


def forget_offered(hass: HomeAssistant) -> None:
    """Drop the cached offered repositories (after a follow / unfollow)."""
    hass.data.get(DOMAIN, {}).pop(OFFERED_CACHE, None)


def matches(name: str, patterns: str) -> bool:
    """Whether a full name matches one of the comma-separated patterns (any case); no pattern matches all."""
    globs = [p.strip().lower() for p in patterns.split(",") if p.strip()]
    return not globs or any(fnmatch.fnmatchcase(name.lower(), g) for g in globs)


@dataclass
class Overview:
    """What the panel's Repositories tab shows."""

    configured: bool
    state: str | None = None
    login: str | None = None
    followed: list[str] = field(default_factory=list)
    offered: list[str] = field(default_factory=list)
    # The integration could not list the repositories it offers (not loaded, API error)
    offered_error: bool = False
    # Row sensors of the followed repositories: full name → translation key → entity id
    sensors: dict[str, dict[str, str]] = field(default_factory=dict)
    # Account counters: translation key → entity id
    account: dict[str, str] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        return {
            "configured": self.configured,
            "state": self.state,
            "login": self.login,
            "followed": self.followed,
            "offered": self.offered,
            "offered_error": self.offered_error,
            "sensors": self.sensors,
            "account": self.account,
        }


async def async_overview(hass: HomeAssistant, options: dict[str, Any]) -> Overview:
    """Followed repositories, and the repositories of other accounts suggested to follow: the starred ones the
    GitHub integration offers (if chosen), passing the name patterns and not archived (if chosen). The followed ones
    are always listed, whatever the settings; your own repositories are not suggested (My repositories)."""
    entry = github_entry(hass)
    if entry is None:
        return Overview(configured=False)
    settings = {**DEFAULTS, **options}
    # Without the account's device, the login comes from GitHub: your own repositories are never suggested
    owner = await async_account_login(hass, entry)
    offered = await async_offered_cached(hass, entry) if entry.state is ConfigEntryState.LOADED else None
    names = []
    for name in offered or [] if settings[CONF_SUGGEST_STARRED] else []:
        # Other accounts' repositories only: your own are listed (and followed) in My repositories
        if owner and name.split("/")[0].casefold() == owner.casefold():
            continue
        if matches(name, settings[CONF_FILTER]):
            names.append(name)
    if settings[CONF_IGNORE_ARCHIVED] and names:
        # GitHub could not say (connection, API limit): nothing is hidden rather than the whole list
        archived = await async_archived(hass, entry, names) or set()
        names = [n for n in names if n.casefold() not in archived]
    return Overview(
        configured=True,
        state=entry.state.value,
        login=owner,
        followed=sorted(followed(entry), key=str.casefold),
        offered=sorted(names, key=str.casefold),
        offered_error=offered is None,
        sensors=sensors(hass, entry),
        account=account_sensors(hass, entry),
    )


async def async_apply(
    hass: HomeAssistant, add: Iterable[str] = (), remove: Iterable[str] = (), verified: Iterable[str] = ()
) -> dict[str, list[str]]:
    """Follow the repositories of `add` the integration offers (or checked on GitHub: `verified`), stop following
    those of `remove`.

    One reload of the GitHub entry for the whole change. Returns what was done, and what was skipped:
    a name the integration does not offer (nor already follows), or one it does not follow.
    """
    entry = github_entry(hass)
    if entry is None:
        raise ValueError("github_not_configured")
    current = followed(entry)
    add = [n for n in dict.fromkeys(add) if n not in current]
    remove_ids = {n: current[n] for n in dict.fromkeys(remove) if n in current}
    skipped = [n for n in remove if n not in current]
    checked = {n.casefold(): n for n in verified}
    if add and not all(n.casefold() in checked for n in add):
        offered = await async_offered(hass, entry)
        if offered is None:
            raise ValueError("offered_unavailable")
        allowed = {n.casefold(): n for n in offered} | checked
    else:
        allowed = checked
    if add:
        skipped += [n for n in add if n.casefold() not in allowed]
        add = [allowed[n.casefold()] for n in add if n.casefold() in allowed]
    if not add and not remove_ids:
        return {"added": [], "removed": [], "skipped": skipped}

    loaded = entry.state is ConfigEntryState.LOADED
    if loaded:
        await hass.config_entries.async_unload(entry.entry_id)
    try:
        for name in add:
            hass.config_entries.async_add_subentry(
                entry,
                ConfigSubentry(
                    data=MappingProxyType({CONF_REPOSITORY: name}),
                    subentry_type=SUBENTRY_TYPE,
                    title=name,
                    unique_id=name,
                ),
            )
        for subentry_id in remove_ids.values():
            hass.config_entries.async_remove_subentry(entry, subentry_id)
    finally:
        forget_offered(hass)
        if loaded:
            await hass.config_entries.async_setup(entry.entry_id)
    return {"added": add, "removed": list(remove_ids), "skipped": skipped}


# A repository of another account, added by its name or address: checked on GitHub with the GitHub integration's
# token (it exists and the token can read it), then followed under its canonical name.
_OWNER = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})"
_REPO = r"[A-Za-z0-9_.-]{1,100}?"
# owner/name alone, or a github.com address whose path starts with owner/name
REPO_NAME = re.compile(rf"^({_OWNER})/({_REPO})(?:\.git)?$")
REPO_URL = re.compile(rf"^https?://(?:www\.)?github\.com/({_OWNER})/({_REPO})(?:\.git)?(?:[/?#].*)?$")
API_URL = "https://api.github.com"


def parse_repository(text: str) -> str | None:
    """owner/name from ``owner/name`` or a GitHub address (``https://github.com/owner/name/…``), or None."""
    text = (text or "").strip()
    match = REPO_URL.match(text) if text.lower().startswith(("http://", "https://")) else REPO_NAME.match(text)
    if not match or match.group(2) in (".", ".."):
        return None
    return f"{match.group(1)}/{match.group(2)}"


async def async_add_repository(hass: HomeAssistant, text: str) -> dict[str, Any]:
    """Follow a repository given by its name or address, after checking it on GitHub.

    ``{"ok": True, "repo": canonical name, "added": [...], ...}``, or ``{"ok": False, "error": ...}``: ``invalid``
    (not a repository name), ``not_found`` (absent, or private and not readable with the token), ``already``
    (followed already), ``github_not_configured``, ``no_token`` or an HTTP / connection error.
    """
    name = parse_repository(text)
    if name is None:
        return {"ok": False, "error": "invalid"}
    entry = github_entry(hass)
    if entry is None:
        return {"ok": False, "error": "github_not_configured"}
    token = access_token(hass, entry)
    if not token:
        return {"ok": False, "error": "no_token"}
    try:
        async with async_get_clientsession(hass).get(
            f"{API_URL}/repos/{name}",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
            timeout=aiohttp.ClientTimeout(total=20),
        ) as resp:
            if resp.status == 404:
                return {"ok": False, "error": "not_found"}
            if resp.status >= 400:
                return {"ok": False, "error": f"http_{resp.status}"}
            full = (await resp.json()).get("full_name") or name
    except (aiohttp.ClientError, TimeoutError, ValueError) as err:
        return {"ok": False, "error": type(err).__name__}
    if full.casefold() in {n.casefold() for n in followed(entry)}:
        return {"ok": False, "error": "already", "repo": full}
    result = await async_apply(hass, add=[full], verified=[full])
    return {"ok": True, "repo": full, **result}
