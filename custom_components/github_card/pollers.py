"""Background fetches: the open issues and pull requests of the followed repositories (``ItemsPoller``), and My
repositories with their notifications (``OwnedPoller``), each on its interval of Settings.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import timedelta
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_call_later, async_track_time_interval

from .const import (
    CONF_REFRESH_MINUTES,
    DEFAULT_REFRESH_MINUTES,
    MAX_REFRESH_MINUTES,
    MIN_REFRESH_MINUTES,
    SIGNAL_ITEMS_UPDATED,
    SIGNAL_OWNED_UPDATED,
)
from .gh_account import async_use_gh
from .items import async_items, async_owned_todo
from .notify import async_dismiss, async_notify
from .owned import CI, CI_SETTING, NOTIFY, async_owned, ci_news, marks, news, owned_interval

_LOGGER = logging.getLogger(__name__)

# The first fetch after Home Assistant starts, and a fetch after the followed repositories change, are deferred
# by a few seconds rather than run at once, so startup is not blocked and bursts of follows coalesce.
FIRST_FETCH_DELAY = 8
# To handle is read by both background fetches: the second one takes what the first has just read
TODO_SECONDS = 50


class IntervalPoller:
    """Runs ``_fetch`` in the background every ``_interval()`` minutes (0: never), and a few seconds after start."""

    name = "data"  # what it fetches, for the log

    def __init__(self, hass: HomeAssistant, options: Callable[[], dict[str, Any]]) -> None:
        self._hass = hass
        self._options = options
        self._unsub: Callable[[], None] | None = None  # the recurring interval
        self._soon: Callable[[], None] | None = None  # a one-shot fetch scheduled soon
        self._minutes: int | None = None

    def _interval(self) -> int:
        raise NotImplementedError

    async def _fetch(self) -> None:
        raise NotImplementedError

    @callback
    def async_start(self) -> Callable[[], None]:
        """Schedule the recurring fetch and a first one shortly after startup; returns a callback that stops them."""
        self._schedule()
        if self._minutes:
            self.async_refresh_soon()

        @callback
        def _stop() -> None:
            if self._unsub:
                self._unsub()
                self._unsub = None
            if self._soon:
                self._soon()
                self._soon = None

        return _stop

    @callback
    def async_reschedule(self) -> None:
        """Re-arm the timer when the interval setting changed (called after the settings are saved)."""
        if self._interval() != self._minutes:
            off = not self._minutes
            self._schedule()
            if off and self._minutes:
                self.async_refresh_soon()
            elif not self._minutes and self._soon:
                # Turned off before the first fetch ran: it no longer runs
                self._soon()
                self._soon = None

    @callback
    def async_refresh_soon(self) -> None:
        """Fetch a few seconds from now (startup, or the followed repositories changed); coalesces repeats."""
        if self._soon:
            self._soon()
        self._soon = async_call_later(self._hass, FIRST_FETCH_DELAY, self._poll)

    @callback
    def _schedule(self) -> None:
        if self._unsub:
            self._unsub()
            self._unsub = None
        self._minutes = self._interval()
        if self._minutes:
            self._unsub = async_track_time_interval(self._hass, self._poll, timedelta(minutes=self._minutes))

    async def _poll(self, _now: Any = None) -> None:
        self._soon = None
        try:
            await async_use_gh(self._hass)
            await self._fetch()
        except Exception:  # noqa: BLE001 - a scheduled fetch must never break the integration
            _LOGGER.exception("GitHub Card: the background fetch of %s failed", self.name)


class ItemsPoller(IntervalPoller):
    """Fetches the open issues and pull requests in the background, on the configured interval.

    The panel no longer queries GitHub when its Issues or Pull requests tab opens; it reads the cache this poller
    fills (``current_items``) and listens for ``SIGNAL_ITEMS_UPDATED`` to refresh what it shows.
    """

    name = "the followed repositories' issues and pull requests"

    def _interval(self) -> int:
        try:
            minutes = int(self._options().get(CONF_REFRESH_MINUTES, DEFAULT_REFRESH_MINUTES))
        except (TypeError, ValueError):
            minutes = DEFAULT_REFRESH_MINUTES
        return max(MIN_REFRESH_MINUTES, min(MAX_REFRESH_MINUTES, minutes))

    async def _fetch(self) -> None:
        await async_items(self._hass, refresh=True, probe=True)
        # To handle in My repositories too (one search): the sidebar badge counts it, whatever the My repositories
        # background fetch
        await async_owned_todo(self._hass, refresh=True, max_age=TODO_SECONDS)
        async_dispatcher_send(self._hass, SIGNAL_ITEMS_UPDATED)


class OwnedPoller(IntervalPoller):
    """Fetches My repositories in the background on the interval of Settings (0: off) and notifies what is new."""

    name = "my repositories"

    def __init__(self, hass: HomeAssistant, options: Any) -> None:
        super().__init__(hass, options)
        self._marks: dict[str, dict[str, Any]] | None = None  # the previous fetch's latest items

    @property
    def minutes(self) -> int:
        return self._minutes or 0

    def _interval(self) -> int:
        return owned_interval(self._options())

    async def _fetch(self) -> None:
        result = await async_owned(self._hass, refresh=True)
        # To handle follows the same rhythm (the panel reads it from the cache after the signal); not after a
        # failed list, which would fail the same way
        if not result.error:
            await async_owned_todo(self._hass, refresh=True, max_age=TODO_SECONDS)
        async_dispatcher_send(self._hass, SIGNAL_OWNED_UPDATED)
        if result.error:
            return  # the previous marks stay: nothing is notified twice nor missed after a failed fetch
        if self._marks is not None:
            options = self._options()
            for kind, repo, latest in news(self._marks, result.repositories):
                if not options.get(NOTIFY[kind]):
                    continue
                if kind == "latest_release":
                    tag, name = latest.get("tag") or "", latest.get("state") or ""
                    text = f"{tag} {name}".strip() if name and name != tag else tag or name
                else:
                    text = f"#{latest.get('number')} {latest.get('state') or ''}".strip()
                async_notify(self._hass, kind, repo, text, latest.get("url"))
            failing, fixed = ci_news(self._marks, result.repositories)
            if options.get(CI_SETTING):
                for repo in failing:
                    commit = repo["latest"].get("latest_commit") or {}
                    text = f"{repo['ci'].get('branch') or 'main'}: {commit.get('state') or commit.get('sha') or ''}"
                    async_notify(self._hass, CI, repo["name"], text.strip(), repo["ci"].get("url"))
            for repo in fixed:  # cleared even with the switch off (it may have been turned off since)
                async_dismiss(self._hass, CI, repo["name"])
        self._marks = marks(result.repositories, self._marks)
