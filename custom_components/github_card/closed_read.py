"""The closed issues commented after closing that were marked as read (My issues tab).

An issue marked as read is kept with the time of the comment that was read: it stays hidden until a newer comment
comes. Saved in Home Assistant's storage, so the marks outlive restarts and are shared by every device. They are keyed
by GitHub's id of the issue, which stays the same when its repository is renamed or transferred.
"""

from __future__ import annotations

import asyncio
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store

from .const import DOMAIN, SIGNAL_CLOSED_READ

STORAGE_KEY = f"{DOMAIN}.closed_read"
STORAGE_VERSION = 1
CACHE = "closed_read"  # hass.data[DOMAIN] key of the loaded marks (not an account cache: kept when the token changes)
LOCK = "closed_read_lock"
MAX_MARKS = 1000  # the oldest marks go beyond this many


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
    """``{issue id: time of the comment read}``."""
    return (await _store(hass))[1]


def current_marks(hass: HomeAssistant) -> dict[str, str]:
    """The marks if loaded (``async_marks`` loads them), without waiting."""
    cached = hass.data.get(DOMAIN, {}).get(CACHE)
    return cached[1] if cached else {}


async def async_mark(hass: HomeAssistant, issue_id: str, at: str | None) -> None:
    """Mark an issue read up to the comment of ``at``, or unread (``at`` None); open panels and the sidebar follow."""
    store, marks = await _store(hass)
    if at:
        marks[issue_id] = at
        if len(marks) > MAX_MARKS:
            for old in sorted(marks, key=marks.get)[: len(marks) - MAX_MARKS]:
                del marks[old]
    else:
        marks.pop(issue_id, None)
    await store.async_save({"marks": marks})
    async_dispatcher_send(hass, SIGNAL_CLOSED_READ)


def is_read(item: dict[str, Any], marks: dict[str, str]) -> bool:
    """Marked read up to its latest comment or a later one."""
    return marks.get(item.get("id") or "", "") >= item["comment"]["at"]


def annotate(closed: list[dict[str, Any]], marks: dict[str, str]) -> list[dict[str, Any]]:
    """The closed issues, each with ``read``."""
    return [{**item, "read": is_read(item, marks)} for item in closed]


def unread(closed: list[dict[str, Any]], marks: dict[str, str]) -> int:
    return sum(1 for item in closed if not is_read(item, marks))
