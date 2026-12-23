"""What was read of my repositories and hardly changes, kept in Home Assistant's storage (``.storage``) so that neither
a refresh nor a restart asks GitHub again: the downloads of the releases before the latest one, and the commits since
the latest release. Repository names, numbers and commit titles only."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store

from .const import DOMAIN

STORAGE_KEY = f"{DOMAIN}.owned"
CACHE = "owned_kept"  # hass.data[DOMAIN] key: the store and its data
SECTIONS = ("downloads", "commits")
SAVE_SECONDS = 10


async def async_kept(hass: HomeAssistant) -> dict[str, dict[str, Any]]:
    """``{section: {repository: what was read}}``, loaded once (its callers hold the lock of the list)."""
    data = hass.data.setdefault(DOMAIN, {})
    if CACHE not in data:
        store: Store = Store(hass, 1, STORAGE_KEY)
        loaded = await store.async_load()
        loaded = loaded if isinstance(loaded, dict) else {}
        kept = {s: loaded[s] if isinstance(loaded.get(s), dict) else {} for s in SECTIONS}
        data[CACHE] = (store, kept)
    return data[CACHE][1]


@callback
def async_save(hass: HomeAssistant, names: set[str] | None) -> None:
    """Save in a few seconds, without the repositories that are no longer listed (``names``; None: keep them all)."""
    store, kept = hass.data[DOMAIN][CACHE]
    for section in SECTIONS:
        for name in kept[section].keys() - names if names is not None else ():
            del kept[section][name]
    store.async_delay_save(lambda: kept, SAVE_SECONDS)


async def async_remove(hass: HomeAssistant) -> None:
    """Delete what the integration stored (its entry is removed)."""
    data = hass.data.get(DOMAIN, {})
    stores = {STORAGE_KEY: CACHE, f"{DOMAIN}.downloads": "downloads_store", f"{DOMAIN}.closed_read": "closed_read"}
    for key, cache in stores.items():
        # The loaded store, so that a save waiting for its delay does not write the file again
        store = data.pop(cache)[0] if cache in data else Store(hass, 1, key)
        await store.async_remove()
