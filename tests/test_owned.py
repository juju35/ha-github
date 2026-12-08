"""All the token user's repositories: the GraphQL pages parsed into the counters of the GitHub sensors, the cache."""

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker

from custom_components.github_card import owned
from custom_components.github_card.branches import GRAPHQL_URL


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
