"""Persistent notification when a followed repository gets a new issue, pull request or release (off by default).

Follows the "Latest issue", "Latest pull request" and "Latest release" sensors of the GitHub integration: a higher
number than before is a new issue or pull request, another tag a new release. A sensor coming back from unavailable
or unknown (a reload) says nothing new.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping
from typing import Any

from homeassistant.components import persistent_notification
from homeassistant.const import EVENT_STATE_CHANGED, STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er

from .const import CONF_NOTIFY_ISSUES, CONF_NOTIFY_PULLS, CONF_NOTIFY_RELEASES, DOMAIN, GITHUB_DOMAIN

KINDS = {
    "latest_issue": CONF_NOTIFY_ISSUES,
    "latest_pull_request": CONF_NOTIFY_PULLS,
    "latest_release": CONF_NOTIFY_RELEASES,
}

# Notification titles: {repo} is the repository's full name (``ci_failing``: My repositories' background fetch only)
MESSAGES: dict[str, dict[str, str]] = {
    "en": {
        "latest_issue": "New issue in {repo}",
        "latest_pull_request": "New pull request in {repo}",
        "latest_release": "New release of {repo}",
        "ci_failing": "CI failing on {repo}",
    },
    "fr": {
        "latest_issue": "Nouvelle issue dans {repo}",
        "latest_pull_request": "Nouvelle pull request dans {repo}",
        "latest_release": "Nouvelle version de {repo}",
        "ci_failing": "CI en échec sur {repo}",
    },
    "de": {
        "latest_issue": "Neues Issue in {repo}",
        "latest_pull_request": "Neuer Pull Request in {repo}",
        "latest_release": "Neues Release von {repo}",
        "ci_failing": "CI fehlgeschlagen in {repo}",
    },
    "es": {
        "latest_issue": "Nueva issue en {repo}",
        "latest_pull_request": "Nueva pull request en {repo}",
        "latest_release": "Nueva versión de {repo}",
        "ci_failing": "CI con fallos en {repo}",
    },
    "sr": {
        "latest_issue": "Нови проблем у {repo}",
        "latest_pull_request": "Нови pull захтев у {repo}",
        "latest_release": "Ново издање за {repo}",
        "ci_failing": "CI неуспешан у {repo}",
    },
    "sr-Latn": {
        "latest_issue": "Novi problem u {repo}",
        "latest_pull_request": "Novi pull zahtev u {repo}",
        "latest_release": "Novo izdanje za {repo}",
        "ci_failing": "CI neuspešan u {repo}",
    },
    "it": {
        "latest_issue": "Nuova issue in {repo}",
        "latest_pull_request": "Nuova pull request in {repo}",
        "latest_release": "Nuova release di {repo}",
        "ci_failing": "CI non riuscita in {repo}",
    },
    "nl": {
        "latest_issue": "Nieuwe issue in {repo}",
        "latest_pull_request": "Nieuwe pull request in {repo}",
        "latest_release": "Nieuwe release van {repo}",
        "ci_failing": "CI mislukt in {repo}",
    },
    "pt": {
        "latest_issue": "Nova issue em {repo}",
        "latest_pull_request": "Novo pull request em {repo}",
        "latest_release": "Nova versão de {repo}",
        "ci_failing": "CI com falhas em {repo}",
    },
    "pl": {
        "latest_issue": "Nowe zgłoszenie w {repo}",
        "latest_pull_request": "Nowy pull request w {repo}",
        "latest_release": "Nowe wydanie {repo}",
        "ci_failing": "CI nie powiodło się w {repo}",
    },
    "ro": {
        "latest_issue": "Issue nou în {repo}",
        "latest_pull_request": "Pull request nou în {repo}",
        "latest_release": "Versiune nouă pentru {repo}",
        "ci_failing": "CI eșuat în {repo}",
    },
    "da": {
        "latest_issue": "Ny issue i {repo}",
        "latest_pull_request": "Ny pull request i {repo}",
        "latest_release": "Ny udgivelse af {repo}",
        "ci_failing": "CI fejler i {repo}",
    },
    "sv": {
        "latest_issue": "Nytt ärende i {repo}",
        "latest_pull_request": "Ny pull request i {repo}",
        "latest_release": "Ny version av {repo}",
        "ci_failing": "CI misslyckas i {repo}",
    },
    "bg": {
        "latest_issue": "Нов проблем в {repo}",
        "latest_pull_request": "Нова pull заявка в {repo}",
        "latest_release": "Нова версия на {repo}",
        "ci_failing": "Неуспешен CI в {repo}",
    },
    "ru": {
        "latest_issue": "Новая задача в {repo}",
        "latest_pull_request": "Новый pull-запрос в {repo}",
        "latest_release": "Новый релиз {repo}",
        "ci_failing": "CI с ошибками в {repo}",
    },
    "uk": {
        "latest_issue": "Нова задача в {repo}",
        "latest_pull_request": "Новий pull-запит у {repo}",
        "latest_release": "Новий реліз {repo}",
        "ci_failing": "CI з помилками в {repo}",
    },
    "hu": {
        "latest_issue": "Új hibajegy: {repo}",
        "latest_pull_request": "Új pull request: {repo}",
        "latest_release": "Új kiadás: {repo}",
        "ci_failing": "Sikertelen CI: {repo}",
    },
    "sk": {
        "latest_issue": "Nový problém v {repo}",
        "latest_pull_request": "Nový pull request v {repo}",
        "latest_release": "Nové vydanie {repo}",
        "ci_failing": "CI zlyhalo v {repo}",
    },
    "cs": {
        "latest_issue": "Nový problém v {repo}",
        "latest_pull_request": "Nový pull request v {repo}",
        "latest_release": "Nové vydání {repo}",
        "ci_failing": "CI selhalo v {repo}",
    },
    "sl": {
        "latest_issue": "Nova težava v {repo}",
        "latest_pull_request": "Nov pull request v {repo}",
        "latest_release": "Nova izdaja {repo}",
        "ci_failing": "CI neuspešen v {repo}",
    },
    "lv": {
        "latest_issue": "Jauna problēma krātuvē {repo}",
        "latest_pull_request": "Jauns pull pieprasījums krātuvē {repo}",
        "latest_release": "Jauns laidiens krātuvē {repo}",
        "ci_failing": "CI neizdevās krātuvē {repo}",
    },
    "el": {
        "latest_issue": "Νέο ζήτημα στο {repo}",
        "latest_pull_request": "Νέο pull request στο {repo}",
        "latest_release": "Νέα έκδοση του {repo}",
        "ci_failing": "Αποτυχία CI στο {repo}",
    },
}


def message_language(language: str | None) -> str:
    """Supported language of a Home Assistant code (``sr-Latn`` as is, ``de-CH`` → ``de``), English otherwise."""
    if language in MESSAGES:
        return language
    base = (language or "").split("-")[0].lower()
    return base if base in MESSAGES else "en"


def _number(state: Any) -> int | None:
    if state is None or state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN):
        return None
    try:
        return int(state.attributes.get("number"))
    except (TypeError, ValueError):
        return None


def _tag(state: Any) -> str | None:
    if state is None or state.state in (STATE_UNAVAILABLE, STATE_UNKNOWN):
        return None
    tag = state.attributes.get("tag")
    return str(tag) if tag else None


def _md_text(text: str) -> str:
    """An issue or pull request title (written by anyone) as Markdown link text: its brackets and HTML stay text."""
    return re.sub(r"([\\\[\]<>*_`])", r"\\\1", text)


def _md_url(url: str) -> str:
    """A link target that a space or a parenthesis cannot end early."""
    return url.replace(" ", "%20").replace("(", "%28").replace(")", "%29")


class NewItemNotifier:
    """Watches the latest issue / pull request sensors of the GitHub integration."""

    def __init__(self, hass: HomeAssistant, options: Callable[[], dict[str, Any]]) -> None:
        self._hass = hass
        self._options = options
        self._watched: dict[str, str] | None = None  # entity id → kind, rebuilt when the registry changes

    @callback
    def async_start(self) -> Callable[[], None]:
        unsubs = [
            # The filter runs inline in the event bus: the many state changes of other entities never schedule
            # a call to _state_changed, only those of a watched sensor whose notification is on.
            self._hass.bus.async_listen(EVENT_STATE_CHANGED, self._state_changed, event_filter=self._is_watched),
            self._hass.bus.async_listen(er.EVENT_ENTITY_REGISTRY_UPDATED, self._registry_changed),
        ]

        @callback
        def _stop() -> None:
            for unsub in unsubs:
                unsub()

        return _stop

    @callback
    def _registry_changed(self, _event: Event) -> None:
        self._watched = None

    def _watch_list(self) -> dict[str, str]:
        if self._watched is None:
            self._watched = {
                e.entity_id: e.translation_key
                for e in er.async_get(self._hass).entities.values()
                if e.platform == GITHUB_DOMAIN and e.translation_key in KINDS
            }
        return self._watched

    @callback
    def _is_watched(self, event_data: Mapping[str, Any]) -> bool:
        kind = self._watch_list().get(event_data["entity_id"])
        return kind is not None and bool(self._options().get(KINDS[kind]))

    @callback
    def _state_changed(self, event: Event) -> None:
        entity_id = event.data["entity_id"]
        kind = self._watch_list().get(entity_id)
        if kind is None:  # The registry changed since the filter ran.
            return
        state = event.data["new_state"]
        if kind == "latest_release":
            old_tag, new_tag = _tag(event.data.get("old_state")), _tag(state)
            if old_tag is None or new_tag is None or new_tag == old_tag:
                return
            text = f"{new_tag} {state.state}" if state.state != new_tag else new_tag
        else:
            old, new = _number(event.data.get("old_state")), _number(state)
            if old is None or new is None or new <= old:
                return
            text = f"#{new} {state.state}"
        entry = er.async_get(self._hass).async_get(entity_id)
        device = dr.async_get(self._hass).async_get(entry.device_id) if entry and entry.device_id else None
        repo = device.name if device and device.name else entity_id
        async_notify(self._hass, kind, repo, text, state.attributes.get("url"))


@callback
def async_notify(hass: HomeAssistant, kind: str, repo: str, text: str, url: Any) -> None:
    """The persistent notification of a new issue / pull request / release (``kind``, a key of ``KINDS``) of ``repo``.

    One per repository and kind: a newer one replaces it (and the same item seen by the followed repositories'
    sensors and by My repositories' background fetch shows once).
    """
    title = MESSAGES[message_language(hass.config.language)][kind].format(repo=repo)
    persistent_notification.async_create(
        hass,
        f"[{_md_text(text)}]({_md_url(url)})"
        if isinstance(url, str) and url.startswith("https://")
        else _md_text(text),
        title=title,
        notification_id=f"{DOMAIN}_{kind}_{repo}",
    )


@callback
def async_dismiss(hass: HomeAssistant, kind: str, repo: str) -> None:
    """Clear the notification of ``kind`` for ``repo`` (a CI passing again)."""
    persistent_notification.async_dismiss(hass, f"{DOMAIN}_{kind}_{repo}")
