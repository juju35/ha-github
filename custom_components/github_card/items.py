"""Open issues and pull requests of the followed repositories, for the panel's Issues and Pull requests tabs.

The GitHub integration only exposes counts and the latest issue / pull request of a repository. The full lists
come from the GitHub GraphQL API, with the access token of the GitHub integration (no token of our own): one
query for 20 repositories at a time, kept for a few minutes. The background fetch first asks how many are open and when
the last one changed (``build_probe``, a hundred repositories at a time), and reads again only the repositories where
that moved, all of them once an hour.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .account import access_token
from .const import (
    DOMAIN,
)
from .repositories import async_account_login, followed, github_entry

_LOGGER = logging.getLogger(__name__)

GRAPHQL_URL = "https://api.github.com/graphql"
CACHE_SECONDS = 300
CHUNK = 20
PROBE_CHUNK = 100
FULL_SECONDS = 3600  # the background fetch reads every repository again after this long
READ_CACHE = "items_read"  # what each repository answered, and what the probe said of it
PER_REPO = 50
_NAME = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")

_FIELDS = (
    "number title url createdAt updatedAt author { __typename login } comments { totalCount } "
    "labels(first: 6) { nodes { name color } }"
)
# The pull requests that close an issue once merged ("Fixes #n", or linked by hand on GitHub), the merged and closed
# ones too
LINKED_FIRST = 5
_ISSUE_FIELDS = (
    f"{_FIELDS} linked: closedByPullRequestsReferences(first: {LINKED_FIRST}, includeClosedPrs: true) "
    "{ nodes { number title url state isDraft repository { nameWithOwner } } }"
)
# The other way round: the issues a pull request closes once merged
_PULL_LINKED = (
    f"linked: closingIssuesReferences(first: {LINKED_FIRST}) "
    "{ nodes { number title url state repository { nameWithOwner } } }"
)
_PULL_FIELDS = f"{_FIELDS} {_PULL_LINKED}"
_LINKED_ORDER = {"open": 0, "draft": 1, "merged": 2, "closed": 3}
_ORDER = f"states: OPEN, first: {PER_REPO}, orderBy: {{field: UPDATED_AT, direction: DESC}}"


# What the Merge button needs (My pull requests and My repositories): may the account write to the repository, how it
# merges, and the state of the pull request's checks and conflicts
CHECKS_FIELDS = "commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }"
MERGE_FIELDS = f"mergeable mergeStateStatus headRefOid baseRefName {CHECKS_FIELDS}"
MERGE_REPO_FIELDS = "isArchived viewerPermission squashMergeAllowed mergeCommitAllowed rebaseMergeAllowed"
_WRITERS = ("ADMIN", "MAINTAIN", "WRITE")


def checks_state(node: dict[str, Any]) -> str | None:
    """The rolled-up state of the checks of a pull request's last commit (None: no check)."""
    commits = (node.get("commits") or {}).get("nodes") or []
    rollup = ((commits[0] if commits else {}).get("commit") or {}).get("statusCheckRollup")
    return (rollup or {}).get("state")


def merge_method(repo: dict[str, Any]) -> str:
    """How a pull request of this repository is merged: squash when allowed, else a merge commit, else a rebase."""
    if repo.get("squashMergeAllowed"):
        return "squash"
    return "rebase" if repo.get("rebaseMergeAllowed") and not repo.get("mergeCommitAllowed") else "merge"


def may_merge(repo: dict[str, Any], viewer: str | None = None) -> bool:
    """Whether the account may merge into this repository: write access (its owner always has it), not archived."""
    owner = (repo.get("nameWithOwner") or "").split("/")[0]
    own = bool(viewer) and owner.casefold() == (viewer or "").casefold()
    return not repo.get("isArchived") and (own or repo.get("viewerPermission") in _WRITERS)


def pull_state(node: dict[str, Any], repo: dict[str, Any]) -> dict[str, Any]:
    """What can change on an open pull request while it is listed, as GitHub just gave it."""
    return {
        "draft": bool(node.get("isDraft")),
        "review": node.get("reviewDecision"),
        "checks": checks_state(node),
        "mergeable": node.get("mergeable"),
        # Its branch lacks commits of the base branch, whose rules want it up to date: updated before it is merged
        "behind": node.get("mergeStateStatus") == "BEHIND",
        "sha": node.get("headRefOid"),
        "base": node.get("baseRefName"),
        "method": merge_method(repo),
    }


def _with_merge(item: dict[str, Any], node: dict[str, Any], repo: dict[str, Any], viewer: str | None) -> dict[str, Any]:
    """The pull request ``item`` with what its Merge button needs."""
    return item | pull_state(node, repo) | {"can_merge": may_merge(repo, viewer)}


def build_query(repos: list[str], merge: bool = False) -> str:
    """One GraphQL query for these repositories (validated owner/name, quoted with JSON). ``merge``: with what the
    Merge button needs (one repository at a time: the checks of many pull requests make a query slow)."""
    repo_fields, pull_fields = (f" {MERGE_REPO_FIELDS}", f" {MERGE_FIELDS}") if merge else ("", "")
    parts = []
    for i, repo in enumerate(repos):
        owner, name = repo.split("/", 1)
        parts.append(
            f"r{i}: repository(owner: {json.dumps(owner)}, name: {json.dumps(name)}) {{ nameWithOwner{repo_fields} "
            f"issues({_ORDER}) {{ totalCount nodes {{ {_ISSUE_FIELDS} }} }} "
            f"pullRequests({_ORDER}) {{ totalCount nodes {{ {_PULL_FIELDS} isDraft reviewDecision{pull_fields} }} }} }}"
        )
    return "query { viewer { login } " + " ".join(parts) + " }"


def build_probe(repos: list[str]) -> str:
    """How many issues and pull requests each repository has open, and when the last one changed."""
    last = "states: OPEN, first: 1, orderBy: {field: UPDATED_AT, direction: DESC}"
    parts = []
    for i, repo in enumerate(repos):
        owner, name = repo.split("/", 1)
        fields = "{ totalCount nodes { number updatedAt } }"
        parts.append(
            f"r{i}: repository(owner: {json.dumps(owner)}, name: {json.dumps(name)}) "
            f"{{ issues({last}) {fields} pullRequests({last}) {fields} }}"
        )
    return "query { " + " ".join(parts) + " }"


def _missing(body: dict[str, Any]) -> set[str]:
    """The aliases of a query GitHub says do not exist (deleted, or no longer readable)."""
    return {str(e["path"][0]) for e in body.get("errors") or [] if e and e.get("type") == "NOT_FOUND" and e.get("path")}


def _signature(node: Any) -> tuple[Any, ...] | None:
    """What tells that nothing changed in a repository, from its probe or from its full answer."""
    if not isinstance(node, dict):
        return None
    out: list[Any] = []
    for key in ("issues", "pullRequests"):
        found = node.get(key) or {}
        first = next(iter(found.get("nodes") or []), None) or {}
        out += [found.get("totalCount"), first.get("number"), first.get("updatedAt")]
    return tuple(out)


def linked_items(node: dict[str, Any]) -> list[dict[str, Any]]:
    """The pull requests linked to an issue, or the issues linked to a pull request: the open ones first, then the
    merged and the closed ones."""
    items = [
        {
            "repo": (n.get("repository") or {}).get("nameWithOwner") or "",
            "number": n["number"],
            "title": n.get("title") or "",
            "url": n.get("url") or "",
            "state": "draft" if n.get("isDraft") and n.get("state") == "OPEN" else str(n.get("state") or "").lower(),
        }
        for n in (node.get("linked") or {}).get("nodes") or []
        if n and n.get("number")
    ]
    return sorted(items, key=lambda p: _LINKED_ORDER.get(p["state"], len(_LINKED_ORDER)))


def _item(repo: str, node: dict[str, Any], pull: bool) -> dict[str, Any]:
    item = {
        "repo": repo,
        "number": node.get("number"),
        "title": node.get("title") or "",
        "url": node.get("url") or "",
        "author": (node.get("author") or {}).get("login") or "",
        "created": node.get("createdAt"),
        "updated": node.get("updatedAt"),
        "comments": (node.get("comments") or {}).get("totalCount") or 0,
        "labels": [
            {"name": lb.get("name", ""), "color": lb.get("color", "")}
            for lb in (node.get("labels") or {}).get("nodes") or []
        ],
        "linked": linked_items(node),
    }
    if pull:
        item["draft"] = bool(node.get("isDraft"))
        item["review"] = node.get("reviewDecision")
        author = node.get("author") or {}
        item["dependabot"] = author.get("__typename") == "Bot" and author.get("login") == "dependabot"
    return item


def _newest(item: dict[str, Any]) -> str:
    return item["updated"] or ""


def parse(
    data: dict[str, Any], seen: set[str] | None = None, viewer: str | None = None
) -> tuple[list[dict], list[dict], dict[str, dict[str, int]]]:
    """Issues and pull requests of a GraphQL answer, and the open totals per repository.

    When ``viewer`` is the token's own login, the pull requests it authored are dropped — from the lists and from
    the open counts — so a followed repository's own pull requests are not shown and counted twice: they already
    have their own "My pull requests" tab.
    """
    seen = set() if seen is None else seen
    issues, pulls, totals = [], [], {}
    viewer_cf = viewer.casefold() if viewer else None
    for alias, repo_data in (data or {}).items():
        if alias == "viewer" or not repo_data:
            continue  # the viewer's login (not a repository), or a repository that no longer exists / is not readable
        repo = repo_data["nameWithOwner"]
        # A repository followed under two names (its former name redirects to the new one) comes back twice:
        # counted once. `seen` carries the repositories already read from the previous queries.
        if repo.casefold() in seen:
            continue
        seen.add(repo.casefold())
        issues += [_item(repo, n, False) for n in repo_data["issues"]["nodes"]]
        repo_pulls = [_item(repo, n, True) for n in repo_data["pullRequests"]["nodes"]]
        pulls_total = repo_data["pullRequests"]["totalCount"]
        if viewer_cf is not None:
            own = sum(1 for p in repo_pulls if (p["author"] or "").casefold() == viewer_cf)
            repo_pulls = [p for p in repo_pulls if (p["author"] or "").casefold() != viewer_cf]
            pulls_total = max(0, pulls_total - own)
        pulls += repo_pulls
        totals[repo] = {"issues": repo_data["issues"]["totalCount"], "pulls": pulls_total}
    return sorted(issues, key=_newest, reverse=True), sorted(pulls, key=_newest, reverse=True), totals


WAIT_SECONDS = 60  # before asking again when GitHub limits the requests without saying for how long
MAX_WAIT_SECONDS = 3600


class Refused(str):
    """``http_401``, ``http_403`` or ``http_429``, with the seconds GitHub asks to wait."""

    wait: float = WAIT_SECONDS


def _refused(resp: aiohttp.ClientResponse) -> Refused:
    why = Refused(f"http_{resp.status}")
    try:
        if after := resp.headers.get("Retry-After"):
            why.wait = float(after)
        elif resp.headers.get("X-RateLimit-Remaining") == "0":
            why.wait = float(resp.headers["X-RateLimit-Reset"]) - time.time()
    except (KeyError, ValueError):
        pass
    why.wait = min(MAX_WAIT_SECONDS, max(1, why.wait))
    return why


async def _graphql(session: aiohttp.ClientSession, token: str, query: str) -> dict[str, Any] | str:
    """One GraphQL query with the GitHub integration's token: its answer, or ``http_401``, ``_403`` or ``_429``."""
    async with session.post(
        GRAPHQL_URL,
        json={"query": query},
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
        timeout=aiohttp.ClientTimeout(total=30),
    ) as resp:
        if resp.status in (401, 403, 429):
            return _refused(resp)
        resp.raise_for_status()
        return await resp.json()


@dataclass
class Items:
    issues: list[dict] = field(default_factory=list)
    pulls: list[dict] = field(default_factory=list)
    totals: dict[str, dict[str, int]] = field(default_factory=dict)
    fetched_at: float | None = None
    error: str | None = None
    closed: list[dict] = field(default_factory=list)  # closed issues commented after closing (To handle only)
    # To handle only: the searches GitHub did not answer (issues, pulls, closed) and why, their former list kept;
    # those never read; until when GitHub is not asked again; when it was last asked
    failed: dict[str, str] = field(default_factory=dict)
    unread: list[str] = field(default_factory=list)
    retry_at: float | None = None
    tried_at: float | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "issues": self.issues,
            "pulls": self.pulls,
            "totals": self.totals,
            "closed": self.closed,
            "failed": self.failed,
            "unread": self.unread,
            "retry_at": self.retry_at,
            "fetched_at": self.fetched_at,
            "error": self.error,
            # Never fetched yet (the first background poll has not landed): the panel keeps showing "loading"
            "pending": self.fetched_at is None and self.error is None,
        }


@dataclass
class Read:
    """The followed repositories' answers, to ask again only for those that changed."""

    viewer: str | None
    at: float  # when all of them were read
    nodes: dict[str, dict[str, Any] | None] = field(default_factory=dict)  # by the name asked


async def _changed(
    session: aiohttp.ClientSession, token: str, repos: list[str], read: Read | None, now: float
) -> list[str]:
    """The repositories to read: all of them the first time, after an hour or when the probe fails, else those the
    probe says changed and the new ones."""
    if not read or not read.nodes or now - read.at >= FULL_SECONDS:
        return repos
    changed = [r for r in repos if r not in read.nodes]
    known = [r for r in repos if r in read.nodes]
    chunks = [known[s : s + PROBE_CHUNK] for s in range(0, len(known), PROBE_CHUNK)]
    bodies = await asyncio.gather(*(_graphql(session, token, build_probe(chunk)) for chunk in chunks))
    for chunk, body in zip(chunks, bodies, strict=True):
        data = body.get("data") if isinstance(body, dict) else None
        if not data:
            return repos
        changed += [r for i, r in enumerate(chunk) if _signature(data.get(f"r{i}")) != _signature(read.nodes[r])]
    return changed


async def async_items(hass: HomeAssistant, refresh: bool = False, probe: bool = False) -> Items:
    """Open issues and pull requests of the followed repositories, from the cache unless stale or `refresh`; with
    ``probe``, only the repositories that changed are read again."""
    entry = github_entry(hass)
    if entry is None:
        return Items(error="github_not_configured")
    # The token first: a cache of another account is forgotten before being read
    token = access_token(hass, entry)
    repos = sorted((r for r in followed(entry) if _NAME.match(r)), key=str.casefold)
    if not repos:
        return Items()
    cache = hass.data.setdefault(DOMAIN, {})
    cached = cache.get("items")
    now = time.time()
    if not refresh and cached and cached[0] == repos and now - cached[1].fetched_at < CACHE_SECONDS:
        return cached[1]
    if not token:
        return Items(error="no_token")
    session = async_get_clientsession(hass)
    former: Read | None = cache.get(READ_CACHE)

    async def _query(names: list[str]) -> dict[str, Any] | str:
        return await _graphql(session, token, build_query(names))

    # The queries of 20 repositories each run side by side (they waited for one another), parsed in order
    try:
        asked = await _changed(session, token, repos, former, now) if probe else repos
        chunks = [asked[s : s + CHUNK] for s in range(0, len(asked), CHUNK)]
        whole = asked is repos or not former
        read = Read(None, now) if whole else Read(former.viewer, former.at, dict(former.nodes))
        bodies = await asyncio.gather(*(_query(chunk) for chunk in chunks))
        for chunk, body in zip(chunks, bodies, strict=True):
            if isinstance(body, str):
                return Items(error=body)
            data = body.get("data") or {}
            # Refused by GitHub (HTTP 200, with errors): said, rather than taken for repositories with nothing open
            if not data:
                return Items(error=_graphql_error(body))
            read.viewer = (data.get("viewer") or {}).get("login") or read.viewer
            for i, name in enumerate(chunk):
                node = data.get(f"r{i}")
                if node is None and f"r{i}" not in _missing(body) and former:
                    node = former.nodes.get(name)  # not read this time: its former items stay
                read.nodes[name] = node
        read.nodes = {name: read.nodes.get(name) for name in repos}
        issues, pulls, totals = parse(read.nodes, None, read.viewer)
    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError) as err:
        return Items(error=type(err).__name__)
    cache[READ_CACHE] = read
    items = Items(issues, pulls, totals, now)
    cache["items"] = (repos, items)
    return items


def _followed_repos(hass: HomeAssistant) -> list[str] | None:
    """The followed repositories (valid names), or None when the GitHub integration is not configured."""
    entry = github_entry(hass)
    if entry is None:
        return None
    return sorted((r for r in followed(entry) if _NAME.match(r)), key=str.casefold)


def current_items(hass: HomeAssistant) -> Items:
    """The last fetched issues and pull requests from the cache, without querying GitHub.

    The panel reads this when a tab opens: the background poller is what queries GitHub, on its interval.
    """
    repos = _followed_repos(hass)
    if repos is None:
        return Items(error="github_not_configured")
    cached = hass.data.get(DOMAIN, {}).get("items")
    if cached and cached[0] == repos:
        return cached[1]
    # Nothing cached for the current repositories yet: pending until the next poll.
    return Items()


# ── My pull requests ──────────────────────────────────────────────────────────────────────────────────────────
# The open pull requests authored by the token's user, in any repository (the followed ones and the many others
# one does not follow): a single GitHub search with the GitHub integration's token, cached like the items above.
# This does not depend on the followed repositories, so it has its own cache entry and its own command.

# The issue search returns only pull requests (is:pr); each node carries its repository and, when available, the
# review decision and the rolled-up state of its checks. `author:@me` is the token's own user.
MINE_SEARCH = "is:pr is:open author:@me archived:false sort:updated-desc"
MINE_PAGES = 10  # of PER_REPO: 500 pull requests
# The checks, the conflicts and the linked issues of 50 pull requests at once are more than GitHub accepts to compute
# ("Resource limits for this query exceeded", with empty pull requests): the search only lists them, and these are read
# next, a few at a time, then fewer for those GitHub did not give.
MINE_DETAILS = (10, 2)
MINE_PARTIAL_SECONDS = 60  # a part of the list is asked again sooner than a whole one, yet not at each poll
GONE_CACHE = "gone_pulls"  # when the pull requests merged or closed from the panel left the lists
MINE_PARALLEL = 4  # queries of these details at a time


def _cursor(after: str | None) -> str:
    return f", after: {json.dumps(after)}" if after else ""


def build_mine_query(after: str | None = None) -> str:
    """A page of my open pull requests (the next one with ``after``, the cursor of the previous page)."""
    return (
        "query { viewer { login } "
        f"search(query: {json.dumps(MINE_SEARCH)}, type: ISSUE, first: {PER_REPO}{_cursor(after)}) {{ "
        f"pageInfo {{ hasNextPage endCursor }} nodes {{ "
        f"... on PullRequest {{ id {_FIELDS} isDraft reviewDecision "
        f"repository {{ nameWithOwner {MERGE_REPO_FIELDS} }} }} }} }} }}"
    )


def build_details_query(ids: list[str]) -> str:
    """The linked issues, the checks and the conflicts of these pull requests (GitHub's node ids)."""
    return f"query {{ nodes(ids: {json.dumps(ids)}) {{ ... on PullRequest {{ id {_PULL_LINKED} {MERGE_FIELDS} }} }} }}"


def _whole_details(body: dict[str, Any]) -> list[dict[str, Any]]:
    """The pull requests of a details answer whose checks and conflicts were read: one GitHub reports an error on may
    lack its checks, which is not a pull request without any. Its linked issues alone may be missing."""
    paths = [e.get("path") or [] for e in body.get("errors") or [] if e]
    failed = {path[1] for path in paths if path[:1] == ["nodes"] and len(path) > 1 and path[2:3] != ["linked"]}
    nodes = (body.get("data") or {}).get("nodes") or []
    return [n for i, n in enumerate(nodes) if n and i not in failed and n.get("commits") and n.get("headRefOid")]


async def _add_details(hass: HomeAssistant, token: str, nodes: list[dict[str, Any]]) -> None:
    """Complete the pull requests of my search with their details; one GitHub did not give stays listed without them
    (and without its Merge button, which needs its last commit)."""
    by_id = {n["id"]: n for n in nodes if n.get("id")}
    unread, why, refused = list(by_id), "", False
    gate = asyncio.Semaphore(MINE_PARALLEL)

    async def read(ids: list[str]) -> None:
        nonlocal why, refused
        async with gate:
            if refused:
                return
            body = await _answer(hass, token, build_details_query(ids))
        if isinstance(body, Items):
            why = body.error or why
            # The token or the rate limit, not the cost of the query: asking for less would not help
            refused = refused or why.startswith("http_")
            return
        if errors := body.get("errors"):
            why = _graphql_error(body)
            refused = refused or any((e or {}).get("type") == "RATE_LIMITED" for e in errors)
        for node in _whole_details(body):
            if node.get("id") in by_id:
                by_id[node["id"]].update(node)

    for size in MINE_DETAILS:
        await asyncio.gather(*(read(unread[s : s + size]) for s in range(0, len(unread), size)))
        unread = [i for i in unread if not by_id[i].get("headRefOid")]
        if refused or not unread:
            break
    if unread:
        _LOGGER.warning("GitHub did not give the checks of %d of my %d pull requests: %s", len(unread), len(by_id), why)


def _pull_item(node: dict[str, Any], viewer: str | None) -> dict[str, Any]:
    """A pull request node of a search, with its repository, review decision, checks and what merging it needs."""
    repo = node.get("repository") or {}
    return _with_merge(_item(repo.get("nameWithOwner") or "", node, True), node, repo, viewer)


@dataclass
class Mine:
    pulls: list[dict] = field(default_factory=list)
    viewer: str | None = None
    fetched_at: float | None = None
    error: str | None = None
    partial: bool = False  # GitHub gave only a part of them: kept for a shorter time

    def as_dict(self) -> dict[str, Any]:
        return {
            "pulls": self.pulls,
            "viewer": self.viewer,
            "fetched_at": self.fetched_at,
            "error": self.error,
            "partial": self.partial,
            # Never fetched yet (the tab has not been opened): the panel keeps showing "loading"
            "pending": self.fetched_at is None and self.error is None,
        }


async def async_mine(hass: HomeAssistant, refresh: bool = False) -> Mine:
    """The open pull requests of the token's user, across every repository, from the cache unless stale or `refresh`."""
    entry = github_entry(hass)
    if entry is None:
        return Mine(error="github_not_configured")
    token = access_token(hass, entry)
    if not token:
        return Mine(error="no_token")
    cache = hass.data.setdefault(DOMAIN, {})
    cached = cache.get("mine")
    now = time.time()
    kept = MINE_PARTIAL_SECONDS if cached and cached.partial else CACHE_SECONDS
    if not refresh and cached and now - cached.fetched_at < kept:
        return cached
    try:
        body = await _graphql(async_get_clientsession(hass), token, build_mine_query())
    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError) as err:
        return Mine(error=type(err).__name__)
    if isinstance(body, str):
        return Mine(error=body)
    data = body.get("data") or {}
    # A query GitHub refuses (invalid, or a field the token may not read) comes back as HTTP 200 with `errors` and
    # no search: reported as an error rather than shown as "no pull requests", and not cached.
    errors = body.get("errors") or []
    if errors and not data.get("search"):
        return Mine(error=f"graphql: {(errors[0] or {}).get('message') or 'error'}")
    search = data.get("search") or {}
    # Given with errors and without telling whether more follow: taken for cut short
    cut = _graphql_error(body) if errors and not search.get("pageInfo") else None
    cut = await _more_nodes(hass, token, data, "search", build_mine_query, MINE_PAGES) or cut
    found = search.get("nodes") or []
    # GitHub also answers with empty pull requests when it gives up on some of them
    given = [n for n in found if n]
    # One updated between two pages moves in the search, and may come twice
    nodes = list({(n.get("id") or n.get("url")): n for n in given}.values())
    viewer = (data.get("viewer") or {}).get("login")
    if found and not nodes:
        return Mine(error=_graphql_error(body, "incomplete"))
    await _add_details(hass, token, nodes)
    # One merged or closed from the panel since the search was asked is still in its answer
    gone = {key for key, at in cache.get(GONE_CACHE, {}).items() if at >= now}
    items = (_pull_item(n, viewer) for n in nodes)
    pulls = [p for p in items if (p["repo"].casefold(), p["number"]) not in gone]
    pulls.sort(key=_newest, reverse=True)
    if len(given) < len(found):
        cut = cut or _graphql_error(body, "incomplete")
    # More than MINE_PAGES of them is a part too, without an error
    partial = bool(cut or (search.get("pageInfo") or {}).get("hasNextPage"))
    mine = Mine(pulls, viewer, now, cut, partial)
    cache["mine"] = mine
    return mine


# ── To handle in My repositories ─────────────────────────────────────────────────────────────────────────────
# The open issues and the latest open pull requests of all the token user's own repositories, followed or not: two
# GitHub searches, most recently updated first — every open issue (`user:<login> is:open is:issue`, page after page
# of 100, up to the 1,000 results a GitHub search returns) and the latest open pull requests the user did not author
# (`is:pr -author:<login>`; their own are in My pull requests). Two searches, not one filtered afterwards: many open
# pull requests of the user's own would fill the page and hide the issues. Kept a few minutes; the My repositories
# background fetch refreshes it too.
# Asked one after the other, each in smaller pages when GitHub finds it too costly ("Resource limits for this query
# exceeded"): one GitHub does not answer keeps its former list, without holding back the others.
TODO_CACHE = "owned_todo"
TODO_WAIT = "owned_todo_wait"  # until when GitHub is not asked again, and why
TODO_PARTIAL_SECONDS = 60  # with a search missing, asked again sooner
TODO_SIZES = {"issues": (100, 40, 10), "pulls": (30, 10, 3), "closed": (50, 20, 5)}
TODO_MOST = {"issues": 1000, "pulls": 300, "closed": 50}  # a GitHub search returns at most 1,000 results
_LOGIN = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")


def _todo_issues_search(login: str, size: int, after: str | None = None) -> str:
    query = f"user:{login} is:open archived:false is:issue sort:updated-desc"
    return (
        f"issues: search(query: {json.dumps(query)}, type: ISSUE, first: {size}{_cursor(after)}) {{ "
        f"issueCount pageInfo {{ hasNextPage endCursor }} "
        f"nodes {{ ... on Issue {{ {_ISSUE_FIELDS} repository {{ nameWithOwner }} }} }} }}"
    )


# Closed issues commented after their closing (My issues tab): the most recently updated closed issues of the user's
# repositories — a new comment updates an issue, so the commented ones come first — with their latest comments.
CLOSED_COMMENTS = 10


def _closed_search(login: str, size: int, after: str | None = None) -> str:
    query = f"user:{login} is:closed archived:false is:issue sort:updated-desc"
    return (
        f"closed: search(query: {json.dumps(query)}, type: ISSUE, first: {size}{_cursor(after)}) {{ "
        f"pageInfo {{ hasNextPage endCursor }} nodes {{ ... on Issue {{ "
        f"id {_ISSUE_FIELDS} closedAt repository {{ nameWithOwner }} "
        f"recent: comments(last: {CLOSED_COMMENTS}) {{ nodes {{ createdAt url author {{ __typename login }} }} }} "
        "} } }"
    )


def _todo_pulls_search(login: str, size: int, after: str | None = None) -> str:
    query = f"user:{login} is:open archived:false is:pr -author:{login} sort:updated-desc"
    return (
        f"pulls: search(query: {json.dumps(query)}, type: ISSUE, first: {size}{_cursor(after)}) {{ "
        f"issueCount pageInfo {{ hasNextPage endCursor }} nodes {{ "
        f"... on PullRequest {{ {_PULL_FIELDS} isDraft reviewDecision {MERGE_FIELDS} "
        f"repository {{ nameWithOwner {MERGE_REPO_FIELDS} }} }} }} }}"
    )


TODO_SEARCHES = {"issues": _todo_issues_search, "pulls": _todo_pulls_search, "closed": _closed_search}


def build_todo_query(login: str, kind: str, size: int | None = None, after: str | None = None) -> str:
    """One page of a search in ``login``'s repositories (a validated login): the open ``issues``, the open ``pulls``
    not authored by ``login`` — each with the count of all of them (the tab's and the sidebar's badges) — or the latest
    ``closed`` issues with their latest comments. ``after``: the cursor of the previous page."""
    return f"query {{ viewer {{ login }} {TODO_SEARCHES[kind](login, size or TODO_SIZES[kind][0], after)} }}"


def parse_closed(data: dict[str, Any]) -> list[dict]:
    """The closed issues whose latest comment came after their closing from someone else than the viewer (a reply
    of the viewer's own answers it), latest comment first. Comments of bots (release notes, stale or dependency
    bots) are left out. Each has ``closed`` and its ``comment`` (at, author,
    url) and GitHub's ``id``."""
    viewer = ((data.get("viewer") or {}).get("login") or "").casefold()
    closed = []
    for node in _nodes(data, "closed"):
        closed_at = node.get("closedAt") or ""
        comments = [
            c
            for c in (node.get("recent") or {}).get("nodes") or []
            if c and c.get("createdAt") and (c.get("author") or {}).get("__typename") != "Bot"
        ]
        if not closed_at or not comments:
            continue
        last = max(comments, key=lambda c: c["createdAt"])
        author = (last.get("author") or {}).get("login") or ""
        if last["createdAt"] <= closed_at or (viewer and author.casefold() == viewer):
            continue
        if not node.get("id"):
            continue
        item = _item((node.get("repository") or {}).get("nameWithOwner") or "", node, False)
        item["id"] = node["id"]  # GitHub's id of the issue: kept when its repository is renamed or transferred
        item["closed"] = closed_at
        item["comment"] = {"at": last["createdAt"], "author": author, "url": last.get("url") or ""}
        closed.append(item)
    return sorted(closed, key=lambda i: i["comment"]["at"], reverse=True)


def _nodes(data: dict[str, Any], key: str) -> list[dict[str, Any]]:
    return [n for n in (data.get(key) or {}).get("nodes") or [] if n and n.get("number")]


def parse_todo(data: dict[str, Any]) -> tuple[list[dict], list[dict]]:
    """Issues and pull requests of the searches, the viewer's own pull requests left out, most recently updated
    first."""
    login = (data.get("viewer") or {}).get("login") or ""
    viewer = login.casefold()

    def repo(node: dict[str, Any]) -> str:
        return (node.get("repository") or {}).get("nameWithOwner") or ""

    issues = [_item(repo(n), n, False) for n in _nodes(data, "issues")]
    pulls = [
        item
        for item in (_pull_item(n, login) for n in _nodes(data, "pulls"))
        if not viewer or (item["author"] or "").casefold() != viewer
    ]
    return sorted(issues, key=_newest, reverse=True), sorted(pulls, key=_newest, reverse=True)


def _token(hass: HomeAssistant) -> tuple[str | None, Items | None]:
    """The GitHub integration's token, or the Items error saying why there is none."""
    entry = github_entry(hass)
    if entry is None:
        return None, Items(error="github_not_configured")
    token = access_token(hass, entry)
    return (token, None) if token else (None, Items(error="no_token"))


def _fresh(cached: Items | None, refresh: bool) -> bool:
    return bool(not refresh and cached and cached.fetched_at and time.time() - cached.fetched_at < CACHE_SECONDS)


async def _answer(hass: HomeAssistant, token: str, query: str) -> dict[str, Any] | Items:
    """The ``data`` and ``errors`` of one GraphQL query, or the Items error of a failed one."""
    try:
        body = await _graphql(async_get_clientsession(hass), token, query)
    except (aiohttp.ClientError, TimeoutError, ValueError, KeyError) as err:
        return Items(error=type(err).__name__)
    if isinstance(body, str):
        limited = body in ("http_403", "http_429")
        return Items(error=str(body), retry_at=time.time() + getattr(body, "wait", WAIT_SECONDS) if limited else None)
    return body


def _graphql_error(body: dict[str, Any], default: str = "error") -> str:
    errors = body.get("errors") or []
    return f"graphql: {(errors[0] or {}).get('message') or 'error'}" if errors else default


async def async_owned_todo(hass: HomeAssistant, refresh: bool = False, max_age: float = 0) -> Items:
    """To handle in My repositories, from the cache unless stale or `refresh` — one read less than ``max_age`` seconds
    ago is kept even so: both background fetches ask for it, one after the other."""
    async with hass.data.setdefault(DOMAIN, {}).setdefault("owned_todo_lock", asyncio.Lock()):
        cached = current_todo(hass)
        if cached and time.time() - _tried(cached) < max_age and _token(hass)[0]:
            refresh = False
        return await _owned_todo(hass, refresh)


def _tried(items: Items) -> float:
    return items.tried_at or items.fetched_at or 0


async def _owned_todo(hass: HomeAssistant, refresh: bool) -> Items:
    token, failed = _token(hass)
    if failed:
        return failed
    cache = hass.data.setdefault(DOMAIN, {})
    former: Items | None = cache.get(TODO_CACHE)
    kept = TODO_PARTIAL_SECONDS if former and former.failed else CACHE_SECONDS
    if not refresh and former and time.time() - _tried(former) < kept:
        return former
    # GitHub limits the requests: asking on would only make it last
    until, why = cache.get(TODO_WAIT, (0, None))
    if time.time() < until:
        return replace(former or Items(), error=why, retry_at=until)
    owner = await async_account_login(hass, github_entry(hass))
    if not owner or not _LOGIN.match(owner):
        return Items(error="no_login")
    data: dict[str, Any] = {"viewer": {"login": owner}}
    errors: dict[str, str] = {}
    retry_at = None
    for kind in TODO_SIZES:
        if retry_at is None:
            search, error, retry_at = await _read_search(hass, token, owner, kind)
            if search is not None:
                data[kind] = search
        if error:  # once GitHub limits the requests, the next searches are not asked, for the same reason
            errors[kind] = error
            _LOGGER.warning(
                "GitHub did not give all the results of the search %s of my repositories (%d read): %s",
                kind,
                len((data.get(kind) or {}).get("nodes") or []),
                error,
            )
    if _token(hass)[0] != token:
        return Items(error="no_token")
    if retry_at:
        cache[TODO_WAIT] = (retry_at, next(iter(errors.values())))
    if "issues" not in data and "pulls" not in data:
        return Items(error=errors["issues"], retry_at=retry_at)
    items = cache[TODO_CACHE] = _merge_todo(data, errors, former, owner)
    items.retry_at = retry_at
    return items


def _merge_todo(data: dict[str, Any], errors: dict[str, str], former: Items | None, owner: str) -> Items:
    """The searches just read, and the former list of those GitHub did not answer."""
    now = time.time()
    issues, pulls = parse_todo(data)
    lists = {"issues": issues, "pulls": pulls, "closed": parse_closed(data)}
    # The counts of all of them, under the account's login (the lists stop at TODO_MOST)
    counts = {kind: int((data.get(kind) or {}).get("issueCount") or len(lists[kind])) for kind in ("issues", "pulls")}
    fetched_at, unread = now, []
    for kind in lists:
        if kind in data:
            continue
        if former is None or kind in former.unread:
            unread.append(kind)
            continue
        lists[kind] = getattr(former, kind)
        if kind in counts:
            counts[kind] = next(iter(former.totals.values()), {}).get(kind, len(lists[kind]))
        if kind == "issues":  # the age shown is the one of the issues
            fetched_at = former.fetched_at
    return Items(
        lists["issues"],
        lists["pulls"],
        {owner: counts},
        fetched_at,
        closed=lists["closed"],
        failed=errors,
        unread=unread,
        tried_at=now,
    )


async def _read_search(
    hass: HomeAssistant, token: str, login: str, kind: str
) -> tuple[dict[str, Any] | None, str | None, float | None]:
    """Every page of one of the searches of To handle (None: not even one), why some are missing, and until when GitHub
    is not to be asked again. A page too costly for GitHub is asked again in smaller ones."""
    sizes = list(TODO_SIZES[kind])
    search: dict[str, Any] | None = None
    after = None
    while True:
        body = await _answer(hass, token, build_todo_query(login, kind, sizes[0], after))
        found: dict[str, Any] = {}
        types: set[Any] = set()
        if isinstance(body, Items):
            why = body.error
            # The token or the rate limit, not the cost of the query: asking for less would not help
            if body.retry_at or (why or "").startswith("http_"):
                return search, why, body.retry_at
        else:
            why = _graphql_error(body, "incomplete")
            types = {(e or {}).get("type") for e in body.get("errors") or []}
            if "RATE_LIMITED" in types:
                return search, why, time.time() + WAIT_SECONDS
            found = (body.get("data") or {}).get(kind) or {}
        nodes = found.get("nodes") or []
        # GitHub also answers with empty results when it gives up on some of them
        whole = bool(found) and all(nodes) and "RESOURCE_LIMITS_EXCEEDED" not in types
        if not whole and len(sizes) > 1:
            sizes.pop(0)
            continue
        if not found or (nodes and not any(nodes)):
            return search, why, None
        if search is None:
            search = {"issueCount": found.get("issueCount"), "nodes": []}
        search["nodes"] += nodes
        page = found.get("pageInfo") or {}
        if not whole:
            return search, why, None
        if not page.get("hasNextPage") or not page.get("endCursor") or len(search["nodes"]) >= TODO_MOST[kind]:
            return search, None, None
        after = page["endCursor"]


async def _more_nodes(
    hass: HomeAssistant, token: str, data: dict[str, Any], key: str, query: Callable[[str], str], pages: int
) -> str | None:
    """Add the next pages of the search ``key`` to ``data``, up to ``pages`` in all (a failed page keeps what was read
    so far, and why it failed is returned); ``query(cursor)`` asks for the page after a cursor."""
    why = None
    search = data.get(key) or {}
    nodes = list(search.get("nodes") or [])
    page = search.get("pageInfo") or {}
    for _ in range(pages - 1):
        if not page.get("hasNextPage") or not page.get("endCursor"):
            break
        body = await _answer(hass, token, query(page["endCursor"]))
        more = None if isinstance(body, Items) else (body.get("data") or {}).get(key)
        if not more:
            why = body.error if isinstance(body, Items) else _graphql_error(body)
            _LOGGER.warning("GitHub gave only the first %d results of the search %s: %s", len(nodes), key, why)
            break
        nodes += more.get("nodes") or []
        page = more.get("pageInfo") or {}
        if body.get("errors") and not page:
            why = _graphql_error(body)
            _LOGGER.warning("GitHub may have more than the %d results of the search %s: %s", len(nodes), key, why)
    if search:
        search["nodes"], search["pageInfo"] = nodes, page
    return why


def current_todo(hass: HomeAssistant) -> Items | None:
    """To handle in My repositories as last fetched, without querying GitHub (None before the first fetch)."""
    return hass.data.get(DOMAIN, {}).get(TODO_CACHE)


# ── The open items of one repository (My repositories tab) ────────────────────────────────────────────────────
# A repository unfolded in My repositories shows its open issues and pull requests, followed or not: one query
# for that repository (at most 50 of each, most recently updated first), kept a few minutes per repository. Its own
# pull requests are kept: this is the repository's full list, not the Pull requests tab.
REPO_CACHE = "repo_items"


async def async_repo_items(hass: HomeAssistant, repo: str, refresh: bool = False) -> Items:
    """The open issues and pull requests of one repository, from the cache unless stale or `refresh`."""
    if not _NAME.match(repo):
        return Items(error="invalid")
    token, failed = _token(hass)
    if failed:
        return failed
    cache = hass.data.setdefault(DOMAIN, {}).setdefault(REPO_CACHE, {})
    key = repo.casefold()
    if _fresh(cached := cache.get(key), refresh):
        return cached
    body = await _answer(hass, token, build_query([repo], merge=True))
    if isinstance(body, Items):
        return body
    data = body.get("data") or {}
    if not data.get("r0"):
        return Items(error=_graphql_error(body, "not_found"))
    issues, pulls, totals = parse(data)
    viewer = (data.get("viewer") or {}).get("login")
    nodes = {n["number"]: n for n in data["r0"]["pullRequests"]["nodes"]}
    pulls = [_with_merge(p, nodes[p["number"]], data["r0"], viewer) for p in pulls]
    items = cache[key] = Items(issues, pulls, totals, time.time())
    return items


# ── A pull request merged, or read again ──────────────────────────────────────────────────────────────────────


def update_pull(hass: HomeAssistant, repo: str, number: int, changes: dict[str, Any] | None) -> None:
    """Apply ``changes`` to this pull request in every cached list; None: merged, it leaves the lists and the counts."""
    data = hass.data.get(DOMAIN, {})
    name = repo.casefold()
    if changes is None:
        now = time.time()
        gone = {key: at for key, at in data.get(GONE_CACHE, {}).items() if now - at < CACHE_SECONDS}
        hass.data.setdefault(DOMAIN, {})[GONE_CACHE] = gone | {(name, number): now}
    followed_items = data.get("items")
    lists = [data.get("mine"), data.get(TODO_CACHE), data.get(REPO_CACHE, {}).get(name)]
    lists.append(followed_items[1] if followed_items else None)
    for cached in lists:
        if cached is None:
            continue
        found = [p for p in cached.pulls if p["number"] == number and p["repo"].casefold() == name]
        if not found:
            continue
        if changes is not None:
            cached.pulls = [p | changes if p in found else p for p in cached.pulls]
            continue
        cached.pulls = [p for p in cached.pulls if p not in found]
        # The counts are kept per repository, or for the whole account (To handle)
        for key, count in getattr(cached, "totals", {}).items():
            if key.casefold() in (name, name.split("/")[0]):
                count["pulls"] = max(0, count.get("pulls", 0) - 1)


async def async_read_pulls(hass: HomeAssistant, targets: list[tuple[str, int]]) -> dict[tuple[str, int], dict | None]:
    """The state of these pull requests now on GitHub (None: no longer open), one small query for all of them; the ones
    GitHub did not give are left out."""
    token, failed = _token(hass)
    targets = [(repo, number) for repo, number in targets if _NAME.match(repo)]
    if failed or not targets:
        return {}
    parts = []
    for i, (repo, number) in enumerate(targets):
        owner, name = repo.split("/", 1)
        parts.append(
            f"p{i}: repository(owner: {json.dumps(owner)}, name: {json.dumps(name)}) {{ {MERGE_REPO_FIELDS} "
            f"pullRequest(number: {int(number)}) {{ state isDraft reviewDecision {MERGE_FIELDS} }} }}"
        )
    body = await _answer(hass, token, "query { " + " ".join(parts) + " }")
    data = {} if isinstance(body, Items) else body.get("data") or {}
    states: dict[tuple[str, int], dict | None] = {}
    for i, target in enumerate(targets):
        repo = data.get(f"p{i}") or {}
        if pull := repo.get("pullRequest"):
            states[target] = pull_state(pull, repo) if pull.get("state") == "OPEN" else None
    return states
