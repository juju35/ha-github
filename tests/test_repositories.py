"""The repositories offered by the GitHub integration's own flow, and the name patterns."""

import asyncio
from types import MappingProxyType
from unittest.mock import MagicMock, patch

import voluptuous as vol
from homeassistant.config_entries import ConfigSubentry
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers.selector import SelectSelector, SelectSelectorConfig
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.github_card.repositories import async_offered, async_offered_cached, forget_offered, matches


async def test_offered_reads_the_flow_and_aborts_it(hass):
    gh = MockConfigEntry(domain="github")
    gh.add_to_hass(hass)
    schema = vol.Schema(
        {
            vol.Required("repository"): SelectSelector(
                SelectSelectorConfig(options=[{"value": "a/b", "label": "a/b"}, {"value": "c/d", "label": "c/d"}])
            )
        }
    )
    manager = MagicMock()
    manager.async_init = MagicMock(
        return_value=_coro({"type": FlowResultType.FORM, "flow_id": "f1", "data_schema": schema})
    )
    with patch.object(hass.config_entries, "subentries", manager):
        assert await async_offered(hass, gh) == ["a/b", "c/d"]
    manager.async_abort.assert_called_once_with("f1")
    init = manager.async_init.call_args
    assert init.args[0] == (gh.entry_id, "repository")


async def test_offered_none_when_the_flow_aborts_or_fails(hass):
    gh = MockConfigEntry(domain="github")
    gh.add_to_hass(hass)
    manager = MagicMock()
    manager.async_init = MagicMock(return_value=_coro({"type": FlowResultType.ABORT, "reason": "x"}))
    with patch.object(hass.config_entries, "subentries", manager):
        assert await async_offered(hass, gh) is None
        manager.async_init = MagicMock(side_effect=ValueError("unknown handler"))
        assert await async_offered(hass, gh) is None


def test_matches():
    assert matches("juju35/ha-parcel", "")
    assert matches("juju35/ha-parcel", "x/*, JUJU35/HA-*")
    assert not matches("juju35/aaos-parcel", "juju35/ha-*")


async def _value(v):
    return v


def _coro(v):
    return _value(v)


def test_plain_string_options_too():
    """The GitHub integration gives its repositories as plain strings."""
    selector = SelectSelector(SelectSelectorConfig(options=["a/b", "c/d"]))
    assert [o if isinstance(o, str) else o["value"] for o in selector.config["options"]] == ["a/b", "c/d"]


async def test_offered_cached_until_the_followed_change(hass):
    gh = MockConfigEntry(domain="github")
    gh.add_to_hass(hass)
    calls = []

    async def offered(_hass, _entry):
        calls.append(1)
        return ["a/b"] if len(calls) > 1 else None

    with patch("custom_components.github_card.repositories.async_offered", side_effect=offered):
        # A failure is not kept
        assert await async_offered_cached(hass, gh) is None
        assert await async_offered_cached(hass, gh) == ["a/b"]
        assert await async_offered_cached(hass, gh) == ["a/b"]
        assert len(calls) == 2
        # Followed elsewhere: another key
        hass.config_entries.async_add_subentry(
            gh,
            ConfigSubentry(
                data=MappingProxyType({"repository": "a/b"}), subentry_type="repository", title="a/b", unique_id="a/b"
            ),
        )
        await async_offered_cached(hass, gh)
        assert len(calls) == 3
        forget_offered(hass)
        await async_offered_cached(hass, gh)
        assert len(calls) == 4


async def test_offered_cached_shares_one_flow(hass):
    gh = MockConfigEntry(domain="github")
    gh.add_to_hass(hass)
    gate = asyncio.Event()
    calls = []

    async def offered(_hass, _entry):
        calls.append(1)
        await gate.wait()
        return ["a/b"]

    with patch("custom_components.github_card.repositories.async_offered", side_effect=offered):
        both = asyncio.gather(async_offered_cached(hass, gh), async_offered_cached(hass, gh))
        await asyncio.sleep(0)
        gate.set()
        assert await both == [["a/b"], ["a/b"]]
    assert len(calls) == 1


def test_parse_repository_names_and_addresses():
    from custom_components.github_card.repositories import parse_repository

    assert parse_repository("home-assistant/core") == "home-assistant/core"
    assert parse_repository(" https://github.com/esphome/esphome ") == "esphome/esphome"
    assert parse_repository("https://github.com/esphome/esphome.git") == "esphome/esphome"
    assert parse_repository("https://github.com/esphome/esphome/pull/12?x=1") == "esphome/esphome"
    for bad in ("", "core", "a/b/c d", "https://gitlab.com/a/b", "-x/y", "a/..", "<script>/x"):
        assert parse_repository(bad) is None, bad


async def test_add_repository_checked_on_github_then_followed(hass, aioclient_mock):
    from custom_components.github_card import repositories as repos

    assert (await repos.async_add_repository(hass, "nope"))["error"] == "invalid"
    assert (await repos.async_add_repository(hass, "esphome/esphome"))["error"] == "github_not_configured"
    gh = MockConfigEntry(
        domain="github",
        data={"access_token": "tok"},
        subentries_data=[
            {
                "data": {"repository": "home-assistant/core"},
                "subentry_type": "repository",
                "title": "c",
                "unique_id": "c",
            }
        ],
    )
    gh.add_to_hass(hass)
    aioclient_mock.get(f"{repos.API_URL}/repos/esphome/esphome", json={"full_name": "esphome/esphome"})
    aioclient_mock.get(f"{repos.API_URL}/repos/esphome/gone", status=404)
    aioclient_mock.get(f"{repos.API_URL}/repos/HOME-ASSISTANT/core", json={"full_name": "home-assistant/core"})
    applied = MagicMock()

    async def _apply(hass, add=(), remove=(), verified=()):
        applied(list(add), list(verified))
        return {"added": list(add), "removed": [], "skipped": []}

    with patch.object(repos, "async_apply", _apply):
        # Its canonical name, followed without being offered by the GitHub integration
        result = await repos.async_add_repository(hass, "https://github.com/esphome/esphome/issues")
        assert result["ok"] and result["repo"] == "esphome/esphome" and result["added"] == ["esphome/esphome"]
        applied.assert_called_once_with(["esphome/esphome"], ["esphome/esphome"])
        assert (await repos.async_add_repository(hass, "esphome/gone"))["error"] == "not_found"
        assert (await repos.async_add_repository(hass, "HOME-ASSISTANT/core"))["error"] == "already"
    assert applied.call_count == 1


async def test_account_login_from_github_when_no_device(hass, aioclient_mock):
    from custom_components.github_card import repositories as repos

    gh = MockConfigEntry(domain="github", data={"access_token": "tok"})
    gh.add_to_hass(hass)
    aioclient_mock.post(f"{repos.API_URL}/graphql", json={"data": {"viewer": {"login": "juju35"}}})
    assert await repos.async_account_login(hass, gh) == "juju35"
    # Kept: GitHub is asked once
    assert await repos.async_account_login(hass, gh) == "juju35"
    assert aioclient_mock.call_count == 1
    # Own repositories never suggested, even without the account's device
    with patch.object(repos, "async_offered_cached", return_value=["juju35/mine", "esphome/esphome"]):
        gh.mock_state(hass, repos.ConfigEntryState.LOADED)
        overview = await repos.async_overview(hass, {})
    assert overview.login == "juju35" and overview.offered == ["esphome/esphome"]
