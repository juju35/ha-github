"""Branches of the token user's own repositories, for the panel's Branches tab: list them, delete the chosen ones.

The list comes from one paginated GitHub GraphQL query with the access token of the GitHub integration (the
token user's own repositories, archived ones left out, 50 per page): every branch but the default one, with the
date of its last commit and its open pull request, if any. A repository with more than 20 branches has the rest
read by follow-up queries, side by side, newest first. In a fork, only the user's own branches are kept: an open pull
request from it, or its last commit theirs and no branch of that name in the upstream project (a branch of the
upstream project it carries is not theirs, even when its last commit is a contribution of theirs). The panel keeps
the ones older than the age set in Settings. Kept a few minutes; ``refresh`` asks GitHub again.

Each branch is then told apart (``state``): ``merged``, its last commit is the one a merged pull request had — also
true of a squash or a rebase, whose commits are other ones on the default branch —, ``contained``, all its commits are
on the default branch, ``since``, commits were added after its pull request was merged, or ``unmerged``; None when
GitHub did not say. Those the GraphQL query left out (GitHub turns down a comparison it finds too costly: "Resource
limits for this query exceeded") are asked of the REST API, whose quota is another one.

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
STATES_CACHE = "branch_states"  # the state of each branch, and the commits it was told from
MAX_PAGES = 40  # 2,000 repositories
SERVER_ERROR_TRIES = 2
MAX_DELETE = 200
REFS_FIRST = 20  # branches read with the list: GitHub counts what is asked for, not what there is
REF_PAGES = 20  # 2,000 branches per repository
REF_BATCH = 10  # repositories per follow-up query
UPSTREAM_BATCH = 50  # branch names looked up in upstream projects per query
REFS_ORDER = "orderBy: {field: TAG_COMMIT_DATE, direction: DESC}"  # newest first: one's own work is read first
DELETE_PARALLEL = 4
STATE_BATCH = 5  # branches compared with their default branch per query: GitHub limits what one may cost
STATE_PARALLEL = 4
STATE_REST_MAX = 100  # branches asked of the REST API per fetch, two requests each; the rest at the next one
REPO_RE = re.compile(r"^[A-Za-z0-9-]+/[A-Za-z0-9_.-]+$")
# A branch name git accepts (no '..', no control characters, spaces, '~^:?*[\', no leading '-' or '/', no '.lock')
BRANCH_RE = re.compile(
    r"^(?!-)(?!/)(?!.*\.\.)(?!.*//)(?!.*@\{)(?!.*\.lock$)(?!.*/$)(?!.*\.$)[^\x00-\x20~^:?*\[\\\x7f]{1,250}$"
)

REF = (
    "name target { ... on Commit { oid committedDate author { user { login } } } } "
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
        parent { nameWithOwner }
        defaultBranchRef { name target { oid } }
        refs(refPrefix: "refs/heads/", first: """
    + str(REFS_FIRST)
    + """, """
    + REFS_ORDER
    + """) {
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
            "error": self.error,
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
                    "head": ((repo.get("defaultBranchRef") or {}).get("target") or {}).get("oid"),
                    "fork": bool(repo.get("isFork")),
                    "parent": (repo.get("parent") or {}).get("nameWithOwner"),
                    "refs": [r for r in refs.get("nodes") or [] if r],
                    "cursor": info.get("endCursor") if info.get("hasNextPage") else None,
                }
            )
    return repos, login


def _with_pr(ref: dict[str, Any]) -> bool:
    return bool((ref.get("associatedPullRequests") or {}).get("nodes"))


def _mine(ref: dict[str, Any], login: str | None) -> bool:
    author = ((((ref.get("target") or {}).get("author") or {}).get("user")) or {}).get("login") or ""
    return bool(login) and author.casefold() == login.casefold()


def _own(repo: dict[str, Any], ref: dict[str, Any], login: str | None) -> bool:
    """A branch of a fork that is the user's: an open pull request from it, or its last commit theirs and no branch
    of that name in the upstream project (``upstream``: the names found there)."""
    if _with_pr(ref):
        return True
    return _mine(ref, login) and ref.get("name") not in repo.get("upstream", set())


def upstream_candidates(repos: list[dict[str, Any]], login: str | None) -> list[tuple[dict[str, Any], str]]:
    """The branches of forks to look up in their upstream project: the user's last commit, no pull request."""
    return [
        (repo, ref["name"])
        for repo in repos
        if repo["fork"] and repo.get("parent")
        for ref in repo["refs"]
        if ref.get("name") != repo["default"] and not _with_pr(ref) and _mine(ref, login)
    ]


def branches_of(repos: list[dict[str, Any]], login: str | None) -> list[dict[str, Any]]:
    """The branches (default ones left out; in a fork, the user's own only), oldest first."""
    branches: list[dict[str, Any]] = []
    for repo in repos:
        for ref in repo["refs"]:
            if ref.get("name") == repo["default"] or (repo["fork"] and not _own(repo, ref, login)):
                continue
            pr = ((ref.get("associatedPullRequests") or {}).get("nodes") or [None])[0]
            branches.append(
                {
                    "repo": repo["name"],
                    "branch": ref["name"],
                    "date": (ref.get("target") or {}).get("committedDate"),
                    "default": repo["default"],
                    "sha": (ref.get("target") or {}).get("oid"),
                    "pr": {"number": pr["number"], "url": pr["url"]} if pr else None,
                    # Where the pull requests of a fork are
                    **({"parent": repo["parent"]} if repo["fork"] and repo.get("parent") else {}),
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
            f'refs(refPrefix: "refs/heads/", first: 100, {REFS_ORDER}, after: {json.dumps(repo["cursor"])}) {{ '
            f"pageInfo {{ hasNextPage endCursor }} nodes {{ {REF} }} }} }}"
        )
    return "query { " + " ".join(parts) + " }"


def build_upstream_query(lookups: list[tuple[str, str]]) -> str:
    """Whether each branch name exists in its upstream project (``(owner/name, branch)``): one alias per lookup."""
    parts = []
    for i, (parent, branch) in enumerate(lookups):
        owner, name = parent.split("/", 1)
        parts.append(
            f"u{i}: repository(owner: {json.dumps(owner)}, name: {json.dumps(name)}) {{ "
            f"ref(qualifiedName: {json.dumps('refs/heads/' + branch)}) {{ name }} }}"
        )
    return "query { " + " ".join(parts) + " }"


def build_state_query(branches: list[dict[str, Any]]) -> str:
    """What tells whether each branch is merged: its last commit, the pull requests merged from it, and how many of its
    commits the default branch lacks. One alias per branch."""
    parts = []
    for i, branch in enumerate(branches):
        owner, name = branch["repo"].split("/", 1)
        parts.append(
            f"b{i}: repository(owner: {json.dumps(owner)}, name: {json.dumps(name)}) {{ "
            f"ref(qualifiedName: {json.dumps('refs/heads/' + branch['branch'])}) {{ target {{ oid }} "
            "associatedPullRequests(states: MERGED, first: 5, orderBy: {field: UPDATED_AT, direction: DESC}) "
            "{ nodes { number url headRefOid baseRefName isCrossRepository } } } "
            f"defaultBranchRef {{ name compare(headRef: {json.dumps(branch['branch'])}) "
            "{ aheadBy headTarget { oid } } } }"
        )
    return "query { " + " ".join(parts) + " }"


def branch_state(node: Any) -> dict[str, Any]:
    """``state``, ``merged_pr`` and ``ahead`` (its commits the default branch lacks) of a branch, from its answer."""
    node = node if isinstance(node, dict) else {}
    ref = node.get("ref") or {}
    base = node.get("defaultBranchRef") or {}
    tip = (ref.get("target") or {}).get("oid")
    unknown = {"state": None, "merged_pr": None, "ahead": None}
    if not tip:
        return unknown
    # Merged into the default branch, or into the upstream project from a fork; into another branch, it is not there yet
    pulls = [
        pr
        for pr in (ref.get("associatedPullRequests") or {}).get("nodes") or []
        if pr and (pr.get("isCrossRepository") or pr.get("baseRefName") == base.get("name"))
    ]
    compared = base.get("compare") or {}
    # Compared by name: only when it is this very commit that was (a tag of the same name, a push meanwhile)
    same = (compared.get("headTarget") or {}).get("oid") == tip
    ahead = compared.get("aheadBy") if same else None
    merged = next((pr for pr in pulls if pr.get("headRefOid") == tip), None)
    pull = merged or (pulls[0] if pulls else None)
    if merged:
        state = "merged"
    elif ahead == 0:
        state, pull = "contained", None
    elif pull:
        state = "since"
    elif ref.get("associatedPullRequests") is None:
        return unknown  # its pull requests were not read: it may be merged
    elif ahead:
        state = "unmerged"
    else:
        return unknown
    return {
        "state": state,
        "merged_pr": {"number": pull["number"], "url": pull["url"]} if pull else None,
        "ahead": ahead,
    }


async def _get(session: aiohttp.ClientSession, token: str, path: str) -> Any:
    """The answer of the REST API, or None when it failed."""
    try:
        async with session.get(
            f"https://api.github.com/repos/{path}", headers=_headers(token), timeout=aiohttp.ClientTimeout(total=30)
        ) as resp:
            resp.raise_for_status()
            return await resp.json()
    except (aiohttp.ClientError, TimeoutError, ValueError) as err:
        _LOGGER.debug("GitHub did not answer %s: %s", path.split("?")[0], type(err).__name__)
        return None


async def _rest_node(session: aiohttp.ClientSession, token: str, branch: dict[str, Any]) -> dict[str, Any]:
    """What ``build_state_query`` asks for one branch, read from the REST API: an answer for ``branch_state``."""
    repo, tip = branch["repo"], branch["sha"]
    head = quote(f"{repo.split('/', 1)[0]}:{branch['branch']}", safe="")
    compared, pulls = await asyncio.gather(
        # The second page: the first one carries the changed files with it
        _get(session, token, f"{repo}/compare/{quote(branch['default'], safe='')}...{tip}?per_page=1&page=2"),
        _get(session, token, f"{branch.get('parent') or repo}/pulls?state=closed&head={head}&per_page=10"),
    )
    merged = [
        {
            "number": pr["number"],
            "url": pr["html_url"],
            "headRefOid": pr["head"]["sha"],
            "baseRefName": pr["base"]["ref"],
            "isCrossRepository": bool(branch.get("parent")),
        }
        for pr in (pulls if isinstance(pulls, list) else [])
        if pr.get("merged_at")
    ]
    ahead = compared.get("ahead_by") if isinstance(compared, dict) else None
    return {
        "ref": {
            "target": {"oid": tip},
            "associatedPullRequests": {"nodes": merged} if isinstance(pulls, list) else None,
        },
        "defaultBranchRef": {
            "name": branch["default"],
            "compare": {"aheadBy": ahead, "headTarget": {"oid": tip}},
        },
    }


async def _states(hass: HomeAssistant, token: str, branches: list[dict[str, Any]]) -> None:
    """Tell apart the merged branches (``branch_state``, into each branch): by GraphQL, then by REST for those it left
    out. One neither told stays unknown."""
    session = async_get_clientsession(hass)
    semaphore = asyncio.Semaphore(STATE_PARALLEL)

    async def _batch(batch: list[dict[str, Any]]) -> None:
        async with semaphore:
            data = await _post(session, token, build_state_query(batch)) or {}
        for i, branch in enumerate(batch):
            branch.update(branch_state(data.get(f"b{i}")))

    async def _rest(branch: dict[str, Any]) -> None:
        async with semaphore:
            branch.update(branch_state(await _rest_node(session, token, branch)))

    await asyncio.gather(*(_batch(branches[i : i + STATE_BATCH]) for i in range(0, len(branches), STATE_BATCH)))
    left = [b for b in branches if not b["state"] and b.get("sha") and b.get("default")]
    await asyncio.gather(*(_rest(b) for b in left[:STATE_REST_MAX]))
    if unknown := sum(not b["state"] for b in branches):
        _LOGGER.warning("GitHub Card: %d of %d branches not compared with their default one", unknown, len(branches))


def _marks(repos: list[dict[str, Any]]) -> dict[tuple[str, str], tuple[str, str]]:
    """What the state of each branch depends on: its last commit and that of the default branch. Not in a fork, whose
    branches are merged in the upstream project."""
    return {
        (repo["name"], ref["name"]): (ref["target"]["oid"], repo["head"])
        for repo in repos
        if repo.get("head") and not repo["fork"]
        for ref in repo["refs"]
        if (ref.get("target") or {}).get("oid")
    }


async def _known_states(
    hass: HomeAssistant,
    token: str,
    branches: list[dict[str, Any]],
    marks: dict[tuple[str, str], tuple[str, str]],
) -> None:
    """The state of each branch, asked again only when the branch or the default one has moved since."""
    known = hass.data.setdefault(DOMAIN, {}).get(STATES_CACHE) or {}
    asked = []
    for branch in branches:
        key = (branch["repo"], branch["branch"])
        mark, state = known.get(key, (None, None))
        if mark and mark == marks.get(key):
            branch.update(state)
        else:
            asked.append(branch)
    await _states(hass, token, asked)
    hass.data[DOMAIN][STATES_CACHE] = {
        key: (marks[key], {k: b.get(k) for k in ("state", "merged_pr", "ahead")})
        for b in branches
        if (key := (b["repo"], b["branch"])) in marks and b.get("state")
    }


async def _post(session: aiohttp.ClientSession, token: str, query: str) -> dict[str, Any] | None:
    """The ``data`` of a follow-up query (asked again once on a 5xx), or None when it failed or came malformed."""
    for attempt in range(SERVER_ERROR_TRIES):
        try:
            async with session.post(
                GRAPHQL_URL, json={"query": query}, headers=_headers(token), timeout=aiohttp.ClientTimeout(total=60)
            ) as resp:
                if resp.status >= 500 and attempt + 1 < SERVER_ERROR_TRIES:
                    continue
                resp.raise_for_status()
                body = await resp.json()
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            _LOGGER.warning("GitHub Card: a follow-up query of the branches failed: %s", type(err).__name__)
            return None
        # Errors beside the data (a repository not readable): its alias comes back empty, the others are kept
        data = body.get("data") if isinstance(body, dict) else None
        if isinstance(body, dict) and body.get("errors"):
            why = {str((e or {}).get("message") or "error") for e in body["errors"]}
            _LOGGER.debug("A follow-up query was answered only in part: %s", "; ".join(sorted(why)[:3]))
        return data if isinstance(data, dict) else None
    return None


def _refs_page(data: dict[str, Any] | None, alias: str) -> dict[str, Any] | None:
    refs = ((data or {}).get(alias) or {}).get("refs") if isinstance((data or {}).get(alias), dict) else None
    return refs if isinstance(refs, dict) and isinstance(refs.get("nodes", []), list) else None


async def _more_refs(hass: HomeAssistant, token: str, repos: list[dict[str, Any]]) -> bool:
    """Read the remaining branches of the repositories with more than 20 (``cursor`` set) into their ``refs``: the
    follow-up queries of a round run side by side. False when some could not be read — a fork beyond the cap aside,
    whose unread branches are the oldest ones, of the upstream project."""
    session = async_get_clientsession(hass)
    complete = True
    for _ in range(REF_PAGES):
        pending = [r for r in repos if r["cursor"]]
        if not pending:
            break
        batches = [pending[i : i + REF_BATCH] for i in range(0, len(pending), REF_BATCH)]
        answers = await asyncio.gather(*(_post(session, token, build_refs_query(b)) for b in batches))
        for batch, data in zip(batches, answers, strict=True):
            for i, repo in enumerate(batch):
                refs = _refs_page(data, f"r{i}")
                if refs is None:
                    repo["cursor"] = None  # not read: given up, the list lacks the rest
                    complete = False
                    continue
                repo["refs"] += [r for r in refs.get("nodes") or [] if isinstance(r, dict)]
                info = refs.get("pageInfo") or {}
                repo["cursor"] = info.get("endCursor") if info.get("hasNextPage") else None
    if any(r["cursor"] and not r["fork"] for r in repos):
        complete = False  # a repository of the user's own beyond REF_PAGES pages
    return complete


async def _upstream_names(hass: HomeAssistant, token: str, repos: list[dict[str, Any]], login: str | None) -> bool:
    """Look up in their upstream project the fork branches that look like the user's (``repo["upstream"]``: the
    names found there). False when some could not be checked (those are kept)."""
    lookups = upstream_candidates(repos, login)
    if not lookups:
        return True
    session = async_get_clientsession(hass)
    batches = [lookups[i : i + UPSTREAM_BATCH] for i in range(0, len(lookups), UPSTREAM_BATCH)]
    answers = await asyncio.gather(
        *(_post(session, token, build_upstream_query([(r["parent"], b) for r, b in batch])) for batch in batches)
    )
    complete = True
    for batch, data in zip(batches, answers, strict=True):
        if data is None:
            complete = False
            continue
        for i, (repo, branch) in enumerate(batch):
            node = data.get(f"u{i}")
            if isinstance(node, dict) and isinstance(node.get("ref"), dict):
                repo.setdefault("upstream", set()).add(branch)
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


async def async_branches(hass: HomeAssistant, refresh: bool = False, max_age: float = CACHE_SECONDS) -> Branches:
    """The branches of the token user's repositories, from the cache unless older than ``max_age`` or ``refresh``."""
    warnings: list[str] = []

    def build(pages: list[dict[str, Any]], now: float) -> Branches:
        repos, login = read(pages)
        return Branches([], login, len(repos), now, raw=repos)

    async def prepare(result: Branches) -> None:
        token = _token(hass)[0]
        complete = await _more_refs(hass, token, result.raw) if token else False
        if token:
            complete = await _upstream_names(hass, token, result.raw, result.login) and complete
        if warnings:
            _LOGGER.warning("GitHub Card: GitHub read the branches only in part: %s", "; ".join(warnings[:3]))
        result.partial = bool(warnings) or not complete
        result.branches = branches_of(result.raw, result.login)
        marks = _marks(result.raw)
        result.raw = []
        if token:
            await _known_states(hass, token, result.branches, marks)

    return await async_cached_viewer(
        hass, CACHE, QUERY, refresh, build, lambda error: Branches(error=error), max_age, prepare, warnings
    )


async def _delete_one(repo: str, branch: str, sha: str | None) -> str | None:
    """Delete one branch with gh: None, or gh's error (a branch already gone counts as deleted). ``moved``: commits were
    pushed since it was listed (at ``sha``), which nobody saw."""
    ref = quote(branch, safe="/")
    if sha:
        tip, error = await gh_cli.async_read(f"repos/{repo}/git/ref/heads/{ref}", "--jq", ".object.sha")
        if error and "HTTP 404" in error:
            return None
        if error:
            return error
        if tip != sha:
            return "moved"
    error = await gh_cli.async_api("--method", "DELETE", f"repos/{repo}/git/refs/heads/{ref}")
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
    listed = {
        (b["repo"], b["branch"]): b.get("sha")
        for b in (cached.branches if cached else [])
        if b["branch"] != b["default"]
    }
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
            err = await _delete_one(repo, branch, target.get("sha") or listed[repo, branch])
        if err:
            _LOGGER.warning("Could not delete the branch %s of %s: %s", branch, repo, err)
        return {"repo": repo, "branch": branch, "ok": err is None, **({"error": err} if err else {})}

    results = await asyncio.gather(*(_one(t) for t in targets))
    deleted = {(r["repo"], r["branch"]) for r in results if r["ok"]}
    if cached and deleted:
        cached.branches = [b for b in cached.branches if (b["repo"], b["branch"]) not in deleted]
    return {"ok": True, "results": list(results)}
