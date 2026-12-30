import { GITHUB_PANEL_HOME, GITHUB_PANEL_OWNED_SORTS, GITHUB_PANEL_SORTS, GITHUB_PANEL_TABS } from "./core.js";
import { GITHUB_PANEL_ICONS, githubPanelEsc, githubPanelHideMode } from "./helpers.js";
import { GITHUB_PANEL_STRINGS } from "./i18n/github-panel-translations.js";
import { fitScene } from "../github-card/desk-scene.js";
import { GITHUB_PANEL_SCENES } from "./tab-scenes.js";
import { githubPanelFold } from "./fold.js";
import { GITHUB_PHONE_CSS } from "./phone.js";
import { GITHUB_PANEL_STYLE } from "./panel-style.js";
import { githubPanelIcon, githubPanelSetHtml } from "./helpers.js";
// ── End of the folded top bar ──

// Contrast (ha-* charter: soft-shadowed cards): the cards stand out from the page and their rows from the cards, in a
// light theme (deeper soft shadow, rows tinted from the text colour) as in a dark one (cards raised a step with a thin
// edge). An adopted stylesheet, so it survives every render and comes after the panel's own styles.
const HA_PANEL_CONTRAST_CSS = `:host { --ha-card-box-shadow:0 1px 3px rgba(31,35,40,.10), 0 12px 30px rgba(47,111,222,.16); --secondary-background-color:color-mix(in srgb, var(--primary-text-color, #1f2328) 7%, var(--card-background-color, #fff)); --gh-sec:var(--secondary-background-color); }
:host(.contrast-dark) { --card-background-color:color-mix(in srgb, #fff 12%, var(--primary-background-color, #111)); --ha-card-background:var(--card-background-color); --secondary-background-color:color-mix(in srgb, #fff 19%, var(--primary-background-color, #111)); --ha-card-box-shadow:inset 0 0 0 1px rgba(255,255,255,.08), 0 10px 26px rgba(0,0,0,.45); }
.box, .card { box-shadow:var(--ha-card-box-shadow); }`;

/** Applies the contrast stylesheet once the shadow root exists, and follows Home Assistant's dark mode. */
function haPanelContrast(el, hass) {
  el.classList?.toggle("contrast-dark", Boolean(hass?.themes?.darkMode));
  const root = el.shadowRoot;
  if (el._contrastSheet) return;
  if (!root) {
    // The shadow root comes with the first render: try again right after it
    setTimeout(() => el.shadowRoot && !el._contrastSheet && haPanelContrast(el, hass), 0);
    return;
  }
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HA_PANEL_CONTRAST_CSS);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    el._contrastSheet = sheet;
  } catch (_err) {
    // No constructable stylesheet (tests): the panel keeps its own styles
  }
}

export class GitHubPanel extends HTMLElement {
  static STYLE = GITHUB_PANEL_STYLE;

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    // The counters and latest activity of the unfolded repository and of the account open their more-info dialog
    // (a click, or Enter / Space on the focused row); their GitHub links open as links.
    const moreInfo = (ev) => {
      const el = ev.target?.closest?.(".dt [data-entity]");
      if (!el || ev.target.closest("a")) return;
      if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: el.dataset.entity }, bubbles: true, composed: true }));
    };
    this.shadowRoot.addEventListener?.("click", moreInfo);
    this.shadowRoot.addEventListener?.("keydown", moreInfo);
    this.shadowRoot.addEventListener?.("click", (ev) => this._mergeClick(ev));
    this.shadowRoot.addEventListener?.("click", (ev) => this._botClick(ev));
    this.shadowRoot.addEventListener?.("click", (ev) => this._aiClick(ev));
    this.shadowRoot.addEventListener?.("click", (ev) => this._pageClick(ev));
    this.shadowRoot.addEventListener?.("change", (ev) => this._pageSizeChange(ev));
    this._tab = GITHUB_PANEL_HOME;
    this._overview = null;
    this._settings = null;
    this._draft = {};
    this._query = "";
    this._busy = false;
    this._message = null; // { tone, text }
    this._confirm = null; // repository whose unfollowing is being confirmed
    this._selected = new Set(); // repositories not followed yet, ticked to follow them together
    this._items = null; // open issues and pull requests, loaded with the first of their tabs
    this._itemsBusy = false;
    this._itemRepo = ""; // repository filter of the Issues and Pull requests tabs
    this._mine = null; // my open pull requests (any repository), loaded when the My pull requests tab opens
    this._mineBusy = false;
    this._sort = "followed"; // order of the Repositories tab
    this._runs = null; // the workflow runs under way or queued, read again while their tab is shown
    this._runFilter = "";
    this._runOpen = null; // the run unfolded, and the one whose Cancel waits for the confirmation
    this._runAsk = null;
    this._runNote = null; // the answer of the last Cancel
    this._runJobs = new Map(); // the jobs read, per run
    this._branches = null; // branches of my repositories, loaded when the panel opens (its badge) and when the Branches tab does
    this._owned = null; // all my repositories with their counters, loaded when the My repositories tab opens
    this._ownedBusy = false;
    this._ownedQuery = "";
    this._ownedSort = "name";
    this._ownedOpen = null; // the unfolded repository of the My repositories tab
    this._repoItems = new Map(); // open issues and pull requests of the repositories unfolded there: name → answer
    this._branchesBusy = false;
    this._branchBusy = false; // deleting
    this._branchFilter = ""; // "done": merged or on the default branch, "open": the others, "": all
    this._branchSel = new Set(); // ticked branches, "owner/repo\nbranch"
    this._branchQuery = "";
    this._branchConfirm = false;
    this._branchResult = null; // the last deletion's results
    this._merge = null; // the pull request being merged: { key, sha, busy, error } (null: none asked)
    this._followOpen = false; // the Repositories tab opened from Settings, without a followed repository
    this._aiEdit = "issues"; // the prompt shown in Settings
    this._ai = null; // Ask AI: the request whose sheet is unfolded
    this._aiLeft = new Set(); // the repositories unticked in the list of the releases
    this._ownedWaitOnly = false; // My repositories: only those waiting for a release
    this._bot = null; // the Dependabot pull requests merged together: { step: ask | run | done, … }
    this._pages = new Map(); // the position of the first item shown of each long list (none: 0)
    this._gh = null; // the GitHub CLI on the Home Assistant host: { installed, authenticated, login, error }
    this._form = GitHubPanel.emptyForm(); // New repository
    this._creating = false;
    this._created = null; // the last creation's result, or { ok: false, error }
    try {
      const saved = localStorage.getItem("github_card.repos_sort");
      if (GITHUB_PANEL_SORTS.includes(saved)) this._sort = saved;
      const owned = localStorage.getItem("github_card.owned_sort");
      if (GITHUB_PANEL_OWNED_SORTS.includes(owned)) this._ownedSort = owned;
    } catch (_err) {
      // no storage: the default order
    }
  }

  // /github-config/<tab> opens that tab (Home Assistant sets the route; the base address is My repositories)
  set route(route) {
    const path = (route?.path || "").split("/").filter(Boolean)[0];
    const tab = GITHUB_PANEL_TABS.includes(path) && this._tabShown(path) ? path : GITHUB_PANEL_HOME;
    if (tab !== this._tab) this._showTab(tab);
  }

  set panel(panel) {
    this._panel = panel;
    this._syncBare();
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) this._menu.narrow = narrow;
    if (this._tabMenu) this._tabMenu.narrow = narrow;
    this._syncBare();
  }

  // The top bar hidden as saved (Settings): for everyone, or for a user who is not an administrator; until the settings
  // arrive, the panel's registration says it, so the bar is never shown then hidden while loading. The tabs stay.
  _bare() {
    const mode = githubPanelHideMode(this._settings?.hide_toolbar ?? this._panel?.config?.hide_toolbar);
    return mode === "all" || (mode === "non_admin" && this._hass?.user?.is_admin === false);
  }

  _syncBare() {
    this._phone?.();
    this.toggleAttribute?.("bare", this._bare());
    // Where Home Assistant shows the menu button: narrow screen, or the sidebar set to always hidden
    this.toggleAttribute?.("menu", Boolean(this._narrow) || this._hass?.dockedSidebar === "always_hidden");
  }

  set hass(hass) {
    haPanelContrast(this, hass);
    const first = !this._hass;
    const before = this._lang();
    // Home Assistant sets hass on every state change of the house: the counters are redrawn only when a GitHub sensor
    // the panel shows changed, the top bar when the theme flips or its "updated … ago" line is 30 s old
    const counters = !first && this._watchedChanged(hass);
    const head = !first && (Boolean(hass?.themes?.darkMode) !== Boolean(this._hass?.themes?.darkMode) || Date.now() - (this._headAt || 0) > 30000);
    this._hass = hass;
    if (this._menu) this._menu.hass = hass;
    if (this._tabMenu) this._tabMenu.hass = hass;
    this._syncBare();
    if (counters) this._updateInfo();
    if (head) this._renderHead();
    if (first) this._start();
    else if (this._lang() !== before) this._render();
  }

  /** Drawn in English until its language file is in (scripts/i18n-split.mjs), then again in that language. */
  languageLoaded() {
    if (this._hass) this._render();
  }

  connectedCallback() {
    if (this._hass && !this._unsub) this._subscribe();
    if (!this._fold && this.shadowRoot?.querySelector?.(".topbar")) this._attachFold();
    this._fitScene();
    this._watchConnection(true);
    this._watchPulls();
    this._watchRuns();
    // Back on the panel after a failed load: try again now.
    if (this._hass && this._failed) this._reload();
  }

  disconnectedCallback() {
    this._fold?.detach();
    this._fold = null;
    this._fitObserver?.disconnect();
    this._fitted = null;
    this._watchConnection(false);
    clearTimeout(this._retryTimer);
    clearTimeout(this._watchTimer);
    clearTimeout(this._runsTimer);
    for (const key of ["_unsub", "_itemsUnsub", "_ownedUnsub", "_closedUnsub"]) {
      if (!this[key]) continue;
      this[key].then((off) => off()).catch(() => {});
      this[key] = null;
    }
  }


  // The connection back (Home Assistant restarted, the app resumed): load again, the data may have changed meanwhile.
  _watchConnection(on) {
    const connection = this._hass?.connection;
    if (!connection?.addEventListener) return;
    this._onReady ||= () => this._reload();
    connection.removeEventListener("ready", this._onReady);
    if (on) connection.addEventListener("ready", this._onReady);
  }

  // A load that failed (Home Assistant still starting, the connection dropped) is tried again after 2 s, 5 s, 15 s,
  // then every 30 s while the panel is shown, instead of leaving it empty.
  _retry(failed) {
    clearTimeout(this._retryTimer);
    this._failed = failed;
    if (!failed) {
      this._retries = 0;
      return;
    }
    const delay = [2000, 5000, 15000, 30000][Math.min(this._retries || 0, 3)];
    this._retries = (this._retries || 0) + 1;
    this._retryTimer = setTimeout(() => {
      if (this.isConnected) this._reload();
    }, delay);
  }

  /** Whether a load failed because the connection to Home Assistant dropped (page in the background, computer asleep,
   * Home Assistant restarting), not GitHub: nothing to say about GitHub then, what is shown stays and the load is
   * tried again. The websocket client rejects with its code 3, bare or in an `error`. */
  _dropped(err) {
    const lost = [err, err?.code, err?.error, err?.error?.code].includes(3) || this._errorText(err) === "Connection lost";
    if (!lost) return false;
    this._loadFailed = true;
    // During a reload, its end plans the retry of the lot; one already planned is enough
    if (!this._reloading && !this._failed) this._retry(true);
    return true;
  }

  async _reload() {
    this._loadFailed = false;
    this._reloading = true;
    // My repositories, when its last load was dropped with the connection
    if (this._tab === "owned" && (!this._owned || this._ownedLost) && !this._ownedBusy) this._loadOwned();
    if (this._ownedOpen && !this._repoItems.has(this._ownedOpen)) this._loadRepoItems(this._ownedOpen);
    // To handle of My repositories at once (cached by the integration): the tab's badge
    await Promise.all([this._loadSettings(), this._load(), this._loadGh(), this._loadOwnedTodo()]);
    this._loadRuns();
    // The branches last, not at once with the others: GitHub refuses heavy queries that pile up
    this._loadMine().then(() => this._loadBranchesBadge());
    this._reloading = false;
    // One retry for the lot, whichever failed
    this._retry(this._loadFailed);
  }
  // Full code when it has a table (sr-Latn), else its base (de-AT → de), else English
  _lang() {
    const code = this._hass?.language || "en";
    if (GITHUB_PANEL_STRINGS[code]) return code;
    const base = code.split("-")[0];
    return GITHUB_PANEL_STRINGS[base] ? base : "en";
  }

  _errorText(err) {
    for (const value of [err?.message, err?.error?.message, err?.error, err?.code, err?.error?.code, err]) {
      if (typeof value === "number") return String(value);
      if (typeof value === "string" && value.trim() && value !== "[object Object]") return value;
    }
    return "—";
  }

  _t(key, vars = {}) {
    let text = GITHUB_PANEL_STRINGS[this._lang()][key] ?? GITHUB_PANEL_STRINGS.en[key] ?? key;
    for (const [k, v] of Object.entries(vars)) text = text.replace(`{${k}}`, () => (k === "error" ? this._errorText(v) : v));
    return text;
  }

  // The panel draws everything itself (the unfolded repository and the account too): no card to load.
  async _start() {
    this._render();
    this._subscribe();
    this._watchConnection(this.isConnected);
    await this._reload();
  }

  // Reload the list when the GitHub integration changes (a repository followed elsewhere, a reload)
  _subscribe() {
    if (this._unsub || !this._hass?.connection) return;
    this._unsub = this._hass.connection
      .subscribeMessage(
        (events) => {
          if (!this._busy && [].concat(events || []).some((ev) => ev?.entry?.domain === "github")) this._load();
        },
        { type: "config_entries/subscribe" },
      )
      .catch(() => () => {});
    this._subscribeItems();
    this._subscribeOwned();
    this._subscribeClosedRead();
  }

  // My issues: the read marks of the closed issues commented after closing, pushed when one changes (another device)
  _subscribeClosedRead() {
    if (this._closedUnsub || !this._hass?.connection) return;
    this._closedUnsub = this._hass.connection
      .subscribeMessage((msg) => this._applyClosedMarks(msg?.marks || {}), { type: "github_card/subscribe_closed_read" })
      .catch(() => () => {});
  }

  // My repositories: pushed after each background fetch (when an interval is set in Settings)
  _subscribeOwned() {
    if (this._ownedUnsub || !this._hass?.connection) return;
    this._ownedUnsub = this._hass.connection
      .subscribeMessage(
        (owned) => {
          if (!owned || (owned.error && this._owned?.repositories?.length)) return;
          this._owned = owned;
          this._renderOwned();
          this._loadRate();
          // The background fetch refreshed To handle too: read it from the cache
          this._loadOwnedTodo();
          this._loadMine();
        },
        { type: "github_card/subscribe_owned" },
      )
      .catch(() => () => {});
  }

  // The open issues and pull requests: pushed by the background poller (the current snapshot at once, then after
  // each fetch), so the panel shows them without ever querying GitHub when a tab opens.
  _subscribeItems() {
    if (this._itemsUnsub || !this._hass?.connection) return;
    this._itemsUnsub = this._hass.connection
      .subscribeMessage(
        (items) => {
          this._items = items;
          this._itemsBusy = false;
          this._renderItems("issues");
          this._renderItems("pulls");
          this._renderHandle();
          this._updateTabBadges();
          // The poll refreshed To handle of My repositories too: its tab badge follows
          this._loadOwnedTodo();
          this._loadMine();
        },
        { type: "github_card/subscribe_items" },
      )
      .catch(() => () => {});
  }

  async _load() {
    try {
      this._overview = await this._hass.callWS({ type: "github_card/repositories" });
      // Known: Issues and Pull requests follow the followed repositories from now on
      this._overviewOk = true;
      // The error of a failed load goes once a load succeeds (a retry, the connection back).
      if (this._message && this._message === this._loadError) this._message = null;
    } catch (err) {
      if (!this._dropped(err)) {
        this._message = { tone: "bad", text: this._t("error", { error: err?.message || err }) };
        this._loadError = this._message;
      }
      this._overview = this._overview || { configured: true, followed: [], offered: [], offered_error: true };
      this._loadFailed = true;
    }
    this._syncTabs();
    this._renderRepos();
    // My repositories flags the followed ones
    if (this._owned) this._renderOwned();
  }

  async _loadSettings() {
    try {
      this._settings = (await this._hass.callWS({ type: "github_card/settings" })).settings;
    } catch (_err) {
      this._settings = this._settings || { filter: "", suggest_starred: true, ignore_archived: false, notify_issues: false, notify_pulls: false, notify_releases: false, refresh_minutes: 15 };
      this._loadFailed = true;
    }
    this._syncBare();
    this._renderSettings();
    this._renderCreate();
    this._renderBranches();
    this._renderOwned();
    // The age of the branches counted
    this._updateTabBadges();
  }

  // ── Tabs ──

  /** Whether a tab may open (an address to it): New repository only when gh is signed in, Issues, Pull requests
   * and Repositories only with followed repositories — until the status or the repositories arrive, an address to them is kept. */
  _tabShown(tab) {
    if (tab === "create") return !this._gh || Boolean(this._gh.authenticated);
    if (tab === "issues" || tab === "pulls") return !this._overviewOk || this._hasFollowed();
    if (tab === "repos") return !this._overviewOk || this._reposUsed();
    return true;
  }

  /** The tabs in the row: New repository once gh is known to be signed in, Issues and Pull requests once followed
   * repositories are known (they list only the followed repositories' items). */
  _tabs() {
    return GITHUB_PANEL_TABS.filter((tab) => {
      if (tab === "create") return Boolean(this._gh?.authenticated);
      if (tab === "issues" || tab === "pulls") return Boolean(this._overviewOk) && this._hasFollowed();
      if (tab === "repos") return Boolean(this._overviewOk) && this._reposUsed();
      return true;
    });
  }

  /** Whether the Repositories tab has something to show: a followed repository of another account — or it was opened
   * from Settings to follow a first one, or GitHub is not set up yet (the tab says how). */
  _reposUsed() {
    return this._followOpen || !this._overview?.configured || this._followedOthers().length > 0;
  }

  /** The Repositories tab opened from Settings, shown until it is left. */
  _openFollow() {
    this._followOpen = true;
    this._syncTabs();
    this._goTab("repos", true);
  }

  _hasFollowed() {
    return Boolean(this._overview?.followed?.length);
  }

  /** The row's tabs shown or hidden as `_tabs()` says; an open tab that is no longer offered goes back to the first tab (My repositories). */
  _syncTabs() {
    const shown = this._tabs();
    for (const tab of GITHUB_PANEL_TABS) {
      const button = this.shadowRoot?.getElementById?.(`tabbtn-${tab}`);
      if (button) button.hidden = !shown.includes(tab);
    }
    if (!this._tabShown(this._tab)) this._goTab(GITHUB_PANEL_HOME);
  }

  _goTab(tab, focus) {
    // A merge being confirmed is not kept from one tab to the next
    if ((this._merge || this._bot) && !this._merge?.busy) {
      this._merge = this._bot = null;
      this._renderMerge();
    }
    if (!GITHUB_PANEL_TABS.includes(tab) || !this._tabShown(tab)) return;
    this._showTab(tab, focus);
    if (tab !== "repos" && this._followOpen) this._followOpen = false;
    // A tab shown while it is open only (Repositories opened from Settings) goes away
    this._syncTabs();
    const base = (this._panel?.url_path || "github-config").replace(/^\//, "");
    try {
      history.replaceState(history.state, "", `/${base}${tab === GITHUB_PANEL_HOME ? "" : `/${tab}`}`);
    } catch (_err) {
      // no history (a test, a sandboxed page): the tab still shows
    }
  }

  _showTab(tab, focus) {
    this._tab = tab;
    const root = this.shadowRoot;
    for (const button of root.querySelectorAll?.(".tab") || []) {
      const selected = button.dataset.tab === tab;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      if (selected && focus) button.focus({ preventScroll: true });
    }
    for (const name of GITHUB_PANEL_TABS) {
      const section = root.getElementById?.(`tab-${name}`);
      if (section) section.hidden = name !== tab;
    }
    // The issues and pull requests are not fetched when their tab opens: a background poller fetches them on its
    // interval and pushes them here (see _subscribeItems).
    // My pull requests are not followed repositories, so they load the first time their tab opens (then cached).
    this._renderHead();
    if (tab === "mine" && !this._mine && !this._mineBusy) this._loadMine();
    // The Merge buttons waiting for their checks: read again now, then while the tab is shown
    this._checkPulls();
    this._watchPulls();
    if (tab === "branches" && !this._branchesBusy && this._branchesStale()) this._loadBranches();
    if (tab === "runs") this._loadRuns();
    this._watchRuns();
    if (tab === "owned" && !this._owned && !this._ownedBusy) this._loadOwned();
    else if (tab === "owned") this._loadRate();
    if (tab === "myissues") {
      if (!this._ownedTodo) this._loadOwnedTodo();
      else this._renderMyIssues();
    }
  }

  _render() {
    const root = this.shadowRoot;
    const tabs = GITHUB_PANEL_TABS.map((tab) => {
      const selected = tab === this._tab;
      const count = this._tabCount(tab);
      const badge = count ? `<span class="badge" aria-hidden="true">${count}</span>` : "";
      const hidden = this._tabs().includes(tab) ? "" : " hidden";
      return `<button class="tab${selected ? " active" : ""}" role="tab" id="tabbtn-${tab}" data-tab="${tab}" aria-selected="${selected}" aria-controls="tab-${tab}" tabindex="${selected ? 0 : -1}"${hidden}>${githubPanelEsc(this._t(tab))}${badge}</button>`;
    }).join("");
    const night = Boolean(this._hass?.themes?.darkMode);
    root.innerHTML = `
      <style>${GitHubPanel.STYLE}${GITHUB_PHONE_CSS}</style>
      <div class="topbar"><div class="banner${night ? " night" : ""} sc-${this._tab}">${GITHUB_PANEL_SCENES.svg(this._tab, night, this._sceneState(this._tab))}<div class="ground" aria-hidden="true"></div>
        <div class="bhead"><ha-menu-button class="hmenu"></ha-menu-button><div class="hinfo" style="display:contents"></div></div>
        <div class="hacts"></div></div></div>
      <div class="tabs" role="tablist"><ha-menu-button class="tabmenu"></ha-menu-button>${tabs}</div>
      <main>
        <section id="tab-repos" role="tabpanel" aria-labelledby="tabbtn-repos"><div id="repos"></div></section>
        <section id="tab-owned" role="tabpanel" aria-labelledby="tabbtn-owned"><div id="owned"></div></section>
        <section id="tab-runs" role="tabpanel" aria-labelledby="tabbtn-runs"><div id="runs"></div></section>
        <section id="tab-myissues" role="tabpanel" aria-labelledby="tabbtn-myissues"><div id="myissues"></div></section>
        <section id="tab-issues" role="tabpanel" aria-labelledby="tabbtn-issues"><div id="issues"></div></section>
        <section id="tab-pulls" role="tabpanel" aria-labelledby="tabbtn-pulls"><div id="pulls"></div></section>
        <section id="tab-mine" role="tabpanel" aria-labelledby="tabbtn-mine"><div id="mine"></div></section>
        <section id="tab-branches" role="tabpanel" aria-labelledby="tabbtn-branches"><div id="branches"></div></section>
        <section id="tab-create" role="tabpanel" aria-labelledby="tabbtn-create"><div id="create"></div></section>
        <section id="tab-settings" role="tabpanel" aria-labelledby="tabbtn-settings"><div id="settings"></div></section>
      </main>`;
    this._menu = root.querySelector(".topbar ha-menu-button");
    this._renderHead();
    this._tabMenu = root.querySelector(".tabmenu");
    for (const menu of [this._menu, this._tabMenu]) {
      if (!menu) continue;
      menu.hass = this._hass;
      menu.narrow = this._narrow;
    }
    for (const button of root.querySelectorAll(".tab")) {
      button.addEventListener("click", () => this._goTab(button.dataset.tab));
      // Left and right arrows move between the tabs, as in a native tab bar
      button.addEventListener("keydown", (ev) => {
        const step = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        ev.preventDefault();
        const tabs = this._tabs();
        const i = tabs.indexOf(this._tab);
        this._goTab(tabs[(i + step + tabs.length) % tabs.length], true);
      });
    }
    this._showTab(this._tab);
    this._renderRepos();
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    this._renderMine();
    this._renderOwned();
    this._renderRuns();
    this._renderBranches();
    this._renderCreate();
    this._renderSettings();
    this._attachFold();
  }

  /** The top bar folds on scroll into one bar with the tabs as icon pills (see githubPanelFold). */
  _attachFold() {
    this._fold?.detach();
    const I = GITHUB_PANEL_ICONS;
    this._fold = githubPanelFold(this, {
      top: ".topbar",
      tabs: ".tabs",
      tab: ".tab:not([hidden])",
      key: (b) => b.dataset.tab,
      icons: Object.fromEntries(GITHUB_PANEL_TABS.map((tab) => [tab, I[tab === "mine" ? "account" : this._tabIcon(tab)]])),
      badge: ".badge",
      name: ".topbar .bname",
      sub: ".topbar .bsub",
      icon: ".topbar .badge-ic",
      status: ".topbar .stpill",
      acts: ".topbar .hacts > *",
      accent: "var(--gh-accent)",
      menu: () => ({ hass: this._hass, narrow: this._narrow, show: this.hasAttribute("menu") }),
    });
  }


  /** The GitHub sensors the panel shows (followed repositories' rows and details, the account), kept per overview. */
  _watchedIds() {
    const o = this._overview;
    if (this._watched?.overview !== o) {
      const ids = Object.values(o?.sensors || {}).flatMap((m) => Object.values(m));
      this._watched = { overview: o, ids };
    }
    return this._watched.ids;
  }

  /** Whether one of the shown GitHub sensors changed between the current hass and `hass` (state objects are replaced
   * on change, so an identity check is enough). */
  _watchedChanged(hass) {
    const before = this._hass?.states;
    const after = hass?.states;
    if (!before || !after) return true;
    // A GitHub sensor renamed, disabled or moved: the entity registry changed
    if (hass.entities !== this._hass.entities) return true;
    return this._watchedIds().some((id) => before[id] !== after[id]);
  }

  /** A tab's icon in the top bar, as in the tab's own header. */
  _tabIcon(tab) {
    return { owned: "account", runs: "play", myissues: "issue", mine: "pr", issues: "issue", pulls: "pr", branches: "branch", create: "plus", settings: "cog" }[tab] || "code";
  }

  /** What the picture of a tab shows (see tab-scenes.js), from the data that tab lists. */
  _sceneState(tab) {
    const open = (count) => ({ is: count === null ? "wait" : count ? "on" : "calm", count: count || 0 });
    if (tab === "owned") return { is: this._ownedShown().some((r) => this._ownedCiFailing(r)) ? "bad" : "on" };
    if (tab === "myissues") {
      const t = this._ownedTodo;
      const known = t && !t.busy && !t.error;
      const issues = known ? this._myIssues() : [];
      return { ...open(known ? issues.length : null), labels: issues.slice(0, 4).map((i) => String(Number(i.number) || "")) };
    }
    if (tab === "mine") {
      const pulls = this._mine && !this._mine.pending && !this._mine.error ? this._mine.pulls || [] : null;
      const failing = (pulls || []).some((i) => i.checks === "FAILURE" || i.checks === "ERROR");
      return { ...open(pulls?.length ?? null), ...(failing ? { is: "bad" } : {}) };
    }
    if (tab === "repos") return open(this._overviewOk ? (this._overview?.followed || []).filter((name) => !this._isMine(name)).length : null);
    if (tab === "issues" || tab === "pulls") {
      const count = this._tabCount(tab);
      if (tab === "issues") return { ...open(count), label: count === null ? "–" : count > 9999 ? `${Math.floor(count / 1000)}k` : String(count) };
      // The board carries the review of the pull request updated last; nothing left open: approved
      const last = count ? this._handleItems({ pulls: this._items?.pulls }, 1)[0]?.[0] : null;
      const review = last?.draft ? "" : { APPROVED: "good", CHANGES_REQUESTED: "bad", REVIEW_REQUIRED: "wait" }[last?.review] || "";
      return { ...open(count), review: count === 0 ? "good" : review };
    }
    if (tab === "runs") return open(this._runs ? this._runs.runs.length : null);
    if (tab === "branches") return open(this._branches && !this._branches.error ? (this._branches.branches || []).length : null);
    if (tab === "create") {
      const f = this._form;
      return this._created?.ok ? { is: "done", steps: [true, true, true] } : { is: "on", steps: [Boolean(f.name.trim()), Boolean(f.description.trim()), this._topics().length > 0] };
    }
    return { is: this._changed() ? "bad" : "on" };
  }

  /** The picture of the open tab: drawn again only when the tab, what it shows or the theme changed. */
  _syncScene() {
    const banner = this.shadowRoot?.querySelector?.(".topbar .banner");
    if (!banner?.classList) return;
    const night = Boolean(this._hass?.themes?.darkMode);
    const html = GITHUB_PANEL_SCENES.svg(this._tab, night, this._sceneState(this._tab));
    if (this._sceneHtml === html && this._sceneOn === banner) return;
    this._sceneHtml = html;
    this._sceneOn = banner;
    banner.classList.toggle("night", night);
    for (const tab of GITHUB_PANEL_TABS) banner.classList.toggle(`sc-${tab}`, tab === this._tab);
    const scene = banner.querySelector(".gh-scene");
    if (scene) scene.outerHTML = html;
    this._fitScene();
  }

  /** The picture fades in after the title block, fitted again on a new width. */
  _fitScene() {
    const banner = this.shadowRoot?.querySelector?.(".topbar .banner");
    if (!banner) return;
    fitScene(this.shadowRoot, ".bhead :is(.bname, .stpill, .bsub)", 0.5);
    if (this._fitted === banner || typeof ResizeObserver !== "function") return;
    this._fitted = banner;
    this._fitObserver?.disconnect();
    this._fitObserver = new ResizeObserver(() => fitScene(this.shadowRoot, ".bhead :is(.bname, .stpill, .bsub)", 0.5));
    this._fitObserver.observe(banner);
  }

  /** The top bar across the page: GitHub, how many repositories are followed, the account and when the items were
   * fetched; Refresh, the account on GitHub and the integration as round buttons. Its menu button is kept. */
  _renderHead() {
    this._headAt = Date.now();
    const root = this.shadowRoot;
    const info = root?.querySelector?.(".topbar .hinfo");
    if (!info) return;
    const esc = githubPanelEsc;
    const o = this._overview;
    this._syncScene();
    const pill = o?.configured ? `<span class="stpill" role="status">${esc(this._t("summary", { followed: o.followed.length, offered: o.offered.length }))}</span>` : "";
    const sub = [o?.login ? `github.com/${o.login}` : "", this._fetchedLine(this._items)].filter(Boolean).join(" · ");
    githubPanelSetHtml(info, `<span class="badge-ic">${githubPanelIcon(this._tabIcon(this._tab))}</span>
      <div class="btitles"><div class="brow"><span class="bname">${esc(this._t("title"))}</span>${pill}</div>${sub ? `<div class="bsub">${esc(sub)}</div>` : ""}</div>`);
    const acts = root.querySelector(".topbar .hacts");
    const refresh = esc(this._t("refresh"));
    const cog = esc(this._t("open_integration"));
    const gh = esc(this._t("open_github"));
    const html = `<button data-action="head-refresh" class="${this._itemsBusy ? "spin" : ""}" title="${refresh}" aria-label="${refresh}"${this._itemsBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}</button>
      ${o?.login ? `<a href="https://github.com/${esc(o.login)}" target="_blank" rel="noopener noreferrer" title="${gh}" aria-label="${gh}">${githubPanelIcon("open")}</a>` : ""}
      <a href="/config/integrations/integration/github" title="${cog}" aria-label="${cog}">${githubPanelIcon("cog")}</a>`;
    // Rewritten (and its button bound again) only when it changed: a state update leaves the top bar alone
    if (!githubPanelSetHtml(acts, html)) return;
    acts.querySelector("[data-action=head-refresh]")?.addEventListener("click", () => this._refreshItems());
    this._fitScene();
  }
}
