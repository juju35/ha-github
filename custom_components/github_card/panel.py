"""Sidebar panel (administrators only) and its WebSocket commands.

The panel (``frontend/github-panel.js``) has four tabs: Repositories (follow / stop following the
repositories of your GitHub account in the GitHub integration, their counters and the GitHub Card's details),
Issues and Pull requests (open ones of the followed repositories) and Settings. Commands:

- ``github_card/repositories``: the GitHub integration's state, the followed repositories and the ones
  it offers that pass the settings;
- ``github_card/follow``: follows and unfollows repositories, with a single reload of the GitHub entry;
- ``github_card/add_repository``: follows a repository of another account given by its name or address, once
  GitHub confirms it exists and the token can read it;
- ``github_card/items``: the open issues and pull requests of the followed repositories (GitHub GraphQL API,
  with the GitHub integration's token, cached for 5 minutes; ``refresh`` asks GitHub again);
- ``github_card/subscribe_totals``: the open issue and pull request counts only (the sidebar badge, on every page);
- ``github_card/mine``: the open pull requests authored by the token's user, in any repository (GitHub search,
  cached for 5 minutes; ``refresh`` asks GitHub again);
- ``github_card/gh_status``: whether the GitHub CLI (``gh``) is installed on the Home Assistant host and signed in
  (the panel's Create tab shows only then; ``refresh`` asks gh again);
- ``github_card/create_repo``: creates a repository with gh (name, optional owner, description, homepage,
  topics, visibility, protections — the defaults of Settings unless given);
- ``github_card/owned``: every repository the token's user owns, followed or not, with its counters and latest
  activity (GitHub GraphQL API, cached for 5 minutes; ``refresh`` asks GitHub again);
- ``github_card/owned_todo``: the latest open issues and pull requests of all your repositories, followed or not
  (one GitHub search, your own pull requests left out; cached 5 minutes, ``refresh`` asks GitHub again);
- ``github_card/closed_read``: marks a closed issue commented after closing (``issue``: its GitHub id) as read up to
  its latest comment (hidden from My issues until a newer comment comes), or unread;
  ``github_card/subscribe_closed_read`` pushes the marks to the open panels when they change;
- ``github_card/subscribe_owned``: My repositories pushed after each background fetch (Settings: an interval);
- ``github_card/repo_items``: the open issues and pull requests of one repository, followed or not (a repository
  unfolded in My repositories; cached for 5 minutes per repository, ``refresh`` asks GitHub again);
- ``github_card/branches``: the branches of the token user's own repositories (default ones left out), cached 5
  minutes, the merged ones told apart, ``refresh`` asks GitHub again;
- ``github_card/delete_branches``: deletes the chosen ones;
- ``github_card/runs``: the workflow runs under way or queued of my repositories; ``github_card/run_jobs`` the jobs of
  one; ``github_card/cancel_run`` cancels one with gh;
- ``github_card/merge_pull``: merges a pull request with gh, once its state is read again on GitHub (refused while its
  checks run or fail); ``github_card/update_branch`` rebases one behind its base branch first;
- ``github_card/pull_states``: the state of a few pull requests now (the Merge buttons waiting for their checks);
- ``github_card/settings`` / ``github_card/update_settings``: the settings (options of the entry), among them
  ``hide_toolbar`` (the panel's top bar hidden for nobody, everyone or non-administrators, the tabs kept), also given
  in the panel's registration.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send

from .branches import CACHE_SECONDS, MAX_DELETE, async_branches, async_delete
from .closed_read import annotate, async_mark, async_marks, current_marks, unread
from .const import (
    AI_ASSISTANTS,
    AI_PROMPTS,
    CONF_AI_ASSISTANT,
    CONF_BRANCH_AGE_DAYS,
    CONF_FILTER,
    CONF_HIDE_TOOLBAR,
    CONF_IGNORE_ARCHIVED,
    CONF_NOTIFY_ISSUES,
    CONF_NOTIFY_PULLS,
    CONF_NOTIFY_RELEASES,
    CONF_OWNED_HIDE_ARCHIVED,
    CONF_OWNED_NOTIFY_CI,
    CONF_OWNED_NOTIFY_ISSUES,
    CONF_OWNED_NOTIFY_PULLS,
    CONF_OWNED_NOTIFY_RELEASES,
    CONF_OWNED_REFRESH_MINUTES,
    CONF_PHONE_HEADER,
    CONF_REFRESH_MINUTES,
    CONF_RELEASE_IGNORE,
    CONF_REPO_HOMEPAGE,
    CONF_REPO_RULESETS_FROM,
    CONF_REPO_TOPICS,
    CONF_REPO_VISIBILITY,
    CONF_SUGGEST_STARRED,
    DEFAULTS,
    DOMAIN,
    HIDE_TOOLBAR_CHOICES,
    MAX_AI_PROMPT_LENGTH,
    MAX_BRANCH_AGE_DAYS,
    MAX_FILTER_LENGTH,
    MAX_REFRESH_MINUTES,
    MIN_REFRESH_MINUTES,
    PANEL_PATH,
    PANEL_URL,
    PHONE_HEADERS,
    REPO_PROTECTIONS,
    SIGNAL_CLOSED_READ,
    SIGNAL_ITEMS_UPDATED,
    SIGNAL_OWNED_FETCHED,
    SIGNAL_OWNED_UPDATED,
    VERSION,
)
from .gh_account import async_use_gh
from .gh_cli import MAX_DESCRIPTION, MAX_HOMEPAGE, MAX_TOPICS, VISIBILITIES, async_create
from .items import async_items, async_mine, async_owned_todo, async_repo_items, current_items, current_todo
from .merge import MAX_STATES, async_merge, async_states, async_update_branch
from .owned import async_owned, current_owned
from .rate import async_rate
from .repositories import async_add_repository, async_apply, async_overview
from .runs import async_cancel, async_jobs, async_runs
from .settings import PROTECT, RULESETS_FROM, config_entry, hide_toolbar, settings

MAX_REPOSITORIES = 500


async def _async_register_sidebar(hass: HomeAssistant) -> None:
    # hide_toolbar here too: the panel knows it as soon as it is created, before its settings arrive (no title bar
    # shown then hidden while the page loads)
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_PATH,
        webcomponent_name="github-panel",
        sidebar_title="GitHub",
        sidebar_icon="mdi:github",
        module_url=f"{PANEL_URL}?v={VERSION}",
        require_admin=True,
        config={"version": VERSION, CONF_HIDE_TOOLBAR: settings(config_entry(hass))[CONF_HIDE_TOOLBAR]},
    )


async def async_register_panel(hass: HomeAssistant) -> None:
    """Add GitHub to the sidebar (administrators only) and the panel's commands."""
    await _async_register_sidebar(hass)
    for command in (
        _ws_repositories,
        _ws_follow,
        _ws_add_repository,
        _ws_items,
        _ws_subscribe_items,
        _ws_subscribe_totals,
        _ws_mine,
        _ws_owned,
        _ws_rate,
        _ws_subscribe_owned,
        _ws_owned_todo,
        _ws_closed_read,
        _ws_subscribe_closed_read,
        _ws_repo_items,
        _ws_branches,
        _ws_delete_branches,
        _ws_runs,
        _ws_run_jobs,
        _ws_cancel_run,
        _ws_merge_pull,
        _ws_update_branch,
        _ws_pull_states,
        _ws_gh_status,
        _ws_create_repo,
        _ws_settings,
        _ws_update_settings,
    ):
        websocket_api.async_register_command(hass, command)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/repositories"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_repositories(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    overview = await async_overview(hass, settings(config_entry(hass)))
    connection.send_result(msg["id"], overview.as_dict())


# owner/repo, or empty: the template repository whose rulesets a new repository gets
_NAMES = vol.All(
    [vol.All(str, vol.Length(min=3, max=200), vol.Match(r"^[^/\s]+/[^/\s]+$"))], vol.Length(max=MAX_REPOSITORIES)
)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/follow",
        vol.Optional("add", default=list): _NAMES,
        vol.Optional("remove", default=list): _NAMES,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_follow(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    try:
        result = await async_apply(hass, add=msg["add"], remove=msg["remove"])
    except ValueError as err:
        connection.send_result(msg["id"], {"ok": False, "error": str(err)})
        return
    _refresh_items_soon(hass)
    connection.send_result(msg["id"], {"ok": True, **result})


def _refresh_items_soon(hass: HomeAssistant) -> None:
    """The followed repositories changed: fetch their issues and pull requests now, out of the poller's cycle."""
    if poller := hass.data.get(DOMAIN, {}).get("poller"):
        poller.async_refresh_soon()


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/add_repository", vol.Required("repo"): vol.All(str, vol.Length(min=3, max=300))}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_add_repository(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Follow a repository of another account, given by its name or address (checked on GitHub first)."""
    try:
        result = await async_add_repository(hass, msg["repo"])
    except ValueError as err:
        result = {"ok": False, "error": str(err)}
    if result.get("added"):
        _refresh_items_soon(hass)
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/items", vol.Optional("refresh", default=False): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_items(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The open issues and pull requests. ``refresh`` queries GitHub now (the panel's Refresh button); otherwise
    the cache the background poller fills is returned, without any GitHub query."""
    if msg["refresh"]:
        items = await async_items(hass, refresh=True)
        async_dispatcher_send(hass, SIGNAL_ITEMS_UPDATED)
    else:
        items = current_items(hass)
    connection.send_result(msg["id"], items.as_dict())


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe_items"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_subscribe_items(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Push the cached issues and pull requests to the panel: the current snapshot now, then after each poll."""

    @callback
    def _forward() -> None:
        connection.send_message(websocket_api.event_message(msg["id"], current_items(hass).as_dict()))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_ITEMS_UPDATED, _forward)
    connection.send_result(msg["id"])
    _forward()


def totals(items: Any, todo: Any = None, marks: dict[str, str] | None = None, owned: Any = None) -> dict[str, Any]:
    """The open issue and pull request counts of the sidebar badge, from the caches: the followed repositories of
    other accounts, plus all of your own repositories (To handle of My repositories, followed or not), with the
    unread comments on your closed issues among the issues — and your repositories whose default branch's CI fails
    (from the last fetch of My repositories; archived ones have no CI)."""
    owner, own = next(iter((todo.totals or {}).items()), (None, None)) if todo and not todo.error else (None, None)
    counts = [
        t for repo, t in (items.totals or {}).items() if not owner or repo.split("/")[0].casefold() != owner.casefold()
    ]
    if own:
        counts.append(own)
    if todo and not todo.error and (closed := unread(todo.closed or [], marks or {})):
        counts.append({"issues": closed})
    return {
        "issues": sum(t.get("issues", 0) for t in counts),
        "pulls": sum(t.get("pulls", 0) for t in counts),
        "ci_failing": sum(
            1
            for r in (owned.repositories if owned and not owned.error else [])
            if (r.get("ci") or {}).get("state") == "failure"
        ),
        "pending": items.fetched_at is None and items.error is None and not own,
        "error": items.error,
    }


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe_totals"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_subscribe_totals(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Push the two counts of the sidebar badge (loaded on every page): now, then after each poll — not the lists,
    which weigh hundreds of kilobytes with many followed repositories."""

    @callback
    def _forward() -> None:
        totals_now = totals(current_items(hass), current_todo(hass), current_marks(hass), current_owned(hass))
        connection.send_message(websocket_api.event_message(msg["id"], totals_now))

    await async_marks(hass)  # loaded before the first count
    offs = [
        async_dispatcher_connect(hass, signal, _forward)
        for signal in (SIGNAL_ITEMS_UPDATED, SIGNAL_OWNED_UPDATED, SIGNAL_OWNED_FETCHED, SIGNAL_CLOSED_READ)
    ]

    @callback
    def _unsubscribe() -> None:
        for off in offs:
            off()

    connection.subscriptions[msg["id"]] = _unsubscribe
    connection.send_result(msg["id"])
    _forward()


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/mine", vol.Optional("refresh", default=False): bool})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_mine(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The open pull requests of the token's user, across every repository. Cached 5 minutes by the integration;
    ``refresh`` (the panel's Refresh button) asks GitHub again."""
    mine = await async_mine(hass, refresh=msg["refresh"])
    connection.send_result(msg["id"], mine.as_dict())


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/owned", vol.Optional("refresh", default=False): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_owned(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Every repository of the token's user with its counters and latest activity (the My repositories tab)."""
    owned = await async_owned(hass, refresh=msg["refresh"])
    connection.send_result(msg["id"], owned.as_dict())
    async_dispatcher_send(hass, SIGNAL_OWNED_FETCHED)  # the sidebar badge counts its failing CIs


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/rate"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_rate(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The GitHub requests left this hour (My repositories)."""
    connection.send_result(msg["id"], await async_rate(hass))


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/owned_todo", vol.Optional("refresh", default=False): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_owned_todo(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """To handle in My repositories: the latest open issues and pull requests of all your repositories, and the
    closed issues commented after closing, each with ``read``."""
    result = (await async_owned_todo(hass, refresh=msg["refresh"])).as_dict()
    result["closed"] = annotate(result["closed"], await async_marks(hass))
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/closed_read",
        # GitHub's id of the issue (a node id such as I_kwDO…)
        vol.Required("issue"): vol.All(str, vol.Length(min=1, max=100), vol.Match(r"^[A-Za-z0-9_=-]+$")),
        # The time of the latest comment read (ISO 8601, as GitHub gives it); null: unread again
        vol.Required("at"): vol.Any(None, vol.All(str, vol.Length(min=10, max=40))),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_closed_read(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Mark a closed issue commented after closing read (hidden until a newer comment) or unread."""
    await async_mark(hass, msg["issue"], msg["at"])
    connection.send_result(msg["id"], {"ok": True})


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe_closed_read"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_subscribe_closed_read(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Push the read marks ``{issue id: time of the comment read}`` when one changes (another device marked one)."""

    @callback
    def _forward() -> None:
        connection.send_message(websocket_api.event_message(msg["id"], {"marks": current_marks(hass)}))

    await async_marks(hass)
    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_CLOSED_READ, _forward)
    connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe_owned"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_subscribe_owned(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Push My repositories to the panel after each background fetch (nothing is fetched here)."""

    @callback
    def _forward() -> None:
        if (owned := current_owned(hass)) is not None:
            connection.send_message(websocket_api.event_message(msg["id"], owned.as_dict()))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_OWNED_UPDATED, _forward)
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/repo_items",
        vol.Required("repo"): vol.All(str, vol.Length(min=3, max=200)),
        vol.Optional("refresh", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_repo_items(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The open issues and pull requests of one repository (unfolded in My repositories)."""
    items = await async_repo_items(hass, msg["repo"], refresh=msg["refresh"])
    connection.send_result(msg["id"], items.as_dict())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/branches",
        vol.Optional("refresh", default=False): bool,
        # The oldest list that will do, in seconds: the tab's badge asks GitHub less often than the tab
        vol.Optional("max_age", default=CACHE_SECONDS): vol.All(int, vol.Range(min=0, max=86400)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_branches(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The branches of the token user's repositories (the panel keeps those older than the age of Settings)."""
    connection.send_result(msg["id"], (await async_branches(hass, msg["refresh"], msg["max_age"])).as_dict())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/delete_branches",
        vol.Required("branches"): vol.All(
            [
                vol.Schema(
                    {
                        vol.Required("repo"): vol.All(str, vol.Length(min=3, max=200)),
                        vol.Required("branch"): vol.All(str, vol.Length(min=1, max=250)),
                        # Its last commit as the panel showed it: with others pushed since, it is not deleted
                        vol.Optional("sha"): vol.Any(None, vol.All(str, vol.Match(r"^[0-9a-f]{40,64}$"))),
                    }
                )
            ],
            vol.Length(min=1, max=MAX_DELETE),
        ),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_delete_branches(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Delete the chosen branches: ``{"ok": True, "results": [{"repo", "branch", "ok", "error"?}]}``."""
    connection.send_result(msg["id"], await async_delete(hass, msg["branches"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/runs",
        vol.Optional("refresh", default=False): bool,
        vol.Optional("follow", default=True): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_runs(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    connection.send_result(msg["id"], (await async_runs(hass, msg["refresh"], msg["follow"])).as_dict())


_RUN = {
    vol.Required("repo"): vol.All(str, vol.Length(min=3, max=200)),
    vol.Required("run"): vol.All(int, vol.Range(min=1)),
}


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/run_jobs", **_RUN})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_run_jobs(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    connection.send_result(msg["id"], await async_jobs(hass, msg["repo"], msg["run"]))


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/cancel_run", **_RUN})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_cancel_run(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    connection.send_result(msg["id"], await async_cancel(hass, msg["repo"], msg["run"]))


_PULL = {
    vol.Required("repo"): vol.All(str, vol.Length(min=3, max=200)),
    vol.Required("number"): vol.All(int, vol.Range(min=1)),
    # The last commit the panel showed: another one pushed since is not merged, nor rebased, unseen
    vol.Required("sha"): vol.All(str, vol.Match(r"^[0-9a-f]{40,64}$")),
}


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/merge_pull",
        **_PULL,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_merge_pull(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Merge a pull request, its state read again first: ``{"ok": True}`` or ``{"ok": False, "error", "pull"?}``."""
    connection.send_result(msg["id"], await async_merge(hass, msg["repo"], msg["number"], msg["sha"]))


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/update_branch", **_PULL})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_update_branch(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Rebase a pull request's branch on its base branch: ``{"ok": True, "pull"}`` or ``{"ok": False, "error"}``."""
    connection.send_result(msg["id"], await async_update_branch(hass, msg["repo"], msg["number"], msg["sha"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/pull_states",
        vol.Required("pulls"): vol.All(
            [
                vol.Schema(
                    {
                        vol.Required("repo"): vol.All(str, vol.Length(min=3, max=200)),
                        vol.Required("number"): vol.All(int, vol.Range(min=1)),
                    }
                )
            ],
            vol.Length(min=1, max=MAX_STATES),
        ),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_pull_states(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The checks, conflicts… of these pull requests as they are now on GitHub (nothing kept but in the lists)."""
    connection.send_result(msg["id"], await async_states(hass, msg["pulls"]))


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/gh_status", vol.Optional("refresh", default=False): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_gh_status(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Whether gh is installed and signed in: the panel shows its Create tab only then, and the lists
    are read with its account."""
    connection.send_result(msg["id"], await async_use_gh(hass, refresh=msg["refresh"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/create_repo",
        vol.Required("name"): vol.All(str, vol.Length(min=1, max=100)),
        vol.Optional("owner", default=""): vol.All(str, vol.Length(max=39)),
        vol.Optional("description", default=""): vol.All(str, vol.Length(max=MAX_DESCRIPTION)),
        vol.Optional("homepage", default=""): vol.All(str, vol.Length(max=MAX_HOMEPAGE)),
        vol.Optional("topics", default=list): vol.All([vol.All(str, vol.Length(max=50))], vol.Length(max=MAX_TOPICS)),
        vol.Optional("visibility", default="public"): vol.In(VISIBILITIES),
        # The protections of this repository; missing ones: the defaults of Settings
        vol.Optional("protect", default=dict): PROTECT,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_create_repo(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Create a repository with gh, then protect it: ``{"ok": True, "full_name", "url", "steps"}`` or
    ``{"ok": False, "error"}``."""
    current = settings(config_entry(hass))
    protect = {key: current[key] for key in (*REPO_PROTECTIONS, CONF_REPO_RULESETS_FROM)} | msg["protect"]
    result = await async_create(
        hass,
        name=msg["name"],
        owner=msg["owner"],
        description=msg["description"],
        homepage=msg["homepage"],
        topics=msg["topics"],
        visibility=msg["visibility"],
        protect=protect,
    )
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/settings"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_settings(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    connection.send_result(msg["id"], {"settings": settings(config_entry(hass))})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/update_settings",
        vol.Optional(CONF_FILTER): vol.All(str, vol.Length(max=MAX_FILTER_LENGTH)),
        vol.Optional(CONF_SUGGEST_STARRED): bool,
        vol.Optional(CONF_IGNORE_ARCHIVED): bool,
        vol.Optional(CONF_NOTIFY_ISSUES): bool,
        vol.Optional(CONF_NOTIFY_PULLS): bool,
        vol.Optional(CONF_NOTIFY_RELEASES): bool,
        vol.Optional(CONF_AI_ASSISTANT): vol.In(AI_ASSISTANTS),
        **{vol.Optional(key): vol.All(str, vol.Length(max=MAX_AI_PROMPT_LENGTH)) for key in AI_PROMPTS},
        vol.Optional(CONF_PHONE_HEADER): vol.In(PHONE_HEADERS),
        vol.Optional(CONF_HIDE_TOOLBAR): vol.All(vol.Any(bool, vol.In(HIDE_TOOLBAR_CHOICES)), hide_toolbar),
        vol.Optional(CONF_REFRESH_MINUTES): vol.All(
            vol.Coerce(int), vol.Range(min=MIN_REFRESH_MINUTES, max=MAX_REFRESH_MINUTES)
        ),
        vol.Optional(CONF_OWNED_REFRESH_MINUTES): vol.All(vol.Coerce(int), vol.Range(min=0, max=MAX_REFRESH_MINUTES)),
        vol.Optional(CONF_OWNED_HIDE_ARCHIVED): bool,
        vol.Optional(CONF_RELEASE_IGNORE): vol.All(str, vol.Length(max=MAX_FILTER_LENGTH)),
        vol.Optional(CONF_OWNED_NOTIFY_ISSUES): bool,
        vol.Optional(CONF_OWNED_NOTIFY_PULLS): bool,
        vol.Optional(CONF_OWNED_NOTIFY_RELEASES): bool,
        vol.Optional(CONF_OWNED_NOTIFY_CI): bool,
        vol.Optional(CONF_BRANCH_AGE_DAYS): vol.All(vol.Coerce(int), vol.Range(min=0, max=MAX_BRANCH_AGE_DAYS)),
        # Defaults of the New repository tab
        vol.Optional(CONF_REPO_VISIBILITY): vol.In(VISIBILITIES),
        vol.Optional(CONF_REPO_HOMEPAGE): vol.All(str, vol.Length(max=MAX_HOMEPAGE)),
        vol.Optional(CONF_REPO_TOPICS): vol.All(str, vol.Length(max=MAX_FILTER_LENGTH)),
        vol.Optional(CONF_REPO_RULESETS_FROM): RULESETS_FROM,
        **{vol.Optional(key): bool for key in REPO_PROTECTIONS},
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_update_settings(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    if (entry := config_entry(hass)) is None:
        connection.send_result(msg["id"], {"ok": False, "error": "not_found"})
        return
    current = settings(entry)
    updated = {key: msg.get(key, current[key]) for key in DEFAULTS}
    for key in (CONF_FILTER, CONF_RELEASE_IGNORE):
        updated[key] = ", ".join(p.strip() for p in updated[key].split(",") if p.strip())
    # A key an older version saved (include_starred…) is dropped too
    if updated != current or set(entry.options) - set(DEFAULTS):
        hass.config_entries.async_update_entry(entry, options=updated)
        if updated[CONF_HIDE_TOOLBAR] != current[CONF_HIDE_TOOLBAR]:
            # The title bar choice is in the panel's registration: registered again with it
            frontend.async_remove_panel(hass, PANEL_PATH)
            await _async_register_sidebar(hass)
    connection.send_result(msg["id"], {"ok": True, "settings": updated})
