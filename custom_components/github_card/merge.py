"""Merging a pull request from the panel (My pull requests, My repositories), with gh.

The lists of the panel are a few minutes old: right before merging, the pull request is read again on GitHub, with the
account of gh that merges it. It is merged only when it is open, not a draft, without conflict, its checks neither
failing nor still running, the rules of its branch met — and its last commit the one the panel showed: GitHub is given
that commit too, and refuses the merge if another one was pushed meanwhile.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.dispatcher import async_dispatcher_send

from . import gh_cli
from .const import DOMAIN, SIGNAL_ITEMS_UPDATED
from .items import MERGE_FIELDS, MERGE_REPO_FIELDS, checks_state, may_merge, merge_method, update_pull

_LOGGER = logging.getLogger(__name__)

QUERY = (
    "query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { "
    f"nameWithOwner {MERGE_REPO_FIELDS} pullRequest(number: $number) {{ "
    f"state isDraft reviewDecision mergeStateStatus {MERGE_FIELDS} }} }} }}"
)
# GitHub works out whether a pull request merges when asked: read again until it has
UNKNOWN_TRIES = 4
UNKNOWN_WAIT = 1.5

FAILING = ("FAILURE", "ERROR")
RUNNING = ("PENDING", "EXPECTED")


def refusal(repo: dict[str, Any], pull: dict[str, Any], sha: str) -> str | None:
    """Why this pull request, as just read, is not merged; None: it can be."""
    checks = checks_state(pull)
    state = pull.get("mergeStateStatus")
    reasons = (
        (pull.get("state") != "OPEN", "closed"),
        (not may_merge(repo), "permission"),
        (bool(pull.get("isDraft")), "draft"),
        (pull.get("mergeable") == "CONFLICTING" or state == "DIRTY", "conflicts"),
        (checks in FAILING, "checks_failing"),
        (checks in RUNNING, "checks_pending"),
        (pull.get("headRefOid") != sha, "moved"),
        # A required review or check missing, or a branch to update first: never merged with an administrator's bypass
        (state in ("BLOCKED", "BEHIND"), "blocked"),
        (pull.get("mergeable") != "MERGEABLE", "unknown"),
    )
    return next((reason for refused, reason in reasons if refused), None)


async def _read(repo: str, number: int) -> tuple[dict[str, Any], dict[str, Any], str | None]:
    """The repository and the pull request as they are now on GitHub, or gh's error."""
    owner, name = repo.split("/", 1)
    for attempt in range(UNKNOWN_TRIES):
        data, error = await gh_cli.async_graphql(QUERY, owner=owner, name=name, number=number)
        if error:
            return {}, {}, error
        found = data.get("repository") or {}
        pull = found.get("pullRequest") or {}
        if not pull:
            return {}, {}, "not_found"
        computing = pull.get("state") == "OPEN" and "UNKNOWN" in (pull.get("mergeable"), pull.get("mergeStateStatus"))
        if not computing:
            break
        if attempt + 1 < UNKNOWN_TRIES:
            await asyncio.sleep(UNKNOWN_WAIT)
    return found, pull, None


async def async_merge(hass: HomeAssistant, repo: str, number: int, sha: str) -> dict[str, Any]:
    """Merge a pull request whose last commit is ``sha``: ``{"ok": True}``, or ``{"ok": False, "error"}`` with what
    was just read (``pull``) when its state refuses it."""
    if not gh_cli.FULL_NAME_RE.match(repo):
        return {"ok": False, "error": "invalid"}
    status = await gh_cli.async_status(hass)
    if not status["installed"]:
        return {"ok": False, "error": "gh_missing"}
    if not status["authenticated"]:
        return {"ok": False, "error": "gh_not_authenticated"}
    found, pull, error = await _read(repo, number)
    if error:
        return {"ok": False, "error": error}
    if reason := refusal(found, pull, sha):
        if reason == "closed":
            _forget(hass, repo, number)
            return {"ok": False, "error": reason}
        now = {
            "checks": checks_state(pull),
            "mergeable": pull.get("mergeable"),
            "sha": pull.get("headRefOid"),
            "base": pull.get("baseRefName"),
            "draft": bool(pull.get("isDraft")),
            "review": pull.get("reviewDecision"),
            "method": merge_method(found),
        }
        update_pull(hass, repo, number, now)
        return {"ok": False, "error": reason, "pull": now}
    error = await gh_cli.async_api(
        "--method",
        "PUT",
        f"repos/{repo}/pulls/{number}/merge",
        "-f",
        f"sha={sha}",
        "-f",
        f"merge_method={merge_method(found)}",
    )
    if error:
        _LOGGER.warning("Could not merge the pull request #%s of %s: %s", number, repo, error)
        return {"ok": False, "error": "moved" if "HTTP 409" in error else error}
    _forget(hass, repo, number)
    return {"ok": True}


def _forget(hass: HomeAssistant, repo: str, number: int) -> None:
    """The pull request is no longer open: out of the cached lists and counts, the badges redrawn."""
    update_pull(hass, repo, number, None)
    owned = hass.data.get(DOMAIN, {}).get("owned")
    for row in owned.repositories if owned else []:
        if row["name"].casefold() == repo.casefold() and (row.get("stats") or {}).get("pulls_count"):
            row["stats"]["pulls_count"] -= 1
    async_dispatcher_send(hass, SIGNAL_ITEMS_UPDATED)
