"""Branches of the token user's own repositories, for the panel's Branches tab: list them, delete the chosen ones.

The list comes from one paginated GitHub GraphQL query with the access token of the GitHub integration (the
token user's own repositories, archived ones left out, 50 per page): every branch but the default one, with the
date of its last commit and its open pull request, if any. A repository with more than 100 branches has the rest
read by follow-up queries. In a fork, only the user's own branches are kept (the last commit theirs, or an open pull
request from it): the branches of the upstream project it carries are not theirs. The panel keeps the ones older
than the age set in Settings. Kept a few minutes; ``refresh`` asks GitHub again.

A branch is deleted with the GitHub CLI signed in on the host (``gh api --method DELETE
repos/{repo}/git/refs/heads/{branch}``): the GitHub integration's token may not delete branches. The default branch
of a repository is never deleted.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from . import gh_cli
from .account import access_token
from .const import DOMAIN
from .repositories import github_entry

_LOGGER = logging.getLogger(__name__)

GRAPHQL_URL = "https://api.github.com/graphql"
CACHE_SECONDS = 300
CACHE = "branches"
MAX_PAGES = 40  # 2,000 repositories
SERVER_ERROR_TRIES = 2
MAX_DELETE = 200
REF_PAGES = 20  # 2,000 branches per repository
REF_BATCH = 10  # repositories per follow-up query
DELETE_PARALLEL = 4
REPO_RE = re.compile(r"^[A-Za-z0-9-]+/[A-Za-z0-9_.-]+$")
# A branch name git accepts (no '..', no control characters, spaces, '~^:?*[\', no leading '-' or '/', no '.lock')
BRANCH_RE = re.compile(
    r"^(?!-)(?!/)(?!.*\.\.)(?!.*//)(?!.*@\{)(?!.*\.lock$)(?!.*/$)(?!.*\.$)[^\x00-\x20~^:?*\[\\\x7f]{1,250}$"
)

REF = (
    "name target { ... on Commit { committedDate author { user { login } } } } "
    "associatedPullRequests(states: OPEN, first: 1) { nodes { number url } }"
)
QUERY = (
    """
query($endCursor: String) {
  viewer {
    login
    repositories(first: 50, after: $endCursor, ownerAffiliations: OWNER, isArchived: false) {
      pageInfo { hasNextPage endCursor }
      nodes {
        nameWithOwner
        isFork
        defaultBranchRef { name }
        refs(refPrefix: "refs/heads/", first: 100) {
          totalCount
          pageInfo { hasNextPage endCursor }
          nodes { """
    + REF
    + """ }
        }
      }
    }
  }
}
"""
)


@dataclass
class Branches:
    branches: list[dict[str, Any]] = field(default_factory=list)
    login: str | None = None
    repositories: int = 0
    fetched_at: float | None = None
    error: str | None = None
    partial: bool = False  # GitHub could not read some repositories or branches: the list may lack some
    # The repositories as read, until their remaining branches are read (not sent to the panel)
    raw: list[dict[str, Any]] = field(default_factory=list, repr=False)

    def as_dict(self) -> dict[str, Any]:
        return {
            "branches": self.branches,
            "login": self.login,
            "repositories": self.repositories,
            "fetched_at": self.fetched_at,
            "partial": self.partial,
        }


def read(pages: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], str | None]:
    """The repositories of the pages (``name``, ``default``, ``fork``, ``refs``, ``cursor`` of their next branches
    or None) and the viewer's login."""
    repos: list[dict[str, Any]] = []
    login = None
    for page in pages:
        viewer = page.get("viewer") or {}
        login = login or viewer.get("login")
        for repo in (viewer.get("repositories") or {}).get("nodes") or []:
            if not repo or not repo.get("nameWithOwner"):
                continue
            refs = repo.get("refs") or {}
            info = refs.get("pageInfo") or {}
            repos.append(
                {
                    "name": repo["nameWithOwner"],
                    "default": (repo.get("defaultBranchRef") or {}).get("name"),
                    "fork": bool(repo.get("isFork")),
                    "refs": [r for r in refs.get("nodes") or [] if r],
                    "cursor": info.get("endCursor") if info.get("hasNextPage") else None,
                }
            )
    return repos, login


def _own(ref: dict[str, Any], login: str | None) -> bool:
    """A branch of a fork that is the user's: its last commit theirs, or an open pull request from it."""
    if (ref.get("associatedPullRequests") or {}).get("nodes"):
        return True
    author = ((((ref.get("target") or {}).get("author") or {}).get("user")) or {}).get("login") or ""
    return bool(login) and author.casefold() == login.casefold()


def branches_of(repos: list[dict[str, Any]], login: str | None) -> list[dict[str, Any]]:
    """The branches (default ones left out; in a fork, the user's own only), oldest first."""
    branches: list[dict[str, Any]] = []
    for repo in repos:
        for ref in repo["refs"]:
            if ref.get("name") == repo["default"] or (repo["fork"] and not _own(ref, login)):
                continue
            pr = ((ref.get("associatedPullRequests") or {}).get("nodes") or [None])[0]
            branches.append(
                {
                    "repo": repo["name"],
                    "branch": ref["name"],
                    "date": (ref.get("target") or {}).get("committedDate"),
                    "default": repo["default"],
                    "pr": {"number": pr["number"], "url": pr["url"]} if pr else None,
                }
            )
    branches.sort(key=lambda b: (b["date"] or "", b["repo"].casefold(), b["branch"]))
    return branches


def parse(pages: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int, str | None]:
    """The branches of the pages (default ones left out), oldest first; the number of repositories; the login."""
    repos, login = read(pages)
    return branches_of(repos, login), len(repos), login


def build_refs_query(repos: list[dict[str, Any]]) -> str:
    """The next branches of these repositories (each after its ``cursor``), one alias per repository."""
    parts = []
    for i, repo in enumerate(repos):
        owner, name = repo["name"].split("/", 1)
        parts.append(
            f"r{i}: repository(owner: {json.dumps(owner)}, name: {json.dumps(name)}) {{ "
            f'refs(refPrefix: "refs/heads/", first: 100, after: {json.dumps(repo["cursor"])}) {{ '
            f"pageInfo {{ hasNextPage endCursor }} nodes {{ {REF} }} }} }}"
        )
    return "query { " + " ".join(parts) + " }"


async def _more_refs(hass: HomeAssistant, token: str, repos: list[dict[str, Any]]) -> bool:
    """Read the remaining branches of the repositories with more than 100 (``cursor`` set) into their ``refs``.
    False when some could not be read (the list then lacks them)."""
    session = async_get_clientsession(hass)
    complete = True
    for _ in range(REF_PAGES):
        pending = [r for r in repos if r["cursor"]]
        if not pending:
            break
        for start in range(0, len(pending), REF_BATCH):
            batch = pending[start : start + REF_BATCH]
            try:
                async with session.post(
                    GRAPHQL_URL,
                    json={"query": build_refs_query(batch)},
                    headers=_headers(token),
                    timeout=aiohttp.ClientTimeout(total=60),
                ) as resp:
                    resp.raise_for_status()
                    body = await resp.json()
            except (aiohttp.ClientError, TimeoutError, ValueError) as err:
                _LOGGER.warning("GitHub Card: could not read more branches: %s", type(err).__name__)
                body = {}
            data = body.get("data") or {}
            if body.get("errors") or not data:
                complete = False
            for i, repo in enumerate(batch):
                refs = ((data.get(f"r{i}") or {}).get("refs")) or {}
                if not refs:
                    repo["cursor"] = None  # not read: given up, the list lacks the rest
                    complete = False
                    continue
                repo["refs"] += [r for r in refs.get("nodes") or [] if r]
                info = refs.get("pageInfo") or {}
                repo["cursor"] = info.get("endCursor") if info.get("hasNextPage") else None
    if any(r["cursor"] for r in repos):
        complete = False  # more than REF_PAGES pages
    return complete


def _token(hass: HomeAssistant) -> tuple[str | None, str | None]:
    entry = github_entry(hass)
    if entry is None:
        return None, "github_not_configured"
    token = access_token(hass, entry)
    return (token, None) if token else (None, "no_token")


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}


async def async_viewer_pages(
    hass: HomeAssistant, token: str, query: str, warnings: list[str] | None = None
) -> tuple[list[dict[str, Any]], str | None]:
    """Every page of a GraphQL query over ``viewer.repositories`` (paged by ``$endCursor``): the pages, or an error.
    A page GitHub answered only in part (``errors`` beside the data) is kept; its messages go to ``warnings``."""
    session = async_get_clientsession(hass)
    pages: list[dict[str, Any]] = []
    cursor = None
    try:
        for _ in range(MAX_PAGES):
            for attempt in range(SERVER_ERROR_TRIES):
                async with session.post(
                    GRAPHQL_URL,
                    json={"query": query, "variables": {"endCursor": cursor}},
                    headers=_headers(token),
                    timeout=aiohttp.ClientTimeout(total=60),
                ) as resp:
                    # 502 / 504: GitHub gave up on the query, often for a moment only: asked again once
                    if resp.status >= 500 and attempt + 1 < SERVER_ERROR_TRIES:
                        continue
                    if resp.status in (401, 403) or resp.status >= 500:
                        return [], f"http_{resp.status}"
                    resp.raise_for_status()
                    body = await resp.json()
                    break
            data = body.get("data") or {}
            if body.get("errors") and not data.get("viewer"):
                return [], f"graphql: {(body['errors'][0] or {}).get('message') or 'error'}"
            if body.get("errors") and warnings is not None:
                warnings += [str((e or {}).get("message") or "error") for e in body["errors"]]
            pages.append(data)
            info = ((data.get("viewer") or {}).get("repositories") or {}).get("pageInfo") or {}
            if not info.get("hasNextPage"):
                break
            cursor = info.get("endCursor")
    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError) as err:
        return [], type(err).__name__
    return pages, None


async def async_cached_viewer(
    hass: HomeAssistant,
    key: str,
    query: str,
    refresh: bool,
    build: Callable[[list[dict[str, Any]], float], Any],
    failed: Callable[[str], Any],
    max_age: float = CACHE_SECONDS,
    prepare: Callable[[Any], Awaitable[None]] | None = None,
    warnings: list[str] | None = None,
) -> Any:
    """The result kept under ``key`` unless older than ``max_age`` seconds or ``refresh``; else the pages of
    ``query`` made into a result by ``build(pages, now)`` and kept, or ``failed(error)`` (not kept)."""
    token, error = _token(hass)
    if error:
        return failed(error)
    cache = hass.data.setdefault(DOMAIN, {})
    cached = cache.get(key)
    now = time.time()
    if not refresh and cached and cached.fetched_at and now - cached.fetched_at < max_age:
        return cached
    pages, error = await async_viewer_pages(hass, token, query, warnings)
    if error:
        return failed(error)
    result = build(pages, now)
    if prepare:
        await prepare(result)
        if _token(hass)[0] != token:
            return failed("account_changed")
    cache[key] = result
    return result


async def async_branches(hass: HomeAssistant, refresh: bool = False) -> Branches:
    """The branches of the token user's repositories, from the cache unless stale or ``refresh``."""
    warnings: list[str] = []

    def build(pages: list[dict[str, Any]], now: float) -> Branches:
        repos, login = read(pages)
        return Branches([], login, len(repos), now, raw=repos)

    async def prepare(result: Branches) -> None:
        token = _token(hass)[0]
        complete = await _more_refs(hass, token, result.raw) if token else False
        if warnings:
            _LOGGER.warning("GitHub Card: GitHub read the branches only in part: %s", "; ".join(warnings[:3]))
        result.partial = bool(warnings) or not complete
        result.branches = branches_of(result.raw, result.login)
        result.raw = []

    return await async_cached_viewer(
        hass, CACHE, QUERY, refresh, build, lambda error: Branches(error=error), prepare=prepare, warnings=warnings
    )


async def _delete_one(repo: str, branch: str) -> str | None:
    """Delete one branch with gh: None, or gh's error (a branch already gone counts as deleted)."""
    error = await gh_cli.async_api("--method", "DELETE", f"repos/{repo}/git/refs/heads/{quote(branch, safe='/')}")
    if error and "reference does not exist" in error.lower():
        return None
    return error


async def async_delete(hass: HomeAssistant, targets: list[dict[str, str]]) -> dict[str, Any]:
    """Delete these branches (``{"repo", "branch"}``) with gh; the default branch of a repository is refused."""
    status = await gh_cli.async_status(hass)
    if not status["installed"]:
        return {"ok": False, "error": "gh_missing"}
    if not status["authenticated"]:
        return {"ok": False, "error": "gh_not_authenticated"}
    cached: Branches | None = hass.data.get(DOMAIN, {}).get(CACHE)
    # Only a branch of the last list is deleted: never a default branch, nor one the panel did not show
    listed = {(b["repo"], b["branch"]) for b in (cached.branches if cached else []) if b["branch"] != b["default"]}
    defaults = {b["default"] for b in (cached.branches if cached else []) if b["default"]}
    semaphore = asyncio.Semaphore(DELETE_PARALLEL)

    async def _one(target: dict[str, str]) -> dict[str, Any]:
        repo, branch = target["repo"], target["branch"]
        if not REPO_RE.match(repo) or not BRANCH_RE.match(branch):
            return {"repo": repo, "branch": branch, "ok": False, "error": "invalid"}
        if (repo, branch) not in listed:
            error = "default_branch" if branch in defaults or branch in ("main", "master") else "not_listed"
            return {"repo": repo, "branch": branch, "ok": False, "error": error}
        async with semaphore:
            err = await _delete_one(repo, branch)
        if err:
            _LOGGER.warning("Could not delete the branch %s of %s: %s", branch, repo, err)
        return {"repo": repo, "branch": branch, "ok": err is None, **({"error": err} if err else {})}

    results = await asyncio.gather(*(_one(t) for t in targets))
    deleted = {(r["repo"], r["branch"]) for r in results if r["ok"]}
    if cached and deleted:
        cached.branches = [b for b in cached.branches if (b["repo"], b["branch"]) not in deleted]
    return {"ok": True, "results": list(results)}
