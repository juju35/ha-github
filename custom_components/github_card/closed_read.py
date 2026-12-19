"""The closed issues commented after closing that were marked as read (My issues tab).

An issue marked as read is kept with the time of the comment that was read: it stays hidden until a newer comment
comes. Saved in Home Assistant's storage, so the marks outlive restarts and are shared by every device.
"""

from __future__ import annotations

import asyncio
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import DOMAIN

STORAGE_KEY = f"{DOMAIN}.closed_read"
STORAGE_VERSION = 1
CACHE = "closed_read"  # hass.data[DOMAIN] key of the loaded marks (not an account cache: kept when the token changes)
MAX_MARKS = 1000  # the oldest marks go beyond this many
LOCK = "closed_read_lock"


def key(repo: str, number: int) -> str:
    return f"{repo.casefold()}#{number}"


async def _store(hass: HomeAssistant) -> tuple[Store, dict[str, str]]:
    data = hass.data.setdefault(DOMAIN, {})
    if CACHE in data:
        return data[CACHE]
    # Loaded once: calls arriving together wait for the first load, rather than each loading its own copy (a mark
    # made in a copy replaced by another would be lost)
    async with data.setdefault(LOCK, asyncio.Lock()):
        if CACHE not in data:
            store: Store = Store(hass, STORAGE_VERSION, STORAGE_KEY)
            loaded = await store.async_load()
            marks = loaded.get("marks") if isinstance(loaded, dict) else None
            marks = {k: v for k, v in (marks or {}).items() if isinstance(k, str) and isinstance(v, str)}
            data[CACHE] = (store, marks)
    return data[CACHE]


async def async_marks(hass: HomeAssistant) -> dict[str, str]:
    """``{"owner/repo#n": time of the comment read}``."""
    return (await _store(hass))[1]


async def async_mark(hass: HomeAssistant, repo: str, number: int, at: str | None) -> None:
    """Mark an issue read up to the comment of ``at``, or unread (``at`` None)."""
    store, marks = await _store(hass)
    if at:
        marks[key(repo, number)] = at
        if len(marks) > MAX_MARKS:
            for old in sorted(marks, key=marks.get)[: len(marks) - MAX_MARKS]:
                del marks[old]
    else:
        marks.pop(key(repo, number), None)
    await store.async_save({"marks": marks})


def annotate(closed: list[dict[str, Any]], marks: dict[str, str]) -> list[dict[str, Any]]:
    """The closed issues, each with ``read``: marked read up to its latest comment or a later one."""
    return [
        {**item, "read": marks.get(key(item["repo"], item["number"]), "") >= item["comment"]["at"]} for item in closed
    ]
