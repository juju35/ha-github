"""All the token user's own repositories, for the panel's My repositories tab.

The Repositories tab shows live counters only for the repositories the GitHub integration follows (its sensors).
This tab lists every repository the token user owns, followed or not, with the same counters and latest activity,
read from one paginated GitHub GraphQL query with the access token of the GitHub integration (50 repositories per
page). Kept a few minutes; ``refresh`` asks GitHub again.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from homeassistant.core import HomeAssistant

from .branches import async_cached_viewer

CACHE = "owned"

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
        latestRelease { name tagName url releaseAssets(first: 100) { nodes { downloadCount } } }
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
).replace("LATEST", _LATEST)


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
            {"state": tag["name"], "url": f"https://github.com/{name}/releases/tag/{tag['name']}"} if tag else None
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
    return Owned(repos, login, now)


async def async_owned(hass: HomeAssistant, refresh: bool = False) -> Owned:
    """The token user's own repositories, from the cache unless stale or ``refresh``."""
    return await async_cached_viewer(hass, CACHE, QUERY, refresh, _owned, lambda error: Owned(error=error))
