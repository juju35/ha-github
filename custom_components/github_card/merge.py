"""Merging a pull request from the panel (My pull requests, My repositories), or updating its branch first, with gh.

The lists of the panel are a few minutes old: right before merging, the pull request is read again on GitHub, with the
account of gh that merges it. It is merged only when it is open, not a draft, without conflict, its checks neither
failing nor still running, the rules of its branch met — and its last commit the one the panel showed: GitHub is given
that commit too, and refuses the merge if another one was pushed meanwhile.
"""

from __future__ import annotations

import asyncio
import logging
import re
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.dispatcher import async_dispatcher_send

from . import gh_cli
from .const import DOMAIN, SIGNAL_ITEMS_UPDATED
from .items import (
    MERGE_FIELDS,
    MERGE_REPO_FIELDS,
    async_read_pulls,
    checks_state,
    may_merge,
    merge_method,
    pull_state,
    update_pull,
)

_LOGGER = logging.getLogger(__name__)

QUERY = (
    "query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { "
    f"nameWithOwner {MERGE_REPO_FIELDS} pullRequest(number: $number) {{ "
    f"id state isDraft reviewDecision {MERGE_FIELDS} }} }} }}"
)
# Update branch, by a rebase: a linear history is often required, which a merge of the base branch would break
UPDATE = (
    "mutation($pull: ID!, $sha: GitObjectID!) { updatePullRequestBranch(input: "
    "{pullRequestId: $pull, expectedHeadOid: $sha, updateMethod: REBASE}) { pullRequest { headRefOid } } }"
)
# GitHub works out whether a pull request merges when asked: read again until it has
UNKNOWN_TRIES = 4
UNKNOWN_WAIT = 1.5

# owner/name of a repository that exists already: unlike a new one's, its name may start with a dot (owner/.github)
REPO_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,38}/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}")
FAILING = ("FAILURE", "ERROR")
RUNNING = ("PENDING", "EXPECTED")
# UNSTABLE: a check that is not required failed or runs — refused above by the checks themselves
READY = ("CLEAN", "HAS_HOOKS", "UNSTABLE")
MAX_STATES = 20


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
        # A branch to update first, a required review or check missing: never merged with an administrator's bypass
        (state == "BEHIND", "behind"),
        (state == "BLOCKED", "blocked"),
        # Only what GitHub says can be merged: a state it has not worked out (or a new one) is not taken for a yes
        (pull.get("mergeable") != "MERGEABLE" or state not in READY, "unknown"),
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


async def _open(hass: HomeAssistant, repo: str, number: int) -> tuple[dict[str, Any], dict[str, Any], str | None]:
    """The repository and the pull request read again with gh, or why they were not."""
    if not REPO_RE.fullmatch(repo):
        return {}, {}, "invalid"
    status = await gh_cli.async_status(hass)
    if not status["installed"]:
        return {}, {}, "gh_missing"
    if not status["authenticated"]:
        return {}, {}, "gh_not_authenticated"
    return await _read(repo, number)


def _refused(
    hass: HomeAssistant, repo: str, number: int, found: dict[str, Any], pull: dict[str, Any], reason: str
) -> dict[str, Any]:
    """The answer of a refusal, the lists taking what was just read."""
    if reason == "closed":
        _forget(hass, repo, number)
        return {"ok": False, "error": reason}
    now = pull_state(pull, found)
    update_pull(hass, repo, number, now)
    return {"ok": False, "error": reason, "pull": now}


async def async_merge(hass: HomeAssistant, repo: str, number: int, sha: str) -> dict[str, Any]:
    """Merge a pull request whose last commit is ``sha``: ``{"ok": True}``, or ``{"ok": False, "error"}`` with what
    was just read (``pull``) when its state refuses it."""
    found, pull, error = await _open(hass, repo, number)
    if error:
        return {"ok": False, "error": error}
    if reason := refusal(found, pull, sha):
        return _refused(hass, repo, number, found, pull, reason)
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


async def async_update_branch(hass: HomeAssistant, repo: str, number: int, sha: str) -> dict[str, Any]:
    """Rebase a pull request's branch, whose last commit is ``sha``, on its base branch: ``{"ok": True, "pull"}`` with
    its new state (its checks run again), or ``{"ok": False, "error", "pull"?}``."""
    found, pull, error = await _open(hass, repo, number)
    if error:
        return {"ok": False, "error": error}
    reason = refusal(found, pull, sha)
    if reason in ("closed", "permission", "conflicts", "moved"):
        return _refused(hass, repo, number, found, pull, reason)
    now = pull_state(pull, found)
    if now["behind"]:
        data, error = await gh_cli.async_graphql(UPDATE, pull=pull["id"], sha=sha)
        if error:
            _LOGGER.warning("Could not update the branch of the pull request #%s of %s: %s", number, repo, error)
            return {"ok": False, "error": error}
        updated = (data.get("updatePullRequestBranch") or {}).get("pullRequest") or {}
        # Its checks start in a moment: waited for from now on, rather than taken for a pull request without any
        now |= {"behind": False, "checks": "PENDING", "sha": updated.get("headRefOid") or sha}
    update_pull(hass, repo, number, now)
    return {"ok": True, "pull": now}


def _forget(hass: HomeAssistant, repo: str, number: int) -> None:
    """The pull request is no longer open: out of the cached lists and counts, the badges redrawn."""
    update_pull(hass, repo, number, None)
    owned = hass.data.get(DOMAIN, {}).get("owned")
    for row in owned.repositories if owned else []:
        if row["name"].casefold() == repo.casefold() and (row.get("stats") or {}).get("pulls_count"):
            row["stats"]["pulls_count"] -= 1
    async_dispatcher_send(hass, SIGNAL_ITEMS_UPDATED)


async def async_states(hass: HomeAssistant, pulls: list[dict[str, Any]]) -> dict[str, Any]:
    """The state of these pull requests (``{"repo", "number"}``) now on GitHub, for the Merge buttons waiting for their
    checks: ``{"pulls": [{"repo", "number", "open", "state"?}]}``. The cached lists take it."""
    states = await async_read_pulls(hass, [(p["repo"], p["number"]) for p in pulls[:MAX_STATES]])
    for (repo, number), state in states.items():
        if state is None:
            _forget(hass, repo, number)
        else:
            update_pull(hass, repo, number, state)
    return {
        "pulls": [
            {"repo": repo, "number": number, "open": state is not None, **({"state": state} if state else {})}
            for (repo, number), state in states.items()
        ]
    }
