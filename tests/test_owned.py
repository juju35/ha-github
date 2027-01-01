"""All the token user's repositories: the GraphQL pages parsed into the counters of the GitHub sensors, the cache."""

import asyncio
from unittest.mock import AsyncMock

import pytest
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from pytest_homeassistant_custom_component.common import MockConfigEntry, flush_store
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker, AiohttpClientMockResponse

from custom_components.github_card import items, owned
from custom_components.github_card.branches import GRAPHQL_URL
from custom_components.github_card.const import SIGNAL_OWNED_UPDATED


def _node(name, **extra):
    node = {
        "nameWithOwner": f"juju35/{name}",
        "url": f"https://github.com/juju35/{name}",
        "description": None,
        "isPrivate": False,
        "isFork": False,
        "isArchived": False,
        "pushedAt": "2026-12-01T00:00:00Z",
        "stargazerCount": 12,
        "forkCount": 3,
        "watchers": {"totalCount": 4},
        "issues": {"totalCount": 2},
        "pullRequests": {"totalCount": 1},
        "merged": {"totalCount": 40},
        "discussions": {"totalCount": 0},
        "latestRelease": None,
        "refs": {"nodes": []},
        "defaultBranchRef": None,
        "lastPull": {"nodes": []},
        "lastIssue": {"nodes": []},
        "lastDiscussion": {"nodes": []},
    }
    node.update(extra)
    return node


def _page(nodes, has_next=False, cursor=None):
    return {
        "data": {
            "viewer": {
                "login": "juju35",
                "repositories": {"pageInfo": {"hasNextPage": has_next, "endCursor": cursor}, "nodes": nodes},
            }
        }
    }


@pytest.fixture
def github(hass):
    gh = MockConfigEntry(domain="github", data={"access_token": "x"})
    gh.add_to_hass(hass)
    return gh


@pytest.fixture(autouse=True)
def read_account(monkeypatch):
    """The account's counters are not asked, but in the test of their own (which gets the function)."""
    function = owned._read_account
    monkeypatch.setattr(owned, "_read_account", AsyncMock())
    return function


def test_repository_counters_and_latest_activity():
    repo = owned.repository(
        _node(
            "ha-a",
            isPrivate=True,
            latestRelease={
                "name": "",
                "tagName": "v1.2.0",
                "url": "https://github.com/juju35/ha-a/releases/tag/v1.2.0",
                "releaseAssets": {"nodes": [{"downloadCount": 5}, {"downloadCount": 7}, None]},
            },
            refs={"nodes": [{"name": "v1.2.0"}]},
            defaultBranchRef={"target": {"oid": "abc123", "messageHeadline": "fix: x", "url": "https://u"}},
            lastIssue={"nodes": [{"title": "Bug", "number": 9, "url": "https://i"}]},
        )
    )
    assert repo["private"] is True and repo["archived"] is False
    assert repo["stats"] == {
        "stargazers_count": 12,
        "forks_count": 3,
        "subscribers_count": 4,
        "issues_count": 2,
        "pulls_count": 1,
        "merged_pulls_count": 40,
        "discussions_count": 0,
        "latest_release_downloads": 12,
        "downloads_total": None,
    }
    assert repo["latest"]["latest_release"] == {
        "state": "v1.2.0",
        "tag": "v1.2.0",
        "url": "https://github.com/juju35/ha-a/releases/tag/v1.2.0",
    }
    assert repo["latest"]["latest_tag"]["state"] == "v1.2.0"
    assert repo["latest"]["latest_commit"] == {"state": "fix: x", "sha": "abc123", "url": "https://u"}
    assert repo["latest"]["latest_issue"] == {"state": "Bug", "number": 9, "url": "https://i"}
    # Nothing known: no entry, and no downloads without a release
    assert "latest_pull_request" not in repo["latest"]
    assert owned.repository(_node("ha-b"))["stats"]["latest_release_downloads"] is None


def test_query_reads_the_ci_of_the_default_branch():
    rollup = "target { ... on Commit { oid messageHeadline url statusCheckRollup { state } } }"
    assert f"defaultBranchRef {{ name {rollup} }}" in owned.QUERY


def _ci_repo(name, state):
    return {
        "name": f"juju35/{name}",
        "latest": {"latest_commit": {"state": "fix: x", "sha": "abc"}},
        "ci": {"state": state, "branch": "main", "url": f"https://github.com/juju35/{name}/commit/abc/checks"}
        if state
        else None,
    }


def test_ci_news_failing_since_and_fixed():
    before = owned.marks(
        [_ci_repo("a", "success"), _ci_repo("b", "failure"), _ci_repo("c", "pending"), _ci_repo("d", "failure")]
    )
    after = [
        _ci_repo("a", "failure"),  # starts failing
        _ci_repo("b", "failure"),  # still failing: notified once
        _ci_repo("c", "failure"),  # was running, now failing
        _ci_repo("d", "pending"),  # running again: may still fail, the notification stays
        _ci_repo("e", "failure"),  # not seen before: nothing
    ]
    failing, fixed = owned.ci_news(before, after)
    assert [r["name"] for r in failing] == ["juju35/a", "juju35/c"]
    assert fixed == []
    failing, fixed = owned.ci_news(before, [_ci_repo("b", "success"), _ci_repo("d", None)])
    assert failing == [] and [r["name"] for r in fixed] == ["juju35/b", "juju35/d"]


async def test_owned_poller_notifies_a_failing_ci_and_clears_it(hass, github):
    from unittest.mock import patch

    from custom_components.github_card import pollers as mod

    answers = [
        owned.Owned([_ci_repo("a", "success")], "juju35", 1.0),
        owned.Owned([_ci_repo("a", "failure")], "juju35", 2.0),
        owned.Owned([_ci_repo("a", "success")], "juju35", 3.0),
    ]
    options = {"owned_refresh_minutes": 30, "owned_notify_ci": True}
    poller = mod.OwnedPoller(hass, lambda: options)
    with (
        patch.object(mod, "async_owned", side_effect=answers),
        patch.object(mod, "async_notify") as notify,
        patch.object(mod, "async_dismiss") as dismiss,
        patch.object(mod, "async_owned_todo"),
    ):
        await poller._fetch()
        await poller._fetch()
        assert notify.call_args.args[1:] == (
            "ci_failing",
            "juju35/a",
            "main: fix: x",
            "https://github.com/juju35/a/commit/abc/checks",
        )
        await poller._fetch()
        assert notify.call_count == 1
        assert dismiss.call_args.args[1:] == ("ci_failing", "juju35/a")


def test_ci_of_the_default_branch():
    def ci(state, **extra):
        target = {"oid": "abc", "messageHeadline": "x", "url": "u"}
        if state is not None:
            target["statusCheckRollup"] = {"state": state}
        return owned.repository(_node("ha-a", defaultBranchRef={"name": "main", "target": target}, **extra))["ci"]

    assert ci("FAILURE") == {
        "state": "failure",
        "branch": "main",
        "url": "https://github.com/juju35/ha-a/commit/abc/checks",
    }
    assert ci("ERROR")["state"] == "failure"
    assert ci("SUCCESS")["state"] == "success"
    assert ci("PENDING")["state"] == "pending"
    # No checks, an archived repository, no commit: nothing shown
    assert ci(None) is None
    assert ci("FAILURE", isArchived=True) is None
    assert owned.repository(_node("ha-b"))["ci"] is None


def _releases(*assets, cursor=None):
    """A page of releases, each given by its assets: {name: downloads}."""
    return {
        "pageInfo": {"hasNextPage": cursor is not None, "endCursor": cursor},
        "nodes": [
            {"releaseAssets": {"nodes": [{"name": n, "downloadCount": c} for n, c in files.items()]}}
            for files in assets
        ],
    }


def test_downloads_total_counted_after_the_list():
    latest = {"name": "v2", "tagName": "v2", "url": "u", "releaseAssets": {"nodes": [{"downloadCount": 3}]}}
    repo = owned.repository(_node("ha-a", latestRelease=latest))
    assert repo["stats"]["latest_release_downloads"] == 3
    assert repo["stats"]["downloads_total"] is None
    assert owned._marketplace_file({"hacs": {"text": '{"name": "A", "filename": "a-card.js"}'}}) == "a-card.js"
    assert owned._marketplace_file({"hacs": {"text": "{"}}) == ""
    assert owned._marketplace_file({"hacs": None}) == ""
    # No release: nothing to count
    assert owned._owned([_page([_node("ha-b"), _node("ha-a", latestRelease=latest)])["data"]], 1.0).releases == {
        "juju35/ha-a": latest
    }


def _latest(tag="v1", **files):
    nodes = [{"name": n.replace("_", "."), "downloadCount": c} for n, c in files.items()]
    return {"name": tag, "tagName": tag, "url": "u", "releaseAssets": {"nodes": nodes}}


async def _totals(hass, refresh=True):
    """The totals once what follows the list is read."""
    result = await owned.async_owned(hass, refresh=refresh)
    first = [r["stats"]["downloads_total"] for r in result.repositories]
    await hass.async_block_till_done(wait_background_tasks=True)
    return first, [r["stats"]["downloads_total"] for r in result.repositories]


async def test_downloads_total_every_release_of_every_repository(hass, github, aioclient_mock: AiohttpClientMocker):
    page = _page([_node("ha-a", latestRelease=_latest("v9", a_js=70)), _node("ha-b")])
    past = _releases({"a.fr.js": 20, "a.js": 21, "a.de.js": 20}, {"old-card.js": 9, "old-card.fr.js": 9}, cursor="c1")
    # Only the file the Marketplace installs counts (not the language files), the first one of an older release
    # without it; the latest release comes with the list, not counted twice
    newest = _releases({"a.js": 70})
    newest["nodes"][0]["tagName"] = "v9"
    answers = iter(
        [
            page,
            {"data": {"repository": {"hacs": {"text": '{"filename": "a.js"}'}, "releases": past}}},
            {"data": {"repository": {"releases": newest}}},
            _page([_node("ha-a", latestRelease=_latest("v9", a_js=75)), _node("ha-b")]),
        ]
    )

    async def answer(method, url, data):
        return AiohttpClientMockResponse(method, url, json=next(answers))

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    # The list first, then the count of the former releases
    assert await _totals(hass) == ([None, None], [100, None])
    assert aioclient_mock.call_count == 3
    # From the cache: nothing asked; refreshed: the list alone, with the new downloads of the latest release
    assert (await _totals(hass, refresh=False))[0] == [100, None]
    assert aioclient_mock.call_count == 3
    assert await _totals(hass) == ([105, None], [105, None])
    assert aioclient_mock.call_count == 4


async def test_downloads_counted_again_after_a_release_or_a_day(hass, github, monkeypatch, hass_storage):
    latest = [_latest("v1", a_js=5)]
    monkeypatch.setattr(
        "custom_components.github_card.branches.async_viewer_pages",
        AsyncMock(side_effect=lambda *_: ([_page([_node("ha-a", latestRelease=latest[0])])["data"]], None)),
    )
    asked = []

    async def count(_session, _token, _name, tag):
        asked.append(tag)
        return {"tag": tag, "past": 50 * len(asked), "file": "a.js", "at": owned.time.time()}

    monkeypatch.setattr(owned, "_count_releases", count)
    assert await _totals(hass) == ([None], [55])
    assert await _totals(hass) == ([55], [55]) and asked == ["v1"]
    # A new release: the last total known meanwhile, then the former latest one counted among the others
    latest[0] = _latest("v2", a_js=0)
    assert await _totals(hass) == ([55], [100]) and asked == ["v1", "v2"]
    # After a restart: read from the storage, nothing asked
    await flush_store(hass.data[owned.DOMAIN]["owned_kept"][0])
    assert hass_storage["github_card.owned"]["data"]["downloads"]["juju35/ha-a"]["past"] == 100
    hass.data[owned.DOMAIN].clear()
    assert await _totals(hass) == ([100], [100]) and asked == ["v1", "v2"]
    # A day later
    kept = (await owned.async_kept(hass))["downloads"]["juju35/ha-a"]
    kept["at"] -= owned.COUNT_AGE_SECONDS + 1
    assert await _totals(hass) == ([100], [150]) and asked == ["v1", "v2", "v2"]


async def test_two_refreshes_count_once(hass, github, monkeypatch):
    page = _page([_node("ha-a", latestRelease=_latest("v1", a_js=5))])["data"]
    monkeypatch.setattr(
        "custom_components.github_card.branches.async_viewer_pages", AsyncMock(return_value=([page], None))
    )
    go, asked = asyncio.Event(), []

    async def count(_session, _token, _name, tag):
        asked.append(tag)
        await go.wait()
        return {"tag": tag, "past": 50, "file": "a.js", "at": owned.time.time()}

    monkeypatch.setattr(owned, "_count_releases", count)
    updates = []
    async_dispatcher_connect(hass, SIGNAL_OWNED_UPDATED, callback(lambda: updates.append(1)))
    await owned.async_owned(hass, refresh=True)
    await asyncio.sleep(0)
    second = await owned.async_owned(hass, refresh=True)
    go.set()
    await hass.async_block_till_done(wait_background_tasks=True)
    assert asked == ["v1"] and second.repositories[0]["stats"]["downloads_total"] == 55 and updates == [1]


async def test_downloads_total_never_goes_down(hass, github, monkeypatch):
    page = _page([_node("ha-a", latestRelease=_latest())])["data"]
    monkeypatch.setattr(
        "custom_components.github_card.branches.async_viewer_pages", AsyncMock(return_value=([page], None))
    )
    # A release deleted (lower), then a count that fails, then more
    answers = iter([50, 20, "http_403", 60])

    async def count(_session, _token, _name, tag):
        past = next(answers)
        return past if isinstance(past, str) else {"tag": tag, "past": past, "file": "", "at": 0}

    monkeypatch.setattr(owned, "_count_releases", count)
    assert [(await _totals(hass))[1][0] for _ in range(4)] == [50, 50, 50, 60]
    # The highest, saved for the next restarts
    _store, seen = await owned._downloads_store(hass)
    assert seen == {"juju35/ha-a": 60}


async def test_downloads_count_asked_again(hass, github, aioclient_mock: AiohttpClientMocker, monkeypatch):
    monkeypatch.setattr(owned, "COUNT_RETRY_SECONDS", 0)
    latest = {"name": "v1", "tagName": "v1", "url": "u", "releaseAssets": {"nodes": []}}
    answers = iter(
        [
            _page([_node("ha-a", latestRelease=latest)]),
            AiohttpClientMockResponse("post", GRAPHQL_URL, status=403),  # a rate limit for a moment
            {"data": {"repository": {"releases": _releases({"a.js": 7})}}},
        ]
    )

    async def answer(method, url, data):
        a = next(answers)
        return a if isinstance(a, AiohttpClientMockResponse) else AiohttpClientMockResponse(method, url, json=a)

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    assert (await _totals(hass))[1] == [7]


async def test_downloads_total_unknown_on_error(hass, github, aioclient_mock: AiohttpClientMocker, monkeypatch, caplog):
    monkeypatch.setattr(owned, "COUNT_RETRY_SECONDS", 0)
    latest = {"name": "v1", "tagName": "v1", "url": "u", "releaseAssets": {"nodes": []}}
    answers = iter([_page([_node("ha-a", latestRelease=latest)]), *[{"errors": [{"type": "RATE_LIMITED"}]}] * 3])

    async def answer(method, url, data):
        return AiohttpClientMockResponse(method, url, json=next(answers))

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    assert (await _totals(hass))[1] == [None]
    assert "1 of 1 repositories not counted" in caplog.text and "RATE_LIMITED ×1" in caplog.text


def test_parse_by_name_any_case():
    repos, login = owned.parse([_page([_node("Zeta"), None, _node("alpha")])["data"], _page([_node("beta")])["data"]])
    assert login == "juju35"
    assert [r["name"] for r in repos] == ["juju35/alpha", "juju35/beta", "juju35/Zeta"]


async def test_owned_paginated_then_cached(hass, github, aioclient_mock: AiohttpClientMocker):
    aioclient_mock.post(GRAPHQL_URL, json=_page([_node("ha-a")]))
    result = await owned.async_owned(hass)
    assert result.error is None and [r["name"] for r in result.repositories] == ["juju35/ha-a"]
    assert result.as_dict()["login"] == "juju35"
    await owned.async_owned(hass)
    assert aioclient_mock.call_count == 1
    await owned.async_owned(hass, refresh=True)
    assert aioclient_mock.call_count == 2


async def test_owned_errors(hass, aioclient_mock: AiohttpClientMocker):
    assert (await owned.async_owned(hass)).error == "github_not_configured"
    MockConfigEntry(domain="github", data={"access_token": "x"}).add_to_hass(hass)
    aioclient_mock.post(GRAPHQL_URL, status=403)
    assert (await owned.async_owned(hass, refresh=True)).error == "http_403"
    aioclient_mock.clear_requests()
    aioclient_mock.post(GRAPHQL_URL, status=502)
    assert (await owned.async_owned(hass, refresh=True)).error == "http_502"
    assert aioclient_mock.call_count == 2  # asked again once


async def test_owned_server_error_asked_again(hass, github, aioclient_mock: AiohttpClientMocker):
    answers = iter([AiohttpClientMockResponse("post", GRAPHQL_URL, status=502), None])

    async def answer(method, url, data):
        return next(answers) or AiohttpClientMockResponse(method, url, json=_page([_node("ha-a")]))

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    result = await owned.async_owned(hass)
    assert result.error is None and [r["name"] for r in result.repositories] == ["juju35/ha-a"]


async def test_repo_items_one_repository_cached(hass, github, aioclient_mock: AiohttpClientMocker):

    node = {
        "number": 3,
        "title": "T",
        "url": "u",
        "createdAt": None,
        "updatedAt": "2026-12-01T00:00:00Z",
        "author": {"login": "juju35"},
        "comments": {"totalCount": 0},
        "labels": {"nodes": []},
    }
    body = {
        "data": {
            "viewer": {"login": "juju35"},
            "r0": {
                "nameWithOwner": "juju35/ha-a",
                "issues": {"totalCount": 1, "nodes": [node]},
                "pullRequests": {
                    "totalCount": 1,
                    "nodes": [{**node, "number": 4, "isDraft": False, "reviewDecision": None}],
                },
            },
        }
    }
    aioclient_mock.post(GRAPHQL_URL, json=body)
    result = await items.async_repo_items(hass, "juju35/ha-a")
    # Its own pull requests are kept (the repository's full list)
    assert result.error is None and [p["number"] for p in result.pulls] == [4]
    assert result.totals == {"juju35/ha-a": {"issues": 1, "pulls": 1}}
    await items.async_repo_items(hass, "JUJU35/ha-a")
    assert aioclient_mock.call_count == 1
    await items.async_repo_items(hass, "juju35/ha-a", refresh=True)
    assert aioclient_mock.call_count == 2
    assert (await items.async_repo_items(hass, "not a repo")).error == "invalid"


async def test_repo_items_missing_repository(hass, github, aioclient_mock: AiohttpClientMocker):

    aioclient_mock.post(
        GRAPHQL_URL,
        json={"data": {"viewer": {"login": "juju35"}, "r0": None}, "errors": [{"message": "Could not resolve"}]},
    )
    assert (await items.async_repo_items(hass, "juju35/gone")).error == "graphql: Could not resolve"


def _repo_with(name, issue=None, pull=None, tag=None):
    latest = {}
    if issue:
        latest["latest_issue"] = {
            "state": f"Issue {issue}",
            "number": issue,
            "url": f"https://github.com/juju35/{name}/issues/{issue}",
        }
    if pull:
        latest["latest_pull_request"] = {"state": f"PR {pull}", "number": pull, "url": "https://x"}
    if tag:
        latest["latest_release"] = {"state": "", "tag": tag, "url": "https://r"}
    return {"name": f"juju35/{name}", "latest": latest}


def test_news_higher_numbers_and_new_tags_only():
    before = owned.marks([_repo_with("a", issue=5, pull=3, tag="v1"), _repo_with("b", issue=2)])
    after = [
        _repo_with("a", issue=6, pull=3, tag="v2"),
        # A lower number (an issue moved away) is not new; a kind seen for the first time is not new
        _repo_with("b", issue=1, pull=9),
        # A repository not seen before says nothing
        _repo_with("c", issue=40),
    ]
    assert [(k, r) for k, r, _ in owned.news(before, after)] == [
        ("latest_issue", "juju35/a"),
        ("latest_release", "juju35/a"),
    ]


async def test_owned_poller_notifies_what_is_new(hass, github, aioclient_mock: AiohttpClientMocker):
    from unittest.mock import patch

    from custom_components.github_card import pollers as mod

    answers = [
        owned.Owned([_repo_with("a", issue=5, tag="v1")], "juju35", 1.0),
        owned.Owned([_repo_with("a", issue=6, tag="v2")], "juju35", 2.0),
        owned.Owned(error="http_403"),
        owned.Owned([_repo_with("a", issue=7, tag="v2")], "juju35", 3.0),
    ]
    options = {"owned_refresh_minutes": 30, "owned_notify_issues": True, "owned_notify_releases": False}
    poller = mod.OwnedPoller(hass, lambda: options)
    assert poller._interval() == 30
    with (
        patch.object(mod, "async_owned", side_effect=answers),
        patch.object(mod, "async_notify") as notify,
        patch.object(mod, "async_owned_todo"),
    ):
        await poller._fetch()  # the first fetch only takes note
        assert notify.call_count == 0
        await poller._fetch()
        # The issue only: the release notification is off
        assert notify.call_count == 1
        assert notify.call_args.args[1:] == (
            "latest_issue",
            "juju35/a",
            "#6 Issue 6",
            "https://github.com/juju35/a/issues/6",
        )
        await poller._fetch()  # a failed fetch keeps the previous marks
        await poller._fetch()
        assert notify.call_count == 2 and notify.call_args.args[3] == "#7 Issue 7"


def test_owned_interval_bounds():
    assert owned.owned_interval({}) == 0
    assert owned.owned_interval({"owned_refresh_minutes": "x"}) == 0
    assert owned.owned_interval({"owned_refresh_minutes": 99999}) == 1440


async def test_settings_and_subscription(hass, github, hass_ws_client):
    from homeassistant.helpers.dispatcher import async_dispatcher_send

    from custom_components.github_card.const import DOMAIN, SIGNAL_OWNED_UPDATED

    from .test_init import _setup, _ws

    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    msg = await _ws(
        hass,
        hass_ws_client,
        {"type": f"{DOMAIN}/update_settings", "owned_refresh_minutes": 60, "owned_notify_pulls": True},
    )
    assert msg["result"]["ok"] and msg["result"]["settings"]["owned_refresh_minutes"] == 60
    await hass.async_block_till_done()
    assert hass.data[DOMAIN]["owned_poller"].minutes == 60
    bad = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "owned_refresh_minutes": -1})
    assert bad["success"] is False
    # Subscribed: each background fetch pushes the cached list
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/subscribe_owned"})
    assert (await client.receive_json())["success"] is True
    hass.data[DOMAIN][owned.CACHE] = owned.Owned([], "juju35", 1.0)
    async_dispatcher_send(hass, SIGNAL_OWNED_UPDATED)
    event = await client.receive_json()
    assert event["event"]["login"] == "juju35"
    await hass.config_entries.async_unload(entry.entry_id)


async def test_turned_off_before_the_first_fetch_runs(hass):
    from custom_components.github_card.pollers import OwnedPoller

    options = {"owned_refresh_minutes": 0}
    poller = OwnedPoller(hass, lambda: options)
    stop = poller.async_start()
    assert poller._soon is None and poller._unsub is None
    options["owned_refresh_minutes"] = 15
    poller.async_reschedule()
    assert poller._soon is not None and poller.minutes == 15
    options["owned_refresh_minutes"] = 0
    poller.async_reschedule()
    assert poller._soon is None and poller._unsub is None
    stop()


def test_todo_query_and_parse_leave_out_my_pull_requests():

    query = items.build_todo_query("juju35", "issues")
    assert '"user:juju35 is:open archived:false is:issue sort:updated-desc"' in query
    node = {
        "title": "T",
        "url": "u",
        "updatedAt": "2026-12-01T00:00:00Z",
        "comments": {"totalCount": 0},
        "labels": {"nodes": []},
    }
    data = {
        "viewer": {"login": "juju35"},
        "issues": {
            "nodes": [{**node, "number": 1, "author": {"login": "octo"}, "repository": {"nameWithOwner": "juju35/a"}}]
        },
        "pulls": {
            "nodes": [
                {
                    **node,
                    "number": 2,
                    "author": {"login": "octo"},
                    "isDraft": False,
                    "reviewDecision": None,
                    "repository": {"nameWithOwner": "juju35/a"},
                },
                {
                    **node,
                    "number": 3,
                    "author": {"login": "JUJU35"},
                    "isDraft": False,
                    "reviewDecision": None,
                    "repository": {"nameWithOwner": "juju35/b"},
                },
                {},
                None,
            ]
        },
    }
    issues, pulls = items.parse_todo(data)
    assert [i["number"] for i in issues] == [1] and issues[0]["repo"] == "juju35/a"
    assert [p["number"] for p in pulls] == [2]


async def test_owned_todo_cached_and_login_from_github(hass, github, aioclient_mock: AiohttpClientMocker):

    # No account device: the login is asked from GitHub first, then the search
    aioclient_mock.post(
        GRAPHQL_URL,
        json={
            "data": {
                "viewer": {"login": "juju35"},
                "issues": {"nodes": []},
                "pulls": {"nodes": []},
                "closed": {"nodes": []},
            }
        },
    )
    result = await items.async_owned_todo(hass)
    assert result.error is None and result.issues == [] and aioclient_mock.call_count == 4
    await items.async_owned_todo(hass)
    assert aioclient_mock.call_count == 4
    aioclient_mock.clear_requests()
    aioclient_mock.post(GRAPHQL_URL, status=401)
    assert (await items.async_owned_todo(hass, refresh=True)).error == "http_401"


def test_sidebar_totals_followed_others_plus_my_repositories():
    from custom_components.github_card.items import Items
    from custom_components.github_card.panel import totals

    items = Items(
        [], [], {"esphome/esphome": {"issues": 2, "pulls": 1}, "juju35/ha-parcel": {"issues": 5, "pulls": 5}}, 1.0
    )
    # Without To handle: every followed repository
    assert totals(items) == {"issues": 7, "pulls": 6, "ci_failing": 0, "pending": False, "error": None}
    # With To handle: your followed repositories are counted once, from it (all your repositories)
    todo = Items([], [], {"JUJU35": {"issues": 4, "pulls": 3}}, 1.0)
    assert totals(items, todo) == {"issues": 6, "pulls": 4, "ci_failing": 0, "pending": False, "error": None}
    # Nothing followed yet: only your repositories, not pending
    assert totals(Items(), todo)["pending"] is False and totals(Items(), todo)["issues"] == 4
    # The unread comments on your closed issues count among the issues; a read one no longer
    comment = {"at": "2026-12-02T00:00:00Z"}
    todo.closed = [{"id": "I_1", "comment": comment}, {"id": "I_2", "comment": comment}]
    assert totals(items, todo)["issues"] == 8
    assert totals(items, todo, {"I_1": "2026-12-02T00:00:00Z"})["issues"] == 7
    # My repositories whose default branch's CI fails, from its last fetch (none after a failed one)
    repos = [{"ci": {"state": "failure"}}, {"ci": {"state": "pending"}}, {"ci": None}, {"ci": {"state": "failure"}}]
    assert totals(items, todo, owned=owned.Owned(repos, "juju35", 1.0))["ci_failing"] == 2
    assert totals(items, todo, owned=owned.Owned(repos, "juju35", 1.0, "http_502"))["ci_failing"] == 0


async def test_todo_counts_all_open_items_under_the_login(hass, github, aioclient_mock: AiohttpClientMocker):

    aioclient_mock.post(
        GRAPHQL_URL,
        json={
            "data": {
                "viewer": {"login": "juju35"},
                "issues": {"issueCount": 42, "nodes": []},
                "pulls": {"issueCount": 7, "nodes": []},
            }
        },
    )
    result = await items.async_owned_todo(hass)
    assert result.totals == {"juju35": {"issues": 42, "pulls": 7}}
    assert items.current_todo(hass) is result
    query = items.build_todo_query("juju35", "pulls")
    assert '"user:juju35 is:open archived:false is:pr -author:juju35 sort:updated-desc"' in query


async def test_caches_forgotten_when_the_token_changes(hass):
    from custom_components.github_card.account import access_token, forget_account
    from custom_components.github_card.const import DOMAIN

    gh = MockConfigEntry(domain="github", data={"access_token": "one"})
    gh.add_to_hass(hass)
    assert access_token(hass, gh) == "one"
    hass.data[DOMAIN]["owned"] = "of account one"
    access_token(hass, gh)
    assert hass.data[DOMAIN]["owned"] == "of account one"
    # Re-authenticated with another token: what the first one fetched is gone
    hass.config_entries.async_update_entry(gh, data={"access_token": "two"})
    assert access_token(hass, gh) == "two"
    assert "owned" not in hass.data[DOMAIN]
    assert "two" not in str(hass.data[DOMAIN]) and "one" not in str(hass.data[DOMAIN].get("token_seen"))
    hass.data[DOMAIN]["items"] = "x"
    forget_account(hass)
    assert "items" not in hass.data[DOMAIN]


async def test_todo_reads_every_page_of_issues(hass, github, aioclient_mock: AiohttpClientMocker):

    node = {"title": "T", "url": "u", "comments": {"totalCount": 0}, "labels": {"nodes": []}}

    def issue(n):
        return {**node, "number": n, "updatedAt": f"2026-12-01T00:00:{n:02d}Z", "author": {"login": "octo"},
                "repository": {"nameWithOwner": "juju35/a"}}  # fmt: skip

    first = {
        "data": {
            "viewer": {"login": "juju35"},
            "issues": {
                "issueCount": 3,
                "pageInfo": {"hasNextPage": True, "endCursor": "c1"},
                "nodes": [issue(1), issue(2)],
            },
            "pulls": {"issueCount": 0, "nodes": []},
        }
    }
    second = {"data": {"issues": {"pageInfo": {"hasNextPage": False, "endCursor": None}, "nodes": [issue(3)]}}}
    rest = {"data": {"pulls": {"issueCount": 0, "nodes": []}, "closed": {"nodes": []}}}
    answers = iter([{"data": {"viewer": {"login": "juju35"}}}, first, second, rest, rest])
    queries = []

    async def answer(method, url, data):
        queries.append(data["query"])
        return AiohttpClientMockResponse(method, url, json=next(answers))

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    result = await items.async_owned_todo(hass)
    assert [i["number"] for i in result.issues] == [3, 2, 1]
    assert result.totals == {"juju35": {"issues": 3, "pulls": 0}}
    assert 'after: "c1"' in queries[2] and "pulls:" not in queries[2]


@pytest.mark.parametrize(("assets", "expected"), [({}, None), ({"card.js": 0}, 0), ({"card.js": 42}, 42)])
async def test_downloads_without_assets(monkeypatch, assets, expected):
    async def page(*args):
        return {"releases": _releases({}, assets)}, None

    monkeypatch.setattr(owned, "_releases_page", page)
    assert (await owned._count_releases(None, "", "owner/card", "v9"))["past"] == expected


async def test_owned_cache_stays_complete_during_refresh(hass, github, aioclient_mock):
    """The totals known so far are in the list before it replaces the former one."""
    _store, seen = await owned._downloads_store(hass)
    seen.update({"juju35/a": 151, "juju35/b": 42})
    aioclient_mock.post(GRAPHQL_URL, json=_page([_node("a"), _node("b")]))
    result = await owned.async_owned(hass, refresh=True)
    assert owned.current_owned(hass) is result
    assert sum(r["stats"]["downloads_total"] for r in result.repositories) == 193


async def test_todo_read_once_by_both_background_fetches(hass, github):
    kept = items.Items(fetched_at=items.time.time() - 10)
    hass.data.setdefault(owned.DOMAIN, {})["owned_todo"] = kept
    assert await items.async_owned_todo(hass, refresh=True, max_age=50) is kept


def test_closed_issues_commented_after_closing():

    query = items.build_todo_query("juju35", "closed")
    assert '"user:juju35 is:closed archived:false is:issue sort:updated-desc"' in query
    assert "recent: comments(last: 10)" in query and "closedAt" in query
    assert "closed:" not in items.build_todo_query("juju35", "issues", after="c1")

    def issue(n, comments, closed="2026-12-01T00:00:00Z"):
        recent = [{"createdAt": at, "url": f"c{n}", "author": {"login": who}} for at, who in comments]
        return {"id": f"I_{n}", "number": n, "title": f"T{n}", "url": f"u{n}", "updatedAt": "2026-12-03T00:00:00Z",
                "author": {"login": "octo"}, "comments": {"totalCount": len(comments)}, "labels": {"nodes": []},
                "closedAt": closed, "repository": {"nameWithOwner": "juju35/a"},
                "recent": {"nodes": recent}}  # fmt: skip

    data = {
        "viewer": {"login": "juju35"},
        "closed": {
            "nodes": [
                issue(1, [("2026-11-30T00:00:00Z", "octo")]),  # commented before closing only
                issue(2, [("2026-12-02T00:00:00Z", "octo")]),  # after closing
                issue(3, [("2026-12-02T00:00:00Z", "octo"), ("2026-12-02T05:00:00Z", "JUJU35")]),  # answered by me
                issue(4, [("2026-12-02T08:00:00Z", None)]),  # a deleted account
                issue(5, []),
                issue(6, [("2026-12-02T00:00:00Z", "octo")], closed=None),
                issue(7, [("2026-12-02T00:00:00Z", "octo"), ("2026-12-02T09:00:00Z", "github-actions")]),  # a bot
                None,
            ]
        },
    }
    data["closed"]["nodes"][6]["recent"]["nodes"][1]["author"]["__typename"] = "Bot"
    closed = items.parse_closed(data)
    # The bot's comment left out: the one before it counts
    assert [i["number"] for i in closed] == [4, 2, 7]
    assert closed[1]["comment"] == {"at": "2026-12-02T00:00:00Z", "author": "octo", "url": "c2"}
    assert closed[1]["closed"] == "2026-12-01T00:00:00Z" and closed[1]["repo"] == "juju35/a"
    assert closed[1]["id"] == "I_2"
    # Without GitHub's id (no stable key for the read mark): left out
    del data["closed"]["nodes"][1]["id"]
    assert [i["number"] for i in items.parse_closed(data)] == [4, 7]


async def test_closed_read_marks_until_a_newer_comment(hass, github, hass_ws_client, aioclient_mock, hass_storage):
    from custom_components.github_card import closed_read
    from custom_components.github_card.const import DOMAIN
    from custom_components.github_card.items import TODO_CACHE, Items

    from .test_init import _setup, _ws

    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    item = {"id": "I_2", "repo": "juju35/a", "number": 2, "comment": {"at": "2026-12-02T00:00:00Z"}}
    hass.data[DOMAIN][TODO_CACHE] = Items([], [], {}, 9e9, closed=[item])
    todo = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/owned_todo"})
    assert todo["result"]["closed"][0]["read"] is False
    at = "2026-12-02T00:00:00Z"
    # Another panel is open: it gets the marks
    other = await hass_ws_client(hass)
    await other.send_json_auto_id({"type": f"{DOMAIN}/subscribe_closed_read"})
    assert (await other.receive_json())["success"] is True
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/closed_read", "issue": "I_2", "at": at})
    assert msg["result"] == {"ok": True}
    assert hass_storage[closed_read.STORAGE_KEY]["data"]["marks"] == {"I_2": at}
    assert (await other.receive_json())["event"] == {"marks": {"I_2": at}}
    todo = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/owned_todo"})
    assert todo["result"]["closed"][0]["read"] is True
    # A newer comment: unread again
    item["comment"] = {"at": "2026-12-05T00:00:00Z"}
    todo = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/owned_todo"})
    assert todo["result"]["closed"][0]["read"] is False
    # Unread by hand
    await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/closed_read", "issue": "I_2", "at": None})
    assert hass_storage[closed_read.STORAGE_KEY]["data"]["marks"] == {}
    bad = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/closed_read", "issue": "a b", "at": None})
    assert bad["success"] is False
    await hass.config_entries.async_unload(entry.entry_id)


async def test_closed_read_loaded_once_by_calls_together(hass, monkeypatch):
    import asyncio

    from custom_components.github_card import closed_read

    class SlowStore:
        """A store whose load takes a while: the second call comes during the first load."""

        def __init__(self, *args):
            pass

        async def async_load(self):
            await asyncio.sleep(0.01)
            return {"marks": {}}

        async def async_save(self, data):
            pass

    monkeypatch.setattr(closed_read, "Store", SlowStore)
    await asyncio.gather(
        closed_read.async_mark(hass, "I_1", "2026-12-01T00:00:00Z"),
        closed_read.async_mark(hass, "I_2", "2026-12-01T00:00:00Z"),
    )
    assert sorted(await closed_read.async_marks(hass)) == ["I_1", "I_2"]


async def test_closed_read_keeps_the_newest_marks(hass):
    from custom_components.github_card import closed_read

    closed_read.MAX_MARKS, old = 2, closed_read.MAX_MARKS
    try:
        for n, at in enumerate(["2026-12-03", "2026-12-01", "2026-12-02"], 1):
            await closed_read.async_mark(hass, f"I_{n}", f"{at}T00:00:00Z")
        assert sorted(await closed_read.async_marks(hass)) == ["I_1", "I_3"]
    finally:
        closed_read.MAX_MARKS = old


def _released_repo(name, tag="v1", head="h1", released="old", **extra):
    release = {"tagName": tag, "name": tag, "url": "u", "tagCommit": {"oid": released}, "releaseAssets": {"nodes": []}}
    target = {"oid": head, "messageHeadline": "x", "url": "u"}
    return _node(name, latestRelease=release, defaultBranchRef={"name": "main", "target": target}, **extra)


def _commits(*rows):
    return [{"sha": sha, "commit": {"message": f"{title}\n\nbody"}} for sha, title in rows]


COMMITS = "https://api.github.com/repos/juju35/{}/commits"
COMPARE = "https://api.github.com/repos/juju35/{}/compare/old...main"


async def test_commits_since_the_latest_release(hass, github, aioclient_mock: AiohttpClientMocker):
    """Down to the commit of the release, newest first; at most four pages; nothing, or a refusal, told apart."""
    session = async_get_clientsession(hass)
    repo = owned.repository(_released_repo("a"))
    aioclient_mock.get(
        COMMITS.format("a"), json=_commits(("h1", "feat: new"), ("h0", "fix: b"), ("old", "chore: c"), ("x", "y"))
    )
    assert await owned._commits_since(session, "t", repo) == {
        "tag": "v1",
        "ahead": 2,
        "commits": [{"title": "feat: new", "sha": "h1"}, {"title": "fix: b", "sha": "h0"}],
    }
    assert aioclient_mock.call_count == 1

    aioclient_mock.clear_requests()
    aioclient_mock.get(COMMITS.format("a"), json=_commits(*((f"s{i}", "fix: x") for i in range(30))))
    aioclient_mock.get(COMPARE.format("a"), json={"merge_base_commit": {"sha": "old"}})
    assert (await owned._commits_since(session, "t", repo))["ahead"] == 120
    assert aioclient_mock.call_count == 5

    aioclient_mock.clear_requests()
    aioclient_mock.get(COMMITS.format("a"), json=_commits(("old", "chore: c")))
    assert await owned._commits_since(session, "t", repo) is None
    aioclient_mock.clear_requests()
    aioclient_mock.get(COMMITS.format("a"), status=403)
    assert await owned._commits_since(session, "t", repo) == "http_403"


async def test_commits_since_a_release_off_the_default_branch(hass, github, aioclient_mock: AiohttpClientMocker):
    """A release tagged on a branch then squashed: from where the branch left the default one, not the whole history."""
    session = async_get_clientsession(hass)
    repo = owned.repository(_released_repo("a"))
    history = _commits(("h1", "ci: new"), ("h0", "chore: squashed"), ("base", "fix: b"), ("x", "feat: first"))

    async def since(**compare):
        aioclient_mock.clear_requests()
        aioclient_mock.get(COMMITS.format("a"), json=history)
        aioclient_mock.get(COMPARE.format("a"), **compare)
        return await owned._commits_since(session, "t", repo)

    found = await since(json={"merge_base_commit": {"sha": "base"}})
    assert (found["ahead"], [c["sha"] for c in found["commits"]]) == (2, ["h1", "h0"])
    assert await since(json={"merge_base_commit": {"sha": "h1"}}) is None
    assert (await since(status=404))["ahead"] == 4  # no common history: every commit
    assert await since(status=502) == "http_502"  # read again next time
    assert await since(exc=TimeoutError()) == "TimeoutError"


async def test_unreleased_asked_only_after_a_change(hass, github, monkeypatch, caplog):
    asked = []

    async def since(_session, _token, repo):
        asked.append(repo["name"].split("/")[1])
        return {
            "tag": "v1",
            "ahead": 1,
            "commits": [{"title": "fix: x", "sha": repo["latest"]["latest_commit"]["sha"]}],
        }

    monkeypatch.setattr(owned, "_commits_since", since)

    async def fetch(*nodes):
        asked.clear()
        repos = [owned.repository(n) for n in nodes]
        pending = owned._known_unreleased(hass, repos)
        before = [bool(r["unreleased"]) for r in repos]
        await owned._read_unreleased(hass, pending)
        return asked[:], before

    # Released at its latest commit, archived, a fork, never released: nothing to ask
    nodes = [
        _released_repo("a"),
        _released_repo("done", head="old"),
        _released_repo("shelved", isArchived=True),
        _released_repo("fork", isFork=True),
        _node("none", defaultBranchRef={"name": "main", "target": None}),
    ]
    assert await fetch(*nodes) == (["a"], [False] * 5)
    # Nothing new, then a new commit (the former ones shown meanwhile), then a new release
    assert await fetch(_released_repo("a")) == ([], [True])
    assert await fetch(_released_repo("a", head="h2")) == (["a"], [True])
    assert await fetch(_released_repo("a", tag="v2", head="h2")) == (["a"], [False])

    # GitHub refuses: said in the log, and asked again next time
    monkeypatch.setattr(owned, "_commits_since", AsyncMock(return_value="http_403"))
    repos = [owned.repository(_released_repo("a", tag="v2", head="h3"))]
    assert await owned._read_unreleased(hass, owned._known_unreleased(hass, repos)) is False
    assert "1 of 1 repositories not read this time: http_403 ×1" in caplog.text
    assert owned._known_unreleased(hass, repos)


async def test_the_list_does_not_wait_for_the_unreleased_commits(hass, github, monkeypatch):
    page = {"viewer": {"login": "juju35", "repositories": {"nodes": [_released_repo("a")]}}}
    monkeypatch.setattr(
        "custom_components.github_card.branches.async_viewer_pages", AsyncMock(return_value=([page], None))
    )
    monkeypatch.setattr(owned, "_count_downloads", AsyncMock())
    answer = asyncio.Event()

    async def since(_session, _token, _repo):
        await answer.wait()
        return {"tag": "v1", "ahead": 1, "commits": [{"title": "fix: x", "sha": "h1"}]}

    monkeypatch.setattr(owned, "_commits_since", since)
    updates = []
    async_dispatcher_connect(hass, SIGNAL_OWNED_UPDATED, callback(lambda: updates.append(1)))
    result = await owned.async_owned(hass)
    assert result.repositories[0]["unreleased"] is None and not updates
    answer.set()
    await hass.async_block_till_done(wait_background_tasks=True)
    assert result.repositories[0]["unreleased"]["ahead"] == 1 and updates == [1]


async def test_account_counters(hass, github, read_account, aioclient_mock: AiohttpClientMocker):
    url = "https://api.github.com/users/juju35"
    counters = {"followers": 128, "following": 34, "public_repos": 190, "public_gists": 3}
    aioclient_mock.get(url, json={"login": "juju35", **counters})
    result = owned.Owned([], "juju35", 1)
    await read_account(hass, result)
    assert result.as_dict()["account"] == counters
    # GitHub does not answer: the former ones
    hass.data[owned.DOMAIN][owned.CACHE] = result
    aioclient_mock.clear_requests()
    aioclient_mock.get(url, status=503)
    after = owned.Owned([], "juju35", 2)
    await read_account(hass, after)
    assert after.account == result.account


def test_a_ci_caught_running_keeps_its_former_result():
    """Failing, running, passing: the notification of the failure is cleared; it is not sent twice either."""
    marks = owned.marks([_ci_repo("a", "failure")])
    marks = owned.marks([_ci_repo("a", "pending")], marks)
    assert [r["name"] for r in owned.ci_news(marks, [_ci_repo("a", "success")])[1]] == ["juju35/a"]
    assert owned.ci_news(marks, [_ci_repo("a", "failure")]) == ([], [])
    # Passing, running, failing: new
    marks = owned.marks([_ci_repo("a", "pending")], owned.marks([_ci_repo("a", "success")]))
    assert len(owned.ci_news(marks, [_ci_repo("a", "failure")])[0]) == 1
    assert owned.marks([_ci_repo("a", "pending")])["juju35/a"][owned.CI] == "pending"


async def test_a_partial_list_forgets_nothing(hass, github, aioclient_mock, monkeypatch, caplog):
    kept = await owned.async_kept(hass)
    kept["downloads"]["juju35/unread"] = {"tag": "v1", "past": 5, "file": "", "at": owned.time.time()}
    monkeypatch.setattr(
        owned, "_count_releases", AsyncMock(return_value={"tag": "v1", "past": 1, "file": "", "at": owned.time.time()})
    )
    page = _page([_node("ha-a", latestRelease=_latest()), None])
    aioclient_mock.post(GRAPHQL_URL, json=page | {"errors": [{"message": "resources"}]})
    await _totals(hass)
    assert "only in part: resources" in caplog.text and set(kept["downloads"]) == {"juju35/unread", "juju35/ha-a"}
    aioclient_mock.clear_requests()
    aioclient_mock.post(GRAPHQL_URL, json=_page([_node("ha-a", latestRelease=_latest("v2"))]))
    await _totals(hass)
    assert set(kept["downloads"]) == {"juju35/ha-a"}


def _todo_github(monkeypatch, answers):
    """GitHub, by the search asked and its page size: ``answers`` gives a body or a refusal; returns what was asked."""
    asked = []

    async def graphql(_session, _token, query):
        kind = next(k for k in ("issues", "pulls", "closed") if f"{k}: search(" in query)
        size = int(query.split("type: ISSUE, first: ")[1].split(",")[0].split(")")[0])
        asked.append((kind, size))
        found = answers(kind, size)
        return found if found is not None else {"data": {kind: {"issueCount": 1, "nodes": [_todo_node(kind)]}}}

    monkeypatch.setattr(items, "async_account_login", AsyncMock(return_value="juju35"))
    monkeypatch.setattr(items, "_graphql", graphql)
    return asked


def _todo_node(kind, number=1):
    return {"id": f"{kind}{number}", "number": number, "author": {"login": "octo"}, "title": kind,
            "updatedAt": "2026-12-01T00:00:00Z", "repository": {"nameWithOwner": "juju35/a"}}  # fmt: skip


COSTLY = {"data": None, "errors": [{"type": "RESOURCE_LIMITS_EXCEEDED", "message": "resources"}]}


async def test_todo_asks_for_less_when_too_costly(hass, github, monkeypatch):
    empty = {"data": {"issues": {"nodes": [{}, None]}}, "errors": COSTLY["errors"]}
    asked = _todo_github(
        monkeypatch, lambda kind, size: {100: COSTLY, 40: empty}.get(size) if kind == "issues" else None
    )
    todo = await items.async_owned_todo(hass, refresh=True)
    assert asked == [("issues", 100), ("issues", 40), ("issues", 10), ("pulls", 30), ("closed", 50)]
    assert len(todo.issues) == 1 and todo.error is None and not todo.failed


async def test_todo_keeps_the_issues_without_the_pull_requests(hass, github, monkeypatch, caplog):
    _todo_github(monkeypatch, lambda kind, _size: COSTLY if kind == "pulls" else None)
    todo = await items.async_owned_todo(hass, refresh=True)
    assert len(todo.issues) == 1 and todo.error is None
    assert todo.failed == {"pulls": "graphql: resources"} and todo.unread == ["pulls"]
    assert "search pulls of my repositories (0 read): graphql: resources" in caplog.text
    # Read once, then refused: the former ones stay, with their count, and their age for the issues
    _todo_github(monkeypatch, lambda _kind, _size: None)
    before = await items.async_owned_todo(hass, refresh=True)
    assert not before.failed and not before.unread
    before.fetched_at -= 100
    _todo_github(monkeypatch, lambda kind, _size: COSTLY if kind == "issues" else None)
    todo = await items.async_owned_todo(hass, refresh=True)
    assert len(todo.issues) == 1 and todo.totals == {"juju35": {"issues": 1, "pulls": 1}}
    assert todo.fetched_at == before.fetched_at and not todo.unread


async def test_todo_not_read_at_all_is_an_error(hass, github, monkeypatch):
    _todo_github(monkeypatch, lambda _kind, _size: COSTLY)
    assert (await items.async_owned_todo(hass, refresh=True)).error == "graphql: resources"
    assert items.current_todo(hass) is None


async def test_todo_waits_when_github_limits_the_requests(hass, github, monkeypatch):
    _todo_github(monkeypatch, lambda _kind, _size: None)
    await items.async_owned_todo(hass, refresh=True)
    refused = items.Refused("http_403")
    refused.wait = 300
    asked = _todo_github(monkeypatch, lambda _kind, _size: refused)
    todo = await items.async_owned_todo(hass, refresh=True)
    assert todo.error == "http_403" and 290 < todo.retry_at - items.time.time() <= 300
    assert asked == [("issues", 100)]
    # Asked again too soon: GitHub is left alone, the former list stays
    todo = await items.async_owned_todo(hass, refresh=True)
    assert len(asked) == 1 and todo.error == "http_403" and len(todo.issues) == 1
    assert items.current_todo(hass).error is None
    # Once the wait is over
    hass.data[owned.DOMAIN][items.TODO_WAIT] = (items.time.time() - 1, "http_403")
    asked = _todo_github(monkeypatch, lambda _kind, _size: None)
    todo = await items.async_owned_todo(hass, refresh=True)
    assert len(asked) == 3 and todo.error is None and todo.retry_at is None


async def test_todo_limited_halfway_keeps_what_was_read(hass, github, monkeypatch):
    limited = {"errors": [{"type": "RATE_LIMITED", "message": "limit"}]}
    asked = _todo_github(monkeypatch, lambda kind, _size: limited if kind == "pulls" else None)
    todo = await items.async_owned_todo(hass, refresh=True)
    assert [kind for kind, _size in asked] == ["issues", "pulls"]
    assert len(todo.issues) == 1 and set(todo.failed) == {"pulls", "closed"} and todo.retry_at


@pytest.mark.parametrize(
    ("headers", "low", "high"),
    [
        ({"Retry-After": "120"}, 120, 120),
        ({"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "99999999999"}, 3600, 3600),
        ({"X-RateLimit-Remaining": "0"}, 60, 60),
        ({"Retry-After": "soon"}, 60, 60),
        ({}, 60, 60),
    ],
)
async def test_how_long_github_asks_to_wait(hass, aioclient_mock, headers, low, high):
    aioclient_mock.post(GRAPHQL_URL, status=403, headers=headers)
    why = await items._graphql(async_get_clientsession(hass), "t", "q")
    assert why == "http_403" and low <= why.wait <= high


async def test_the_stored_data_goes_with_the_integration(hass, hass_storage):
    from custom_components.github_card import kept

    keys = ["github_card.owned", "github_card.downloads", "github_card.closed_read"]
    for key in keys:
        hass_storage[key] = {"version": 1, "key": key, "data": {}}
    await kept.async_kept(hass)
    kept.async_save(hass, None)
    await kept.async_remove(hass)
    await hass.async_block_till_done()
    assert not set(keys) & set(hass_storage)


async def test_a_search_cut_short_is_said_in_the_log(hass, monkeypatch, caplog):
    page = {"hasNextPage": True, "endCursor": "c"}
    data = {"issues": {"nodes": [{"number": 1}], "pageInfo": page}}
    monkeypatch.setattr(items, "_answer", AsyncMock(return_value={"data": None, "errors": [{"message": "resources"}]}))
    await items._more_nodes(hass, "t", data, "issues", lambda _after: "q", 3)
    assert len(data["issues"]["nodes"]) == 1
    assert "only the first 1 results of the search issues: graphql: resources" in caplog.text
