"""The GitHub Actions runs under way of my repositories: found, followed with one query, their jobs, cancelled."""

import json
from unittest.mock import AsyncMock

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker, AiohttpClientMockResponse

from custom_components.github_card import gh_cli, runs
from custom_components.github_card.branches import GRAPHQL_URL


def _suite(run, status="IN_PROGRESS", workflow="Validate", event="PUSH"):
    data = {"databaseId": run, "url": f"u{run}", "event": event.lower(), "createdAt": f"2026-01-01T00:00:{run:02}Z"}
    return {"status": status, "createdAt": None, "workflowRun": data | {"workflow": {"name": workflow}}}


def _commit(title, *suites):
    return {"messageHeadline": title, "checkSuites": {"nodes": list(suites)}}


def _repo(name, *commits):
    ref = {"name": "main", "target": {"history": {"nodes": list(commits)}}}
    return {"id": f"R_{name}", "nameWithOwner": f"juju35/{name}", "defaultBranchRef": ref}


def _pull(number, *suites):
    repo = {"nameWithOwner": "juju35/a"}
    commits = {"nodes": [{"commit": _commit("wip", *suites)}]}
    return {"id": f"P_{number}", "number": number, "title": "A pull", "headRefName": "f", "repository": repo} | {
        "commits": commits
    }


@pytest.fixture
def github(hass):
    MockConfigEntry(domain="github", data={"access_token": "x"}).add_to_hass(hass)


@pytest.fixture
def gh(monkeypatch):
    monkeypatch.setattr(gh_cli, "async_status", AsyncMock(return_value={"installed": True, "authenticated": True}))
    api = AsyncMock(return_value=None)
    monkeypatch.setattr(gh_cli, "async_api", api)
    return api


@pytest.fixture
def asked(aioclient_mock: AiohttpClientMocker):
    """The queries asked; the answers are taken from ``asked.answers``."""

    class Asked(list):
        def __init__(self):
            super().__init__()
            self.answers = []

    seen = Asked()

    async def answer(method, url, data):
        seen.append(data["query"])
        return AiohttpClientMockResponse(method, url, json={"data": seen.answers.pop(0)})

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    return seen


def test_parse_the_runs_that_are_not_over():
    other = {"status": "QUEUED", "createdAt": None, "workflowRun": None}  # another application's: some never end
    found, ids = runs.parse(
        [
            _repo(
                "a",
                _commit("ci: x", _suite(5, "COMPLETED"), other),
                _commit("fix: y (1.2.3)", _suite(3, "QUEUED", "Release")),
            ),
            _repo("quiet", _commit("docs: z", _suite(6, "COMPLETED"))),
            {"id": "R_empty", "nameWithOwner": "juju35/empty", "defaultBranchRef": None},
            None,
            _pull(7, _suite(2, event="PULL_REQUEST"), _suite(3)),
        ]
    )
    assert ids == ["R_a", "P_7"]
    # Oldest first; one seen on both the branch and the pull request is listed once
    assert [(r["id"], r["status"], r["pr"], r["release"], r["version"], r["title"]) for r in found] == [
        (2, "in_progress", 7, False, None, "A pull"),
        (3, "queued", None, True, "v1.2.3", "fix: y (1.2.3)"),
    ]


async def test_found_then_followed_with_one_query(hass, github, asked, monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(runs.time, "time", lambda: now[0])

    def search(*nodes, pulls=()):
        page = {"pageInfo": {"hasNextPage": False}, "nodes": list(nodes)}
        return [{"viewer": {"login": "juju35", "repositories": page}}, {"search": {"nodes": list(pulls)}}]

    asked.answers = search(_repo("a", _commit("x", _suite(1))), _repo("b"), pulls=[_pull(7, _suite(2))])
    assert [r["id"] for r in (await runs.async_runs(hass)).runs] == [1, 2]
    assert len(asked) == 2 and "user:juju35" in asked[1]
    # Another browser just after: shared
    now[0] += 5
    await runs.async_runs(hass)
    assert len(asked) == 2
    # Followed: what has runs only, in one query; not from another tab
    now[0] += 30
    await runs.async_runs(hass, follow=False)
    assert len(asked) == 2
    asked.answers = [{"nodes": [_repo("a", _commit("x", _suite(1, "COMPLETED"))), _pull(7, _suite(2))]}]
    assert [r["id"] for r in (await runs.async_runs(hass)).runs] == [2]
    assert len(asked) == 3 and json.dumps(["R_a", "P_7"]) in asked[2]
    # Searched again after two minutes, then nothing to follow
    now[0] += 120
    asked.answers = search(_repo("a"))
    assert (await runs.async_runs(hass)).runs == []
    now[0] += 40
    await runs.async_runs(hass)
    assert len(asked) == 5


async def test_a_failed_search_keeps_the_former_runs(hass, github, aioclient_mock: AiohttpClientMocker):
    hass.data.setdefault(runs.DOMAIN, {})["runs"] = runs.Runs([{"id": 1}], 1.0)
    aioclient_mock.post(GRAPHQL_URL, status=403)
    result = await runs.async_runs(hass, refresh=True)
    assert result.runs == [{"id": 1}] and result.error == "http_403"


async def test_no_github_integration(hass):
    assert (await runs.async_runs(hass)).error


async def test_jobs_of_a_listed_run(hass, github, aioclient_mock: AiohttpClientMocker):
    hass.data.setdefault(runs.DOMAIN, {})["runs"] = runs.Runs([{"id": 1, "repo": "juju35/a"}], 1.0)
    assert await runs.async_jobs(hass, "juju35/a", 2) == {"jobs": [], "error": None}
    url = "https://api.github.com/repos/juju35/a/actions/runs/1/jobs"
    steps = [{"name": "Set up", "status": "completed"}, {"name": "pytest", "status": "in_progress"}]
    times = {"started_at": "2026-01-01T00:00:00Z", "completed_at": "2026-01-01T00:01:12Z"}
    jobs = [
        {"name": "Tests", "status": "in_progress", "conclusion": None, "steps": steps, "started_at": "s"},
        {"name": "Lint", "status": "completed", "conclusion": "success", "steps": []} | times,
    ]
    aioclient_mock.get(url, json={"jobs": jobs})
    tests, lint = (await runs.async_jobs(hass, "juju35/a", 1))["jobs"]
    assert (tests["step"], tests["done"], tests["total"], tests["seconds"]) == ("pytest", 1, 2, None)
    assert (lint["conclusion"], lint["seconds"]) == ("success", 72)
    aioclient_mock.clear_requests()
    aioclient_mock.get(url, status=404)
    assert (await runs.async_jobs(hass, "juju35/a", 1))["error"] == "http_404"


async def test_cancel_only_a_listed_run(hass, github, gh):
    data = hass.data.setdefault(runs.DOMAIN, {})
    data["runs"] = runs.Runs([{"id": 1, "repo": "juju35/a"}, {"id": 2, "repo": "juju35/a"}], 1.0)
    assert await runs.async_cancel(hass, "juju35/a", 9) == {"ok": False, "error": "over"}
    assert await runs.async_cancel(hass, "juju35/other", 1) == {"ok": False, "error": "over"}
    assert not gh.called
    assert await runs.async_cancel(hass, "juju35/a", 1) == {"ok": True}
    gh.assert_awaited_once_with("--method", "POST", "repos/juju35/a/actions/runs/1/cancel")
    assert [r["id"] for r in data["runs"].runs] == [2]
    gh.return_value = "gh: Cannot cancel a workflow run that is completed (HTTP 409)"
    assert await runs.async_cancel(hass, "juju35/a", 2) == {"ok": False, "error": "over"}
    gh_cli.async_status.return_value = {"installed": True, "authenticated": False}
    assert (await runs.async_cancel(hass, "juju35/a", 2))["error"] == "gh_not_authenticated"


async def test_more_repositories_than_a_query_takes_are_all_followed(hass, github, asked):
    repos = [_repo(f"r{i}", _commit("x", _suite(i + 1))) for i in range(150)]
    former = runs.Runs([], 1.0, None, runs.time.time(), [r["id"] for r in repos])
    hass.data.setdefault(runs.DOMAIN, {})["runs"] = former
    asked.answers = [{"nodes": repos[:60]}, {"nodes": repos[60:120]}, {"nodes": repos[120:]}]
    assert len((await runs.async_runs(hass)).runs) == 150 and len(asked) == 3


async def test_a_refused_search_waits_before_the_next_one(hass, github, aioclient_mock: AiohttpClientMocker):
    aioclient_mock.post(GRAPHQL_URL, status=403)
    assert (await runs.async_runs(hass)).error == "http_403"
    asked = aioclient_mock.call_count
    assert (await runs.async_runs(hass)).error == "http_403" and aioclient_mock.call_count == asked
    await runs.async_runs(hass, refresh=True)
    assert aioclient_mock.call_count > asked


async def test_a_cancelled_run_does_not_come_back(hass, github, gh, asked):
    repo = _repo("a", _commit("x", _suite(1), _suite(2)))
    page = {"viewer": {"login": "juju35", "repositories": {"pageInfo": {"hasNextPage": False}, "nodes": [repo]}}}
    asked.answers = [page, {"search": {"nodes": []}}, page, {"search": {"nodes": []}}]
    assert len((await runs.async_runs(hass)).runs) == 2
    assert (await runs.async_cancel(hass, "juju35/a", 1))["ok"]
    # GitHub still says it runs for a moment
    assert [r["id"] for r in (await runs.async_runs(hass, refresh=True)).runs] == [2]
