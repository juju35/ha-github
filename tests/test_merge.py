"""Merging a pull request with gh: its state read again on GitHub first."""

import json
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.github_card import merge
from custom_components.github_card.const import DOMAIN
from custom_components.github_card.items import GRAPHQL_URL, Items, Mine, may_merge, merge_method

REPO = "juju35/ha-parcel"
SHA = "a" * 40
SIGNED_IN = {"installed": True, "authenticated": True}


def _live(checks="SUCCESS", permission="ADMIN", **pull):
    rollup = {"state": checks} if checks else None
    return {
        "repository": {
            "nameWithOwner": REPO,
            "isArchived": False,
            "viewerPermission": permission,
            "squashMergeAllowed": True,
            "mergeCommitAllowed": False,
            "rebaseMergeAllowed": False,
            "pullRequest": {
                "id": "PR_1",
                "state": "OPEN",
                "isDraft": False,
                "reviewDecision": None,
                "mergeStateStatus": "CLEAN",
                "mergeable": "MERGEABLE",
                "headRefOid": SHA,
                "baseRefName": "main",
                "commits": {"nodes": [{"commit": {"statusCheckRollup": rollup}}]},
                **pull,
            },
        }
    }


@pytest.fixture
def gh(monkeypatch):
    """gh signed in; its runs are recorded: ``answers`` are the live states read, one per read (the last repeated)."""

    class Gh:
        def __init__(self):
            self.answers = [_live()]
            self.merged = (0, "{}", "")
            self.runs = []

        async def run(self, *args, **_kwargs):
            self.runs.append(args)
            if args[1] == "graphql":
                live = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
                return 0, json.dumps({"data": live}), ""
            return self.merged

        @property
        def puts(self):
            return [r for r in self.runs if "PUT" in r]

    fake = Gh()
    monkeypatch.setattr(merge.gh_cli, "async_status", AsyncMock(return_value=SIGNED_IN))
    monkeypatch.setattr(merge.gh_cli, "_run", fake.run)
    monkeypatch.setattr(merge, "UNKNOWN_WAIT", 0)
    return fake


def _pull(number=7):
    return {"repo": REPO, "number": number, "checks": "SUCCESS", "sha": SHA}


def _fill(hass):
    data = hass.data.setdefault(DOMAIN, {})
    data["mine"] = Mine([_pull()], "juju35", 1.0)
    data["owned_todo"] = Items([], [_pull(), _pull(8)], {"juju35": {"issues": 0, "pulls": 2}}, 1.0)
    data["repo_items"] = {REPO: Items([], [_pull()], {REPO: {"issues": 0, "pulls": 1}}, 1.0)}
    return data


async def test_merges_the_commit_shown_after_reading_it_again(hass, gh):
    data = _fill(hass)
    assert await merge.async_merge(hass, REPO, 7, SHA) == {"ok": True}
    assert [r[1] for r in gh.runs] == ["graphql", "--method"]  # read, then merged
    put = gh.puts[0]
    assert f"repos/{REPO}/pulls/7/merge" in put and f"sha={SHA}" in put and "merge_method=squash" in put
    assert data["mine"].pulls == [] and [p["number"] for p in data["owned_todo"].pulls] == [8]
    assert data["owned_todo"].totals["juju35"]["pulls"] == 1
    assert data["repo_items"][REPO].totals[REPO]["pulls"] == 0


@pytest.mark.parametrize(
    ("live", "error"),
    [
        (_live("PENDING"), "checks_pending"),
        (_live("EXPECTED"), "checks_pending"),
        (_live("FAILURE"), "checks_failing"),
        (_live("ERROR"), "checks_failing"),
        (_live("FAILURE", mergeStateStatus="UNSTABLE"), "checks_failing"),
        (_live(isDraft=True), "draft"),
        (_live(mergeable="CONFLICTING"), "conflicts"),
        (_live(headRefOid="b" * 40), "moved"),
        (_live(mergeStateStatus="BLOCKED"), "blocked"),
        (_live(mergeStateStatus="BEHIND"), "behind"),
        (_live(mergeable="UNKNOWN", mergeStateStatus="UNKNOWN"), "unknown"),
        # GitHub has not worked out the rules of the branch: never taken for a yes
        (_live(mergeStateStatus="UNKNOWN"), "unknown"),
        (_live(mergeStateStatus=None), "unknown"),
        (_live(permission="READ"), "permission"),
    ],
)
async def test_refused_by_the_live_state(hass, gh, live, error):
    data = _fill(hass)
    gh.answers = [live]
    result = await merge.async_merge(hass, REPO, 7, SHA)
    assert result["error"] == error and not result["ok"] and not gh.puts
    # The lists take the state just read
    pull = live["repository"]["pullRequest"]
    assert result["pull"]["sha"] == pull["headRefOid"]
    assert data["mine"].pulls[0]["checks"] == pull["commits"]["nodes"][0]["commit"]["statusCheckRollup"]["state"]


async def test_no_check_at_all_merges(hass, gh):
    gh.answers = [_live(None)]
    assert (await merge.async_merge(hass, REPO, 7, SHA))["ok"]


async def test_waits_for_github_to_compute_the_merge(hass, gh):
    gh.answers = [_live(mergeable="UNKNOWN", mergeStateStatus="UNKNOWN"), _live()]
    assert (await merge.async_merge(hass, REPO, 7, SHA))["ok"]
    assert len(gh.runs) == 3


async def test_closed_meanwhile_leaves_the_lists(hass, gh):
    data = _fill(hass)
    gh.answers = [_live(state="MERGED")]
    assert await merge.async_merge(hass, REPO, 7, SHA) == {"ok": False, "error": "closed"}
    assert data["mine"].pulls == [] and not gh.puts


async def test_errors(hass, gh):
    gh.merged = (1, "", "gh: Head branch was modified. Review and try the merge again. (HTTP 409)")
    assert (await merge.async_merge(hass, REPO, 7, SHA))["error"] == "moved"
    gh.merged = (1, "", "gh: Not allowed (HTTP 405)")
    assert (await merge.async_merge(hass, REPO, 7, SHA))["error"] == "gh: Not allowed (HTTP 405)"
    gh.answers = [{"repository": None}]
    assert (await merge.async_merge(hass, REPO, 7, SHA))["error"] == "not_found"
    assert (await merge.async_merge(hass, "../x", 7, SHA))["error"] == "invalid"
    for status, error in (
        ({"installed": False, "authenticated": False}, "gh_missing"),
        ({"installed": True, "authenticated": False}, "gh_not_authenticated"),
    ):
        merge.gh_cli.async_status.return_value = status
        assert (await merge.async_merge(hass, REPO, 7, SHA))["error"] == error


async def test_an_unreadable_state_never_merges(hass, gh, monkeypatch):
    monkeypatch.setattr(merge.gh_cli, "_run", AsyncMock(return_value=(1, "", "gh: Bad gateway (HTTP 502)")))
    assert (await merge.async_merge(hass, REPO, 7, SHA))["error"] == "gh: Bad gateway (HTTP 502)"
    monkeypatch.setattr(merge.gh_cli, "_run", AsyncMock(return_value=(0, "not json", "")))
    assert (await merge.async_merge(hass, REPO, 7, SHA))["error"] == "gh failed"


def test_method_and_permission():
    assert merge_method({"squashMergeAllowed": True, "mergeCommitAllowed": True}) == "squash"
    assert merge_method({"mergeCommitAllowed": True, "rebaseMergeAllowed": True}) == "merge"
    assert merge_method({"rebaseMergeAllowed": True}) == "rebase"
    repo = {"nameWithOwner": REPO, "viewerPermission": "READ"}
    assert not may_merge(repo) and may_merge(repo, "Juju35")
    assert not may_merge(repo | {"isArchived": True}, "juju35")


async def test_command(hass, hass_ws_client):
    MockConfigEntry(domain=DOMAIN, title="GitHub Card", data={}, options={}).add_to_hass(hass)
    assert await async_setup_component(hass, DOMAIN, {})
    await hass.async_block_till_done()
    client = await hass_ws_client(hass)
    message = {"type": "github_card/merge_pull", "repo": REPO, "number": 7, "sha": SHA}
    with patch("custom_components.github_card.panel.async_merge", AsyncMock(return_value={"ok": True})) as merged:
        await client.send_json_auto_id(message)
        assert (await client.receive_json())["result"] == {"ok": True}
        await client.send_json_auto_id(message | {"sha": "main"})
        assert not (await client.receive_json())["success"]
    assert merged.await_count == 1


async def test_dot_repositories_and_bad_names(hass, gh):
    assert (await merge.async_merge(hass, "juju35/.github", 7, SHA))["ok"]
    for repo in ("juju35/..", "juju35/.", "../x", "juju35/a/b", "juju35/a\n", "-x/a"):
        assert (await merge.async_merge(hass, repo, 7, SHA))["error"] == "invalid", repo


async def test_merged_leaves_the_followed_repositories_too(hass, gh):
    data = hass.data.setdefault(DOMAIN, {})
    other = "octo/x"
    items = Items([], [_pull(), _pull(8)], {REPO: {"issues": 1, "pulls": 2}, other: {"issues": 0, "pulls": 4}}, 1.0)
    data["items"] = ([REPO, other], items)
    assert (await merge.async_merge(hass, REPO, 7, SHA))["ok"]
    assert [p["number"] for p in items.pulls] == [8]
    assert items.totals == {REPO: {"issues": 1, "pulls": 1}, other: {"issues": 0, "pulls": 4}}


async def test_states_read_now(hass, aioclient_mock):
    MockConfigEntry(domain="github", data={"access_token": "tok"}).add_to_hass(hass)
    data = _fill(hass)
    data["mine"].pulls.append(_pull(9))
    aioclient_mock.post(
        GRAPHQL_URL,
        json={
            "data": {
                "p0": _live("FAILURE")["repository"],
                "p1": _live(state="CLOSED")["repository"],
                "p2": None,
            }
        },
    )
    asked = [{"repo": REPO, "number": n} for n in (7, 8, 9)]
    result = (await merge.async_states(hass, asked))["pulls"]
    assert [(p["number"], p["open"]) for p in result] == [(7, True), (8, False)]
    assert result[0]["state"]["checks"] == "FAILURE" and data["mine"].pulls[0]["checks"] == "FAILURE"
    assert [p["number"] for p in data["owned_todo"].pulls] == [7]
    assert [p["number"] for p in data["mine"].pulls] == [7, 9]  # not read: kept as it was
    # GitHub away: nothing said, nothing changed
    aioclient_mock.clear_requests()
    aioclient_mock.post(GRAPHQL_URL, status=403)
    assert await merge.async_states(hass, asked) == {"pulls": []}


async def test_update_branch_rebases_the_commit_shown(hass, gh):
    data = _fill(hass)
    gh.answers = [
        _live(mergeStateStatus="BEHIND"),
        {"updatePullRequestBranch": {"pullRequest": {"headRefOid": "b" * 40}}},
    ]
    result = await merge.async_update_branch(hass, REPO, 7, SHA)
    # Its checks are waited for from now on, on its new commit
    assert result["ok"] and result["pull"] | {"checks": "PENDING", "behind": False, "sha": "b" * 40} == result["pull"]
    assert data["mine"].pulls[0]["checks"] == "PENDING" and data["mine"].pulls[0]["sha"] == "b" * 40
    update = gh.runs[-1]
    assert f"query={merge.UPDATE}" in update and "pull=PR_1" in update and f"sha={SHA}" in update
    assert "REBASE" in merge.UPDATE and not gh.puts


async def test_update_branch_refused_or_not_needed(hass, gh):
    _fill(hass)
    for live, error in (
        (_live(mergeStateStatus="BEHIND", headRefOid="b" * 40), "moved"),
        (_live(mergeStateStatus="DIRTY"), "conflicts"),
        (_live(permission="READ"), "permission"),
        (_live(state="CLOSED"), "closed"),
    ):
        gh.runs.clear()
        gh.answers = [live]
        assert (await merge.async_update_branch(hass, REPO, 7, SHA))["error"] == error
        assert len(gh.runs) == 1, "only read"
    # Up to date meanwhile: nothing to do, its state is given
    gh.runs.clear()
    gh.answers = [_live()]
    result = await merge.async_update_branch(hass, REPO, 7, SHA)
    assert result["ok"] and result["pull"]["checks"] == "SUCCESS" and len(gh.runs) == 1
    assert (await merge.async_update_branch(hass, "../x", 7, SHA))["error"] == "invalid"


async def test_update_branch_error_of_gh(hass, gh, monkeypatch):
    reads = [(0, json.dumps({"data": _live(mergeStateStatus="BEHIND")}), ""), (1, "", "gh: Resource not accessible")]
    monkeypatch.setattr(merge.gh_cli, "_run", AsyncMock(side_effect=reads))
    assert await merge.async_update_branch(hass, REPO, 7, SHA) == {"ok": False, "error": "gh: Resource not accessible"}
