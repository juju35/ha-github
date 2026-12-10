"""All the token user's own repositories, for the panel's My repositories tab, and their background fetch.

The Repositories tab shows live counters only for the repositories the GitHub integration follows (its sensors).
This tab lists every repository the token user owns, followed or not, with the same counters and latest activity,
read from one paginated GitHub GraphQL query with the access token of the GitHub integration (50 repositories per
page). Kept a few minutes; ``refresh`` asks GitHub again.

When an interval is set in Settings, ``pollers.OwnedPoller`` fetches them in the background (the panel then reads that
result) and, if chosen, notifies each new issue, pull request or release: a latest issue / pull request number
higher than at the previous fetch, or another latest release tag. The first fetch after a start only takes note.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .branches import CACHE_SECONDS, GRAPHQL_URL, _headers, _token, async_cached_viewer
from .const import (
    CONF_OWNED_NOTIFY_ISSUES,
    CONF_OWNED_NOTIFY_PULLS,
    CONF_OWNED_NOTIFY_RELEASES,
    CONF_OWNED_REFRESH_MINUTES,
    DEFAULT_OWNED_REFRESH_MINUTES,
    DOMAIN,
    MAX_REFRESH_MINUTES,
)

CACHE = "owned"
_MORE = "_releases_after"  # cursor of the releases still to count, dropped once they are

_LATEST = "first: 1, orderBy: {field: CREATED_AT, direction: DESC}"
# Every release counts towards a repository's total downloads (a release usually ships one or two assets)
_RELEASES = "first: 100, orderBy: {field: CREATED_AT, direction: DESC}"
_ASSETS = "releaseAssets(first: 20) { nodes { downloadCount } }"

QUERY = (
    (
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
        latestRelease { name tagName url releaseAssets(first: 100) { nodes { downloadCount } } }
        releases(RELEASES) { pageInfo { hasNextPage endCursor } nodes { ASSETS } }
        refs(refPrefix: "refs/tags/", first: 1, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) { nodes { name } }
        defaultBranchRef { target { ... on Commit { oid messageHeadline url } } }
        lastPull: pullRequests(LATEST) { nodes { title number url } }
        lastIssue: issues(LATEST) { nodes { title number url } }
        lastDiscussion: discussions(LATEST) { nodes { title number url } }
      }
    }
  }
}
"""
    )
    .replace("LATEST", _LATEST)
    .replace("RELEASES", _RELEASES)
    .replace("ASSETS", _ASSETS)
)

# The releases after the first 100 of a repository, page by page (only for repositories with more)
MORE_RELEASES = (
    (
        """
query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    releases(RELEASES, after: $after) { pageInfo { hasNextPage endCursor } nodes { ASSETS } }
  }
}
"""
    )
    .replace("RELEASES", _RELEASES)
    .replace("ASSETS", _ASSETS)
)
MAX_RELEASE_PAGES = 20  # 2,100 releases per repository


@dataclass
class Owned:
    repositories: list[dict[str, Any]] = field(default_factory=list)
    login: str | None = None
    fetched_at: float | None = None
    error: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "repositories": self.repositories,
            "login": self.login,
            "fetched_at": self.fetched_at,
            "error": self.error,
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


def _releases_downloads(releases: dict[str, Any] | None) -> int:
    """Downloads of a page of releases: the sum over every release's assets."""
    return sum(_downloads(r) for r in (releases or {}).get("nodes") or [] if r)


def _more_cursor(releases: dict[str, Any] | None) -> str | None:
    info = (releases or {}).get("pageInfo") or {}
    return info.get("endCursor") if info.get("hasNextPage") else None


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
        # Every release, not only the latest: a new release does not bring the count back to zero
        "downloads_total": (
            _releases_downloads(node.get("releases")) if (node.get("releases") or {}).get("nodes") else None
        ),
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
    out = {
        "name": name,
        "description": node.get("description") or "",
        "private": bool(node.get("isPrivate")),
        "fork": bool(node.get("isFork")),
        "archived": bool(node.get("isArchived")),
        "pushed": node.get("pushedAt"),
        "stats": stats,
        "latest": {k: v for k, v in latest.items() if v},
    }
    more = _more_cursor(node.get("releases"))
    if more:
        out[_MORE] = more
    return out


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
    return Owned(repos, login, now)


def owned_interval(options: dict[str, Any]) -> int:
    """The background fetch interval of Settings, in minutes (0: off)."""
    try:
        minutes = int(options.get(CONF_OWNED_REFRESH_MINUTES, DEFAULT_OWNED_REFRESH_MINUTES))
    except (TypeError, ValueError):
        minutes = DEFAULT_OWNED_REFRESH_MINUTES
    return max(0, min(MAX_REFRESH_MINUTES, minutes))


async def _count_more_releases(hass: HomeAssistant, repo: dict[str, Any]) -> None:
    """Adds the downloads of the releases after the first 100 to ``repo``'s total (left as it is on an error)."""
    after = repo.pop(_MORE, None)
    token, error = _token(hass)
    if not after or error or not token:
        return
    owner, name = repo["name"].split("/", 1)
    session = async_get_clientsession(hass)
    extra = 0
    try:
        for _ in range(MAX_RELEASE_PAGES):
            async with session.post(
                GRAPHQL_URL,
                json={"query": MORE_RELEASES, "variables": {"owner": owner, "name": name, "after": after}},
                headers=_headers(token),
                timeout=aiohttp.ClientTimeout(total=60),
            ) as resp:
                resp.raise_for_status()
                body = await resp.json()
            releases = ((body.get("data") or {}).get("repository") or {}).get("releases")
            if releases is None:
                return
            extra += _releases_downloads(releases)
            after = _more_cursor(releases)
            if not after:
                break
    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError):
        return
    repo["stats"]["downloads_total"] = (repo["stats"].get("downloads_total") or 0) + extra


async def async_owned(hass: HomeAssistant, refresh: bool = False) -> Owned:
    """The token user's own repositories, from the cache unless stale or ``refresh`` — with a background fetch,
    its result is kept until the next one."""
    poller = hass.data.get(DOMAIN, {}).get("owned_poller")
    minutes = poller.minutes if poller else 0
    result = await async_cached_viewer(
        hass, CACHE, QUERY, refresh, _owned, lambda error: Owned(error=error), max(CACHE_SECONDS, minutes * 60 + 60)
    )
    # A fresh fetch: the repositories with more than 100 releases count the others
    for repo in result.repositories:
        if _MORE in repo:
            await _count_more_releases(hass, repo)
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


def marks(repos: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {r["name"]: {kind: _mark(kind, r["latest"].get(kind)) for kind in NOTIFY} for r in repos}
