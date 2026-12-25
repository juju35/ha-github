"""Branches of the token user's repositories: the GraphQL pages, the cache, and deleting branches."""

import re
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker, AiohttpClientMockResponse

from custom_components.github_card import branches as br
from custom_components.github_card.const import DOMAIN

API = "https://api.github.com"


def _page(repos, has_next=False, cursor=None):
    return {
        "data": {
            "viewer": {
                "login": "juju35",
                "repositories": {
                    "pageInfo": {"hasNextPage": has_next, "endCursor": cursor},
                    "nodes": repos,
                },
            }
        }
    }


def _repo(name, default, refs):
    return {
        "nameWithOwner": f"juju35/{name}",
        "defaultBranchRef": {"name": default},
        "refs": {
            "totalCount": len(refs),
            "nodes": [
                {
                    "name": ref,
                    "target": {"committedDate": date},
                    "associatedPullRequests": {
                        "nodes": [{"number": pr, "url": f"https://github.com/juju35/{name}/pull/{pr}"}] if pr else []
                    },
                }
                for ref, date, pr in refs
            ],
        },
    }


@pytest.fixture
def github(hass):
    gh = MockConfigEntry(domain="github", data={"access_token": "x"})
    gh.add_to_hass(hass)
    return gh


@pytest.fixture
def entry(hass):
    entry = MockConfigEntry(domain=DOMAIN, title="GitHub Card", data={}, options={})
    entry.add_to_hass(hass)
    return entry


@pytest.fixture
def no_states(monkeypatch):
    """Without the query telling the merged branches apart, for the tests of the ones before it."""
    monkeypatch.setattr(br, "_states", AsyncMock())


def test_parse_leaves_out_default_branches_oldest_first():
    pages = [
        _page(
            [_repo("ha-a", "main", [("main", "2026-11-20T00:00:00Z", None), ("feat/x", "2026-11-10T00:00:00Z", 12)])]
        ),
        _page([_repo("ha-b", "master", [("old", "2026-01-02T00:00:00Z", None)]), None]),
    ]
    found, repos, login = br.parse([p["data"] for p in pages])
    assert login == "juju35" and repos == 2
    assert [(b["repo"], b["branch"]) for b in found] == [("juju35/ha-b", "old"), ("juju35/ha-a", "feat/x")]
    assert found[1]["pr"] == {"number": 12, "url": "https://github.com/juju35/ha-a/pull/12"}
    assert found[0]["pr"] is None and found[0]["default"] == "master"


@pytest.mark.usefixtures("no_states")
async def test_branches_paginated_then_cached(hass, github, aioclient_mock: AiohttpClientMocker):
    aioclient_mock.post(
        br.GRAPHQL_URL,
        json=_page([_repo("ha-a", "main", [("dev", "2026-10-01T00:00:00Z", None)])], has_next=False),
    )
    result = await br.async_branches(hass)
    assert result.error is None and [b["branch"] for b in result.branches] == ["dev"]
    await br.async_branches(hass)
    assert aioclient_mock.call_count == 1
    await br.async_branches(hass, refresh=True)
    assert aioclient_mock.call_count == 2


async def test_an_older_list_will_do_for_the_badge(hass, github, aioclient_mock: AiohttpClientMocker):
    aioclient_mock.post(br.GRAPHQL_URL, json=_page([_repo("ha-a", "main", [("dev", "2026-10-01T00:00:00Z", None)])]))
    (await br.async_branches(hass, refresh=True)).fetched_at -= 1800
    asked = aioclient_mock.call_count
    await br.async_branches(hass, max_age=3600)
    assert aioclient_mock.call_count == asked
    await br.async_branches(hass)
    assert aioclient_mock.call_count > asked


async def test_branches_errors(hass, aioclient_mock: AiohttpClientMocker):
    assert (await br.async_branches(hass)).error == "github_not_configured"
    MockConfigEntry(domain="github", data={"access_token": "x"}).add_to_hass(hass)
    aioclient_mock.post(br.GRAPHQL_URL, status=401)
    result = await br.async_branches(hass, refresh=True)
    assert result.error == "http_401"
    # The panel is told, or it would show that there are no branches
    assert result.as_dict()["error"] == "http_401"


async def test_delete_branches_with_gh(hass, github, aioclient_mock: AiohttpClientMocker):
    aioclient_mock.post(
        br.GRAPHQL_URL,
        json=_page(
            [
                _repo(
                    "ha-a",
                    "main",
                    [
                        ("feat/x", "2026-10-01T00:00:00Z", None),
                        ("gone", "2026-10-01T00:00:00Z", None),
                        ("locked", "2026-10-01T00:00:00Z", None),
                    ],
                )
            ]
        ),
    )
    await br.async_branches(hass)

    async def api(*args):
        path = args[-1]
        if path.endswith("/gone"):
            return "gh: Reference does not exist (HTTP 422)"
        if path.endswith("/locked"):
            return "gh: Resource not accessible (HTTP 403)"
        return None

    calls = AsyncMock(side_effect=api)
    with (
        patch.object(br.gh_cli, "async_status", AsyncMock(return_value={"installed": True, "authenticated": True})),
        patch.object(br.gh_cli, "async_api", calls),
    ):
        result = await br.async_delete(
            hass,
            [
                {"repo": "juju35/ha-a", "branch": "feat/x"},
                {"repo": "juju35/ha-a", "branch": "gone"},
                {"repo": "juju35/ha-a", "branch": "locked"},
                {"repo": "juju35/ha-z", "branch": "develop"},
                {"repo": "juju35/ha-a", "branch": "main"},
                {"repo": "juju35/ha-b", "branch": "master"},
                {"repo": "juju35/ha-a", "branch": "../x"},
            ],
        )
    by = {r["branch"]: r for r in result["results"]}
    assert by["feat/x"]["ok"] and by["gone"]["ok"]
    assert by["develop"]["error"] == "not_listed"
    assert by["locked"]["error"] == "gh: Resource not accessible (HTTP 403)"
    assert by["main"]["error"] == "default_branch" and by["master"]["error"] == "default_branch"
    assert by["../x"]["error"] == "invalid"
    assert ("--method", "DELETE", "repos/juju35/ha-a/git/refs/heads/feat/x") in [c.args for c in calls.await_args_list]
    assert calls.await_count == 3  # never for the default, unlisted or invalid branches
    # The deleted ones leave the cached list
    assert [b["branch"] for b in hass.data[DOMAIN][br.CACHE].branches] == ["locked"]


async def test_delete_needs_gh(hass, github):
    with patch.object(br.gh_cli, "async_status", AsyncMock(return_value={"installed": False, "authenticated": False})):
        assert await br.async_delete(hass, [{"repo": "juju35/ha-a", "branch": "x"}]) == {
            "ok": False,
            "error": "gh_missing",
        }
    with patch.object(br.gh_cli, "async_status", AsyncMock(return_value={"installed": True, "authenticated": False})):
        result = await br.async_delete(hass, [{"repo": "juju35/ha-a", "branch": "x"}])
    assert result["error"] == "gh_not_authenticated"


async def test_panel_commands(hass, entry, github, hass_ws_client, aioclient_mock: AiohttpClientMocker):
    assert await async_setup_component(hass, "lovelace", {})
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    aioclient_mock.post(br.GRAPHQL_URL, json=_page([_repo("ha-a", "main", [("dev", "2026-10-01T00:00:00Z", None)])]))
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/branches", "refresh": True})
    msg = await client.receive_json()
    assert msg["result"]["branches"][0]["branch"] == "dev"
    await client.send_json_auto_id({"type": f"{DOMAIN}/update_settings", "branch_age_days": 30})
    msg = await client.receive_json()
    assert msg["result"]["settings"]["branch_age_days"] == 30
    await client.send_json_auto_id({"type": f"{DOMAIN}/update_settings", "ai_prompt_rules": "My rules"})
    msg = await client.receive_json()
    assert msg["result"]["settings"]["ai_prompt_rules"] == "My rules"
    assert msg["result"]["settings"]["ai_prompt_issues"] == ""
    await client.send_json_auto_id({"type": f"{DOMAIN}/update_settings", "ai_prompt_rules": "x" * 4001})
    assert not (await client.receive_json())["success"]
    await client.send_json_auto_id({"type": f"{DOMAIN}/delete_branches", "branches": []})
    msg = await client.receive_json()
    assert not msg["success"]


def _ref(name, date, author=None, pr=None, repo="r"):
    return {
        "name": name,
        "target": {"committedDate": date, "author": {"user": {"login": author} if author else None}},
        "associatedPullRequests": {
            "nodes": [{"number": pr, "url": f"https://github.com/juju35/{repo}/pull/{pr}"}] if pr else []
        },
    }


def test_a_fork_keeps_only_my_branches():
    fork = {
        "nameWithOwner": "juju35/core",
        "isFork": True,
        "defaultBranchRef": {"name": "dev"},
        "refs": {
            "pageInfo": {"hasNextPage": False},
            "nodes": [
                _ref("dev", "2026-12-01T00:00:00Z", "octo"),
                _ref("rc", "2026-12-01T00:00:00Z", "octo"),  # the upstream project's
                _ref("fix/mine", "2026-11-01T00:00:00Z", "JUJU35"),  # my last commit
                _ref("feat/pr", "2026-10-01T00:00:00Z", "octo", pr=7),  # my open pull request from it
                _ref("orphan", "2026-10-01T00:00:00Z"),  # no GitHub account behind the commit
            ],
        },
    }
    own = _repo("ha-a", "main", [("other", "2026-09-01T00:00:00Z", None)])
    found, repos, _ = br.parse([_page([fork, own])["data"]])
    assert repos == 2
    assert [(b["repo"], b["branch"]) for b in found] == [
        ("juju35/ha-a", "other"),
        ("juju35/core", "feat/pr"),
        ("juju35/core", "fix/mine"),
    ]


@pytest.mark.usefixtures("no_states")
async def test_more_than_100_branches_are_all_read(hass, github, aioclient_mock: AiohttpClientMocker):
    from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMockResponse

    big = _repo("ha-a", "main", [(f"b{n:03d}", "2026-10-01T00:00:00Z", None) for n in range(100)])
    big["refs"]["pageInfo"] = {"hasNextPage": True, "endCursor": "c1"}
    more = {
        "data": {"r0": {"refs": {"pageInfo": {"hasNextPage": False}, "nodes": [_ref("b100", "2026-10-02T00:00:00Z")]}}}
    }
    answers = iter([_page([big]), more])
    queries = []

    async def answer(method, url, data):
        queries.append(data["query"])
        return AiohttpClientMockResponse(method, url, json=next(answers))

    aioclient_mock.post(br.GRAPHQL_URL, side_effect=answer)
    result = await br.async_branches(hass)
    assert len(result.branches) == 101 and result.branches[-1]["branch"] == "b100"
    assert result.partial is False and "raw" not in result.as_dict()
    assert 'after: "c1"' in queries[-1] and 'repository(owner: "juju35", name: "ha-a")' in queries[-1]


async def test_branches_read_in_part_are_flagged(hass, github, aioclient_mock: AiohttpClientMocker):
    page = _page([_repo("ha-a", "main", [("dev", "2026-10-01T00:00:00Z", None)]), None])
    page["errors"] = [{"message": "Something went wrong while executing your query"}]
    aioclient_mock.post(br.GRAPHQL_URL, json=page)
    result = await br.async_branches(hass)
    assert result.error is None and result.partial is True and [b["branch"] for b in result.branches] == ["dev"]


def _fork(refs, cursor=None):
    return {
        "nameWithOwner": "juju35/core",
        "isFork": True,
        "parent": {"nameWithOwner": "home-assistant/core"},
        "defaultBranchRef": {"name": "dev"},
        "refs": {"pageInfo": {"hasNextPage": bool(cursor), "endCursor": cursor}, "nodes": refs},
    }


def _answering(aioclient_mock, answers):
    from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMockResponse

    queries = []
    answers = iter(answers)

    async def answer(method, url, data):
        queries.append(data["query"])
        status, body = next(answers)
        return AiohttpClientMockResponse(method, url, status=status, json=body)

    aioclient_mock.post(br.GRAPHQL_URL, side_effect=answer)
    return queries


@pytest.mark.usefixtures("no_states")
async def test_a_fork_branch_named_as_upstream_is_not_mine(hass, github, aioclient_mock: AiohttpClientMocker):
    fork = _fork([_ref("rc", "2026-10-01T00:00:00Z", "juju35"), _ref("fix/mine", "2026-10-01T00:00:00Z", "juju35")])
    # The upstream project has a branch "rc" (my contribution merged on it), not "fix/mine"
    queries = _answering(
        aioclient_mock,
        [(200, _page([fork])), (200, {"data": {"u0": {"ref": {"name": "rc"}}, "u1": {"ref": None}}})],
    )
    result = await br.async_branches(hass)
    assert [b["branch"] for b in result.branches] == ["fix/mine"] and result.partial is False
    assert 'repository(owner: "home-assistant", name: "core")' in queries[-1]
    assert 'ref(qualifiedName: "refs/heads/rc")' in queries[-1]


@pytest.mark.usefixtures("no_states")
async def test_follow_ups_asked_again_on_a_server_error_and_survive_bad_answers(
    hass, github, aioclient_mock: AiohttpClientMocker
):
    big = _repo("ha-a", "main", [("b1", "2026-10-01T00:00:00Z", None)])
    big["refs"]["pageInfo"] = {"hasNextPage": True, "endCursor": "c1"}
    more = {
        "data": {"r0": {"refs": {"pageInfo": {"hasNextPage": False}, "nodes": [_ref("b2", "2026-10-02T00:00:00Z")]}}}
    }
    _answering(aioclient_mock, [(200, _page([big])), (502, {}), (200, more)])
    result = await br.async_branches(hass)
    assert [b["branch"] for b in result.branches] == ["b1", "b2"] and result.partial is False
    # A malformed answer: the list stays, flagged incomplete
    aioclient_mock.clear_requests()
    _answering(aioclient_mock, [(200, _page([big])), (200, ["not", "an", "object"])])
    result = await br.async_branches(hass, refresh=True)
    assert result.error is None and [b["branch"] for b in result.branches] == ["b1"] and result.partial is True


async def test_a_fork_beyond_the_cap_is_not_flagged(hass, github, aioclient_mock: AiohttpClientMocker, monkeypatch):
    monkeypatch.setattr(br, "REF_PAGES", 1)
    fork = _fork([_ref("dev", "2026-12-01T00:00:00Z", "octo")], cursor="c1")
    page2 = {"data": {"r0": {"refs": {"pageInfo": {"hasNextPage": True, "endCursor": "c2"}, "nodes": []}}}}
    _answering(aioclient_mock, [(200, _page([fork])), (200, page2)])
    result = await br.async_branches(hass)
    assert result.partial is False


async def test_follow_ups_run_side_by_side(hass, github, aioclient_mock: AiohttpClientMocker, monkeypatch):
    import asyncio

    from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMockResponse

    monkeypatch.setattr(br, "REF_BATCH", 1)
    repos = []
    for name in ("ha-a", "ha-b"):
        repo = _repo(name, "main", [("x", "2026-10-01T00:00:00Z", None)])
        repo["refs"]["pageInfo"] = {"hasNextPage": True, "endCursor": "c1"}
        repos.append(repo)
    running = {"now": 0, "most": 0}

    async def answer(method, url, data):
        if "viewer" in data["query"]:
            return AiohttpClientMockResponse(method, url, json=_page(repos))
        running["now"] += 1
        running["most"] = max(running["most"], running["now"])
        await asyncio.sleep(0.01)
        running["now"] -= 1
        empty = {"pageInfo": {"hasNextPage": False}, "nodes": []}
        return AiohttpClientMockResponse(method, url, json={"data": {"r0": {"refs": empty}}})

    aioclient_mock.post(br.GRAPHQL_URL, side_effect=answer)
    await br.async_branches(hass)
    assert running["most"] == 2


def _state(tip="t1", pulls=(), ahead=3, compared="t1", base="main"):
    return {
        "ref": {
            "target": {"oid": tip},
            "associatedPullRequests": {
                "nodes": [
                    {
                        "number": number,
                        "url": f"https://github.com/juju35/a/pull/{number}",
                        "headRefOid": head,
                        "baseRefName": into,
                        "isCrossRepository": cross,
                    }
                    for number, head, into, cross in pulls
                ]
            },
        },
        "defaultBranchRef": {"name": base, "compare": {"aheadBy": ahead, "headTarget": {"oid": compared}}},
    }


@pytest.mark.parametrize(
    ("node", "state", "number"),
    [
        # Squashed: its commits are not on main, its last one is the one merged
        (_state(pulls=[(12, "t1", "main", False)]), "merged", 12),
        # The name was used before: the pull request of this very commit is the one that counts
        (_state(pulls=[(20, "old", "main", False), (12, "t1", "main", False)]), "merged", 12),
        (_state(pulls=[(12, "old", "main", False)]), "since", 12),
        (_state(pulls=[(12, "old", "main", False)], ahead=0), "contained", None),
        (_state(ahead=0), "contained", None),
        (_state(), "unmerged", None),
        # Merged into another branch than the default one: not there yet; from a fork, into the upstream project
        (_state(pulls=[(12, "t1", "develop", False)]), "unmerged", None),
        (_state(pulls=[(12, "t1", "develop", True)]), "merged", 12),
        # Another commit was compared (a tag of that name, a push meanwhile): never said to be on main
        (_state(ahead=0, compared="other"), None, None),
        ({"ref": None, "defaultBranchRef": None}, None, None),
        # Its pull requests were not read: not said to be unmerged
        ({**_state(), "ref": {"target": {"oid": "t1"}, "associatedPullRequests": None}}, None, None),
        ({**_state(), "defaultBranchRef": {"name": "main", "compare": None}}, None, None),
        (None, None, None),
    ],
)
def test_branch_state(node, state, number):
    result = br.branch_state(node)
    assert result["state"] == state
    assert (result["merged_pr"] or {}).get("number") == number


async def test_branches_are_told_apart(hass, github, aioclient_mock: AiohttpClientMocker, monkeypatch):
    monkeypatch.setattr(br, "STATE_BATCH", 1)
    refs = [(name, f"2026-10-0{i}T00:00:00Z", None) for i, name in enumerate(("a", 'b"x', "c"), 1)]
    answers = {"refs/heads/a": _state(pulls=[(12, "t1", "main", False)]), 'refs/heads/b\\"x': _state(ahead=0)}

    async def post(_session, _token, query):
        assert query.count("compare(") == 1
        return next(({"b0": node} for ref, node in answers.items() if ref in query), None)

    aioclient_mock.post(br.GRAPHQL_URL, json=_page([_repo("ha-a", "main", refs)]))
    monkeypatch.setattr(br, "_post", post)
    result = await br.async_branches(hass)
    # A query that failed leaves its branches unknown, the others are told apart
    assert [b["state"] for b in result.branches] == ["merged", "contained", None]
    assert result.error is None


async def test_branches_graphql_leaves_out_are_asked_of_rest(hass, aioclient_mock: AiohttpClientMocker):
    limits = {"data": {"b0": None}, "errors": [{"message": "Resource limits for this query exceeded."}]}
    aioclient_mock.post(br.GRAPHQL_URL, json=limits)

    def rest(repo, sha, head, ahead, pulls, parent=None):
        aioclient_mock.get(
            f"{API}/repos/{repo}/compare/main...{sha}?per_page=1&page=2",
            **({"status": 502} if ahead is None else {"json": {"ahead_by": ahead}}),
        )
        aioclient_mock.get(
            f"{API}/repos/{parent or repo}/pulls?state=closed&head=me%3A{head}&per_page=10",
            **({"status": 502} if pulls is None else {"json": pulls}),
        )

    def pull(number, sha, merged="2026-12-01T00:00:00Z", base="main"):
        url = f"https://github.com/me/x/pull/{number}"
        return {"number": number, "html_url": url, "merged_at": merged, "head": {"sha": sha}, "base": {"ref": base}}

    rest("me/x", "s1", "feat%2Fa", 3, [pull(9, "s1")])
    rest("me/x", "s2", "closed", 2, [pull(8, "s2", merged=None)])
    rest("me/x", "s3", "same", 0, [])
    rest("me/x", "s4", "unread", 2, None)
    rest("me/fork", "s5", "up", 1, [pull(7, "s5", base="develop")], parent="them/fork")
    rows = [
        {"repo": "me/x", "branch": name, "default": "main", "sha": sha}
        for name, sha in (("feat/a", "s1"), ("closed", "s2"), ("same", "s3"), ("unread", "s4"))
    ]
    rows.append({"repo": "me/fork", "branch": "up", "default": "main", "sha": "s5", "parent": "them/fork"})
    await br._states(hass, "t", rows)
    assert [b["state"] for b in rows] == ["merged", "unmerged", "contained", None, "merged"]
    assert rows[0]["merged_pr"] == {"number": 9, "url": "https://github.com/me/x/pull/9"}


async def test_states_asked_again_only_after_a_move(hass, monkeypatch):
    asked = []

    async def states(_hass, _token, found):
        asked.append([b["branch"] for b in found])
        for b in found:
            b.update({"state": None if b["branch"] == "odd" else "unmerged", "merged_pr": None, "ahead": 1})

    monkeypatch.setattr(br, "_states", states)

    async def fetch(head="h1", tip="t1", fork=False):
        refs = [{"name": n, "target": {"oid": tip if n == "a" else "t9"}} for n in ("a", "b", "odd")]
        repo = {"name": "me/x", "default": "main", "head": head, "fork": fork, "refs": refs}
        rows = [{"repo": "me/x", "branch": n} for n in ("a", "b", "odd")]
        await br._known_states(hass, "t", rows, br._marks([repo]))
        assert [r["state"] for r in rows] == ["unmerged", "unmerged", None]
        return asked.pop()

    assert await fetch() == ["a", "b", "odd"]
    # Told apart once; the one GitHub did not tell is asked again
    assert await fetch() == ["odd"]
    assert await fetch(tip="t2") == ["a", "odd"]
    assert await fetch(tip="t2", head="h2") == ["a", "b", "odd"]
    assert await fetch(tip="t2", head="h2", fork=True) == ["a", "b", "odd"]


async def test_every_branch_beyond_the_first_twenty_is_read(hass, aioclient_mock: AiohttpClientMocker, monkeypatch):
    MockConfigEntry(domain="github", data={"access_token": "x"}).add_to_hass(hass)
    sizes = {"big": 245, "mid": 21, "edge": 20, "small": 3}
    asked = []

    def refs(name, start, first):
        end = min(sizes[name], start + first)
        nodes = [{"name": f"b{i}", "target": {"oid": f"{name}{i}"}} for i in range(start, end)]
        return {"pageInfo": {"hasNextPage": end < sizes[name], "endCursor": str(end)}, "nodes": nodes}

    async def answer(method, url, data):
        query = data["query"]
        asked.append(query)
        if "viewer" in query:
            first = int(re.search(r'refs/heads/", first: (\d+)', query)[1])
            default = {"name": "main", "target": {"oid": "h"}}
            repos = [
                {"nameWithOwner": f"me/{n}", "defaultBranchRef": default, "refs": refs(n, 0, first)} for n in sizes
            ]
            return AiohttpClientMockResponse(method, url, json=_page(repos))
        found = re.findall(r'(r\d+): repository\(owner: "me", name: "(\w+)"\).*?after: "(\d+)"', query)
        return AiohttpClientMockResponse(
            method, url, json={"data": {alias: {"refs": refs(n, int(after), 100)} for alias, n, after in found}}
        )

    aioclient_mock.post(br.GRAPHQL_URL, side_effect=answer)
    monkeypatch.setattr(br, "_rest_node", AsyncMock(return_value={}))
    result = await br.async_branches(hass)
    read = {n: {b["branch"] for b in result.branches if b["repo"] == f"me/{n}"} for n in sizes}
    assert {n: len(b) for n, b in read.items()} == sizes and len(result.branches) == sum(sizes.values())
    # The list, then three rounds for the biggest one; the other queries tell the merged branches apart
    assert not result.partial and sum("compare(" not in q for q in asked) == 4


async def test_a_branch_pushed_since_it_was_listed_is_not_deleted(hass, github, monkeypatch):
    names = ("same", "pushed", "gone", "seen")
    rows = [{"repo": "me/x", "branch": n, "default": "main", "sha": "a" * 40} for n in names]
    hass.data.setdefault(DOMAIN, {})[br.CACHE] = br.Branches(rows, "me", 1, 1.0)
    tips = {"same": ("a" * 40, None), "pushed": ("b" * 40, None), "gone": ("", "Not Found (HTTP 404)")}
    # The panel showed an older commit than the list the integration keeps now
    tips["seen"] = ("a" * 40, None)
    monkeypatch.setattr(br.gh_cli, "async_status", AsyncMock(return_value={"installed": True, "authenticated": True}))
    monkeypatch.setattr(br.gh_cli, "async_read", AsyncMock(side_effect=lambda path, *_: tips[path.split("/")[-1]]))
    deleted = AsyncMock(return_value=None)
    monkeypatch.setattr(br.gh_cli, "async_api", deleted)
    targets = [{"repo": "me/x", "branch": n} for n in names]
    targets[3]["sha"] = "c" * 40
    results = (await br.async_delete(hass, targets))["results"]
    assert {r["branch"]: r.get("error") for r in results} == {
        "same": None,
        "pushed": "moved",
        "gone": None,
        "seen": "moved",
    }
    deleted.assert_awaited_once_with("--method", "DELETE", "repos/me/x/git/refs/heads/same")
