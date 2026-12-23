"""The requests the GitHub integration's token may still make this hour (My repositories): the REST and the GraphQL API
count apart. GitHub answers this without counting it."""

from __future__ import annotations

import logging
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .branches import _headers, _token

_LOGGER = logging.getLogger(__name__)

RATE_URL = "https://api.github.com/rate_limit"
RESOURCES = {"rest": "core", "graphql": "graphql"}


async def async_rate(hass: HomeAssistant) -> dict[str, dict[str, int]]:
    """``remaining``, ``limit`` and ``reset`` (epoch seconds) of each API; empty when GitHub does not say."""
    token, error = _token(hass)
    if error or not token:
        return {}
    try:
        async with async_get_clientsession(hass).get(
            RATE_URL, headers=_headers(token), timeout=aiohttp.ClientTimeout(total=15)
        ) as resp:
            resp.raise_for_status()
            resources: dict[str, Any] = (await resp.json()).get("resources") or {}
    except (aiohttp.ClientError, TimeoutError, ValueError) as err:
        _LOGGER.debug("The GitHub requests left not read: %s", type(err).__name__)
        return {}
    return {
        name: {field: int(resources[key].get(field) or 0) for field in ("remaining", "limit", "reset")}
        for name, key in RESOURCES.items()
        if resources.get(key, {}).get("limit")
    }
