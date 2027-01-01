"""The GitHub account the integration reads with: the GitHub integration's access token, or that of the GitHub CLI
signed in with the same account (``gh_account``), and the caches tied to it.

Every cached answer (open items, My repositories, To handle, branches, repositories offered, archived ones, the
login) belongs to the account of the token that fetched it. When the token changes (the GitHub integration
re-authenticated, maybe with another account) or the integration unloads, they are forgotten, so nothing of the
previous account is shown.
"""

from __future__ import annotations

import hashlib

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_ACCESS_TOKEN
from homeassistant.core import HomeAssistant

from .const import DOMAIN

# The hass.data[DOMAIN] keys of what was fetched with the token
ACCOUNT_CACHES = (
    "items",
    "items_read",
    "mine",
    "gone_pulls",
    "owned",
    "owned_todo",
    "owned_todo_wait",
    "unreleased",
    "repo_items",
    "branches",
    "branch_states",
    "runs",
    "runs_failed",
    "offered",
    "archived",
    "viewer_login",
)
TOKEN_SEEN = "token_seen"  # a digest of the token the caches were filled with, never the token itself
# The GitHub CLI's token, and the digest of the GitHub integration's it was checked with (the same account)
GH_TOKEN = "gh_token"


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def own_token(entry: ConfigEntry | None) -> str | None:
    """The GitHub integration's own token: what it can follow is what this one reads."""
    return entry.data.get(CONF_ACCESS_TOKEN) if entry else None


def gh_token(hass: HomeAssistant, entry: ConfigEntry) -> str | None:
    """The GitHub CLI's token, unless the GitHub integration's changed since they were of the same account."""
    own, kept = own_token(entry), hass.data.get(DOMAIN, {}).get(GH_TOKEN)
    return kept[1] if own and kept and kept[0] == _digest(own) else None


def set_gh_token(hass: HomeAssistant, entry: ConfigEntry, token: str | None) -> None:
    """Read with this token of the GitHub CLI, or no longer (None)."""
    data = hass.data.setdefault(DOMAIN, {})
    data.pop(GH_TOKEN, None)
    if token and (own := own_token(entry)):
        data[GH_TOKEN] = (_digest(own), token)


def access_token(hass: HomeAssistant, entry: ConfigEntry | None) -> str | None:
    """The token to read with: the GitHub CLI's when it can be used, else the GitHub integration's. The caches of
    another token are forgotten first."""
    token = own_token(entry)
    if token:
        token = gh_token(hass, entry) or token
        digest = _digest(token)
        data = hass.data.setdefault(DOMAIN, {})
        if data.get(TOKEN_SEEN) not in (None, digest):
            forget_account(hass)
        data[TOKEN_SEEN] = digest
    return token


def forget_account(hass: HomeAssistant) -> None:
    """Drop everything fetched with the token (the integration unloads, or the token changed)."""
    data = hass.data.get(DOMAIN, {})
    for key in (*ACCOUNT_CACHES, TOKEN_SEEN):
        data.pop(key, None)
