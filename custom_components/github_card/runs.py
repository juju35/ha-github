"""The GitHub Actions runs under way or queued of the token user's own repositories, for the panel's Running CI tab.

GitHub has no list of an account's runs. Asking each repository would cost a query per repository; two kinds of GraphQL
queries are enough instead, with the access token of the GitHub integration:

- the search (``DISCOVER``, ``PULLS``): the repositories (50 per page, the last three commits of their default branch)
  and the open pull requests whose checks are not completed, every ``DISCOVER_SECONDS`` while the tab is open;
- the follow-up (``FOLLOW``): the repositories and pull requests found, all of them in one query, in between.

Nothing is asked when no panel is open. The jobs of a run are read when it is unfolded only. A run is cancelled with the
GitHub CLI signed in on the host, like the other writes. A run on a branch without a pull request, or on an older
commit, is not seen.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from . import gh_cli
from .branches import _headers, _post, _token, async_viewer_pages
from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)

CACHE = "runs"
DISCOVER_SECONDS = 115  # the panel asks every 30 s: every fourth time
FOLLOW_SECONDS = 20  # two browsers share an answer
RETRY_SECONDS = 60  # after a search GitHub refused, unless Refresh is pressed
FAILED = "runs_failed"  # when the last search was refused, and why
CANCELLED = "runs_cancelled"  # the runs cancelled here, by id, and when: GitHub still lists them for a moment
CANCELLED_SECONDS = 120
MAX_FOLLOWED = 60  # repositories and pull requests per follow-up query
_VERSION = re.compile(r"\((\d+\.\d+\.\d+[\w.-]*)\)")
_RELEASE = re.compile(r"\brelease\b", re.IGNORECASE)

SUITES = (
    "checkSuites(first: 15) { nodes { status createdAt "
    "workflowRun { databaseId url event createdAt workflow { name } } } }"
)
COMMIT = f"messageHeadline {SUITES}"
REPO = (
    "id nameWithOwner defaultBranchRef { name target { ... on Commit { "
    f"history(first: 3) {{ nodes {{ {COMMIT} }} }} }} }} }}"
)
PULL = (
    "id number title headRefName repository { nameWithOwner } "
    f"commits(last: 1) {{ nodes {{ commit {{ {COMMIT} }} }} }}"
)
DISCOVER = f"""
query($endCursor: String) {{
  viewer {{
    login
    repositories(first: 50, after: $endCursor, ownerAffiliations: OWNER, isArchived: false) {{
      pageInfo {{ hasNextPage endCursor }}
      nodes {{ {REPO} }}
    }}
  }}
}}
"""


def pulls_query(login: str) -> str:
    """The open pull requests of the account's repositories, those updated last."""
    search = json.dumps(f"is:pr is:open archived:false user:{login} sort:updated-desc")
    return (
        f"query {{ search(query: {search}, type: ISSUE, first: 50) {{ nodes {{ ... on PullRequest {{ {PULL} }} }} }} }}"
    )


def follow_query(ids: list[str]) -> str:
    """These repositories and pull requests, by their GitHub ids."""
    kinds = f"... on Repository {{ {REPO} }} ... on PullRequest {{ {PULL} }}"
    return f"query {{ nodes(ids: {json.dumps(ids)}) {{ {kinds} }} }}"


@dataclass
class Runs:
    runs: list[dict[str, Any]] = field(default_factory=list)
    fetched_at: float | None = None
    error: str | None = None
    found_at: float = 0  # the last search
    ids: list[str] = field(default_factory=list)  # what has runs under way, followed until the next search

    def as_dict(self) -> dict[str, Any]:
        return {"runs": self.runs, "fetched_at": self.fetched_at, "error": self.error}


def _commit_runs(commit: dict[str, Any], repo: str, branch: str, pull: dict[str, Any] | None) -> list[dict[str, Any]]:
    """The runs of a commit that are not completed. A suite without a run is another application's: some never end."""
    found = []
    for suite in (commit.get("checkSuites") or {}).get("nodes") or []:
        run = (suite or {}).get("workflowRun")
        if not run or not run.get("databaseId") or suite.get("status") == "COMPLETED":
            continue
        workflow = (run.get("workflow") or {}).get("name") or ""
        title = (pull or {}).get("title") or commit.get("messageHeadline") or ""
        version = _VERSION.search(title)
        release = bool(_RELEASE.search(workflow))
        found.append(
            {
                "id": run["databaseId"],
                "repo": repo,
                "workflow": workflow,
                "event": run.get("event") or "",
                "branch": branch,
                "pr": (pull or {}).get("number"),
                "title": title,
                "status": "in_progress" if suite.get("status") == "IN_PROGRESS" else "queued",
                "release": release,
                "version": f"v{version[1]}" if release and version else None,
                "started": run.get("createdAt") or suite.get("createdAt"),
                "url": run.get("url") or f"https://github.com/{repo}/actions",
            }
        )
    return found


def parse(nodes: list[dict[str, Any] | None]) -> tuple[list[dict[str, Any]], list[str]]:
    """The runs of these repositories and pull requests, each once, the oldest first; the nodes that have some."""
    runs: dict[int, dict[str, Any]] = {}
    ids = []
    for node in nodes:
        if not node or not node.get("id"):
            continue
        if "number" in node:
            repo, branch, pull = (node.get("repository") or {}).get("nameWithOwner"), node.get("headRefName"), node
            commits = [(n or {}).get("commit") for n in (node.get("commits") or {}).get("nodes") or []]
        else:
            ref = node.get("defaultBranchRef") or {}
            repo, branch, pull = node.get("nameWithOwner"), ref.get("name"), None
            commits = ((ref.get("target") or {}).get("history") or {}).get("nodes") or []
        found = [r for commit in commits if commit for r in _commit_runs(commit, repo or "", branch or "", pull)]
        if found:
            ids.append(node["id"])
        for run in found:
            runs.setdefault(run["id"], run)
    return sorted(runs.values(), key=lambda r: (r["started"] or "", r["id"])), ids


async def _discover(hass: HomeAssistant, token: str) -> Runs:
    pages, error = await async_viewer_pages(hass, token, DISCOVER)
    if error:
        return Runs(error=error)
    viewers = [page.get("viewer") or {} for page in pages]
    nodes = [n for v in viewers for n in (v.get("repositories") or {}).get("nodes") or []]
    # The pull requests are left out of this round when GitHub does not answer for them
    login = next((v["login"] for v in viewers if v.get("login")), None)
    if login:
        data = await _post(async_get_clientsession(hass), token, pulls_query(login)) or {}
        nodes += (data.get("search") or {}).get("nodes") or []
    runs, ids = parse(nodes)
    now = time.time()
    return Runs(runs, now, None, now, ids)


async def async_runs(hass: HomeAssistant, refresh: bool = False, follow: bool = True) -> Runs:
    """The runs under way: searched again when the last search is old or on ``refresh``; else, with ``follow``, read
    where the last search found some."""
    token, error = _token(hass)
    if error or not token:
        return Runs(error=error or "no_token")
    data = hass.data.setdefault(DOMAIN, {})
    async with data.setdefault("runs_lock", asyncio.Lock()):
        cached: Runs | None = data.get(CACHE)
        now = time.time()
        failed_at, why = data.get(FAILED) or (0, None)
        if not refresh and 0 <= now - failed_at < RETRY_SECONDS:
            return Runs(cached.runs if cached else [], cached.fetched_at if cached else None, why)
        if refresh or not cached or now - cached.found_at >= DISCOVER_SECONDS:
            result = await _discover(hass, token)
            data.pop(FAILED, None)
            if result.error:
                data[FAILED] = (now, result.error)
                # The former ones stay, with why
                return Runs(cached.runs if cached else [], cached.fetched_at if cached else None, result.error)
        elif not follow or not cached.ids or now - (cached.fetched_at or 0) < FOLLOW_SECONDS:
            return cached
        else:
            session = async_get_clientsession(hass)
            chunks = [cached.ids[i : i + MAX_FOLLOWED] for i in range(0, len(cached.ids), MAX_FOLLOWED)]
            answers = await asyncio.gather(*(_post(session, token, follow_query(chunk)) for chunk in chunks))
            if None in answers:
                return cached
            # A run just over leaves; its repository is followed until the next search, for the runs that come after it
            runs, _ids = parse([node for answer in answers for node in answer.get("nodes") or []])
            result = Runs(runs, now, None, cached.found_at, cached.ids)
        if _token(hass)[0] != token:
            return Runs(error="account_changed")
        gone = data.get(CANCELLED, {})
        result.runs = [r for r in result.runs if now - gone.get(r["id"], 0) >= CANCELLED_SECONDS]
        data[CACHE] = result
        return result


def _listed(hass: HomeAssistant, repo: str, run: int) -> bool:
    cached: Runs | None = hass.data.get(DOMAIN, {}).get(CACHE)
    return any(r["id"] == run and r["repo"] == repo for r in (cached.runs if cached else []))


def _seconds(start: str | None, end: str | None) -> int | None:
    try:
        return max(0, round((datetime.fromisoformat(end or "") - datetime.fromisoformat(start or "")).total_seconds()))
    except ValueError:
        return None


async def async_jobs(hass: HomeAssistant, repo: str, run: int) -> dict[str, Any]:
    """The jobs of a listed run: their state, the step under way, how long the completed ones took."""
    token, error = _token(hass)
    if error or not token:
        return {"jobs": [], "error": error or "no_token"}
    if not _listed(hass, repo, run):
        return {"jobs": [], "error": None}
    try:
        async with async_get_clientsession(hass).get(
            f"https://api.github.com/repos/{repo}/actions/runs/{run}/jobs",
            params={"per_page": 100},
            headers=_headers(token),
            timeout=aiohttp.ClientTimeout(total=20),
        ) as resp:
            if resp.status != 200:
                return {"jobs": [], "error": f"http_{resp.status}"}
            jobs = (await resp.json()).get("jobs") or []
    except (aiohttp.ClientError, TimeoutError, ValueError) as err:
        return {"jobs": [], "error": type(err).__name__}
    out = []
    for job in jobs:
        steps = job.get("steps") or []
        now = next((s.get("name") for s in steps if s.get("status") == "in_progress"), None)
        completed = job.get("status") == "completed"
        out.append(
            {
                "name": job.get("name") or "",
                "status": job.get("status") or "queued",
                "conclusion": job.get("conclusion"),
                "step": now or "",
                "done": sum(1 for s in steps if s.get("status") == "completed"),
                "total": len(steps),
                "started": job.get("started_at"),
                "seconds": _seconds(job.get("started_at"), job.get("completed_at")) if completed else None,
            }
        )
    return {"jobs": out, "error": None}


async def async_cancel(hass: HomeAssistant, repo: str, run: int) -> dict[str, Any]:
    """Cancel a listed run with gh: ``{"ok"}``, or why not."""
    status = await gh_cli.async_status(hass)
    if not status["installed"]:
        return {"ok": False, "error": "gh_missing"}
    if not status["authenticated"]:
        return {"ok": False, "error": "gh_not_authenticated"}
    if not _listed(hass, repo, run):
        return {"ok": False, "error": "over"}
    if error := await gh_cli.async_api("--method", "POST", f"repos/{repo}/actions/runs/{run}/cancel"):
        _LOGGER.warning("Could not cancel the run %s of %s: %s", run, repo, error)
        # GitHub answers 409 once the run is completed
        return {"ok": False, "error": "over" if "409" in error else error}
    data, now = hass.data[DOMAIN], time.time()
    data[CANCELLED] = {k: at for k, at in data.get(CANCELLED, {}).items() if now - at < CANCELLED_SECONDS} | {run: now}
    if cached := data.get(CACHE):
        cached.runs = [r for r in cached.runs if r["id"] != run]
    return {"ok": True}
