"""All the token user's own repositories, for the panel's My repositories tab, and their background fetch.

The Repositories tab shows live counters only for the repositories the GitHub integration follows (its sensors).
This tab lists every repository the token user owns, followed or not, with the same counters and latest activity,
read from one paginated GitHub GraphQL query with the access token of the GitHub integration (50 repositories per
page). Kept a few minutes; ``refresh`` asks GitHub again.

The total downloads add every release up. Those of the latest release come with the list; those of the releases before
it, which take a query per repository, are kept in storage (``kept``) and counted again after a new release, else once
a day, in the background: a refresh costs a few queries whatever the number of repositories.

The commits of the default branch since the latest release (``unreleased``) are read after the list, in the background,
for the repositories that changed: the panel says which ones wait for a release from them (the kinds of commits set in
Settings left out).

When an interval is set in Settings, ``pollers.OwnedPoller`` fetches them in the background (the panel then reads that
result) and, if chosen, notifies each new issue, pull request or release: a latest issue / pull request number
higher than at the previous fetch, or another latest release tag. The first fetch after a start only takes note.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections import Counter
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store

from .branches import CACHE_SECONDS, GRAPHQL_URL, _headers, _token, async_cached_viewer
from .const import (
    CONF_OWNED_NOTIFY_CI,
    CONF_OWNED_NOTIFY_ISSUES,
    CONF_OWNED_NOTIFY_PULLS,
    CONF_OWNED_NOTIFY_RELEASES,
    CONF_OWNED_REFRESH_MINUTES,
    DEFAULT_OWNED_REFRESH_MINUTES,
    DOMAIN,
    MAX_REFRESH_MINUTES,
    SIGNAL_OWNED_UPDATED,
)
from .kept import async_kept, async_save

CACHE = "owned"
_LOGGER = logging.getLogger(__name__)

_STORE_KEY = "downloads_store"  # hass.data: the store of the highest totals and its data

_LATEST = "first: 1, orderBy: {field: CREATED_AT, direction: DESC}"

QUERY = (
    """
query($endCursor: String) {
  viewer {
    login
    repositories(first: 50, after: $endCursor, ownerAffiliations: OWNER, orderBy: {field: NAME, direction: ASC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        nameWithOwner url description isPrivate isFork isArchived pushedAt
        stargazerCount forkCount
        watchers { totalCount }
        issues(states: OPEN) { totalCount }
        pullRequests(states: OPEN) { totalCount }
        merged: pullRequests(states: MERGED) { totalCount }
        discussions { totalCount }
        latestRelease { name tagName url tagCommit { oid } releaseAssets(first: 100) { nodes { name downloadCount } } }
        refs(refPrefix: "refs/tags/", first: 1, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) { nodes { name } }
        defaultBranchRef { name target { ... on Commit { oid messageHeadline url statusCheckRollup { state } } } }
        lastPull: pullRequests(LATEST) { nodes { title number url } }
        lastIssue: issues(LATEST) { nodes { title number url } }
        lastDiscussion: discussions(LATEST) { nodes { title number url } }
      }
    }
  }
}
"""
).replace("LATEST", _LATEST)

# Every release of one repository with the downloads of its assets, page by page: asked apart from QUERY, whose
# pages of 50 repositories would be too heavy for GitHub with them (a release may ship one file per language).
# Like the Marketplace, a release counts the downloads of the file it installs (``filename`` of hacs.json, else
# the first asset), not of the files it loads next (one per language): summed over every release, as the
# Marketplace counts only the latest
RELEASES = """
query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    hacs: object(expression: "HEAD:hacs.json") { ... on Blob { text } }
    releases(first: 50, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { tagName releaseAssets(first: 100) { nodes { name downloadCount } } }
    }
  }
}
"""
MAX_RELEASE_PAGES = 40  # 2,000 releases per repository
PARALLEL_COUNTS = 2  # repositories counted at once (GitHub limits bursts)
COUNT_TRIES = 3  # a page turned down is asked again twice
COUNT_RETRY_SECONDS = 5  # pause before asking again, longer each time
COUNT_AGE_SECONDS = 24 * 3600  # the downloads of the former releases are counted again after a day

ACCOUNT_KEYS = ("followers", "following", "public_repos", "public_gists")
UNRELEASED_PAGE = 30  # commits read at once since the latest release of a repository, up to four pages
UNRELEASED_PAGES = 4
UNRELEASED_PARALLEL = 4
UNRELEASED_CACHE = "unreleased"  # per repository: what they depend on, and the commits read


@dataclass
class Owned:
    repositories: list[dict[str, Any]] = field(default_factory=list)
    login: str | None = None
    fetched_at: float | None = None
    error: str | None = None
    account: dict[str, int] | None = None  # the account's counters (ACCOUNT_KEYS)
    partial: bool = False  # GitHub read some repositories only in part: the list may lack some
    # The latest release of each repository as read, to add its downloads to the former ones (not sent to the panel)
    releases: dict[str, dict[str, Any]] = field(default_factory=dict, repr=False)

    def as_dict(self) -> dict[str, Any]:
        return {
            "repositories": self.repositories,
            "login": self.login,
            "fetched_at": self.fetched_at,
            "error": self.error,
            "account": self.account,
        }


def _total(node: dict[str, Any], key: str) -> int:
    return int((node.get(key) or {}).get("totalCount") or 0)


def _first(node: dict[str, Any], key: str) -> dict[str, Any] | None:
    nodes = (node.get(key) or {}).get("nodes") or []
    return nodes[0] if nodes and nodes[0] else None


def _downloads(release: dict[str, Any]) -> int:
    """Downloads of a release: the sum over its assets."""
    assets = (release.get("releaseAssets") or {}).get("nodes") or []
    return sum(int((a or {}).get("downloadCount") or 0) for a in assets)


def _installed_downloads(release: dict[str, Any], filename: str) -> int:
    """Downloads of the file the Marketplace installs from a release: the asset named ``filename``, else the first."""
    assets = [a for a in (release.get("releaseAssets") or {}).get("nodes") or [] if a]
    asset = next((a for a in assets if filename and a.get("name") == filename), assets[0] if assets else None)
    return int((asset or {}).get("downloadCount") or 0)


def _has_assets(release: dict[str, Any]) -> bool:
    return any((release.get("releaseAssets") or {}).get("nodes") or [])


def _marketplace_file(node: dict[str, Any]) -> str:
    """The ``filename`` of the repository's hacs.json ("" when none)."""
    try:
        data = json.loads((node.get("hacs") or {}).get("text") or "{}")
    except ValueError:
        return ""
    name = data.get("filename") if isinstance(data, dict) else None
    return name if isinstance(name, str) else ""


# The checks of the default branch's last commit (its CI), from GitHub's rollup of check runs and statuses
_CI_STATES = {
    "SUCCESS": "success",
    "FAILURE": "failure",
    "ERROR": "failure",
    "PENDING": "pending",
    "EXPECTED": "pending",
}


def _ci(node: dict[str, Any], commit: dict[str, Any] | None) -> dict[str, Any] | None:
    """The CI of the default branch: its state (success / failure / pending) and where its checks are read; None
    without checks, or for an archived repository (nothing runs there any more)."""
    if node.get("isArchived") or not commit or not commit.get("oid"):
        return None
    state = _CI_STATES.get(str((commit.get("statusCheckRollup") or {}).get("state") or ""))
    if not state:
        return None
    name = node["nameWithOwner"]
    return {
        "state": state,
        "branch": (node.get("defaultBranchRef") or {}).get("name") or "",
        "url": f"https://github.com/{name}/commit/{commit['oid']}/checks",
    }


def _numbered(item: dict[str, Any] | None) -> dict[str, Any] | None:
    if not item:
        return None
    return {"state": item.get("title") or "", "number": item.get("number"), "url": item.get("url")}


def repository(node: dict[str, Any]) -> dict[str, Any]:
    """One repository: the counters and the latest activity under the keys of the GitHub integration's sensors."""
    release = node.get("latestRelease") or None
    commit = ((node.get("defaultBranchRef") or {}).get("target")) or None
    tag = _first(node, "refs")
    name = node["nameWithOwner"]
    stats: dict[str, int | None] = {
        "stargazers_count": int(node.get("stargazerCount") or 0),
        "forks_count": int(node.get("forkCount") or 0),
        "subscribers_count": _total(node, "watchers"),
        "issues_count": _total(node, "issues"),
        "pulls_count": _total(node, "pullRequests"),
        "merged_pulls_count": _total(node, "merged"),
        "discussions_count": _total(node, "discussions"),
        "latest_release_downloads": _downloads(release) if release else None,
        # Every release, not only the latest (a new release does not bring it back to zero): counted after the list
        "downloads_total": None,
    }
    latest: dict[str, dict[str, Any] | None] = {
        "latest_release": (
            {
                "state": release.get("name") or release.get("tagName") or "",
                "tag": release.get("tagName"),
                "url": release.get("url"),
            }
            if release
            else None
        ),
        "latest_tag": (
            # A tag name may hold #, %, ? or spaces: encoded in its address
            {"state": tag["name"], "url": f"https://github.com/{name}/releases/tag/{quote(tag['name'], safe='')}"}
            if tag
            else None
        ),
        "latest_commit": (
            {"state": commit.get("messageHeadline") or "", "sha": commit.get("oid"), "url": commit.get("url")}
            if commit and commit.get("oid")
            else None
        ),
        "latest_pull_request": _numbered(_first(node, "lastPull")),
        "latest_issue": _numbered(_first(node, "lastIssue")),
        "latest_discussion": _numbered(_first(node, "lastDiscussion")),
    }
    return {
        "name": name,
        "description": node.get("description") or "",
        "private": bool(node.get("isPrivate")),
        "fork": bool(node.get("isFork")),
        "archived": bool(node.get("isArchived")),
        "pushed": node.get("pushedAt"),
        "stats": stats,
        "latest": {k: v for k, v in latest.items() if v},
        "ci": _ci(node, commit),
        "branch": (node.get("defaultBranchRef") or {}).get("name"),
        "unreleased": None,  # read after the list (_read_unreleased)
        # The commit of the latest release: the same as the latest commit, nothing waits (and nothing is asked)
        "released_sha": ((release or {}).get("tagCommit") or {}).get("oid"),
    }


def parse(pages: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], str | None]:
    """The repositories, by name (any case); the viewer's login."""
    repos: list[dict[str, Any]] = []
    login = None
    for page in pages:
        viewer = page.get("viewer") or {}
        login = login or viewer.get("login")
        repos += [
            repository(node)
            for node in (viewer.get("repositories") or {}).get("nodes") or []
            if node and node.get("nameWithOwner")
        ]
    repos.sort(key=lambda r: r["name"].casefold())
    return repos, login


def _owned(pages: list[dict[str, Any]], now: float) -> Owned:
    repos, login = parse(pages)
    releases = {
        node["nameWithOwner"]: node["latestRelease"]
        for page in pages
        for node in ((page.get("viewer") or {}).get("repositories") or {}).get("nodes") or []
        if node and node.get("nameWithOwner") and node.get("latestRelease")
    }
    return Owned(repos, login, now, releases=releases)


def owned_interval(options: dict[str, Any]) -> int:
    """The background fetch interval of Settings, in minutes (0: off)."""
    try:
        minutes = int(options.get(CONF_OWNED_REFRESH_MINUTES, DEFAULT_OWNED_REFRESH_MINUTES))
    except (TypeError, ValueError):
        minutes = DEFAULT_OWNED_REFRESH_MINUTES
    return max(0, min(MAX_REFRESH_MINUTES, minutes))


async def _releases_page(
    session: aiohttp.ClientSession, token: str, owner: str, name: str, after: str | None
) -> tuple[dict[str, Any] | None, str | None]:
    """One page of a repository's releases, asked again after a pause when GitHub turns it down for a moment
    (rate limit, server error, query error): (repository, None), or (None, why) once it still fails."""
    why = None
    for attempt in range(COUNT_TRIES):
        if attempt:
            await asyncio.sleep(COUNT_RETRY_SECONDS * attempt)
        try:
            async with session.post(
                GRAPHQL_URL,
                json={"query": RELEASES, "variables": {"owner": owner, "name": name, "after": after}},
                headers=_headers(token),
                timeout=aiohttp.ClientTimeout(total=60),
            ) as resp:
                if resp.status != 200:
                    why = f"http_{resp.status}"
                    continue
                body = await resp.json()
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            why = type(err).__name__
            continue
        repository = (body.get("data") or {}).get("repository") or {}
        if body.get("errors") or repository.get("releases") is None:
            why = str(((body.get("errors") or [{}])[0] or {}).get("type") or "no_data")
            continue
        return repository, None
    return None, why


async def _count_releases(
    session: aiohttp.ClientSession, token: str, name: str, latest: str | None
) -> dict[str, Any] | str:
    """The downloads of the repository's releases but the ``latest`` one (its tag): ``past``, None when none has a
    file; ``file``, the one the Marketplace installs. Or why GitHub did not say."""
    owner, repo = name.split("/", 1)
    past, after, filename = 0, None, ""
    has_assets = False
    for _ in range(MAX_RELEASE_PAGES):
        repository, why = await _releases_page(session, token, owner, repo, after)
        if repository is None:
            return why or "no_data"
        releases = repository["releases"]
        if after is None:  # hacs.json, read with the first page
            filename = _marketplace_file(repository)
        for release in releases.get("nodes") or []:
            if release and release.get("tagName") != latest:
                has_assets = has_assets or _has_assets(release)
                past += _installed_downloads(release, filename)
        info = releases.get("pageInfo") or {}
        if not info.get("hasNextPage"):
            return {"tag": latest, "past": past if has_assets else None, "file": filename, "at": time.time()}
        after = info.get("endCursor")
    return "too_many_releases"  # more releases than counted: no partial total


async def _downloads_store(hass: HomeAssistant) -> tuple[Store, dict[str, int]]:
    """The highest total downloads seen for each repository, kept across restarts (loaded once)."""
    data = hass.data.setdefault(DOMAIN, {})
    if _STORE_KEY not in data:
        store: Store = Store(hass, 1, f"{DOMAIN}.downloads")
        saved = await store.async_load()
        data[_STORE_KEY] = (store, saved if isinstance(saved, dict) else {})
    return data[_STORE_KEY]


async def _keep_highest(hass: HomeAssistant, repos: list[dict[str, Any]]) -> None:
    """A repository's total never goes down: the highest seen is kept (a release deleted, or a count that failed
    — then the last total known is shown rather than nothing)."""
    store, seen = await _downloads_store(hass)
    changed = False
    for repo in repos:
        name, stats = repo["name"], repo["stats"]
        before = seen.get(name)
        # Older versions stored zero even when no release had any assets.
        known = [v for v in (stats.get("downloads_total"), before or None) if isinstance(v, int)]
        if not known:
            continue
        best = max(known)
        stats["downloads_total"] = best
        if best != before:
            seen[name] = best
            changed = True
    if changed:
        store.async_delay_save(lambda: seen, 10)


async def _add_downloads(hass: HomeAssistant, result: Owned) -> list[str]:
    """Give each repository its total downloads: those kept for the former releases, and those of the latest one, just
    read. Returns the repositories to count: never counted, a new release since, or counted a day ago."""
    kept = (await async_kept(hass))["downloads"]
    due = []
    for repo in result.repositories:
        name = repo["name"]
        if not (release := result.releases.get(name)):
            continue
        counted = kept.get(name) or {}
        same = bool(counted) and counted.get("tag") == release.get("tagName")
        if same:
            now = _installed_downloads(release, counted.get("file") or "") if _has_assets(release) else None
            known = [n for n in (counted.get("past"), now) if n is not None]
            repo["stats"]["downloads_total"] = sum(known) if known else None
        if not same or not 0 <= time.time() - counted.get("at", 0) < COUNT_AGE_SECONDS:
            due.append(name)
    await _keep_highest(hass, result.repositories)
    return due


async def _count_downloads(hass: HomeAssistant, result: Owned) -> None:
    """Count the former releases of the repositories that need it, then their totals."""
    due = await _add_downloads(hass, result)
    token, error = _token(hass)
    if not due or error or not token:
        return
    session = async_get_clientsession(hass)
    kept = (await async_kept(hass))["downloads"]
    gate = asyncio.Semaphore(PARALLEL_COUNTS)

    async def one(name: str) -> str | None:
        async with gate:
            found = await _count_releases(session, token, name, result.releases[name].get("tagName"))
        if isinstance(found, str):
            return found
        if _token(hass)[0] == token:
            kept[name] = found
        return None

    if failed := [why for why in await asyncio.gather(*(one(name) for name in due)) if why]:
        _LOGGER.warning(
            "Downloads of %d of %d repositories not counted this time (their last total is kept): %s",
            len(failed),
            len(due),
            ", ".join(f"{why} ×{n}" for why, n in Counter(failed).most_common()),
        )
    async_save(hass, None if result.partial else {r["name"] for r in result.repositories})
    await _add_downloads(hass, result)


async def _read_account(hass: HomeAssistant, result: Owned) -> None:
    """The account's counters (``ACCOUNT_KEYS``); the former ones when GitHub does not answer."""
    former = current_owned(hass)
    result.account = former.account if former and former.login == result.login else None
    token, error = _token(hass)
    if error or not token or not result.login:
        return
    try:
        async with async_get_clientsession(hass).get(
            f"https://api.github.com/users/{quote(result.login, safe='')}",
            headers=_headers(token),
            timeout=aiohttp.ClientTimeout(total=15),
        ) as resp:
            resp.raise_for_status()
            user = await resp.json()
        result.account = {key: int(user.get(key) or 0) for key in ACCOUNT_KEYS}
    except (aiohttp.ClientError, TimeoutError, ValueError) as err:
        _LOGGER.warning("The counters of the GitHub account not read this time: %s", type(err).__name__)


def _released(repo: dict[str, Any]) -> bool:
    """Whether the commits since its latest release are worth reading: it has one, older than the latest commit, and is
    neither archived nor a fork (whose commits come from the upstream project)."""
    tag = (repo["latest"].get("latest_release") or {}).get("tag")
    if not tag or not repo.get("branch") or repo["archived"] or repo["fork"]:
        return False
    return bool(repo["released_sha"]) and (repo["latest"].get("latest_commit") or {}).get("sha") != repo["released_sha"]


def _unreleased_key(repo: dict[str, Any]) -> tuple[Any, Any]:
    """What its commits since the latest release depend on: that release and the latest commit."""
    return (repo["latest"].get("latest_release") or {}).get("tag"), (repo["latest"].get("latest_commit") or {}).get(
        "sha"
    )


def _known_unreleased(hass: HomeAssistant, repos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Give each repository the commits read last time, and return those to read (a new commit or release since).
    Meanwhile one with new commits keeps the former ones; after a new release, none."""
    known = hass.data.setdefault(DOMAIN, {}).setdefault(UNRELEASED_CACHE, {})
    pending = []
    for repo in repos:
        if not _released(repo):
            continue
        key, found = known.get(repo["name"], (None, None))
        now = _unreleased_key(repo)
        if key and key[0] == now[0]:
            repo["unreleased"] = found
        if key != now or not now[1]:
            pending.append(repo)
    return pending


async def _branch_point(
    session: aiohttp.ClientSession, token: str, repo: dict[str, Any]
) -> tuple[str | None, str | None]:
    """The commit of the default branch the latest release starts from, when its own commit is not on that branch
    (None: GitHub knows none), or why GitHub did not say."""
    try:
        async with session.get(
            f"https://api.github.com/repos/{repo['name']}/compare/{repo['released_sha']}...{repo['branch']}",
            params={"per_page": 1},
            headers=_headers(token),
            timeout=aiohttp.ClientTimeout(total=30),
        ) as resp:
            if resp.status == 404:  # no common history, or a commit since removed
                return None, None
            if resp.status != 200:
                return None, f"http_{resp.status}"
            return (await resp.json())["merge_base_commit"]["sha"], None
    except (aiohttp.ClientError, TimeoutError, ValueError) as err:
        return None, type(err).__name__


async def _commits_since(
    session: aiohttp.ClientSession, token: str, repo: dict[str, Any]
) -> dict[str, Any] | str | None:
    """The commits of the default branch since the latest release, newest first (None: none), or why GitHub did not
    say. Read from the newest one down to the commit of the release: GitHub's own comparison (``compare``) of many
    repositories exceeds the resources it allows a query. It is only asked about a release whose commit is not met,
    such as one tagged on a branch then squashed: its commits are those since that branch left the default one."""
    commits: list[dict[str, str]] = []
    met = False
    for page in range(1, UNRELEASED_PAGES + 1):
        try:
            async with session.get(
                f"https://api.github.com/repos/{repo['name']}/commits",
                params={"sha": repo["branch"], "per_page": UNRELEASED_PAGE, "page": page},
                headers=_headers(token),
                timeout=aiohttp.ClientTimeout(total=30),
            ) as resp:
                if resp.status != 200:
                    return f"http_{resp.status}"
                nodes = await resp.json()
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            return type(err).__name__
        for node in nodes:
            if node["sha"] == repo["released_sha"]:
                met, nodes = True, []
                break
            commits.append({"title": node["commit"]["message"].split("\n", 1)[0], "sha": node["sha"]})
        if len(nodes) < UNRELEASED_PAGE:
            break
    if commits and not met:
        base, why = await _branch_point(session, token, repo)
        if why:
            return why
        end = next((n for n, commit in enumerate(commits) if commit["sha"] == base), len(commits))
        commits = commits[:end]
    tag = repo["latest"]["latest_release"]["tag"]
    return {"tag": tag, "ahead": len(commits), "commits": commits} if commits else None


async def _read_unreleased(hass: HomeAssistant, pending: list[dict[str, Any]]) -> bool:
    """Read into each repository its commits since its latest release; one GitHub refused stays as it is, to read next
    time. Whether something changed."""
    token, error = _token(hass)
    if not pending or error or not token:
        return False
    known = hass.data.setdefault(DOMAIN, {}).setdefault(UNRELEASED_CACHE, {})
    session = async_get_clientsession(hass)
    gate = asyncio.Semaphore(UNRELEASED_PARALLEL)

    async def one(repo: dict[str, Any]) -> bool | str:
        async with gate:
            found = await _commits_since(session, token, repo)
        if isinstance(found, str):
            return found
        if _token(hass)[0] != token:
            return False
        known[repo["name"]] = (_unreleased_key(repo), found)
        changed = found != repo["unreleased"]
        repo["unreleased"] = found
        return changed

    results = await asyncio.gather(*(one(repo) for repo in pending))
    if failed := [why for why in results if isinstance(why, str)]:
        _LOGGER.warning(
            "Commits since the latest release of %d of %d repositories not read this time: %s",
            len(failed),
            len(pending),
            ", ".join(f"{why} ×{n}" for why, n in Counter(failed).most_common()),
        )
    return True in results


async def _load_unreleased(hass: HomeAssistant) -> None:
    """The commits read before the restart, unless some were read since."""
    data = hass.data.setdefault(DOMAIN, {})
    if UNRELEASED_CACHE not in data:
        commits = (await async_kept(hass))["commits"]
        data[UNRELEASED_CACHE] = {name: (tuple(key), found) for name, (key, found) in commits.items()}


async def _update_unreleased(hass: HomeAssistant, result: Owned) -> None:
    """Read the commits of the repositories that changed, and keep them."""
    if not (pending := _known_unreleased(hass, result.repositories)):
        return
    await _read_unreleased(hass, pending)
    known = hass.data.get(DOMAIN, {}).get(UNRELEASED_CACHE) or {}
    commits = (await async_kept(hass))["commits"]
    for repo in pending:
        if repo["name"] in known:
            commits[repo["name"]] = list(known[repo["name"]])
    async_save(hass, None if result.partial else {r["name"] for r in result.repositories})


def _completed(result: Owned) -> list[tuple[Any, Any]]:
    """What is read after the list, to tell whether it changed."""
    return [(r["stats"].get("downloads_total"), r["unreleased"]) for r in result.repositories]


async def _complete(hass: HomeAssistant, result: Owned) -> None:
    """After the list is given: the downloads of the former releases and the commits waiting for a release, only those
    that may have changed, then the open panels updated."""
    before = _completed(result)
    # One at a time: a list fetched meanwhile takes what this one read, rather than asking for it too
    async with hass.data.setdefault(DOMAIN, {}).setdefault("owned_complete_lock", asyncio.Lock()):
        if current_owned(hass) is not result:
            return
        await asyncio.gather(_count_downloads(hass, result), _update_unreleased(hass, result))
    if current_owned(hass) is result and _completed(result) != before:
        async_dispatcher_send(hass, SIGNAL_OWNED_UPDATED)


async def async_owned(hass: HomeAssistant, refresh: bool = False) -> Owned:
    """The token user's own repositories, from the cache unless stale or ``refresh`` — with a background fetch,
    its result is kept until the next one. What takes a query per repository follows in the background, for those that
    changed: the list shows at once, with the totals and the commits known so far."""
    poller = hass.data.get(DOMAIN, {}).get("owned_poller")
    minutes = poller.minutes if poller else 0
    fetched = False
    warnings: list[str] = []

    async def prepare(result: Owned) -> None:
        nonlocal fetched
        fetched = True
        if warnings:
            result.partial = True
            _LOGGER.warning("GitHub read my repositories only in part: %s", "; ".join(warnings[:3]))
        await _load_unreleased(hass)
        _known_unreleased(hass, result.repositories)
        await asyncio.gather(_add_downloads(hass, result), _read_account(hass, result))

    # Subscribers read current_owned directly: published once the known totals are in
    lock = hass.data.setdefault(DOMAIN, {}).setdefault("owned_fetch_lock", asyncio.Lock())
    async with lock:
        result = await async_cached_viewer(
            hass,
            CACHE,
            QUERY,
            refresh,
            _owned,
            lambda error: Owned(error=error),
            max(CACHE_SECONDS, minutes * 60 + 60),
            prepare=prepare,
            warnings=warnings,
        )
    if fetched and not result.error:
        hass.async_create_background_task(_complete(hass, result), "github_card downloads and commits")
    return result


def current_owned(hass: HomeAssistant) -> Owned | None:
    """The last fetched list, without querying GitHub (None before the first fetch)."""
    return hass.data.get(DOMAIN, {}).get(CACHE)


# What a notification follows, per kind (a key of notify.KINDS): its setting, and what is compared between fetches
NOTIFY = {
    "latest_issue": CONF_OWNED_NOTIFY_ISSUES,
    "latest_pull_request": CONF_OWNED_NOTIFY_PULLS,
    "latest_release": CONF_OWNED_NOTIFY_RELEASES,
}


def _mark(kind: str, latest: dict[str, Any] | None) -> Any:
    """What identifies the latest item of a kind: the number of an issue / pull request, the tag of a release."""
    if not latest:
        return None
    return latest.get("tag") or latest.get("state") if kind == "latest_release" else latest.get("number")


def news(before: dict[str, dict[str, Any]], repos: list[dict[str, Any]]) -> list[tuple[str, str, dict[str, Any]]]:
    """The new items since the previous fetch (``before``: name → kind → mark): ``(kind, repo, latest)``.

    A repository not seen before, or a kind without a previous item, says nothing new (a new repository's first
    issue is not notified).
    """
    found = []
    for repo in repos:
        old = before.get(repo["name"])
        if old is None:
            continue
        for kind in NOTIFY:
            latest = repo["latest"].get(kind)
            mark, previous = _mark(kind, latest), old.get(kind)
            if mark is None or previous is None or mark == previous:
                continue
            if kind != "latest_release" and not (
                isinstance(mark, int) and isinstance(previous, int) and mark > previous
            ):
                continue
            found.append((kind, repo["name"], latest))
    return found


def marks(repos: list[dict[str, Any]], before: dict[str, dict[str, Any]] | None = None) -> dict[str, dict[str, Any]]:
    """What the next fetch is compared with. A CI still running keeps its result of the fetch ``before``: failing, then
    running, then passing clears the notification."""

    def ci(repo: dict[str, Any]) -> str | None:
        state = (repo.get("ci") or {}).get("state")
        return ((before or {}).get(repo["name"]) or {}).get(CI) or state if state == "pending" else state

    return {r["name"]: {**{kind: _mark(kind, r["latest"].get(kind)) for kind in NOTIFY}, CI: ci(r)} for r in repos}


# The notification of a default branch whose CI starts failing (a key of notify.MESSAGES), and its setting
CI = "ci_failing"
CI_SETTING = CONF_OWNED_NOTIFY_CI


def ci_news(
    before: dict[str, dict[str, Any]], repos: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """The repositories whose default branch's CI fails since the previous fetch (it did not before: passing,
    running or no checks), and those whose CI no longer fails (passing again, or archived), to clear their
    notification. A repository not seen before says nothing; a CI still running is neither (it may fail next)."""
    failing, fixed = [], []
    for repo in repos:
        old = before.get(repo["name"])
        if old is None:
            continue
        state, previous = (repo.get("ci") or {}).get("state"), old.get(CI)
        if state == "failure" and previous != "failure":
            failing.append(repo)
        elif previous == "failure" and state != "failure" and state != "pending":
            fixed.append(repo)
    return failing, fixed
