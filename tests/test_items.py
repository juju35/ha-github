"""Open issues and pull requests of the followed repositories (GitHub GraphQL API, cached)."""

import asyncio
import json
from copy import deepcopy
from datetime import timedelta
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.config_entries import ConfigEntryState
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed

from custom_components.github_card import items
from custom_components.github_card.const import DOMAIN
from custom_components.github_card.items import (
    GRAPHQL_URL,
    async_items,
    async_mine,
    build_details_query,
    build_mine_query,
    build_query,
    parse,
    parse_todo,
)

from .test_init import _setup, _ws


async def _poll_once(hass):
    """Let the background poller's deferred first fetch run."""
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=30))
    await hass.async_block_till_done()


NODE = {
    "number": 97,
    "title": "Translations: Greek",
    "url": "https://github.com/juju35/ha-parcel/pull/97",
    "createdAt": "2026-11-01T10:00:00Z",
    "updatedAt": "2026-11-08T10:00:00Z",
    "author": {"login": "octocat"},
    "comments": {"totalCount": 2},
    "labels": {"nodes": [{"name": "i18n", "color": "0e8a16"}]},
}


def _answer():
    issue = {
        **NODE,
        "number": 94,
        "title": "Logo missing",
        "url": "https://github.com/juju35/ha-parcel/issues/94",
        "updatedAt": "2026-11-09T08:00:00Z",
    }
    return {
        "data": {
            "r0": {
                "nameWithOwner": "juju35/ha-parcel",
                "issues": {"totalCount": 3, "nodes": [issue]},
                "pullRequests": {"totalCount": 1, "nodes": [{**NODE, "isDraft": False, "reviewDecision": "APPROVED"}]},
            },
            "r1": None,
        }
    }


@pytest.fixture
def github(hass):
    gh = MockConfigEntry(
        domain="github",
        data={"access_token": "tok"},
        subentries_data=[
            {"data": {"repository": n}, "subentry_type": "repository", "title": n, "unique_id": n}
            for n in ("juju35/ha-parcel", "juju35/gone")
        ],
    )
    gh.add_to_hass(hass)
    gh.mock_state(hass, ConfigEntryState.NOT_LOADED)
    return gh


def test_query_quotes_names():
    query = build_query(["juju35/ha-parcel", 'a/b"c'])
    assert 'r0: repository(owner: "juju35", name: "ha-parcel")' in query
    assert 'name: "b\\"c"' in query
    assert "states: OPEN" in query and "isDraft reviewDecision" in query


def test_parse_sorts_newest_first_and_skips_missing():
    issues, pulls, totals = parse(_answer()["data"])
    assert [i["number"] for i in issues] == [94]
    assert pulls[0]["review"] == "APPROVED" and pulls[0]["draft"] is False
    assert pulls[0]["labels"] == [{"name": "i18n", "color": "0e8a16"}]
    assert totals == {"juju35/ha-parcel": {"issues": 3, "pulls": 1}}


async def test_items_cached_then_refreshed(hass, aioclient_mock, github):
    aioclient_mock.post(GRAPHQL_URL, json=_answer())
    items = await async_items(hass)
    assert items.error is None
    assert aioclient_mock.call_count == 1
    assert aioclient_mock.mock_calls[0][3]["Authorization"] == "Bearer tok"
    await async_items(hass)
    assert aioclient_mock.call_count == 1  # cached
    await async_items(hass, refresh=True)
    assert aioclient_mock.call_count == 2


async def test_items_errors(hass, aioclient_mock, github):
    aioclient_mock.post(GRAPHQL_URL, status=401)
    assert (await async_items(hass)).error == "http_401"


async def test_items_without_github_or_repositories(hass):
    assert (await async_items(hass)).error == "github_not_configured"
    MockConfigEntry(domain="github", data={"access_token": "tok"}).add_to_hass(hass)
    items = await async_items(hass)
    assert items.error is None and items.issues == [] and items.pulls == []


async def test_items_command_reads_the_cache(hass, aioclient_mock, github, hass_ws_client):
    """A tab read returns the cache the background poller filled, without querying GitHub again."""
    aioclient_mock.post(GRAPHQL_URL, json=_answer())
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    # A tab read before the first poll is pending, with no GitHub query.
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/items"})
    assert aioclient_mock.call_count == 0
    assert msg["result"]["pending"] is True
    # The background poll fills the cache; the next read serves it, still without a query.
    await _poll_once(hass)
    # The open items of the followed repositories, and To handle of My repositories (the sidebar badge)
    assert aioclient_mock.call_count == 2
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/items"})
    assert aioclient_mock.call_count == 2
    assert msg["result"]["issues"][0]["title"] == "Logo missing"
    assert msg["result"]["pulls"][0]["url"] == "https://github.com/juju35/ha-parcel/pull/97"
    assert msg["result"]["pending"] is False
    assert "tok" not in str(msg)


async def test_items_command_refresh_queries_github(hass, aioclient_mock, github, hass_ws_client):
    """The Refresh button (refresh=True) queries GitHub now."""
    aioclient_mock.post(GRAPHQL_URL, json=_answer())
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    await _poll_once(hass)
    assert aioclient_mock.call_count == 2
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/items", "refresh": True})
    assert aioclient_mock.call_count == 3
    assert msg["result"]["issues"][0]["title"] == "Logo missing"


async def test_subscribe_items_pushes_the_cache(hass, aioclient_mock, github, hass_ws_client):
    """Subscribing sends the current snapshot at once."""
    aioclient_mock.post(GRAPHQL_URL, json=_answer())
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    await _poll_once(hass)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/subscribe_items"})
    assert (await client.receive_json())["success"] is True
    event = await client.receive_json()
    assert event["event"]["issues"][0]["title"] == "Logo missing"


def test_a_repository_followed_under_two_names_is_counted_once():
    """The former name of a renamed repository redirects to it: GitHub answers twice with the same repository."""
    answer = _answer()["data"]
    answer["r1"] = answer["r0"]
    issues, pulls, totals = parse(answer)
    assert [p["number"] for p in pulls] == [97]
    assert [i["number"] for i in issues] == [94]
    assert totals == {"juju35/ha-parcel": {"issues": 3, "pulls": 1}}
    # Across two queries (20 repositories each) too
    seen = set()
    parse(_answer()["data"], seen)
    assert parse(_answer()["data"], seen) == ([], [], {})


def _own_answer():
    """A followed repository with two open pull requests: one by the viewer (juju35), one by someone else."""
    return {
        "data": {
            "viewer": {"login": "juju35"},
            "r0": {
                "nameWithOwner": "juju35/ha-parcel",
                "issues": {"totalCount": 1, "nodes": [{**NODE, "number": 94}]},
                "pullRequests": {
                    "totalCount": 2,
                    "nodes": [
                        {
                            **NODE,
                            "number": 97,
                            "author": {"login": "octocat"},
                            "isDraft": False,
                            "reviewDecision": None,
                        },
                        {**NODE, "number": 98, "author": {"login": "juju35"}, "isDraft": False, "reviewDecision": None},
                    ],
                },
            },
            "r1": None,
        }
    }


def test_parse_drops_the_viewers_own_pull_requests():
    """The viewer's own pull requests are left out of the Pull requests list and of the open count."""
    _issues, pulls, totals = parse(_own_answer()["data"], viewer="juju35")
    assert [p["number"] for p in pulls] == [97]  # 98 (authored by juju35) dropped
    assert totals == {"juju35/ha-parcel": {"issues": 1, "pulls": 1}}  # pulls 2 - 1 own


def test_parse_keeps_every_pull_request_without_a_viewer():
    """With no viewer, nothing is filtered (back-compatible) and the viewer alias is ignored, not an error."""
    _issues, pulls, totals = parse(_own_answer()["data"])
    assert {p["number"] for p in pulls} == {97, 98}
    assert totals["juju35/ha-parcel"]["pulls"] == 2


async def test_items_excludes_the_viewers_own_pull_requests(hass, aioclient_mock, github):
    """End to end: async_items reads the viewer from the query and drops the pull requests it authored."""
    aioclient_mock.post(GRAPHQL_URL, json=_own_answer())
    items = await async_items(hass)
    assert items.error is None
    assert [p["number"] for p in items.pulls] == [97]
    assert items.totals["juju35/ha-parcel"]["pulls"] == 1


def test_query_asks_for_the_viewer():
    """The items query carries `viewer { login }` so the viewer's own pull requests can be excluded."""
    assert "viewer { login }" in build_query(["juju35/ha-parcel"])


# ── My pull requests (the open pull requests authored by the token's user, in any repository) ──


def _mine_answer():
    """A GitHub search answer: two of the viewer's open pull requests, in repositories they do not follow."""
    pr = {
        **NODE,
        "number": 155412,
        "title": "Add diagnostics to the GitHub integration",
        "url": "https://github.com/home-assistant/core/pull/155412",
        "author": {"login": "juju35"},
        "isDraft": False,
        "reviewDecision": "REVIEW_REQUIRED",
        "repository": {"nameWithOwner": "home-assistant/core"},
        "commits": {"nodes": [{"commit": {"statusCheckRollup": {"state": "SUCCESS"}}}]},
    }
    older = {
        **pr,
        "number": 97,
        "title": "Translations: Greek",
        "url": "https://github.com/juju35/some-fork/pull/97",
        "updatedAt": "2026-11-02T10:00:00Z",
        "isDraft": True,
        "reviewDecision": None,
        "repository": {"nameWithOwner": "juju35/some-fork"},
        "commits": {"nodes": [{"commit": {"statusCheckRollup": None}}]},
    }
    return {"data": {"viewer": {"login": "juju35"}, "search": {"nodes": [older, pr]}}}


async def test_mine_parses_repo_review_and_checks(hass, aioclient_mock, github):
    aioclient_mock.post(GRAPHQL_URL, json=_mine_answer())
    mine = await async_mine(hass)
    assert mine.error is None and mine.viewer == "juju35"
    # Most recently updated first, across every repository (not only the followed ones)
    assert [p["number"] for p in mine.pulls] == [155412, 97]
    first = mine.pulls[0]
    assert first["repo"] == "home-assistant/core"
    assert first["review"] == "REVIEW_REQUIRED" and first["draft"] is False and first["checks"] == "SUCCESS"
    # A pull request with no rolled-up checks state carries None, not an error
    assert mine.pulls[1]["draft"] is True and mine.pulls[1]["checks"] is None


async def test_mine_cached_then_refreshed(hass, aioclient_mock, github):
    aioclient_mock.post(GRAPHQL_URL, json=_mine_answer())
    await async_mine(hass)
    assert aioclient_mock.call_count == 1
    assert aioclient_mock.mock_calls[0][3]["Authorization"] == "Bearer tok"
    await async_mine(hass)
    assert aioclient_mock.call_count == 1  # cached
    await async_mine(hass, refresh=True)
    assert aioclient_mock.call_count == 2


async def test_mine_errors(hass, aioclient_mock, github):
    aioclient_mock.post(GRAPHQL_URL, status=403)
    assert (await async_mine(hass)).error == "http_403"


async def test_mine_reports_graphql_errors(hass, aioclient_mock, github):
    """GitHub refuses a query with HTTP 200 and `errors`: an error for the tab, not an empty list, and not cached."""
    aioclient_mock.post(GRAPHQL_URL, json={"errors": [{"message": 'Parse error on "}" (RCURLY)'}]})
    mine = await async_mine(hass)
    assert mine.error == 'graphql: Parse error on "}" (RCURLY)' and mine.pulls == []
    await async_mine(hass)
    assert aioclient_mock.call_count == 2


def _balanced(query: str) -> bool:
    """Every brace and parenthesis of a GraphQL query closes one that is open (none in its string literals)."""
    depth = {"{": 0, "(": 0}
    for ch in query:
        if ch in "{(":
            depth[ch] += 1
        elif ch in "})":
            depth["{" if ch == "}" else "("] -= 1
            if min(depth.values()) < 0:
                return False
    return depth == {"{": 0, "(": 0}


def test_queries_are_balanced():
    """The answers are mocked, so a query GitHub would refuse goes unnoticed elsewhere: its braces are checked."""
    assert _balanced(build_mine_query("c1"))
    assert _balanced(build_details_query(["PR_1", "PR_2"]))
    assert _balanced(build_query(["juju35/ha-parcel", "juju35/ha-github"]))


async def test_mine_without_github_or_token(hass):
    assert (await async_mine(hass)).error == "github_not_configured"
    MockConfigEntry(domain="github", data={}).add_to_hass(hass)
    assert (await async_mine(hass)).error == "no_token"


async def test_mine_command_queries_github_and_hides_the_token(hass, aioclient_mock, github, hass_ws_client):
    """The My pull requests tab reads github_card/mine; the token never reaches the panel."""
    aioclient_mock.post(GRAPHQL_URL, json=_mine_answer())
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/mine"})
    assert msg["result"]["viewer"] == "juju35"
    assert msg["result"]["pulls"][0]["url"] == "https://github.com/home-assistant/core/pull/155412"
    assert msg["result"]["pending"] is False
    assert "tok" not in str(msg)


async def test_subscribe_totals_pushes_the_counts_only(hass, aioclient_mock, github, hass_ws_client):
    """The sidebar badge gets the two counts, not the lists."""
    aioclient_mock.post(GRAPHQL_URL, json=_answer())
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/subscribe_totals"})
    assert (await client.receive_json())["success"] is True
    # Before the first poll: pending
    assert (await client.receive_json())["event"]["pending"] is True
    await _poll_once(hass)
    event = (await client.receive_json())["event"]
    assert set(event) == {"issues", "pulls", "ci_failing", "pending", "error"}
    assert event["pending"] is False and event["issues"] >= 1 and isinstance(event["pulls"], int)


async def test_mine_reads_every_page(hass, github):
    """More than a page of my open pull requests: the next ones follow; a failed page keeps the first, and is said."""
    first, second = _mine_answer(), _mine_answer()
    first["data"]["search"]["pageInfo"] = {"hasNextPage": True, "endCursor": "c1"}
    for node in second["data"]["search"]["nodes"]:
        node["number"] += 1000
        node["url"] += "000"
    # Updated between the two pages: given twice, listed once
    second["data"]["search"]["nodes"].append(deepcopy(first["data"]["search"]["nodes"][0]))
    with patch(
        "custom_components.github_card.items._graphql", AsyncMock(side_effect=deepcopy([first, second]))
    ) as graphql:
        assert len((await async_mine(hass)).pulls) == 4
    assert 'after: "c1"' in graphql.await_args_list[1].args[2]
    with patch("custom_components.github_card.items._graphql", AsyncMock(side_effect=deepcopy([first, "http_403"]))):
        hass.data[DOMAIN].pop("mine")
        mine = await async_mine(hass)
    assert mine.error == "http_403" and mine.partial and len(mine.pulls) == 2


async def test_mine_says_when_more_may_follow(hass, github):
    """An error and no pageInfo, on any page, or more pages than read: a part of the list, never taken for all."""
    first, last = _listed(2), _listed(2)
    first["data"]["search"]["pageInfo"] = {"hasNextPage": True, "endCursor": "c1"}
    blind = {**last, "errors": [RESOURCE_LIMITS]}
    limits = "graphql: Resource limits for this query exceeded."
    for answers, error in (([blind], limits), ([first, blind], limits), ([first] * items.MINE_PAGES, None)):
        pages = deepcopy(answers)

        async def graphql(_session, _token, query, pages=pages):
            return pages.pop(0) if "search(" in query else {"data": {"nodes": []}}

        with patch("custom_components.github_card.items._graphql", graphql):
            mine = await async_mine(hass, refresh=True)
        assert mine.partial and mine.error == error and not pages
        assert mine.as_dict()["partial"] is True


async def test_a_part_of_mine_is_kept_a_minute(hass, github):
    """The polls ask for the list again and again: a part of it is not read from GitHub each time."""
    answer = {**_listed(1), "errors": [RESOURCE_LIMITS]}

    async def graphql(_session, _token, query):
        nonlocal asked
        asked += "search(" in query
        return deepcopy(answer) if "search(" in query else {"data": {"nodes": []}}

    asked = 0
    with patch("custom_components.github_card.items._graphql", graphql):
        await async_mine(hass)
        await async_mine(hass)
        assert asked == 1
        await async_mine(hass, refresh=True)
        assert asked == 2
        hass.data[DOMAIN]["mine"].fetched_at -= items.MINE_PARTIAL_SECONDS
        await async_mine(hass)
        assert asked == 3


RESOURCE_LIMITS = {"type": "RESOURCE_LIMITS_EXCEEDED", "message": "Resource limits for this query exceeded."}


async def test_mine_is_not_empty_when_github_gives_up(hass, github):
    """GitHub answers a search it finds too costly with empty pull requests: an error, not "no pull requests"."""
    answer = {"data": {"viewer": {"login": "juju35"}, "search": {"nodes": [None, None]}}, "errors": [RESOURCE_LIMITS]}
    with patch("custom_components.github_card.items._graphql", AsyncMock(return_value=answer)) as graphql:
        mine = await async_mine(hass)
        assert mine.error == "graphql: Resource limits for this query exceeded." and mine.fetched_at is None
        await async_mine(hass)
        assert graphql.await_count == 2  # not cached


async def test_mine_reads_the_details_apart(hass, github, caplog):
    """The checks are read a few pull requests at a time, then fewer; one GitHub never gives stays listed."""
    base = _mine_answer()["data"]["search"]["nodes"][1]
    base = {k: v for k, v in base.items() if k != "commits"}
    nodes = [{**base, "id": f"PR_{n}", "number": n} for n in range(12)]
    asked = []

    async def graphql(_session, _token, query):
        if "search(" in query:
            assert "statusCheckRollup" not in query and "closingIssuesReferences" not in query
            return deepcopy({"data": {"viewer": {"login": "juju35"}, "search": {"nodes": nodes}}})
        ids = json.loads(query[query.index("[") : query.index("]") + 1])
        asked.append(len(ids))
        if len(ids) == 10 or "PR_3" in ids:
            return {"data": {"nodes": [None] * len(ids)}, "errors": [RESOURCE_LIMITS]}
        commits = {"nodes": [{"commit": {"statusCheckRollup": {"state": "SUCCESS"}}}]}
        return {"data": {"nodes": [{"id": i, "headRefOid": "abc", "commits": commits} for i in ids]}}

    with patch("custom_components.github_card.items._graphql", graphql):
        mine = await async_mine(hass)
    assert mine.error is None and len(mine.pulls) == 12
    assert asked == [10, 2, 2, 2, 2, 2, 2]
    unread = {p["number"] for p in mine.pulls if p["sha"] is None}
    assert unread == {2, 3}  # asked together
    assert all(p["checks"] == "SUCCESS" for p in mine.pulls if p["sha"])
    assert "checks of 2 of my 12 pull requests" in caplog.text


def _listed(count):
    """The search answer of my pull requests PR_0, PR_1…, without their details."""
    base = {k: v for k, v in _mine_answer()["data"]["search"]["nodes"][1].items() if k != "commits"}
    nodes = [{**base, "id": f"PR_{n}", "number": n} for n in range(count)]
    return {"data": {"viewer": {"login": "juju35"}, "search": {"nodes": nodes}}}


@pytest.mark.parametrize(
    "refusal", ["http_403", "http_429", {"errors": [{"type": "RATE_LIMITED", "message": "API rate limit exceeded"}]}]
)
async def test_mine_stops_asking_when_github_refuses(hass, github, refusal):
    """The rate limit or the token: a few queries at a time, none after the refusal, the list kept."""
    asked = running = most = 0

    async def graphql(_session, _token, query):
        nonlocal asked, running, most
        if "search(" in query:
            return deepcopy(_listed(200))
        asked, running = asked + 1, running + 1
        most = max(most, running)
        await asyncio.sleep(0)
        running -= 1
        return refusal

    with patch("custom_components.github_card.items._graphql", graphql):
        mine = await async_mine(hass)
    assert len(mine.pulls) == 200 and mine.error is None
    assert most == items.MINE_PARALLEL and asked <= 2 * items.MINE_PARALLEL


@pytest.mark.parametrize("path", [["nodes", 0, "commits"], None])
async def test_mine_unread_checks_are_not_no_checks(hass, github, path):
    """A pull request given without its checks, with an error: read again, then left without its Merge button."""
    node = {"id": "PR_0", "headRefOid": "abc", "mergeable": "MERGEABLE", "commits": None}
    answer = {"data": {"nodes": [node]}, "errors": [{**RESOURCE_LIMITS, **({"path": path} if path else {})}]}
    whole = {**node, "commits": {"nodes": [{"commit": {"statusCheckRollup": {"state": "FAILURE"}}}]}}
    for answers, sha, checks in (
        ([answer, answer], None, None),
        ([answer, {"data": {"nodes": [whole]}}], "abc", "FAILURE"),
    ):
        with patch(
            "custom_components.github_card.items._graphql", AsyncMock(side_effect=deepcopy([_listed(1), *answers]))
        ):
            mine = await async_mine(hass, refresh=True)
        assert mine.pulls[0]["sha"] == sha and mine.pulls[0]["checks"] == checks


async def test_mine_keeps_the_checks_when_only_the_linked_issues_fail(hass, github):
    node = {"id": "PR_0", "headRefOid": "abc", "linked": None, "commits": {"nodes": []}}
    answer = {"data": {"nodes": [node]}, "errors": [{"type": "FORBIDDEN", "path": ["nodes", 0, "linked"]}]}
    with patch("custom_components.github_card.items._graphql", AsyncMock(side_effect=[_listed(1), answer])):
        mine = await async_mine(hass)
    assert mine.pulls[0]["sha"] == "abc" and mine.pulls[0]["linked"] == []


async def test_mine_empty_pull_requests_without_a_reason(hass, github):
    """Only empty pull requests, and no `errors` either: still not "no pull requests"."""
    answer = {"data": {"viewer": {"login": "juju35"}, "search": {"nodes": [None]}}}
    with patch("custom_components.github_card.items._graphql", AsyncMock(return_value=answer)):
        mine = await async_mine(hass)
    assert mine.error == "incomplete" and mine.fetched_at is None


async def test_mine_merged_while_reading_does_not_come_back(hass, github):
    """A pull request merged during a refresh is still in the search's answer: it stays out of the list."""

    async def graphql(_session, _token, query):
        if "search(" in query:
            return deepcopy(_listed(2))
        items.update_pull(hass, "Home-Assistant/core", 0, None)
        return {"data": {"nodes": []}}

    with patch("custom_components.github_card.items._graphql", graphql):
        mine = await async_mine(hass)
    assert [p["number"] for p in mine.pulls] == [1]


def test_dependabot_pull_requests_are_the_bots_only():
    """The login alone is not enough: the author has to be GitHub's bot."""
    for author, expected in (
        ({"__typename": "Bot", "login": "dependabot"}, True),
        ({"__typename": "User", "login": "dependabot"}, False),
        ({"__typename": "Bot", "login": "renovate"}, False),
        (None, False),
    ):
        node = {**NODE, "author": author, "repository": {"nameWithOwner": "juju35/a"}}
        _issues, pulls = parse_todo({"viewer": {"login": "juju35"}, "issues": {}, "pulls": {"nodes": [node]}})
        assert [p["dependabot"] for p in pulls] == [expected]


def test_linked_pull_requests_of_an_issue():
    def pull(number, state, draft=False):
        return {"number": number, "title": "t", "url": "u", "state": state, "isDraft": draft, "repository": None}

    nodes = [pull(1, "CLOSED", True), pull(2, "MERGED"), pull(3, "OPEN", True), None, pull(4, "OPEN")]
    issue = {**NODE, "linked": {"nodes": nodes}, "repository": {"nameWithOwner": "juju35/a"}}
    issues, _pulls = parse_todo({"viewer": {"login": "juju35"}, "issues": {"nodes": [issue]}, "pulls": {}})
    assert [(p["number"], p["state"]) for p in issues[0]["linked"]] == [
        (4, "open"),
        (3, "draft"),
        (2, "merged"),
        (1, "closed"),
    ]


def test_linked_issues_of_a_pull_request():
    linked = {"number": 7, "title": "Bug", "url": "u", "state": "CLOSED", "repository": {"nameWithOwner": "juju35/b"}}
    node = {**NODE, "linked": {"nodes": [linked]}, "repository": {"nameWithOwner": "juju35/a"}}
    _issues, pulls = parse_todo({"viewer": {"login": "juju35"}, "issues": {}, "pulls": {"nodes": [node]}})
    assert pulls[0]["linked"] == [{"repo": "juju35/b", "number": 7, "title": "Bug", "url": "u", "state": "closed"}]


async def test_the_background_fetch_reads_only_what_changed(hass, monkeypatch):
    """A probe first; the repositories where nothing moved are not read again, all of them are after an hour."""
    names = {"a/one", "a/two"}
    MockConfigEntry(domain="github", data={"access_token": "x"}).add_to_hass(hass)
    monkeypatch.setattr(items, "followed", lambda _entry: names)
    now, moved, asked, broken = [1000.0], {"a/one": "t1", "a/two": "t1"}, [], [False]
    monkeypatch.setattr(items.time, "time", lambda: now[0])

    async def graphql(_session, _token, query):
        probe = "labels" not in query
        found = [n for n in sorted(names) if json.dumps(n.split("/")[1]) in query]
        asked.append(("probe" if probe else "read", found))
        if probe and broken[0]:
            return "http_403"
        node = {"number": 1, "title": "x", "url": "u"}
        data = {
            f"r{i}": {
                "nameWithOwner": n,
                "issues": {"totalCount": 1, "nodes": [node | {"updatedAt": moved[n]}]},
                "pullRequests": {"totalCount": 0, "nodes": []},
            }
            for i, n in enumerate(found)
        }
        return {"data": data if probe else data | {"viewer": {"login": "me"}}}

    monkeypatch.setattr(items, "_graphql", graphql)

    async def fetch(**kwargs):
        asked.clear()
        result = await items.async_items(hass, refresh=True, **kwargs)
        assert result.error is None and result.fetched_at == now[0]
        assert sorted(i["updated"] for i in result.issues) == sorted(moved[n] for n in names)
        return asked[:]

    both = ["a/one", "a/two"]
    assert await fetch(probe=True) == [("read", both)]
    now[0] += 900
    assert await fetch(probe=True) == [("probe", both)]
    moved["a/two"] = "t2"
    assert await fetch(probe=True) == [("probe", both), ("read", ["a/two"])]
    # A newly followed repository; Refresh reads everything, as a failed probe and an hour do
    names.add("a/zed")
    moved["a/zed"] = "t1"
    assert await fetch(probe=True) == [("probe", both), ("read", ["a/zed"])]
    every = [*both, "a/zed"]
    assert await fetch() == [("read", every)]
    broken[0] = True
    assert await fetch(probe=True) == [("probe", every), ("read", every)]
    now[0] += items.FULL_SECONDS
    assert await fetch(probe=True) == [("read", every)]
    names.discard("a/one")
    broken[0] = False
    assert [k for k, _ in await fetch(probe=True)] == ["probe"]


async def test_a_refused_query_is_not_nothing_open(hass, monkeypatch):
    names = ["a/gone", "a/kept"]
    MockConfigEntry(domain="github", data={"access_token": "x"}).add_to_hass(hass)
    monkeypatch.setattr(items, "followed", lambda _entry: names)
    issue = {"number": 1, "title": "x", "url": "u", "updatedAt": "t"}
    empty = {"totalCount": 0, "nodes": []}
    nodes = {
        f"r{i}": {"nameWithOwner": n, "issues": {"totalCount": 1, "nodes": [issue]}, "pullRequests": empty}
        for i, n in enumerate(names)
    }
    body = {"data": nodes}
    monkeypatch.setattr(items, "_graphql", AsyncMock(side_effect=lambda *_: body))
    assert len((await items.async_items(hass, refresh=True)).issues) == 2
    # One is gone, GitHub did not read the other: its items stay
    body = {
        "data": {"r0": None, "r1": None, "viewer": {"login": "me"}},
        "errors": [{"type": "NOT_FOUND", "path": ["r0"]}, {"type": "RESOURCE_LIMITS_EXCEEDED", "path": ["r1"]}],
    }
    assert [i["repo"] for i in (await items.async_items(hass, refresh=True)).issues] == ["a/kept"]
    body = {"data": None, "errors": [{"message": "resources"}]}
    assert (await items.async_items(hass, refresh=True)).error == "graphql: resources"
    assert len(items.current_items(hass).issues) == 1
