"""Reading GitHub with the sign-in of the GitHub CLI, when it is the GitHub integration's account."""

from unittest.mock import AsyncMock

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.github_card import gh_account, gh_cli
from custom_components.github_card.account import access_token
from custom_components.github_card.const import DOMAIN


class Gh:
    """gh on the host: its status, its token and its account."""

    def __init__(self):
        self.signed_in, self.installed, self.token, self.login = True, True, "gho_1", "Juju35"
        self.calls = []
        self.kept = None  # a status kept by gh_cli, given again

    async def status(self, _hass, _refresh=False):
        return self.kept or {"installed": self.installed, "authenticated": self.signed_in}

    async def run(self, *args, **_kwargs):
        self.calls.append(args)
        if args[:2] == ("auth", "token"):
            return (0, self.token, "") if self.token else (1, "", "no oauth token")
        assert args == ("api", "user", "--jq", ".login")
        return (0, self.login, "") if self.login else (1, "", "HTTP 401")


@pytest.fixture
def gh(monkeypatch):
    fake = Gh()
    monkeypatch.setattr(gh_cli, "async_status", fake.status)
    monkeypatch.setattr(gh_cli, "_run", fake.run)
    monkeypatch.setattr(gh_account, "async_account_login", AsyncMock(return_value="juju35"))
    return fake


@pytest.fixture
def github(hass):
    entry = MockConfigEntry(domain="github", data={"access_token": "own"})
    entry.add_to_hass(hass)
    return entry


async def test_reads_with_gh_and_forgets_what_the_other_token_read(hass, github, gh):
    assert access_token(hass, github) == "own"
    hass.data[DOMAIN]["owned"] = "public only"
    status = await gh_account.async_use_gh(hass)
    assert status["authenticated"] and "gho_1" not in str(status)
    assert access_token(hass, github) == "gho_1" and "owned" not in hass.data[DOMAIN]
    # Checked already: gh's account is not asked again, and the caches stay
    hass.data[DOMAIN]["owned"] = "all"
    asked = len(gh.calls)
    await gh_account.async_use_gh(hass)
    assert gh.calls[asked:] == [("auth", "token", "--hostname", "github.com")]
    assert access_token(hass, github) == "gho_1" and hass.data[DOMAIN]["owned"] == "all"
    # Signed out: the GitHub integration's token again, nothing private left
    gh.token, gh.signed_in = "", False
    await gh_account.async_use_gh(hass)
    assert access_token(hass, github) == "own" and "owned" not in hass.data[DOMAIN]


@pytest.mark.parametrize("login", ["octocat", ""])
async def test_another_account_is_not_read(hass, github, gh, caplog, login):
    gh.login = login
    await gh_account.async_use_gh(hass)
    await gh_account.async_use_gh(hass)
    assert access_token(hass, github) == "own"
    assert caplog.text.count("signed in as octocat") == (1 if login else 0)
    # Signed in again with the right one
    gh.login, gh.token = "juju35", "gho_2"
    await gh_account.async_use_gh(hass)
    assert access_token(hass, github) == "gho_2"


async def test_one_failed_check_keeps_gh_two_do_not(hass, github, gh):
    await gh_account.async_use_gh(hass)
    gh.signed_in = False
    gh.kept = {"installed": True, "authenticated": False}
    await gh_account.async_use_gh(hass)
    await gh_account.async_use_gh(hass)
    assert access_token(hass, github) == "gho_1"
    gh.kept = None
    await gh_account.async_use_gh(hass)
    assert access_token(hass, github) == "own"


async def test_the_github_integration_signed_in_again_is_checked_again(hass, github, gh):
    await gh_account.async_use_gh(hass)
    hass.config_entries.async_update_entry(github, data={"access_token": "another"})
    assert access_token(hass, github) == "another"


async def test_without_gh_or_the_github_integration(hass, gh):
    await gh_account.async_use_gh(hass)
    assert gh.calls == []
    github = MockConfigEntry(domain="github", data={"access_token": "own"})
    github.add_to_hass(hass)
    gh.installed = False
    await gh_account.async_use_gh(hass)
    assert gh.calls == [] and access_token(hass, github) == "own"
