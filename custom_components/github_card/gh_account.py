"""The GitHub CLI's sign-in to read GitHub with, when it is the same account as the GitHub integration's.

The GitHub integration asks GitHub for a token without any scope: it only reads what is public. Signed in on the Home
Assistant host, ``gh`` has a token that may read the private repositories too: the lists of the panel use it in the
integration's place (``account.access_token``). It is asked from gh, kept in memory only, and never sent to the browser.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from homeassistant.core import HomeAssistant

from . import gh_cli
from .account import gh_token, own_token, set_gh_token
from .const import DOMAIN
from .repositories import async_account_login, github_entry

_LOGGER = logging.getLogger(__name__)

_LOCK = "gh_account_lock"
_FAILED = "gh_account_failed"  # the status of gh that failed while its sign-in is used
_OTHER = "gh_account_other"  # the other account already said in the log


async def async_use_gh(hass: HomeAssistant, refresh: bool = False) -> dict[str, Any]:
    """Read with gh's sign-in from now on if it can be, else with the GitHub integration's token; gh's status."""
    data = hass.data.setdefault(DOMAIN, {})
    async with data.setdefault(_LOCK, asyncio.Lock()):
        status = await gh_cli.async_status(hass, refresh)
        entry = github_entry(hass)
        if entry is None or not own_token(entry):
            return status
        used = gh_token(hass, entry)
        token = await gh_cli.async_token() if status["installed"] else None
        if token and token == used:
            # GitHub out of reach for a moment makes the status fail as a revoked sign-in does: not at the first time
            if status["authenticated"]:
                data.pop(_FAILED, None)
                return status
            # The same status, kept a minute by gh_cli, is one failure only
            if data.setdefault(_FAILED, status) is status:
                return status
            token = None
        if token and not (status["authenticated"] and await _same_account(hass)):
            token = None
        data.pop(_FAILED, None)
        if token != used:
            set_gh_token(hass, entry, token)
        return status


async def _same_account(hass: HomeAssistant) -> bool:
    """Whether gh is signed in with the GitHub integration's account: the lists of two accounts are never mixed."""
    account = await async_account_login(hass, github_entry(hass))
    who, _error = await gh_cli.async_read("user", "--jq", ".login")
    if not account or not who:
        return False
    if who.casefold() == account.casefold():
        return True
    data = hass.data[DOMAIN]
    if data.get(_OTHER) != who:
        data[_OTHER] = who
        _LOGGER.warning(
            "The GitHub CLI is signed in as %s and the GitHub integration as %s: the lists are read with the latter",
            who,
            account,
        )
    return False
