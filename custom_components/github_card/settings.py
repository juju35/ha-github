"""The integration's settings (Settings tab), shared by the panel's commands and the actions."""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import (
    CONF_HIDE_TOOLBAR,
    CONF_REPO_RULESETS_FROM,
    DEFAULTS,
    DOMAIN,
    HIDE_TOOLBAR_CHOICES,
    HIDE_TOOLBAR_OFF,
    REPO_PROTECTIONS,
)


def config_entry(hass: HomeAssistant) -> ConfigEntry | None:
    """The integration's entry (there is one), or None."""
    entries = hass.config_entries.async_entries(DOMAIN)
    return entries[0] if entries else None


def hide_toolbar(value: Any) -> str:
    """The top bar choice; a switch saved by an older version: on, hidden for everyone."""
    if isinstance(value, bool):
        return "all" if value else HIDE_TOOLBAR_OFF
    return value if value in HIDE_TOOLBAR_CHOICES else HIDE_TOOLBAR_OFF


def settings(entry: ConfigEntry | None) -> dict[str, Any]:
    """The settings, defaults filled in."""
    options = entry.options if entry else {}
    merged = {key: options.get(key, default) for key, default in DEFAULTS.items()}
    merged[CONF_HIDE_TOOLBAR] = hide_toolbar(merged[CONF_HIDE_TOOLBAR])
    return merged


RULESETS_FROM = vol.All(
    str, vol.Length(max=140), vol.Match(r"^$|^[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9_][A-Za-z0-9._-]*$")
)
PROTECT = vol.Schema(
    {**{vol.Optional(key): bool for key in REPO_PROTECTIONS}, vol.Optional(CONF_REPO_RULESETS_FROM): RULESETS_FROM}
)
