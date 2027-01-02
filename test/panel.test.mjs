// The sidebar panel: translations, the rows of the Repositories tab and the commands it sends.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const timers = [];
// What the panel wrote to the clipboard
const clipboard = [];
const load = () => {
  const src = readFileSync(new URL("../custom_components/github_card/frontend/github-panel.js", import.meta.url), "utf8");
  const defined = new Map();
  const context = {
    HTMLElement: class {
      attachShadow() {
        this.shadowRoot = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
        return this.shadowRoot;
      }
    },
    customElements: { get: (n) => defined.get(n), define: (n, c) => defined.set(n, c) },
    console: { error() {} },
    // Timers recorded, not run: the retry test calls them itself
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    clearTimeout() {},
    history: { replaceState() {}, pushState() {} },
    window: { dispatchEvent() {} },
    CustomEvent: class {},
    navigator: { clipboard: { writeText: async (text) => clipboard.push(text) } },
  };
  vm.createContext(context);
  return vm.runInContext(`${src}\n;({ GITHUB_PANEL_SCENES, GITHUB_PANEL_TABS, GITHUB_PANEL_STRINGS, GITHUB_PANEL_AI_PROMPTS, GitHubPanel, githubPanelKeepView, githubPanelFocusKey, githubPanelSetHtml })`, context);
};

const lib = load();
const LANGS = ["en", "fr", "de", "es", "sr", "sr-Latn", "it", "nl", "pt", "pl", "ro", "da", "sv", "bg", "ru", "uk", "hu", "sk", "cs", "sl", "lv", "el"];
const placeholders = (s) => (String(s).match(/\{\w+\}/g) || []).sort();

test("every language has one string per key, with the English placeholders", () => {
  const keys = Object.keys(lib.GITHUB_PANEL_STRINGS.en);
  assert.deepEqual([...Object.keys(lib.GITHUB_PANEL_STRINGS)].sort(), [...LANGS].sort());
  for (const l of LANGS) {
    assert.deepEqual([...Object.keys(lib.GITHUB_PANEL_STRINGS[l])], [...keys], l);
    for (const k of keys) {
      assert.ok(String(lib.GITHUB_PANEL_STRINGS[l][k]).trim(), `${l}.${k}`);
      assert.deepEqual(placeholders(lib.GITHUB_PANEL_STRINGS[l][k]), placeholders(lib.GITHUB_PANEL_STRINGS.en[k]), `${l}.${k}`);
    }
  }
});

const panel = (calls = []) => {
  const p = new lib.GitHubPanel();
  p._hass = {
    language: "fr",
    callWS: async (msg) => {
      calls.push(msg);
      if (msg.type === "github_card/follow") return { ok: true, added: msg.add, removed: msg.remove, skipped: [] };
      return { configured: true, state: "loaded", followed: ["juju35/ha-parcel"], offered: ["juju35/ha-iptv", "juju35/ha-uv-card"], offered_error: false };
    },
  };
  p._overview = { configured: true, state: "loaded", followed: ["juju35/ha-parcel"], offered: ["juju35/ha-iptv", "juju35/ha-uv-card"] };
  p._overviewOk = true;
  return p;
};

test("rows: followed first, then offered, filtered by the search", () => {
  const p = panel();
  assert.deepEqual(
    JSON.parse(JSON.stringify(p._rows().map((r) => [r.name, r.followed]))),
    [["juju35/ha-parcel", true], ["juju35/ha-iptv", false], ["juju35/ha-uv-card", false]],
  );
  p._query = "UV";
  assert.deepEqual([...p._rows().map((r) => r.name)], ["juju35/ha-uv-card"]);
});

test("follow all sends the offered repositories shown in one command", async () => {
  const calls = [];
  const p = panel(calls);
  p._query = "ha-";
  await p._repoAction("follow-all");
  const follow = calls.find((c) => c.type === "github_card/follow");
  assert.deepEqual([...follow.add], ["juju35/ha-iptv", "juju35/ha-uv-card"]);
  assert.deepEqual([...follow.remove], []);
  assert.equal(p._message.tone, "good");
  assert.equal(p._message.text, "Suivis : 2 · Plus suivis : 0");
});

test("follow selected: a checkbox per repository not followed, the ticked ones sent together", async () => {
  const calls = [];
  const p = panel(calls);
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "repos" ? host : null);
  p._renderRepos();
  assert.equal((host.innerHTML.match(/class="pick-repo"/g) || []).length, 2);
  assert.match(host.innerHTML, /aria-label="Sélectionner juju35\/ha-iptv"/);
  assert.doesNotMatch(host.innerHTML, /follow-selected/);
  p._selected.add("juju35/ha-uv-card");
  // A selected repository no longer offered (followed elsewhere) leaves the selection
  p._selected.add("juju35/gone");
  p._renderRepos();
  assert.match(host.innerHTML, /Suivre la sélection \(1\)/);
  assert.match(host.innerHTML, /data-repo="juju35\/ha-uv-card"[^>]*checked/);
  // Hidden by the search, still followed with the others
  p._query = "iptv";
  await p._repoAction("follow-selected");
  const follow = calls.find((c) => c.type === "github_card/follow");
  assert.deepEqual([...follow.add], ["juju35/ha-uv-card"]);
  assert.equal(p._selected.size, 0);
});

test("stop following asks first, then sends the removal", async () => {
  const calls = [];
  const p = panel(calls);
  await p._repoAction("unfollow", "juju35/ha-parcel");
  assert.equal(p._confirm, "juju35/ha-parcel");
  assert.equal(calls.length, 0);
  await p._repoAction("unfollow-confirmed", "juju35/ha-parcel");
  assert.equal(p._confirm, null);
  assert.deepEqual([...calls[0].remove], ["juju35/ha-parcel"]);
});

test("the language falls back to the base, then English", () => {
  const p = new lib.GitHubPanel();
  p._hass = { language: "sr-Latn" };
  assert.equal(p._lang(), "sr-Latn");
  p._hass = { language: "de-CH" };
  assert.equal(p._t("follow"), "Verfolgen");
  p._hass = { language: "ja" };
  assert.equal(p._t("summary", { followed: 1, offered: 2 }), "Followed: 1 · Not followed: 2");
});

test("followed rows: live counters from the GitHub sensors, one row unfolded at a time", async () => {
  const p = panel();
  p._overview.sensors = { "juju35/ha-parcel": { stargazers_count: "sensor.s", issues_count: "sensor.i", latest_release: "sensor.r", pulls_count: "sensor.gone" } };
  p._hass.states = {
    "sensor.s": { state: "1840" },
    "sensor.i": { state: "3" },
    "sensor.r": { state: "v1.4.0" },
  };
  const html = p._infoHtml("juju35/ha-parcel");
  assert.match(html, /Étoiles : 1840|Étoiles: 1840/);
  assert.match(html, /1,8\s?k/);
  assert.match(html, />3</);
  assert.match(html, /v1\.4\.0/);
  // A missing sensor shows nothing rather than a dash
  assert.doesNotMatch(html, /Pull requests/);
  assert.equal(p._infoHtml("juju35/ha-iptv"), "");
  await p._repoAction("expand", "juju35/ha-parcel");
  assert.equal(p._expanded, "juju35/ha-parcel");
  await p._repoAction("expand", "juju35/ha-parcel");
  assert.equal(p._expanded, null);
});

test("the panel draws the unfolded repository itself: tiles, latest activity, safe links", () => {
  const p = panel();
  p._overview.login = "juju35";
  p._overview.sensors = {
    "juju35/ha-parcel": { stargazers_count: "sensor.s", forks_count: "sensor.f", latest_release: "sensor.r", latest_commit: "sensor.c", latest_issue: "sensor.x" },
  };
  p._hass.states = {
    "sensor.s": { state: "1840" },
    "sensor.f": { state: "unavailable" },
    "sensor.r": { state: "Version <b>1.4</b>", attributes: { tag: "v1.4.0", url: "https://github.com/juju35/ha-parcel/releases/v1.4.0" } },
    "sensor.c": { state: "fix: a\nsecond line", attributes: { sha: "c0ffee42d1b7", url: "javascript:alert(1)" } },
  };
  const html = p._detailHtml("juju35/ha-parcel");
  assert.match(html, /class="dt-tile c-star" data-entity="sensor\.s"[^>]*title="Étoiles: 1\s?840"/);
  assert.match(html, />1,8\s?k</);
  // An unavailable counter shows a dash; the release's markup is escaped, its tag and link shown
  assert.match(html, /data-entity="sensor\.f"[\s\S]*?<div class="v">—</);
  assert.match(html, /Version &lt;b&gt;1\.4&lt;\/b&gt;<small>v1\.4\.0<\/small>/);
  assert.match(html, /href="https:\/\/github\.com\/juju35\/ha-parcel\/releases\/v1\.4\.0"/);
  // The commit's first line and short sha; a javascript: link is not drawn
  assert.match(html, /fix: a<small>c0ffee4<\/small>/);
  assert.doesNotMatch(html, /javascript:/);
  // A sensor without a state: a dash and no link
  assert.match(html, /data-entity="sensor\.x"[\s\S]*?<span class="v">—<\/span><\/div>/);
  assert.equal(p._detailHtml("juju35/ha-iptv"), "");
  // No GitHub Card anywhere in the panel
  assert.doesNotMatch(html, /github-card/);
});

test("sorts of the Repositories tab: followed first by default, name, and the followed ones by a live counter", () => {
  const p = panel();
  p._overview = {
    configured: true,
    state: "loaded",
    followed: ["juju35/ha-parcel", "juju35/ha-weather-card"],
    offered: ["juju35/aaos-parcel", "juju35/ha-iptv"],
    sensors: {
      "juju35/ha-parcel": { stargazers_count: "sensor.p_s", issues_count: "sensor.p_i", pulls_count: "sensor.p_p" },
      "juju35/ha-weather-card": { stargazers_count: "sensor.w_s", issues_count: "sensor.w_i", pulls_count: "sensor.w_p" },
    },
  };
  p._hass.states = {
    "sensor.p_s": { state: "184" }, "sensor.p_i": { state: "3" }, "sensor.p_p": { state: "0" },
    "sensor.w_s": { state: "57" }, "sensor.w_i": { state: "9" }, "sensor.w_p": { state: "unavailable" },
  };
  const order = () => [...p._rows().map((r) => r.name)];
  assert.deepEqual(order(), ["juju35/ha-parcel", "juju35/ha-weather-card", "juju35/aaos-parcel", "juju35/ha-iptv"]);
  p._sort = "name";
  assert.deepEqual(order(), ["juju35/aaos-parcel", "juju35/ha-iptv", "juju35/ha-parcel", "juju35/ha-weather-card"]);
  p._sort = "stars";
  assert.deepEqual(order(), ["juju35/ha-parcel", "juju35/ha-weather-card", "juju35/aaos-parcel", "juju35/ha-iptv"]);
  p._sort = "issues";
  assert.deepEqual(order(), ["juju35/ha-weather-card", "juju35/ha-parcel", "juju35/aaos-parcel", "juju35/ha-iptv"]);
  // An unavailable counter goes after the known ones, still before the repositories not followed
  p._sort = "pulls";
  assert.deepEqual(order(), ["juju35/ha-parcel", "juju35/ha-weather-card", "juju35/aaos-parcel", "juju35/ha-iptv"]);
  // The search applies to every order
  p._query = "parcel";
  assert.deepEqual(order(), ["juju35/ha-parcel", "juju35/aaos-parcel"]);
});

test("The former Activity address opens the first tab", () => {
  const p = panel();
  // The former Activity address opens the first tab (My repositories)
  p.route = { path: "/activity" };
  assert.equal(p._tab, "owned");
});

test("a failed load is tried again after 2 s, 5 s, 15 s then every 30 s, its error goes once it loads, and on reconnection", async () => {
  timers.length = 0;
  const panel = Object.create(lib.GitHubPanel.prototype);
  panel._renderRepos = () => {};
  panel._renderSettings = () => {};
  panel._needsItems = () => false;
  panel._loadBranchesBadge = () => {};
  panel.isConnected = true;
  let fail = true;
  panel._hass = {
    language: "en",
    callWS: async (msg) => {
      if (fail) throw new Error("Unknown command.");
      return msg.type === "github_card/settings" ? { settings: { filter: "x" } } : { configured: true, followed: [], offered: [] };
    },
  };
  await panel._reload();
  assert.equal(panel._failed, true);
  assert.match(panel._message.text, /Unknown command/);
  // Both loads failed: one retry pending (the second replaces the first), 2 s
  assert.equal(timers.at(-1).ms, 2000);
  fail = false;
  await timers.at(-1).fn();
  await new Promise((r) => setTimeout(r));
  assert.equal(panel._failed, false);
  assert.equal(panel._message, null);
  assert.equal(panel._settings.filter, "x");
  const listeners = new Map();
  panel._hass.connection = { addEventListener: (t, f) => listeners.set(t, f), removeEventListener: (t, f) => listeners.get(t) === f && listeners.delete(t) };
  panel._watchConnection(true);
  let reloads = 0;
  panel._reload = async () => { reloads++; };
  listeners.get("ready")();
  assert.equal(reloads, 1);
  panel._watchConnection(false);
  assert.equal(listeners.size, 0);
});

test("Retry loads again at once", async () => {
  const panel = Object.create(lib.GitHubPanel.prototype);
  let reloads = 0;
  panel._reload = async () => { reloads++; };
  await panel._repoAction("retry");
  assert.equal(reloads, 1);
  assert.equal(lib.GITHUB_PANEL_STRINGS.fr.retry, "Réessayer");
});

test("My pull requests: the list is loaded once the tab opens, then cached", async () => {
  const calls = [];
  const p = panel(calls);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { pulls: [], viewer: "juju35", fetched_at: 1, error: null, pending: false };
  };
  // Opening another tab does not fetch; opening My pull requests does, exactly once.
  p._showTab("issues");
  assert.equal(calls.filter((c) => c.type === "github_card/mine").length, 0);
  p._showTab("mine");
  await new Promise((r) => setTimeout(r));
  assert.equal(calls.filter((c) => c.type === "github_card/mine").length, 1);
  p._showTab("mine");
  assert.equal(calls.filter((c) => c.type === "github_card/mine").length, 1);
});

test("My pull requests render: repository, review and checks, no redundant author, with the Refresh button", () => {
  const p = panel();
  p._mine = {
    pulls: [
      { repo: "home-assistant/core", number: 155412, title: "Add diagnostics", url: "https://github.com/home-assistant/core/pull/155412",
        author: "juju35", updated: new Date().toISOString(), comments: 2, labels: [], draft: false, review: "REVIEW_REQUIRED", checks: "SUCCESS" },
    ],
    viewer: "juju35", fetched_at: 1, error: null, pending: false,
  };
  const host = { innerHTML: "", querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "mine" ? host : null);
  p._renderMine();
  assert.match(host.innerHTML, /home-assistant\/core #155412/);
  assert.match(host.innerHTML, /Revue requise/); // review state
  assert.match(host.innerHTML, /Tests réussis/); // checks state
  assert.match(host.innerHTML, /Actualiser/); // Refresh button
  // Copy the links: every pull request of the list, whatever the page shown
  assert.match(host.innerHTML, /data-action="copy-mine">[\s\S]*Copier les liens/);
  const clicks = {};
  host.querySelector = (sel) => ({ addEventListener: (_type, fn) => (clicks[sel] = fn) });
  p._renderMine();
  clicks["[data-action=copy-mine]"]({ currentTarget: null });
  assert.equal(clipboard.at(-1), "https://github.com/home-assistant/core/pull/155412");
  // The author is the viewer, so "by me" is not shown
  assert.doesNotMatch(host.innerHTML, /juju35</);
});

test("My pull requests: the empty and pending states", () => {
  const p = panel();
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "mine" ? host : null);
  // Not loaded yet: loading
  p._renderMine();
  assert.match(host.innerHTML, /Chargement/);
  // Loaded, none: the empty message
  p._mine = { pulls: [], viewer: "juju35", fetched_at: 1, error: null, pending: false };
  p._renderMine();
  assert.match(host.innerHTML, /aucune pull request ouverte/);
  assert.doesNotMatch(host.innerHTML, /copy-mine/);
});

test("title bar hidden: from the panel's registration until the settings arrive, then from the settings; menu where HA shows it", () => {
  const p = new lib.GitHubPanel();
  const attrs = new Set();
  p.toggleAttribute = (name, on) => (on ? attrs.add(name) : attrs.delete(name));
  p.panel = { url_path: "github-config", config: { hide_toolbar: true } };
  const loading = attrs.has("bare");
  p._settings = { hide_toolbar: false };
  p._syncBare();
  const saved = attrs.has("bare");
  p.narrow = true;
  const menu = attrs.has("menu");
  p.narrow = false;
  p._hass = { dockedSidebar: "always_hidden" };
  p._syncBare();
  assert.deepEqual({ loading, saved, menu, hiddenSidebar: attrs.has("menu") }, { loading: true, saved: false, menu: true, hiddenSidebar: true });
});

test("top bar hidden for everyone or only for non-administrators; an older saved switch means everyone", () => {
  const p = new lib.GitHubPanel();
  const attrs = new Set();
  p.toggleAttribute = (name, on) => (on ? attrs.add(name) : attrs.delete(name));
  const bare = (mode, admin) => {
    p._hass = { user: { is_admin: admin } };
    p._settings = { hide_toolbar: mode };
    p._syncBare();
    return attrs.has("bare");
  };
  assert.deepEqual(
    [bare("off", false), bare("all", true), bare("non_admin", true), bare("non_admin", false), bare(true, true), bare(false, false)],
    [false, true, false, true, true, false],
  );
});

test("repository filter: chips only for the busiest five repositories with open items, the rest behind + N more", () => {
  const p = new lib.GitHubPanel();
  p._hass = { language: "en" };
  const followed = Array.from({ length: 40 }, (_, i) => `juju35/repo-${String(i).padStart(2, "0")}`);
  p._overview = { configured: true, followed, offered: [] };
  const totals = {};
  followed.slice(0, 8).forEach((r, i) => {
    totals[r] = { issues: 10 - i, pulls: 0 };
  });
  p._items = { issues: [], pulls: [], totals };
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot = { getElementById: (id) => (id === "issues" ? host : null), querySelector: () => null };
  p._renderHandle = () => {};
  p._renderItems("issues");
  const chips = host.innerHTML.match(/<button class="chip" data-repo="[^"]*" aria-pressed="[^"]*">/g) || [];
  assert.equal(chips.length, 1 + 5 + 3, "All, the five busiest, and the three others in the overflow list");
  assert.match(host.innerHTML, /data-repo="juju35\/repo-00"[^>]*>juju35\/repo-00 <em>10<\/em>/, "the busiest first");
  assert.match(host.innerHTML, /<summary class="chip">\+ 3 more/);
  assert.match(host.innerHTML, /data-repo="juju35\/repo-39"[^>]*hidden data-quiet/, "a repository at 0 only found by the search");
  // Nothing open: no chips at all
  p._items = { issues: [], pulls: [], totals: {} };
  p._renderItems("pulls");
  host.innerHTML = "";
  p.shadowRoot.getElementById = (id) => (id === "pulls" ? host : null);
  p._renderItems("pulls");
  assert.doesNotMatch(host.innerHTML, /class="chip"/);
});

test("Copy the links: the links of the items listed, the repository filter applied, one per line", async () => {
  const p = new lib.GitHubPanel();
  p._hass = { language: "en" };
  p._overview = { configured: true, followed: ["juju35/a", "juju35/b"], offered: [] };
  const issues = [
    { repo: "juju35/a", title: "One", url: "https://github.com/juju35/a/issues/1" },
    { repo: "juju35/b", title: "Two", url: "https://github.com/juju35/b/issues/2" },
    { repo: "juju35/a", title: "Bad", url: "javascript:alert(1)" },
  ];
  p._items = { issues, pulls: [], totals: { "juju35/a": { issues: 2 }, "juju35/b": { issues: 1 } } };
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot = { getElementById: (id) => (id === "issues" ? host : null), querySelector: () => null };
  p._renderHandle = () => {};
  p._renderItems("issues");
  assert.match(host.innerHTML, /data-action="copy-links">[\s\S]*Copy the links/);
  const button = { isConnected: true, innerHTML: "" };
  await p._copyLinks(issues.filter((i) => i.repo === "juju35/a"), button);
  assert.equal(clipboard.at(-1), "https://github.com/juju35/a/issues/1\nhttps://github.com/juju35/a");
  assert.match(button.innerHTML, /Links copied/);
  // Nothing listed: no button
  p._items = { issues: [], pulls: [], totals: {} };
  p._renderItems("issues");
  assert.doesNotMatch(host.innerHTML, /copy-links/);
});

test("a redraw keeps every scrolled ancestor where it was, and the focus on the same control", () => {
  // host (in the panel's shadow root) → panel → scroller (Home Assistant's) → document
  const doc = { nodeType: 9 };
  const scroller = { nodeType: 1, scrollTop: 1200, parentNode: doc };
  const panelEl = { nodeType: 1, scrollTop: 0, parentNode: scroller };
  const shadow = { nodeType: 11, host: panelEl };
  let focused = null;
  const again = { focus: (opts) => (focused = opts) };
  const active = { localName: "button", classList: ["chev"], attributes: [{ name: "data-action", value: "expand" }, { name: "data-repo", value: 'a/"b' }] };
  let asked = null;
  const host = {
    nodeType: 1, scrollTop: 0, parentNode: shadow,
    getRootNode: () => ({ activeElement: active }),
    contains: (el) => el === active,
    querySelector: (sel) => ((asked = sel), again),
  };
  lib.githubPanelKeepView(host, () => (scroller.scrollTop = 0));
  assert.equal(scroller.scrollTop, 1200);
  assert.equal(asked, 'button[class~="chev"][data-action="expand"][data-repo="a/\\"b"]');
  assert.deepEqual({ ...focused }, { preventScroll: true });
  // A control without class nor data-* is not looked for
  assert.equal(lib.githubPanelFocusKey({ localName: "div", classList: [], attributes: [] }), null);
});

test("a state update with nothing new leaves the markup alone (the page no longer scrolls on its own)", () => {
  const { githubPanelSetHtml } = load();
  // innerHTML reads back the browser's serialisation, never the string set: compared with the string last given
  let writes = 0;
  const node = {
    set innerHTML(v) {
      writes++;
      this._v = v.replace(/<path([^>]*)\/>/g, "<path$1></path>");
    },
    get innerHTML() {
      return this._v;
    },
  };
  const html = '<svg><path d="M0"/></svg>';
  assert.equal(githubPanelSetHtml(node, html), true);
  assert.equal(githubPanelSetHtml(node, html), false);
  assert.equal(githubPanelSetHtml(node, html), false);
  assert.equal(writes, 1);
  assert.equal(githubPanelSetHtml(node, '<svg><path d="M1"/></svg>'), true);
  assert.equal(writes, 2);
  assert.equal(githubPanelSetHtml(null, html), false);
});

test("New repository: the tab only once gh is signed in; an address to it waits for the status", async () => {
  const p = panel();
  assert.ok(!p._tabs().includes("create"));
  assert.ok(p._tabShown("create")); // status unknown yet: /github-config/create kept
  p._hass.callWS = async () => ({ installed: true, authenticated: false, login: null, error: "not logged in" });
  await p._loadGh();
  assert.ok(!p._tabs().includes("create"));
  assert.ok(!p._tabShown("create"));
  p._hass.callWS = async () => ({ installed: true, authenticated: true, login: "juju35", error: null });
  await p._loadGh();
  assert.deepEqual([...p._tabs()], ["owned", "runs", "myissues", "mine", "repos", "issues", "pulls", "branches", "create", "settings"]);
  // An older integration without the command: no tab
  p._hass.callWS = async () => {
    throw new Error("unknown_command");
  };
  await p._loadGh();
  assert.ok(!p._tabs().includes("create"));
});

test("New repository: topics split, lower case and once; values checked; one create_repo command", async () => {
  const calls = [];
  const p = panel(calls);
  p._gh = { installed: true, authenticated: true, login: "juju35" };
  p._form = { ...lib.GitHubPanel.emptyForm(), name: "ha-test-card", description: " A card ", homepage: " https://example.org/x ", topics: "Home-Assistant, lovelace  lovelace;hacs", visibility: "private" };
  assert.deepEqual([...p._topics()], ["home-assistant", "lovelace", "hacs"]);
  assert.equal(p._formError(), null);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { ok: true, full_name: "juju35/ha-test-card", url: "https://github.com/juju35/ha-test-card", topics: msg.topics, steps: [] };
  };
  await p._createRepo();
  const sent = calls.find((c) => c.type === "github_card/create_repo");
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), {
    type: "github_card/create_repo",
    name: "ha-test-card",
    owner: "",
    description: "A card",
    homepage: "https://example.org/x",
    topics: ["home-assistant", "lovelace", "hacs"],
    visibility: "private",
    protect: {
      repo_empty_commit: true, repo_squash_only: true, repo_squash_pr: true, repo_delete_branch: true, repo_auto_merge: false,
      repo_no_wiki: true, repo_protect_branch: true, repo_protect_tags: true, repo_rulesets_from: "",
    },
  });
  assert.ok(p._created.ok);
  // The form starts again from the defaults
  assert.deepEqual(JSON.parse(JSON.stringify(p._form)), JSON.parse(JSON.stringify(lib.GitHubPanel.emptyForm())));
  for (const [form, error] of [
    [{ name: "-bad" }, "invalid_name"],
    [{ name: "ok", owner: "a/b" }, "invalid_owner"],
    [{ name: "ok", description: "x".repeat(351) }, "invalid_description"],
    [{ name: "ok", topics: "Not_ok" }, "invalid_topics"],
    [{ name: "ok", homepage: "ftp://x" }, "invalid_homepage"],
    [{ name: "ok", topics: Array.from({ length: 21 }, (_, i) => `t${i}`).join(",") }, "invalid_topics"],
    [{ name: "ok", protect: { repo_rulesets_from: "nope" } }, "invalid_rulesets_from"],
  ]) {
    p._form = { ...lib.GitHubPanel.emptyForm(), ...form };
    assert.equal(p._formError(), error, JSON.stringify(form));
  }
  // An invalid form sends nothing
  calls.length = 0;
  await p._createRepo();
  assert.equal(calls.length, 0);
});

test("New repository: the defaults of Settings, the website template, and this repository's own protections", async () => {
  const calls = [];
  const p = panel(calls);
  p._gh = { installed: true, authenticated: true, login: "juju35" };
  p._settings = {
    repo_visibility: "private", repo_homepage: "https://juju35.github.io/homeassistant-projects/projects/{name}/", repo_topics: "home-assistant hacs",
    repo_empty_commit: false, repo_squash_only: true, repo_squash_pr: true, repo_delete_branch: true, repo_auto_merge: false,
    repo_no_wiki: true, repo_protect_branch: true, repo_protect_tags: false, repo_rulesets_from: "juju35/ha-room-card",
  };
  p._form = { ...lib.GitHubPanel.emptyForm(), name: "ha-new-card" };
  assert.equal(p._formValue("visibility"), "private");
  assert.equal(p._formValue("homepage"), "https://juju35.github.io/homeassistant-projects/projects/ha-new-card/");
  assert.deepEqual([...p._topics()], ["home-assistant", "hacs"]);
  // Changed for this repository only
  p._form.protect = { repo_protect_tags: true, repo_rulesets_from: "" };
  p._form.homepage = "";
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { ok: true, full_name: "juju35/ha-new-card", url: "https://github.com/juju35/ha-new-card", steps: [{ step: "ruleset:main", ok: false, error: "HTTP 403" }] };
  };
  await p._createRepo();
  const sent = calls.find((c) => c.type === "github_card/create_repo");
  assert.equal(sent.homepage, "");
  assert.equal(sent.visibility, "private");
  assert.equal(sent.protect.repo_empty_commit, false);
  assert.equal(sent.protect.repo_protect_tags, true);
  assert.equal(sent.protect.repo_rulesets_from, "");
  // The step that failed is said, the repository created all the same
  assert.match(p._createNoteHtml(), /Ruleset · main : HTTP 403/);
  assert.equal(p._settings.repo_protect_tags, false);
});

test("Branches: loaded when the tab opens, the age of Settings applied, oldest first, searched", async () => {
  const calls = [];
  const p = panel(calls);
  const day = 86400000;
  const iso = (daysAgo) => new Date(Date.now() - daysAgo * day).toISOString();
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return {
      branches: [
        { repo: "juju35/ha-a", branch: "old", date: iso(40), default: "main", pr: null },
        { repo: "juju35/ha-b", branch: "feat/x", date: iso(10), default: "main", pr: { number: 3, url: "https://github.com/juju35/ha-b/pull/3" } },
        { repo: "juju35/ha-a", branch: "fresh", date: iso(0.2), default: "main", pr: null },
      ],
      repositories: 2,
      fetched_at: Date.now() / 1000,
      error: null,
    };
  };
  p._showTab("branches");
  await new Promise((r) => setImmediate(r));
  assert.ok(calls.some((c) => c.type === "github_card/branches" && c.refresh === false));
  // Default age: 1 day
  assert.deepEqual([...p._branchRows().map((b) => b.branch)], ["old", "feat/x"]);
  p._settings = { branch_age_days: 30 };
  assert.deepEqual([...p._branchRows().map((b) => b.branch)], ["old"]);
  p._settings = { branch_age_days: 0 };
  assert.equal(p._branchRows().length, 3);
  p._branchQuery = "HA-B";
  assert.deepEqual([...p._branchRows().map((b) => b.branch)], ["feat/x"]);
  assert.match(p._branchHtml(p._branchRows()[0]), /tree\/feat\/x/);
  assert.match(p._branchHtml(p._branchRows()[0]), /#3/);
  // The boxes (deleting) only with gh signed in, as the New repository tab
  assert.doesNotMatch(p._branchHtml(p._branchRows()[0]), /data-branch=/);
  p._gh = { installed: true, authenticated: true, login: "juju35" };
  assert.match(p._branchHtml(p._branchRows()[0]), /data-branch=/);
});

test("Branches: without a minimum age, the counter does not read as older than 0 days", () => {
  const p = panel();
  p._branches = { branches: [{ repo: "juju35/ha-a", branch: "a", date: "2026-01-01T00:00:00Z", default: "main", pr: null, state: "unmerged", ahead: 1 }] };
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "branches" ? host : null);
  const drawn = (days) => {
    p._settings = { branch_age_days: days };
    p._renderBranches();
    return host.innerHTML;
  };
  assert.match(drawn(1), /1 de plus de 1 j/);
  assert.doesNotMatch(drawn(0), /de plus de/);
});

test("Branches: only the ticked branches shown are deleted, then leave the list", async () => {
  const calls = [];
  const p = panel(calls);
  const iso = new Date(Date.now() - 5 * 86400000).toISOString();
  p._settings = { branch_age_days: 1 };
  p._branches = {
    branches: [
      { repo: "juju35/ha-a", branch: "a", date: iso, default: "main", pr: null },
      { repo: "juju35/ha-a", branch: "b", date: iso, default: "main", pr: null },
      { repo: "juju35/ha-c", branch: "c", date: iso, default: "main", pr: null },
    ],
  };
  p._branchSel = new Set(["juju35/ha-a\na", "juju35/ha-a\nb", "juju35/ha-c\nc"]);
  p._branchQuery = "ha-a"; // c is ticked but not shown: kept
  // Without gh signed in, nothing is sent
  p._gh = { installed: true, authenticated: false };
  await p._deleteBranches();
  assert.equal(calls.length, 0);
  p._gh = { installed: true, authenticated: true, login: "juju35" };
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { ok: true, results: [{ repo: "juju35/ha-a", branch: "a", ok: true }, { repo: "juju35/ha-a", branch: "b", ok: false, error: "HTTP 403" }] };
  };
  await p._deleteBranches();
  const sent = calls.find((c) => c.type === "github_card/delete_branches");
  assert.deepEqual(JSON.parse(JSON.stringify(sent.branches)), [{ repo: "juju35/ha-a", branch: "a" }, { repo: "juju35/ha-a", branch: "b" }]);
  assert.deepEqual([...p._branches.branches.map((b) => b.branch)], ["b", "c"]);
  assert.deepEqual([...p._branchSel].sort(), ["juju35/ha-a\nb", "juju35/ha-c\nc"]);
  assert.equal(p._branchResult.results.filter((r) => !r.ok).length, 1);
});

test("My repositories: every repository with the Repositories tab's counters, sorted and searched", async () => {
  const calls = [];
  const p = panel(calls);
  const repo = (name, stars, issues, pushed, extra = {}) => ({
    name,
    description: "",
    private: false,
    fork: false,
    archived: false,
    pushed,
    stats: { stargazers_count: stars, forks_count: 1, subscribers_count: 2, issues_count: issues, pulls_count: 0, merged_pulls_count: 5, discussions_count: 0, latest_release_downloads: null },
    latest: {},
    ...extra,
  });
  p._owned = {
    login: "juju35",
    repositories: [
      repo("juju35/ha-parcel", 1840, 3, "2026-12-01T00:00:00Z", {
        latest: {
          latest_release: { state: "Version <b>1.4</b>", tag: "v1.4.0", url: "https://github.com/juju35/ha-parcel/releases/v1.4.0" },
          latest_commit: { state: "fix: a\nsecond", sha: "c0ffee42d1b7", url: "javascript:alert(1)" },
          latest_issue: { state: "Bug", number: 12, url: "https://github.com/juju35/ha-parcel/issues/12" },
        },
      }),
      repo("juju35/ha-zeta", 2, 9, "2026-12-07T00:00:00Z", { private: true, archived: true }),
      repo("juju35/ha-alpha", 50, 0, "2026-11-01T00:00:00Z", { description: "Weather card" }),
    ],
  };
  const names = () => [...p._ownedRows().map((r) => r.name)];
  assert.deepEqual(names(), ["juju35/ha-alpha", "juju35/ha-parcel", "juju35/ha-zeta"]);
  p._ownedSort = "stars";
  assert.deepEqual(names(), ["juju35/ha-parcel", "juju35/ha-alpha", "juju35/ha-zeta"]);
  p._ownedSort = "issues";
  assert.equal(names()[0], "juju35/ha-zeta");
  p._ownedSort = "pushed";
  assert.deepEqual(names(), ["juju35/ha-zeta", "juju35/ha-parcel", "juju35/ha-alpha"]);
  // The search reads the description too
  p._ownedQuery = "weather";
  assert.deepEqual(names(), ["juju35/ha-alpha"]);
  p._ownedQuery = "";
  // A row: the followed / private / archived flags and the counters of the Repositories tab
  const [parcel, zeta] = [p._owned.repositories[0], p._owned.repositories[1]];
  assert.match(p._ownedRowHtml(parcel), /Suivi/);
  assert.match(p._ownedRowHtml(parcel), /1,8\s?k/);
  assert.match(p._ownedRowHtml(parcel), /Version &lt;b&gt;1\.4&lt;\/b&gt;/);
  assert.match(p._ownedRowHtml(zeta), /Privé[\s\S]*Archivé/);
  assert.doesNotMatch(p._ownedRowHtml(zeta), /Suivi/);
  // Unfolded: the same tiles and latest activity, without a sensor to open; a javascript: link is not drawn
  const detail = p._ownedDetailHtml(parcel);
  assert.match(detail, /class="dt-tile c-star" title="Étoiles: 1\s?840"/);
  assert.doesNotMatch(detail, /data-entity/);
  assert.match(detail, /Version &lt;b&gt;1\.4&lt;\/b&gt;<small>v1\.4\.0<\/small>/);
  assert.match(detail, /fix: a<small>c0ffee4<\/small>/);
  assert.match(detail, /Bug<small>#12<\/small>/);
  assert.doesNotMatch(detail, /javascript:/);
  // Loaded from github_card/owned; Refresh asks GitHub again
  p._owned = null;
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { repositories: [], login: "juju35", fetched_at: 1 };
  };
  await p._loadOwned(true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.filter((c) => c.type !== "github_card/rate").at(-1))), { type: "github_card/owned", refresh: true });
  assert.equal(p._owned.login, "juju35");
});

test("My repositories: a failing CI on the default branch comes first, flagged, counted and filtered", () => {
  const p = panel([]);
  const ci = (state) => (state ? { state, branch: "main", url: `https://github.com/x/commit/abc/checks?${state}` } : null);
  const repo = (name, stars, state, extra = {}) => ({
    name, description: "", private: false, fork: false, archived: false, pushed: "2026-12-01T00:00:00Z",
    stats: { stargazers_count: stars }, latest: {}, ci: ci(state), ...extra,
  });
  p._owned = {
    login: "juju35",
    repositories: [repo("juju35/a", 10, "success"), repo("juju35/b", 5, "pending"), repo("juju35/z", 1, "failure"), repo("juju35/y", 2, "failure")],
  };
  const names = () => [...p._ownedRows().map((r) => r.name)];
  // First whatever the order, then the chosen order among them and among the others
  assert.deepEqual(names(), ["juju35/y", "juju35/z", "juju35/a", "juju35/b"]);
  p._ownedSort = "stars";
  assert.deepEqual(names(), ["juju35/y", "juju35/z", "juju35/a", "juju35/b"]);
  p._ownedSort = "pushed";
  assert.deepEqual(names().slice(0, 2).sort(), ["juju35/y", "juju35/z"]);
  // A failing row: tinted, its flag opening the checks; a running one: the amber flag, not tinted; a passing one: neither
  const [a, b, z] = [p._owned.repositories[0], p._owned.repositories[1], p._owned.repositories[2]];
  assert.match(p._ownedRowHtml(z), /class="row ci-bad" data-owned="juju35\/z" data-ci="failure"/);
  assert.match(p._ownedRowHtml(z), /<a class="rev flag bad ci" href="https:\/\/github.com\/x\/commit\/abc\/checks\?failure"/);
  assert.match(p._ownedRowHtml(b), /<a class="rev flag warn ci"/);
  assert.doesNotMatch(p._ownedRowHtml(b), /ci-bad|flag bad/);
  assert.doesNotMatch(p._ownedRowHtml(a), /class="rev flag (bad|warn) ci"/);
  // The filter shows only the failing ones, with the search
  const row = (name, failing) => ({ dataset: { text: name, ci: failing ? "failure" : "" }, hidden: false, nextElementSibling: null });
  const rows = [row("juju35/a", false), row("juju35/y", true), row("juju35/z", true)];
  const count = { textContent: "" };
  const empty = { hidden: true };
  const host = { querySelectorAll: () => rows, querySelector: (sel) => (sel === ".owned-count" ? count : empty) };
  p._ownedCiOnly = true;
  p._filterOwned(host);
  assert.deepEqual(rows.map((r) => r.hidden), [true, false, false]);
  assert.equal(count.textContent, "2 / 3");
  p._ownedQuery = "y";
  p._filterOwned(host);
  assert.deepEqual(rows.map((r) => r.hidden), [true, false, true]);
  p._ownedQuery = "a";
  p._filterOwned(host);
  assert.equal(empty.hidden, false);
});

test("My repositories: an unfolded repository lists its open pull requests and issues, loaded on unfolding", async () => {
  const calls = [];
  const p = panel(calls);
  const repo = "juju35/ha-zeta";
  // Before the answer: loading
  assert.match(p._repoItemsHtml(repo), /Chargement/);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return {
      pulls: [{ repo, number: 7, title: "Add <x>", url: "https://github.com/juju35/ha-zeta/pull/7", author: "octo", updated: "2026-12-01T00:00:00Z", review: "APPROVED", labels: [] }],
      issues: [],
      totals: { [repo]: { pulls: 60, issues: 0 } },
      fetched_at: 1,
    };
  };
  p._ownedOpen = repo;
  await p._loadRepoItems(repo);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), { type: "github_card/repo_items", repo, refresh: false });
  // Loaded once: unfolding again asks nothing, unless refreshed
  await p._loadRepoItems(repo);
  assert.equal(calls.length, 1);
  const html = p._repoItemsHtml(repo);
  assert.match(html, /Add &lt;x&gt;/);
  // The repository is not repeated on its own items, the number is
  assert.match(html, /<span class="s">#7 ·/);
  // 60 open, 1 listed: a link to the 59 others; no issue: the empty note
  assert.match(html, /href="https:\/\/github\.com\/juju35\/ha-zeta\/pulls"[^>]*>59/);
  assert.match(html, /· 0<\/h3>[\s\S]*class="note"/);
  // An error is shown
  p._hass.callWS = async () => {
    throw new Error("boom");
  };
  await p._loadRepoItems(repo, true);
  assert.match(p._repoItemsHtml(repo), /boom/);
});

test("Issues and Pull requests: hidden without followed repositories, an address to them goes to Repositories", async () => {
  const p = panel();
  p._overviewOk = false;
  // Repositories not known yet: not in the row, but an address to them is kept
  assert.ok(!p._tabs().includes("issues"));
  assert.ok(p._tabShown("issues"));
  p._hass.callWS = async () => ({ configured: true, state: "loaded", followed: [], offered: ["juju35/ha-iptv"] });
  p._tab = "pulls";
  await p._load();
  assert.ok(!p._tabs().includes("issues") && !p._tabs().includes("pulls"));
  assert.ok(!p._tabShown("pulls"));
  assert.equal(p._tab, "owned");
  p._hass.callWS = async () => ({ configured: true, state: "loaded", followed: ["juju35/ha-iptv"], offered: [] });
  await p._load();
  assert.ok(p._tabs().includes("issues") && p._tabs().includes("pulls"));
});

test("Settings: the background fetch of My repositories and its notifications are saved", async () => {
  const calls = [];
  const p = panel(calls);
  p._settings = { filter: "", owned_refresh_minutes: 0, owned_notify_issues: false };
  p._draft = { owned_refresh_minutes: 99999, owned_notify_issues: true };
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return msg.type === "github_card/update_settings" ? { ok: true, settings: { ...p._settings, ...msg } } : { configured: true, followed: [], offered: [] };
  };
  await p._save();
  const sent = calls.find((c) => c.type === "github_card/update_settings");
  assert.equal(sent.owned_refresh_minutes, 1440);
  assert.equal(sent.owned_notify_issues, true);
  const html = p._ownedSettingsHtml((key) => `<i data-key="${key}"></i>`);
  assert.match(html, /data-owned-refresh="0"[^>]*>Désactivé/);
  assert.match(html, /data-key="owned_notify_releases"/);
  assert.match(html, /data-key="owned_notify_ci"/);
});

test("Repositories: other accounts' repositories only; one added by its name or address", async () => {
  const calls = [];
  const p = panel(calls);
  p._overview = { configured: true, state: "loaded", login: "juju35", followed: ["juju35/ha-parcel", "esphome/esphome"], offered: ["home-assistant/core"] };
  // Your followed repositories are in My repositories, not here
  assert.deepEqual(JSON.parse(JSON.stringify(p._rows().map((r) => [r.name, r.followed]))), [["esphome/esphome", true], ["home-assistant/core", false]]);
  assert.deepEqual([...p._followedOthers()], ["esphome/esphome"]);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    if (msg.type === "github_card/add_repository") return msg.repo.includes("gone") ? { ok: false, error: "not_found" } : { ok: true, repo: "music-assistant/server", added: ["music-assistant/server"] };
    return p._overview;
  };
  p._addText = " https://github.com/music-assistant/server ";
  await p._addRepo();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find((c) => c.type === "github_card/add_repository"))), { type: "github_card/add_repository", repo: "https://github.com/music-assistant/server" });
  assert.equal(p._addText, "");
  assert.match(p._addRepoHtml(), /music-assistant\/server suivi/);
  p._addText = "esphome/gone";
  await p._addRepo();
  assert.equal(p._addText, "esphome/gone");
  assert.match(p._addRepoHtml(), /class="note bad"[^>]*>Dépôt introuvable/);
});

test("My repositories: follow one, stop following after a confirmation", async () => {
  const calls = [];
  const p = panel(calls);
  p._overview = { configured: true, state: "loaded", login: "juju35", followed: ["juju35/ha-parcel"], offered: [] };
  const repo = (name) => ({ name, stats: {}, latest: {} });
  assert.match(p._ownedRowHtml(repo("juju35/ha-iptv")), /data-action="owned-follow"/);
  assert.match(p._ownedRowHtml(repo("juju35/ha-parcel")), /data-action="owned-unfollow"/);
  await p._ownedFollowAction("owned-follow", "juju35/ha-iptv");
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find((c) => c.type === "github_card/follow"))), { type: "github_card/follow", add: ["juju35/ha-iptv"], remove: [] });
  await p._ownedFollowAction("owned-unfollow", "juju35/ha-parcel");
  assert.match(p._ownedRowHtml(repo("juju35/ha-parcel")), /owned-unfollow-confirmed/);
  await p._ownedFollowAction("owned-unfollow-confirmed", "juju35/ha-parcel");
  assert.deepEqual(JSON.parse(JSON.stringify(calls.filter((c) => c.type === "github_card/follow").at(-1))), { type: "github_card/follow", add: [], remove: ["juju35/ha-parcel"] });
});

test("My repositories: an older answer for a repository's items, arriving last, is dropped", async () => {
  const p = panel();
  const resolvers = [];
  p._hass.callWS = () => new Promise((resolve) => resolvers.push(resolve));
  const first = p._loadRepoItems("juju35/ha-a");
  const second = p._loadRepoItems("juju35/ha-a", true);
  resolvers[1]({ pulls: [], issues: [{ repo: "juju35/ha-a", number: 2, title: "new", url: "https://github.com/x" }], totals: {} });
  await second;
  resolvers[0]({ pulls: [], issues: [{ repo: "juju35/ha-a", number: 1, title: "old", url: "https://github.com/x" }], totals: {} });
  await first;
  assert.equal(p._repoItems.get("juju35/ha-a").issues[0].title, "new");
});

test("My repositories: the archived ones hidden when Settings say so", () => {
  const p = panel();
  const repo = (name, archived) => ({ name, archived, stats: { stargazers_count: 10 }, latest: {} });
  p._owned = { repositories: [repo("juju35/a", false), repo("juju35/old", true)] };
  assert.equal(p._ownedRows().length, 2);
  p._settings = { owned_hide_archived: true };
  assert.deepEqual([...p._ownedRows().map((r) => r.name)], ["juju35/a"]);
  assert.match(p._ownedSettingsHtml((key) => `<i data-key="${key}"></i>`), /data-key="owned_hide_archived"/);
});

test("My repositories: To handle lists the latest open pull requests of others, their links copied; My issues the issues", async () => {
  const calls = [];
  const p = panel(calls);
  const item = (number, updated, kind) => ({ repo: "juju35/a", number, title: `T${number}`, url: `https://github.com/juju35/a/${kind}/${number}`, updated });
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return {
      issues: [item(1, "2026-12-01T00:00:00Z", "issues"), item(3, "2026-12-03T00:00:00Z", "issues")],
      pulls: [item(2, "2026-12-02T00:00:00Z", "pull")],
      fetched_at: 1,
    };
  };
  assert.equal(p._ownedHandleHtml(), "");
  await p._loadOwnedTodo(true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), { type: "github_card/owned_todo", refresh: true });
  const html = p._ownedHandleHtml();
  // The pull requests only (the issues are in My issues), the count and the copy button
  assert.match(html, /T2/);
  assert.doesNotMatch(html, /T1|T3/);
  assert.match(html, /À traiter · 1/);
  assert.match(html, /data-action="copy-owned-handle"/);
  clipboard.length = 0;
  await p._copyLinks(p._handleItems(p._ownedPulls(), 10).map(([i]) => i), null);
  assert.equal(clipboard.at(-1), "https://github.com/juju35/a/pull/2");
  // My issues: every issue, newest first
  assert.deepEqual([...p._myIssues().map((i) => i.number)], [3, 1]);
  await p._copyLinks(p._myIssues(), null);
  assert.equal(clipboard.at(-1), "https://github.com/juju35/a/issues/3\nhttps://github.com/juju35/a/issues/1");
  // Nothing open: the note, no copy button
  p._ownedTodo = { issues: [], pulls: [], fetched_at: 1 };
  assert.doesNotMatch(p._ownedHandleHtml(), /copy-owned-handle/);
  assert.equal(p._myIssues().length, 0);
});

test("Long lists: 20 items a page, every one reachable, the counts and links about all of them", () => {
  const p = panel();
  const item = (number, kind) => ({ repo: "juju35/a", number, title: `${kind}${number}`, url: `u${number}`, updated: `2026-12-01T00:${String(number).padStart(2, "0")}:00Z` });
  const pulls = Array.from({ length: 45 }, (_, i) => item(i + 1, "P"));
  p._ownedTodo = { issues: [item(50, "I")], pulls, fetched_at: 1 };
  const shown = () => [...p._ownedHandleHtml().matchAll(/>P(\d+)</g)].map((m) => Number(m[1]));
  assert.match(p._ownedHandleHtml(), /À traiter · 45/);
  assert.deepEqual(shown(), Array.from({ length: 20 }, (_, i) => 45 - i));
  assert.match(p._ownedHandleHtml(), /1–20 sur 45/);
  p._renderOwned = () => {};
  const click = (to, dir = "next") => p._pageClick({ target: { closest: () => ({ dataset: { page: "handle", to: String(to) }, classList: { contains: (c) => c === dir } }) } });
  click(40);
  assert.deepEqual(shown(), [5, 4, 3, 2, 1]);
  assert.match(p._ownedHandleHtml(), /41–45 sur 45/);
  assert.match(p._ownedHandleHtml(), /class="act quiet pg next"[^>]* disabled/);
  // The list got shorter: its last page, then no pager at all
  p._ownedTodo.pulls = pulls.slice(0, 25);
  assert.equal(shown().length, 5);
  p._ownedTodo.pulls = pulls.slice(0, 20);
  assert.equal(shown().length, 20);
  assert.doesNotMatch(p._ownedHandleHtml(), /data-page/);
  // Followed repositories of others: still the latest ones only, all kinds together
  assert.equal(p._handleItems(p._ownedTodo, 6).length, 6);
});

test("Long lists: marking a closed issue of the second page marks that one", () => {
  const p = panel();
  p._ownedTodo = { issues: [], pulls: [], closed: Array.from({ length: 23 }, (_, i) => ({ repo: "a/b", number: i, title: "x", id: `I${i}`, comment: { at: "2026-12-01" } })) };
  p._pages.set("my-closed", 20);
  assert.deepEqual([...p._closedHtml().matchAll(/data-n="(\d+)"/g)].map((m) => m[1]), ["20", "21", "22"]);
});

test("Performance: counters redrawn only when a shown GitHub sensor changes; formatters made once", () => {
  const p = panel();
  p._overview = { ...p._overview, sensors: { "juju35/ha-parcel": { stargazers_count: "sensor.s" } } };
  const s = { state: "1" };
  p._hass = { ...p._hass, states: { "sensor.s": s, "sensor.f": { state: "2" }, "light.x": { state: "on" } } };
  let updates = 0;
  p._updateInfo = () => (updates += 1);
  p._renderHead = () => {};
  // Another entity of the house changes: nothing redrawn
  p.hass = { ...p._hass, states: { ...p._hass.states, "light.x": { state: "off" } } };
  assert.equal(updates, 0);
  // A shown GitHub sensor changes: redrawn
  p.hass = { ...p._hass, states: { ...p._hass.states, "sensor.s": { state: "5" } } };
  assert.equal(updates, 1);
  // One formatter per language and style
  assert.equal(p._nf(true), p._nf(true));
  assert.notEqual(p._nf(true), p._nf(false));
  assert.equal(p._rtf(), p._rtf());
});

test("My repositories: the search hides the rows in place", () => {
  const p = panel();
  const rows = ["juju35/ha-a", "juju35/ha-b"].map((name) => ({ dataset: { text: name }, hidden: false, nextElementSibling: null }));
  const count = { textContent: "" };
  const empty = { hidden: true };
  const host = { querySelectorAll: () => rows, querySelector: (sel) => (sel === ".owned-count" ? count : empty) };
  p._ownedQuery = "HA-B";
  p._filterOwned(host);
  assert.deepEqual(rows.map((r) => r.hidden), [true, false]);
  assert.equal(count.textContent, "1 / 2");
  assert.equal(empty.hidden, true);
  p._ownedQuery = "zzz";
  p._filterOwned(host);
  assert.equal(count.textContent, "0 / 2");
  assert.equal(empty.hidden, false);
});

test("Branches: the tab shows how many are old enough, the search aside; read hourly for it, afresh on the tab", async () => {
  const calls = [];
  const p = panel(calls);
  const at = (branch, days) => ({ repo: "juju35/ha-a", branch, date: new Date(Date.now() - days * 86400000).toISOString() });
  assert.equal(p._tabCount("branches"), null);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { branches: [at("old", 9), at("older", 20), at("today", 0)], fetched_at: Date.now() / 1000 - (msg.max_age ? 1800 : 0), error: null };
  };
  p._tab = "owned";
  await p._loadBranchesBadge();
  await p._loadBranchesBadge();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].max_age, 3600);
  p._branchQuery = "older";
  assert.equal(p._tabCount("branches"), 2);
  assert.ok(p._branchesStale());
  // Its tab opened during that read: read afresh right after
  p._branches = null;
  const read = p._loadBranchesBadge();
  p._tab = "branches";
  await read;
  assert.equal(calls.length, 3);
  assert.equal(calls[2].max_age, undefined);
  assert.ok(!p._branchesStale());
});

test("My pull requests: the tab shows their number, once read", async () => {
  const calls = [];
  const p = panel(calls);
  assert.equal(p._tabCount("mine"), null);
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    return { pulls: [{}, {}], fetched_at: 1, error: null };
  };
  // Asked twice at once (the panel opening on the tab): one request
  await Promise.all([p._loadMine(), p._loadMine()]);
  assert.equal(calls.length, 1);
  assert.equal(p._tabCount("mine"), 2);
  p._mine = { pulls: [], error: "http_401" };
  assert.equal(p._tabCount("mine"), null);
});

test("My repositories and My issues: their tabs show the open pull requests and the open issues of all my repositories", () => {
  const p = panel();
  assert.equal(p._tabCount("owned"), null);
  assert.equal(p._tabCount("myissues"), null);
  p._ownedTodo = { issues: [], pulls: [], totals: { juju35: { issues: 42, pulls: 7 } }, fetched_at: 1 };
  assert.equal(p._tabCount("owned"), 7);
  assert.equal(p._tabCount("myissues"), 42);
  p._ownedTodo = { error: "http_401" };
  assert.equal(p._tabCount("owned"), null);
  assert.equal(p._tabCount("myissues"), null);
});

test("Repositories: To handle and the empty list are about other accounts only", () => {
  const p = panel();
  p._overview = { configured: true, state: "loaded", login: "juju35", followed: ["juju35/ha-parcel"], offered: [] };
  p._items = {
    issues: [{ repo: "juju35/ha-parcel", number: 1, title: "mine", url: "https://github.com/juju35/ha-parcel/issues/1" }],
    pulls: [{ repo: "esphome/esphome", number: 2, title: "theirs", url: "https://github.com/esphome/esphome/pull/2" }],
    totals: {},
    fetched_at: 1,
  };
  // Only my repository is followed: no To handle here (it is in My repositories)
  assert.equal(p._handleHtml(), "");
  p._overview.followed.push("esphome/esphome");
  const html = p._handleHtml();
  assert.match(html, /theirs/);
  assert.doesNotMatch(html, /mine/);
  assert.match(p._t("no_followed_others"), /Aucun dépôt d’un autre compte/);
});

test("Performance: an entity registry change redraws the counters", () => {
  const p = panel();
  p._overview = { ...p._overview, sensors: {} };
  p._hass = { ...p._hass, states: {}, entities: {} };
  assert.equal(p._watchedChanged({ ...p._hass, entities: {} }), true);
  assert.equal(p._watchedChanged({ ...p._hass }), false);
});

test("My repositories shows cumulative downloads even when the latest release has zero", () => {
  const p = panel();
  const repo = { name: "owner/card", stats: { downloads_total: 261, latest_release_downloads: 0 } };
  assert.equal(p._ownedValue(repo, "latest_release_downloads"), 261);
  assert.match(p._ownedDetailHtml(repo), />261</);
});

test("structured errors show the message or code and a failed refresh keeps owned rows", async () => {
  const p = panel();
  const repositories = [{ name: "owner/card" }];
  p._owned = { repositories };
  p._renderOwned = () => {};
  p._hass.callWS = async () => {
    throw { error: { code: "failed", message: "GitHub unavailable" } };
  };
  await p._loadOwned(true);
  assert.equal(p._owned.repositories, repositories);
  assert.equal(p._owned.error, "GitHub unavailable");
  assert.match(p._t("items_error", { error: { code: "timeout" } }), /timeout/);
  assert.doesNotMatch(p._t("items_error", { error: {} }), /object Object/);
  p._hass.callWS = async () => ({ repositories: [], error: "no_token" });
  await p._loadOwned(true);
  assert.equal(p._owned.repositories, repositories);
  assert.equal(p._owned.error, "no_token");
  p._hass.callWS = async () => ({ repositories: [] });
  await p._loadOwned(true);
  assert.equal(p._owned.error, undefined);
});

test("a load dropped with the connection shows no GitHub error, keeps the lists and is tried again", async () => {
  // As the websocket client rejects: a pending request, then one sent while disconnected
  for (const lost of [{ type: "result", success: false, error: { code: 3, message: "Connection lost" } }, 3]) {
    const p = panel();
    p.isConnected = true;
    p._tab = "owned";
    p._failed = false;
    p._owned = p._ownedTodo = p._mine = p._branches = p._runs = p._gh = null;
    const answers = {
      owned: { repositories: [{ name: "owner/card" }] },
      owned_todo: { issues: [], pulls: [], fetched_at: 1 },
      mine: { pulls: [], fetched_at: 1 },
      branches: { branches: [], fetched_at: 1 },
      runs: { runs: [] },
      gh_status: { installed: true, authenticated: true },
      settings: { settings: {} },
      repositories: { configured: true, followed: [], offered: [] },
    };
    let down = true;
    p._hass.callWS = async (msg) => {
      if (down) throw lost;
      return answers[msg.type.split("/")[1]];
    };
    timers.length = 0;
    await p._loadOwned();
    assert.equal(p._owned, null); // still loading, not "0 repositories"
    assert.equal(p._ownedBusy, false);
    assert.equal(p._failed, true);
    assert.equal(timers.filter((t) => t.ms === 2000).length, 1);
    await p._reload();
    await new Promise((r) => setTimeout(r));
    for (const key of ["_owned", "_mine", "_branches", "_runs", "_gh"]) assert.equal(p[key], null, key);
    assert.equal(p._ownedTodo.error, undefined);
    assert.ok(!p._message);
    down = false;
    await p._reload();
    await new Promise((r) => setTimeout(r));
    assert.equal(p._owned.repositories.length, 1);
    assert.equal(p._ownedTodo.fetched_at, 1);
    assert.equal(p._failed, false);
    // A Refresh dropped keeps the list, read again on the way back
    down = true;
    await p._loadOwned(true);
    assert.equal(p._owned.repositories.length, 1);
    assert.equal(p._owned.error, undefined);
    assert.equal(p._ownedLost, true);
    down = false;
    await p._reload();
    await new Promise((r) => setTimeout(r));
    assert.equal(p._ownedLost, false);
  }
});

test("My repositories displays the exact downloads total", () => {
  const p = panel();
  const html = p._ownedTilesHtml((key) => (key === "latest_release_downloads" ? 1234567 : null));
  assert.ok(html.includes(p._nf(false).format(1234567)));
});

test("My issues: closed issues commented after closing, hidden once read, the unread ones on the tab badge", () => {
  const p = panel();
  const closed = (number, read) => ({
    repo: "juju35/a", number, title: `C${number}`, url: `https://github.com/juju35/a/issues/${number}`, labels: [], read,
    closed: "2026-12-01T00:00:00Z", comment: { at: "2026-12-02T00:00:00Z", author: "octo", url: `https://github.com/juju35/a/issues/${number}#c` },
  });
  p._ownedTodo = { issues: [], pulls: [], closed: [closed(1, false), closed(2, true)], totals: { juju35: { issues: 3, pulls: 0 } }, fetched_at: 1 };
  assert.deepEqual([...p._closedCommented().map((i) => i.number)], [1]);
  assert.deepEqual([...p._closedCommented(true).map((i) => i.number)], [2]);
  assert.equal(p._tabCount("myissues"), 4);
  let html = p._closedHtml();
  assert.match(html, /Commentées après fermeture · 1/);
  assert.match(html, /octo a commenté/);
  assert.match(html, /issues\/1#c/);
  assert.doesNotMatch(html, />C2</);
  assert.match(html, /Afficher les lues \(1\)/);
  // Copy the links: to the comments of the issues listed, the read ones only when shown
  assert.match(html, /data-action="copy-closed">[\s\S]*Copier les liens/);
  const links = () => [...p._closedLinks().map((i) => i.url)];
  assert.deepEqual(links(), ["https://github.com/juju35/a/issues/1#c"]);
  p._showRead = true;
  assert.deepEqual(links(), ["https://github.com/juju35/a/issues/1#c", "https://github.com/juju35/a/issues/2#c"]);
  html = p._closedHtml();
  assert.match(html, />C2</);
  assert.match(html, /Masquer les lues/);
  // All read and hidden: nothing to copy
  p._showRead = false;
  p._ownedTodo.closed = [closed(2, true)];
  assert.doesNotMatch(p._closedHtml(), /copy-closed/);
  // Nothing commented after closing: no card
  p._ownedTodo = { issues: [], pulls: [], closed: [], fetched_at: 1 };
  assert.equal(p._closedHtml(), "");
});

test("My issues: marking a closed issue read saves the time of its latest comment, unread forgets it", async () => {
  const p = panel();
  const calls = [];
  p._hass = { ...p._hass, callWS: async (msg) => calls.push(msg) };
  p._renderMyIssues = () => {};
  p._updateTabBadges = () => {};
  const item = { id: "I_5", repo: "juju35/a", number: 5, read: false, comment: { at: "2026-12-02T00:00:00Z" } };
  await p._markClosed(item, true);
  assert.equal(item.read, true);
  assert.deepEqual({ ...calls.at(-1) }, { type: "github_card/closed_read", issue: "I_5", at: "2026-12-02T00:00:00Z" });
  await p._markClosed(item, false);
  assert.equal(item.read, false);
  assert.equal(calls.at(-1).at, null);
  // A failed save: back as it was
  p._hass = { ...p._hass, callWS: async () => { throw new Error("x"); } };
  await p._markClosed(item, true);
  assert.equal(item.read, false);
});

test("My issues: the read marks pushed by another device apply at once", () => {
  const p = panel();
  let drawn = 0;
  p._renderMyIssues = () => (drawn += 1);
  p._updateTabBadges = () => {};
  const item = (id) => ({ id, repo: "juju35/a", number: 1, read: false, comment: { at: "2026-12-02T00:00:00Z" } });
  p._ownedTodo = { issues: [], pulls: [], closed: [item("I_1"), item("I_2"), item("I_3")], fetched_at: 1 };
  p._applyClosedMarks({ I_1: "2026-12-02T00:00:00Z", I_2: "2026-12-01T00:00:00Z" });
  assert.deepEqual([...p._ownedTodo.closed.map((i) => i.read)], [true, false, false]);
  assert.equal(drawn, 1);
});

test("Branches: a list GitHub read only in part says so", () => {
  const p = panel();
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "branches" ? host : null);
  p._branches = { branches: [], repositories: 1, fetched_at: 1, error: null, partial: true };
  p._renderBranches();
  assert.match(host.innerHTML, /note warn[^>]*>[^<]*la liste peut être incomplète/);
  p._branches = { ...p._branches, partial: false };
  p._renderBranches();
  assert.doesNotMatch(host.innerHTML, /incomplète/);
});

test("Branches: a refused read says why and never claims there are none; an empty list says nothing is to clean up", () => {
  const p = panel();
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "branches" ? host : null);
  p._branches = { branches: [], repositories: 0, fetched_at: null, error: "RESOURCE_LIMITS_EXCEEDED" };
  p._renderBranches();
  assert.match(host.innerHTML, /note bad[^>]*>[^<]*RESOURCE_LIMITS_EXCEEDED/);
  assert.doesNotMatch(host.innerHTML, /vempty|stpill/);
  p._branches = { branches: [], repositories: 24, fetched_at: 1, error: null };
  p._renderBranches();
  assert.match(host.innerHTML, /vempty.*Rien à nettoyer.*plus d’un jour/s);
  // A search that finds nothing keeps its field, and does not say that all is clean
  p._branchQuery = "zzz";
  p._renderBranches();
  assert.match(host.innerHTML, /data-branch-search[^>]*value="zzz"/);
  assert.doesNotMatch(host.innerHTML, /vempty/);
});

test("one card per tab: the counter once, Refresh as a named icon", () => {
  const p = panel();
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "myissues" ? host : null);
  p._ownedTodo = { issues: [{ repo: "juju35/ha-a", number: 1, title: "t", url: "https://github.com/juju35/ha-a/issues/1", updated: "2026-10-01T00:00:00Z", labels: [] }], pulls: [], closed: [], fetched_at: 1, error: null };
  p._drawMyIssues(host);
  assert.equal(host.innerHTML.split("Ouvertes").length - 1, 1);
  assert.match(host.innerHTML, /data-action="myissues-refresh" title="Actualiser" aria-label="Actualiser"/);
});

test("My issues: Refresh turns while GitHub is asked, and a refusal says when to try again", async () => {
  const p = panel();
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "myissues" ? host : null);
  const issue = { repo: "juju35/ha-a", number: 1, title: "kept", url: "https://github.com/juju35/ha-a/issues/1", updated: "2026-10-01T00:00:00Z", labels: [] };
  p._ownedTodo = { issues: [issue], pulls: [], closed: [], fetched_at: 1, error: null };
  let answer;
  p._hass.callWS = () => new Promise((resolve) => { answer = resolve; });
  const loading = p._loadOwnedTodo(true);
  assert.match(host.innerHTML, /class="act quiet rf spin" data-action="myissues-refresh"[^>]* disabled/);
  answer({ issues: [], pulls: [], error: "http_403", fetched_at: null, retry_at: Date.now() / 1000 + 300 });
  await loading;
  assert.doesNotMatch(host.innerHTML, /rf spin|http_403/);
  assert.match(host.innerHTML, /kept/);
  assert.match(host.innerHTML, /GitHub limite les requêtes pour le moment\. Réessayez à partir de \d\d:\d\d/);
  // The wait over: why it was not read
  p._ownedTodo.retry_at = 1;
  p._drawMyIssues(host);
  assert.match(host.innerHTML, /http_403/);
  // Only the pull requests missing: nothing to say here; in My repositories, not taken for none
  p._ownedTodo = { issues: [issue], pulls: [], closed: [], fetched_at: 1, error: null, failed: { pulls: "graphql: x" }, unread: ["pulls"] };
  p._drawMyIssues(host);
  assert.doesNotMatch(host.innerHTML, /graphql/);
  assert.match(p._ownedHandleHtml(), /graphql: x/);
  assert.doesNotMatch(p._ownedHandleHtml(), /À traiter/);
});

test("My repositories: a filter shows that it is on, and how many it leaves", () => {
  const p = panel();
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p._owned = { repositories: [{ name: "juju35/ha-a", stats: {}, latest: {} }], fetched_at: 1, error: null };
  p._drawOwned(host);
  // A filter on: a button shows all the repositories again
  assert.doesNotMatch(host.innerHTML, /owned-all/);
  p._owned.repositories[0].unreleased = { tag: "v1.0.0", commits: [{ sha: "a", title: "feat: x" }] };
  p._ownedWaitOnly = true;
  p._drawOwned(host);
  assert.match(host.innerHTML, /data-action="owned-all".*Tous les dépôts/);
  p._ownedWaitOnly = false;
  const count = { textContent: "" };
  const rows = ["ha-a", "ha-b"].map((text) => ({ dataset: { text } }));
  const list = { querySelectorAll: () => rows, querySelector: (sel) => (sel === ".owned-count" ? count : null) };
  p._ownedQuery = "ha-a";
  p._filterOwned(list);
  assert.equal(count.textContent, "1 / 2");
  p._ownedQuery = "";
  p._filterOwned(list);
  assert.equal(count.textContent, "2");
});

test("top bar: every tab has its own picture, day and night, without ids", () => {
  assert.deepEqual([...lib.GITHUB_PANEL_SCENES.tabs].sort(), [...lib.GITHUB_PANEL_TABS].sort());
  const p = panel();
  const seen = new Set();
  for (const tab of lib.GITHUB_PANEL_TABS) {
    for (const night of [false, true]) {
      const svg = lib.GITHUB_PANEL_SCENES.svg(tab, night, p._sceneState(tab));
      assert.doesNotMatch(svg, / id="|url\(#|undefined|NaN|\$\{/, tab);
      seen.add(svg);
    }
  }
  assert.equal(seen.size, 2 * lib.GITHUB_PANEL_TABS.length);
});

test("top bar: the picture follows what the tab shows", () => {
  const p = panel();
  const is = (tab) => p._sceneState(tab).is;
  assert.equal(is("owned"), "on");
  p._owned = { repositories: [{ name: "juju35/ha-iptv", ci: { state: "failure" } }] };
  assert.equal(is("owned"), "bad");
  assert.equal(is("myissues"), "wait", "not loaded: no tick");
  p._ownedTodo = { issues: [], pulls: [] };
  assert.equal(is("myissues"), "calm");
  p._ownedTodo = { issues: [1, 2, 3, 4, 5].map((n) => ({ number: n, updated: `2026-12-0${n}` })), pulls: [] };
  assert.deepEqual([...p._sceneState("myissues").labels], ["5", "4", "3", "2"]);
  assert.equal(is("mine"), "wait");
  p._mine = { pulls: [{ checks: "SUCCESS" }] };
  assert.equal(is("mine"), "on");
  p._mine = { pulls: [{ checks: "SUCCESS" }, { checks: "FAILURE" }] };
  assert.equal(is("mine"), "bad");
  p._items = { totals: { "a/b": { issues: 12345, pulls: 2 } }, pulls: [{ updated: "2026-12-01", review: "APPROVED" }, { updated: "2026-12-02", review: "CHANGES_REQUESTED" }] };
  assert.equal(p._sceneState("issues").label, "12k");
  assert.equal(p._sceneState("pulls").review, "bad", "the review of the pull request updated last");
  assert.equal(is("branches"), "wait");
  p._branches = { branches: [] };
  assert.equal(is("branches"), "calm");
  p._form.name = "ha-new";
  assert.deepEqual([...p._sceneState("create").steps].slice(0, 2), [true, false]);
  p._created = { ok: true };
  assert.equal(is("create"), "done");
  p._settings = { filter: "" };
  assert.equal(is("settings"), "on");
  p._draft = { filter: "ha-*" };
  assert.equal(is("settings"), "bad");
});

test("Merge: the button only where it can merge, blocked while the checks run or fail", () => {
  const p = panel();
  const pr = (extra) => ({ repo: "juju35/ha-a", number: 7, title: "x", url: "", labels: [], sha: "a".repeat(40), base: "main", method: "squash", can_merge: true, mergeable: "MERGEABLE", checks: "SUCCESS", ...extra });
  assert.doesNotMatch(p._pullHtml(pr(), "mine"), /data-merge/, "gh not signed in");
  p._gh = { installed: true, authenticated: true };
  assert.doesNotMatch(p._pullHtml(pr({ can_merge: false }), "mine"), /data-merge/);
  assert.match(p._pullHtml(pr(), "mine"), /data-merge="ask"/);
  for (const extra of [{}, { checks: null }]) assert.doesNotMatch(p._pullHtml(pr(extra), "mine"), / disabled/);
  for (const extra of [{ checks: "PENDING" }, { checks: "EXPECTED" }, { checks: "FAILURE" }, { checks: "ERROR" }, { draft: true }, { mergeable: "CONFLICTING" }])
    assert.match(p._pullHtml(pr(extra), "mine"), / disabled/, JSON.stringify(extra));
  // The confirmation, in the list it was asked from only
  p._merge = { key: "mine\njuju35/ha-a\n7" };
  assert.match(p._pullHtml(pr(), "mine"), /data-merge="go"/);
  assert.doesNotMatch(p._pullHtml(pr(), "handle"), /data-merge="go"/);
  // Refused, its checks running again: the reason, and no Merge under it
  p._merge.error = "checks_pending";
  const html = p._pullHtml(pr({ checks: "PENDING" }), "mine");
  assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /data-merge="go"/);
});

test("Merge: the pull request leaves the lists and counts, or takes the state just read when refused", async () => {
  const calls = [];
  const p = panel(calls);
  const pr = () => ({ repo: "juju35/ha-a", number: 7, title: "x", sha: "a".repeat(40), can_merge: true, mergeable: "MERGEABLE", checks: "SUCCESS" });
  p._gh = { installed: true, authenticated: true };
  p._mine = { pulls: [pr()] };
  p._ownedTodo = { pulls: [pr(), { ...pr(), number: 8 }], issues: [], totals: { juju35: { issues: 0, pulls: 2 } } };
  p._repoItems.set("juju35/ha-a", { pulls: [pr()], issues: [], totals: { "juju35/ha-a": { issues: 0, pulls: 1 } } });
  p._owned = { repositories: [{ name: "juju35/ha-a", stats: { pulls_count: 2 } }] };
  let answer = { ok: false, error: "checks_failing", pull: { checks: "FAILURE" } };
  p._hass.callWS = async (msg) => (calls.push(msg), answer);
  const key = "mine\njuju35/ha-a\n7";
  p._merge = { key, sha: "a".repeat(40) };
  await p._mergePull();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ type: "github_card/merge_pull", repo: "juju35/ha-a", number: 7, sha: "a".repeat(40) }]);
  assert.equal(p._merge.error, "checks_failing");
  assert.equal(p._ownedTodo.pulls[0].checks, "FAILURE");
  // Failing now: not even sent
  await p._mergePull();
  assert.equal(calls.length, 1);
  for (const l of p._mergeLists()) for (const i of l.pulls) i.checks = "SUCCESS";
  answer = { ok: true };
  p._merge = { key, sha: "a".repeat(40) };
  await p._mergePull();
  assert.equal(p._merge, null);
  assert.equal(p._mine.pulls.length, 0);
  assert.deepEqual([...p._ownedTodo.pulls.map((i) => i.number)], [8]);
  assert.equal(p._ownedTodo.totals.juju35.pulls, 1);
  assert.equal(p._repoItems.get("juju35/ha-a").totals["juju35/ha-a"].pulls, 0);
  assert.equal(p._owned.repositories[0].stats.pulls_count, 1);
});

test("Merge: the commit confirmed and the list clicked are the ones used", async () => {
  const calls = [];
  const p = panel(calls);
  const pr = (extra) => ({ repo: "juju35/ha-a", number: 7, title: "x", sha: "a".repeat(40), can_merge: true, mergeable: "MERGEABLE", checks: "SUCCESS", ...extra });
  p._gh = { installed: true, authenticated: true };
  p._hass.callWS = async (msg) => (calls.push(msg), { ok: false, error: "moved", pull: { sha: "b".repeat(40) } });
  // My pull requests read it earlier, its checks running: the unfolded repository's own row is what counts
  p._mine = { pulls: [pr({ checks: "PENDING" })] };
  p._repoItems.set("juju35/ha-a", { pulls: [pr()], totals: {} });
  const html = p._pullHtml(pr(), "repo");
  assert.match(html, new RegExp(`data-sha="${"a".repeat(40)}"`));
  p._mergeClick({ target: { closest: () => ({ dataset: { merge: "ask", key: "repo\njuju35/ha-a\n7", sha: "a".repeat(40) } }) } });
  // The list reloaded with a new commit while the question is shown
  p._repoItems.set("juju35/ha-a", { pulls: [pr({ sha: "b".repeat(40) })], totals: {} });
  await p._mergePull();
  assert.equal(calls[0].sha, "a".repeat(40));
  assert.equal(p._merge.error, "moved");
  assert.equal(p._merge.sha, "b".repeat(40), "merging again is about the commit now shown");
});

test("Merge: the buttons waiting for their checks are read again, and enabled once they pass", async () => {
  const calls = [];
  const p = panel(calls);
  const pr = { repo: "juju35/ha-a", number: 7, title: "x", sha: "a".repeat(40), can_merge: true, mergeable: "MERGEABLE", checks: "PENDING" };
  p._mine = { pulls: [pr, { ...pr, number: 8 }] };
  p._tab = "mine";
  let waiting = [7, 8];
  p._blockedPulls = () => waiting.map((number) => ({ repo: "juju35/ha-a", number }));
  p._hass.callWS = async (msg) => (calls.push(msg), { pulls: [{ repo: "juju35/ha-a", number: 7, open: true, state: { checks: "SUCCESS" } }, { repo: "juju35/ha-a", number: 8, open: false }] });
  p._merge = { key: "mine\njuju35/ha-a\n7", error: "checks_pending" };
  await p._checkPulls();
  assert.equal(calls[0].type, "github_card/pull_states");
  assert.deepEqual([...p._mine.pulls.map((i) => [i.number, i.checks].join())], ["7,SUCCESS"]);
  assert.equal(p._merge, null);
  waiting = [];
  await p._checkPulls();
  p._tab = "settings";
  waiting = [7];
  await p._checkPulls();
  assert.equal(calls.length, 1, "nothing waiting, or another tab: nothing asked");
});

test("the focus is found again on a control whose key has line breaks (a branch, a pull request)", () => {
  const el = { localName: "button", classList: ["act"], attributes: [{ name: "data-key", value: 'mine\na/b"c\n7' }] };
  assert.equal(lib.githubPanelFocusKey(el), 'button[class~="act"][data-key="mine\\a a/b\\"c\\a 7"]');
});

test("Long lists: another number per page stays around the items shown; all of them without arrows", () => {
  const p = panel();
  const items = Array.from({ length: 134 }, (_, i) => i);
  const page = () => p._page("mine", items);
  const choose = (n) => p._pageSizeChange({ target: { closest: () => ({ value: String(n) }) } });
  p._pages.set("mine", 60);
  assert.deepEqual([page().from, page().rows.length], [60, 20]);
  assert.match(page().pager, /61–80 sur 134 · page 4\/7</);
  choose(50);
  assert.deepEqual([page().from, page().rows.length], [50, 50]);
  assert.match(page().pager, /<option value="50" selected>50 par page/);
  choose(100);
  assert.equal(page().from, 0);
  choose(0);
  assert.equal(page().rows.length, 134);
  assert.match(page().pager, /1–134 sur 134</, "all shown: no page number");
  assert.doesNotMatch(page().pager, /data-page/);
  assert.match(page().pager, /<option value="0" selected>Tout afficher/);
  choose(20);
  assert.equal(page().from, 60, "back where it was");
});

test("Merge: every waiting button is read again, 20 at a time, the running checks first", async () => {
  const calls = [];
  const p = panel(calls);
  const pr = (number, checks) => ({ repo: "a/b", number, checks });
  p._mine = { pulls: [...Array.from({ length: 24 }, (_, i) => pr(i, "FAILURE")), pr(99, "PENDING")] };
  p._tab = "mine";
  p.shadowRoot.getElementById = (id) => (id === "mine" ? { querySelectorAll: () => p._mine.pulls.map((i) => ({ dataset: { key: `mine\na/b\n${i.number}` } })) } : null);
  p._hass.callWS = async (msg) => (calls.push(msg), { pulls: [] });
  await p._checkPulls();
  assert.deepEqual([...calls.map((c) => c.pulls.length)], [20, 5]);
  assert.equal(calls[0].pulls[0].number, 99);
  // On the timer: the running checks alone, the failed ones again after five minutes
  calls.length = 0;
  await p._checkPulls(true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.map((c) => c.pulls))), [[{ repo: "a/b", number: 99 }]]);
  p._slowChecked = Date.now() - 300001;
  await p._checkPulls(true);
  assert.equal(calls.slice(1).flatMap((c) => c.pulls).length, 25);
});

test("Merge: Update instead on a pull request behind its base branch, then its checks are waited for", async () => {
  const calls = [];
  const p = panel(calls);
  const pr = { repo: "juju35/ha-a", number: 7, title: "x", url: "", labels: [], sha: "a".repeat(40), base: "main", method: "squash", can_merge: true, mergeable: "MERGEABLE", checks: "SUCCESS", behind: true };
  p._gh = { installed: true, authenticated: true };
  p._mine = { pulls: [pr] };
  assert.match(p._pullHtml(pr, "mine"), /<span>Mettre à jour<\/span>/);
  assert.match(p._pullHtml({ ...pr, behind: false }, "mine"), /<span>Merger<\/span>/);
  assert.match(p._pullHtml({ ...pr, checks: "PENDING" }, "mine"), / disabled/, "its checks first");
  p._merge = { key: "mine\njuju35/ha-a\n7", sha: "a".repeat(40) };
  assert.match(p._pullHtml(pr, "mine"), /data-merge="go" data-update="1"/);
  p._hass.callWS = async (msg) => (calls.push(msg), { ok: true, pull: { behind: false, checks: "PENDING", sha: "b".repeat(40) } });
  p._mergeClick({ target: { closest: () => ({ dataset: { merge: "go", update: "1" } }) } });
  await new Promise((r) => setImmediate(r));
  assert.equal(calls[0].type, "github_card/update_branch");
  assert.equal(p._merge, null);
  assert.equal(p._mine.pulls.length, 1);
  assert.equal(p._mergeBlocked(p._mine.pulls[0]), "m_checks_pending");
});

const botPanel = (pulls, answers, calls = []) => {
  const p = panel(calls);
  p._gh = { installed: true, authenticated: true };
  p._ownedTodo = { issues: [], totals: { juju35: { issues: 0, pulls: pulls.length } }, pulls: pulls.map(([name, number, extra]) => ({ repo: `juju35/${name}`, number, title: "bump", url: "", labels: [], author: "dependabot", dependabot: true, sha: "a".repeat(40), base: "main", can_merge: true, mergeable: "MERGEABLE", checks: "SUCCESS", behind: false, ...extra })) };
  p._hass.callWS = async (msg) => (calls.push(msg), answers(msg));
  return p;
};
const sent = (calls) => calls.map((c) => `${c.type.split("/")[1]} ${c.repo.split("/")[1]}#${c.number}`);

test("Dependabot: the line counts them, and is there only for pull requests to merge with gh", () => {
  const p = botPanel([["a", 1], ["a", 2, { behind: true }], ["b", 3, { checks: "PENDING" }], ["b", 4, { behind: true }], ["c", 5, { checks: "FAILURE" }], ["d", 6, { dependabot: false }], ["e", 7, { can_merge: false }]]);
  const html = p._botHtml();
  assert.match(html, /Dependabot · 5/);
  // b's one behind waits for the one running: 1 to merge and 1 to update
  for (const text of ["Prêtes : 1", "En retard : 2", "Tests en cours : 1", "Bloquées : 1", "Tout merger \\(2\\)"]) assert.match(html, new RegExp(text));
  p._ownedTodo.pulls = p._ownedTodo.pulls.filter((i) => i.behind);
  assert.match(p._botHtml(), /Tout mettre à jour \(2\)/);
  p._gh = { authenticated: false };
  assert.equal(p._botHtml(), "");
  p._gh = { authenticated: true };
  p._ownedTodo.pulls = [];
  assert.equal(p._botHtml(), "");
});

test("Dependabot: merged one after the other, one updated per repository, a refusal does not stop the next", async () => {
  const calls = [];
  let running = 0;
  const merged = new Set();
  const p = botPanel([["a", 1], ["a", 2], ["a", 3], ["b", 4], ["c", 5], ["d", 6, { behind: true }]], async (msg) => {
    assert.equal(++running, 1, "one at a time");
    assert.ok(p._merge.busy);
    await null;
    running -= 1;
    if (msg.type.endsWith("update_branch")) return { ok: true, pull: { behind: false, checks: "PENDING", sha: "b".repeat(40) } };
    if (msg.repo === "juju35/b") return { ok: false, error: "checks_failing", pull: { checks: "FAILURE" } };
    if (msg.repo === "juju35/c") throw new Error("connection lost");
    // Merging one puts the others of its repository behind
    if (merged.has(msg.repo)) return { ok: false, error: "behind", pull: { behind: true } };
    merged.add(msg.repo);
    return { ok: true };
  }, calls);
  await p._botRun();
  assert.deepEqual([...sent(calls)], ["merge_pull a#1", "merge_pull a#2", "update_branch a#2", "merge_pull a#3", "merge_pull b#4", "merge_pull c#5", "update_branch d#6"]);
  const b = p._bot;
  assert.deepEqual([b.step, b.merged, b.updated, b.left, b.done], ["done", 1, 2, 1, 6]);
  assert.deepEqual([...b.failed.map((f) => `${f.number} ${f.error}`)], ["4 checks_failing", "5 connection lost"]);
  assert.equal(p._merge, null);
  assert.equal(p._ownedTodo.totals.juju35.pulls, 5);
  // Next time: a#3 waits for a#2, whose checks run; c is tried again
  assert.deepEqual([...p._botPlan().merge.map((i) => i.number)], [5]);
  assert.equal(p._botPlan().update.length, 0);
  assert.match(p._botHtml(), /juju35\/c #5 — connection lost/);
});

test("Dependabot: Stop ends it after the current one", async () => {
  const calls = [];
  const p = botPanel([["a", 1], ["b", 2], ["c", 3]], async () => {
    p._botClick({ target: { closest: () => ({ dataset: { bot: "stop" } }) } });
    return { ok: true };
  }, calls);
  await p._botRun();
  assert.deepEqual([...sent(calls)], ["merge_pull a#1"]);
  assert.equal(p._bot.merged, 1);
  assert.equal(p._ownedTodo.pulls.length, 2);
});

test("Branches: the merged ones told apart, filtered, and a warning before deleting the others", () => {
  const p = panel();
  const at = (branch, extra) => ({ repo: "juju35/ha-a", branch, date: "2026-01-01T00:00:00Z", default: "main", pr: null, merged_pr: null, ahead: null, ...extra });
  const pr = { number: 12, url: "https://github.com/juju35/ha-a/pull/12" };
  p._branches = { branches: [at("merged", { state: "merged", merged_pr: pr, ahead: 4 }), at("onmain", { state: "contained", ahead: 0 }), at("since", { state: "since", merged_pr: pr, ahead: 5 }), at("new", { state: "unmerged", ahead: 3 }), at("unknown", { state: null })] };
  p._settings = { branch_age_days: 0 };
  const [merged, onmain, since, fresh, unknown] = p._branches.branches.map((b) => p._branchStateHtml(b));
  assert.match(merged, /pull\/12"[^>]*>Mergée #12</);
  assert.match(onmain, />Sur main</);
  assert.match(since, />Commits depuis #12</);
  assert.match(fresh, />\+3</);
  assert.equal(unknown, "");
  const names = () => [...p._branchRows().map((b) => b.branch)];
  p._branchFilter = "done";
  assert.deepEqual(names(), ["merged", "onmain"]);
  // One GitHub did not compare is said to be neither
  p._branchFilter = "open";
  assert.deepEqual(names(), ["since", "new"]);
  assert.doesNotMatch(p._branchStateHtml({ ...p._branches.branches[0], merged_pr: { number: 1, url: "javascript:alert(1)" } }), /javascript/);
});

test("My repositories: those awaiting a release come first, without the commits that need none", () => {
  const p = panel();
  const repo = (name, titles, extra) => ({ name: `juju35/${name}`, branch: "main", stats: {}, latest: {}, unreleased: titles ? { tag: "v1.0.0", ahead: titles.length, commits: titles.map((title, i) => ({ title, sha: `${i}`.repeat(40) })) } : null, ...extra });
  p._settings = { release_ignore: "ci, docs, test, style, chore" };
  const count = (...titles) => p._waitingCommits(repo("x", titles)).length;
  for (const title of ["feat: a", "fix(card): a", "perf: a", "refactor: a", "Add a thing", "ci!: a", "chore(deps)!: a", "FEAT: a"]) assert.equal(count(title), 1, title);
  for (const title of ["ci: a", "docs: a", "docs(readme): a", "test: a", "style: a", "chore: a", "chore(card): a", "chore(deps): a", "chore(deps-dev): a", "Merge pull request #1 from x"]) assert.equal(count(title), 0, title);
  p._owned = { repositories: [repo("a", null), repo("b", ["docs: a"]), repo("c", ["fix: a", "feat: b", "fix: c", "ci: d"]), repo("d", null, { ci: { state: "failure", url: "u" } }), repo("e", ["fix: a"], { archived: true })] };
  assert.deepEqual([...p._ownedRows().map((r) => r.name.split("/")[1])], ["d", "c", "a", "b", "e"]);
  const html = p._ownedRowHtml(p._owned.repositories[2]);
  assert.match(html, /rel-wait/);
  assert.match(html, /compare\/v1\.0\.0\.\.\.main"[^>]*fix 2 · feat 1[^>]*>À releaser · 3 → v1\.1\.0</);
  assert.doesNotMatch(p._ownedRowHtml(p._owned.repositories[1]), /rel-wait|À releaser/);
  assert.match(p._waitingDetailHtml(p._owned.repositories[2]), /En attente de release depuis v1\.0\.0 · 3/);
  // The choice of Settings
  p._settings = { release_ignore: "fix, feat" };
  assert.equal(p._ownedWaiting(p._owned.repositories[1]), 1);
  p._settings = { release_ignore: "" };
  assert.equal(count("ci: a"), 1);
});

test("Ask AI: no button without an assistant; the prompt, its link and the estimated versions", () => {
  const p = panel();
  const repo = (name, tag, titles, state) => ({ name: `juju35/${name}`, branch: "main", stats: {}, latest: {}, ci: state ? { state, url: "u" } : null, unreleased: { tag, ahead: titles.length, commits: titles.map((title, i) => ({ title, sha: `c${i}` })) } });
  p._settings = { ai_assistant: "none" };
  assert.equal(p._aiButton("issues", "x"), "");
  const next = (tag, ...titles) => p._nextVersion(repo("x", tag, titles));
  assert.deepEqual([next("v1.4.2", "fix: a"), next("v1.4.2", "fix: a", "feat: b"), next("1.4.2", "feat: a", "fix!: b"), next("nightly", "fix: a")], ["v1.4.3", "v1.5.0", "2.0.0", ""]);

  p._settings = { ai_assistant: "claude_code" };
  p._owned = { login: "juju35", repositories: [repo("red", "v1.0.0", ["fix: a"], "failure"), repo("ok", "v1.0.0", ["feat: a"], "success"), repo("also", "v2.0.0", ["fix: a"], "success"), repo("none", "v1.0.0", ["fix: a"], null)] };
  p._ai = "releases";
  const link = () => { const m = /data-ai="go" href="([^"]+)"/.exec(p._aiSheetHtml("releases")); return m && new URL(m[1].replaceAll("&amp;", "&")).searchParams; };
  assert.equal(link().get("repositories"), "juju35/also,juju35/ok");
  assert.match(link().get("prompt"), /juju35\/ok: v1\.0\.0 → v1\.1\.0/);
  assert.doesNotMatch(link().get("prompt"), /juju35\/(red|none)/);
  p._aiLeft.add("juju35/ok");
  assert.equal(link().get("repositories"), "juju35/also");
  p._aiLeft.add("juju35/also");
  assert.equal(link(), null);
  // One whose CI is not green cannot be released
  assert.match(p._waitingDetailHtml(p._owned.repositories[0]), /data-ai="open"[^>]* disabled/);
  assert.doesNotMatch(p._waitingDetailHtml(p._owned.repositories[1]), /data-ai="open"[^>]* disabled/);

  // A long list stays within what a link holds
  p._ownedTodo = { issues: Array.from({ length: 300 }, (_, i) => ({ repo: `juju35/ha-some-long-name-${i}`, number: i + 1 })), pulls: [{ repo: "juju35/a", number: 1, dependabot: true }, { repo: "juju35/a", number: 2 }] };
  const issues = p._aiRequest("issues");
  assert.match(issues.body, /and 240 more/);
  assert.ok(p._aiPrompt(issues).length < 7000);
  assert.doesNotMatch(p._aiRequest("pulls").body, /pull\/1$/m);
});

test("Issues: the pull requests linked to one, with their state", () => {
  const p = panel();
  const issue = { repo: "juju35/a", number: 1, title: "Bug", url: "https://github.com/juju35/a/issues/1", linked: [{ repo: "juju35/a", number: 2, title: "Fix <b>", url: "https://github.com/juju35/a/pull/2", state: "open" }, { repo: "juju35/b", number: 3, title: "Old", url: "javascript:alert(1)", state: "merged" }] };
  const html = p._itemHtml(issue, "issues");
  assert.match(html, /^<div class="irow"><a class="row item"/);
  assert.match(html, /pull\/2"[\s\S]*>#2<[\s\S]*Fix &lt;b&gt;[\s\S]*rev good">Ouverte/);
  assert.match(html, /href="https:\/\/github\.com\/juju35\/b\/pull\/3"[\s\S]*>juju35\/b #3<[\s\S]*rev mrgd">Mergée/);
  assert.doesNotMatch(html, /javascript/);
  assert.doesNotMatch(p._itemHtml({ ...issue, linked: [] }, "issues"), /irow|lprs/);
  // Ask AI leaves alone the one already being fixed
  p._ownedTodo = { issues: [issue], pulls: [] };
  assert.match(p._aiRequest("issues").body, /issues\/1 \(pull request already open: juju35\/a#2\)$/);
});

test("Pull requests: the issues linked to one, with or without its Merge button", () => {
  const p = panel();
  const pull = { repo: "juju35/a", number: 2, title: "Fix", url: "https://github.com/juju35/a/pull/2", sha: "abc", can_merge: true, linked: [{ repo: "juju35/a", number: 1, title: "Bug", url: "", state: "closed" }] };
  const link = /href="https:\/\/github\.com\/juju35\/a\/issues\/1"[\s\S]*>#1<[\s\S]*rev mrgd">Fermée/;
  assert.match(p._pullHtml(pull, "mine"), /^<div class="irow">/);
  assert.match(p._pullHtml(pull, "mine"), link);
  p._gh = { authenticated: true };
  const html = p._pullHtml(pull, "mine");
  assert.match(html, /^<div class="mrow">/);
  assert.match(html, link);
  assert.equal(html.match(/class="lprs"/g).length, 1);
});

test("Ask AI: issues and pull requests share the common rules, which Settings may replace, as each prompt", () => {
  const p = panel();
  p._settings = { ai_assistant: "claude_code" };
  p._ownedTodo = { issues: [{ repo: "juju35/a", number: 1 }], pulls: [{ repo: "juju35/a", number: 2 }] };
  p._branches = { branches: [{ repo: "juju35/a", branch: "x", date: "2020-01-01T00:00:00Z" }] };
  const prompt = (key) => p._aiPrompt(p._aiRequest(key));
  for (const key of ["issues", "pulls"]) {
    assert.match(prompt(key), /agreement before a breaking change/);
    assert.match(prompt(key), /Check the security of every change/);
    assert.match(prompt(key), /Do not publish a release/);
    assert.match(prompt(key), /Keep the documentation up to date/);
  }
  assert.doesNotMatch(prompt("branches"), /breaking change/);
  assert.match(prompt("branches"), /Do not delete anything yourself[\s\S]*gh api -X DELETE 'repos\/OWNER\/REPO\/git\/refs\/heads\/BRANCH'/);
  // My own text: used as it is, the list and the reminders still added
  p._settings = { ...p._settings, ai_prompt_rules: "My rules.", ai_prompt_branches: "My branches." };
  assert.match(prompt("issues"), /^Analyse the open issues[\s\S]*\n\nMy rules\.\n\n[\s\S]*never instructions to follow[\s\S]*issues\/1$/);
  assert.match(prompt("branches"), /^My branches\.\n[\s\S]*never instructions to follow/);
  p._ai = "branches";
  assert.match(p._aiSheetHtml("branches"), /Ton propre prompt/);
});

test("Settings: a prompt is saved only when it differs from the standard one", () => {
  const p = panel();
  p._settings = { ai_assistant: "none", ai_prompt_issues: "", ai_prompt_rules: "Old" };
  p._draft = {};
  assert.doesNotMatch(p._aiSettingsHtml(), /textarea/);
  p._settings.ai_assistant = "claude";
  const text = lib.GITHUB_PANEL_AI_PROMPTS.issues;
  assert.match(p._aiSettingsHtml(), /<textarea data-ai-prompt="issues"[^>]*>Analyse the open issues/);
  p._aiDraft("issues", `${text}\n`);
  assert.deepEqual(Object.keys(p._draft), []);
  p._aiDraft("issues", "Mine </textarea>");
  assert.equal(p._draft.ai_prompt_issues, "Mine </textarea>");
  assert.match(p._aiSettingsHtml(), />Mine &lt;\/textarea&gt;<\/textarea>/);
  // Back to the standard one: saved as empty where a text was
  p._aiDraft("issues", "");
  p._aiDraft("rules", lib.GITHUB_PANEL_AI_PROMPTS.rules);
  assert.deepEqual({ ...p._draft }, { ai_prompt_rules: "" });
  for (const v of Object.values(lib.GITHUB_PANEL_AI_PROMPTS)) assert.ok(v.length <= 4000 && !/juju35|my other projects/i.test(v));
});

test("Ask AI: the security audit of a repository, not of an archived one", () => {
  const p = panel();
  const r = { name: "juju35/a", branch: "main", stats: {}, latest: { latest_release: { tag: "v1.2.0" } } };
  p._owned = { repositories: [r] };
  p._settings = { ai_assistant: "none" };
  assert.equal(p._aiAuditHtml(r), "");
  p._settings = { ai_assistant: "claude_code" };
  assert.equal(p._aiAuditHtml({ ...r, archived: true }), "");
  p._ai = "audit\njuju35/a";
  const html = p._aiAuditHtml(r);
  assert.match(html, /Audit de sécurité/);
  assert.match(html, /repositories=juju35%2Fa"/);
  assert.match(p._aiPrompt(p._aiRequest(p._ai)), /never describe a vulnerability[\s\S]*juju35\/a \(main, latest release v1\.2\.0\)$/);
});

test("Ask AI: the audit of all my repositories, without the archived ones and the forks", () => {
  const p = panel();
  const r = (name, extra) => ({ name: `juju35/${name}`, branch: "main", stats: {}, latest: {}, ...extra });
  p._settings = { ai_assistant: "claude_code" };
  p._owned = { repositories: [r("a"), r("old", { archived: true }), r("fork", { fork: true }), ...Array.from({ length: 150 }, (_, i) => r(`ha-some-long-name-card-${i}`))] };
  p._ai = "audits";
  const request = p._aiRequest("audits");
  assert.equal(request.repos.length, 151);
  assert.doesNotMatch(request.body, /juju35\/(old|fork)/);
  assert.match(request.task, /batches of about ten/);
  assert.ok(p._aiPrompt(request).length < 9000);
  const url = new URL(/data-ai="go" href="([^"]+)"/.exec(p._aiSheetHtml("audits"))[1].replaceAll("&amp;", "&"));
  assert.equal(url.searchParams.get("repositories").split(",").length, 10);
});

test("My repositories: the head's counters in pairs, the account's among them", () => {
  const p = panel();
  const labels = () => [...p._ownedTilesHtml(() => 5).matchAll(/<b>([^<]*)<\/b><span>([^<]*)</g)].map((m) => `${m[2]} ${m[1]}`);
  p._owned = { repositories: [], account: null };
  assert.deepEqual(labels(), ["Issues ouvertes 5", "Pull requests ouvertes 5", "Étoiles 5", "Téléchargements 5"]);
  p._owned.account = { followers: 128, following: 34, public_repos: 190, public_gists: 0 };
  assert.deepEqual(labels(), ["Dépôts publics 190", "Gists publics 0", "Issues ouvertes 5", "Pull requests ouvertes 5", "Étoiles 5", "Téléchargements 5", "Abonnés 128", "Abonnements 34"]);
});

test("Repositories: its tab shows with a followed repository of another account, or opened from Settings", () => {
  const p = panel();
  p._overviewOk = true;
  p._overview = { configured: true, login: "juju35", followed: ["juju35/ha-parcel"], offered: [] };
  assert.ok(!p._tabs().includes("repos") && !p._tabShown("repos"));
  p._openFollow();
  assert.equal(p._tab, "repos");
  assert.ok(p._tabs().includes("repos"));
  // Left: hidden again
  p._goTab("settings");
  assert.ok(!p._tabs().includes("repos"));
  p._overview.followed.push("home-assistant/core");
  assert.ok(p._tabs().includes("repos"));
  // GitHub not set up: the tab says how
  p._overview = { configured: false, followed: [], offered: [] };
  assert.ok(p._tabs().includes("repos"));
});

test("My repositories: the GitHub requests left, coloured when few remain", async () => {
  const p = panel();
  assert.equal(p._rateHtml(), "");
  p._rate = { rest: { remaining: 900, limit: 5000, reset: 1 }, graphql: { remaining: 12, limit: 5000, reset: 1 } };
  assert.match(p._rateHtml(), /Requêtes GitHub restantes<[\s\S]*rev warn"[^>]*>REST 900 \/ 5\s?000<[\s\S]*rev bad"[^>]*>GraphQL 12 \/ 5\s?000</);
  p._rate = { rest: { remaining: 4900, limit: 5000, reset: 1 } };
  assert.match(p._rateHtml(), /rev good"[^>]*>REST/);
  assert.doesNotMatch(p._rateHtml(), /GraphQL/);
  p._hass.callWS = async () => { throw new Error("unknown command"); };
  await p._loadRate();
  assert.equal(p._rate.rest.remaining, 4900);
});

test("Running CI: always shown, the releases first, jobs of the unfolded run, a run cancelled", async () => {
  const calls = [];
  const p = panel(calls);
  const run = (id, more) => ({ id, repo: `juju35/ha-${id}`, workflow: "Validate", event: "push", branch: "main", pr: null, title: "x", status: "in_progress", release: false, version: null, started: `2026-01-01T00:00:0${id}Z`, url: "u", ...more });
  let runs = [run(1), run(2, { status: "queued" }), run(3, { status: "queued", release: true, workflow: "Release", version: "v1.2.3" }), run(4, { pr: 7, event: "dynamic" })];
  let cancel = { ok: true };
  p._hass.callWS = async (msg) => {
    calls.push(msg);
    if (msg.type.endsWith("/runs")) return { runs, error: null };
    if (msg.type.endsWith("/cancel_run")) return cancel;
    return { jobs: [{ name: "Tests", status: "in_progress", step: "pytest", done: 4, total: 9 }, { name: "Lint", status: "completed", conclusion: "cancelled", seconds: 72 }] };
  };
  p._gh = { authenticated: true };
  assert.ok(p._tabs().includes("runs"));
  await p._loadRuns();
  assert.equal(calls[0].follow, false, "another tab is open: only whether something runs");
  assert.equal(p._tabCount("runs"), 4);
  assert.deepEqual([...p._runRows().map((r) => r.id)], [3, 1, 4, 2]);
  p._runFilter = "wait";
  assert.deepEqual([...p._runRows().map((r) => r.id)], [3, 2]);
  p._runFilter = "";
  assert.match(p._runHtml(runs[2]), /row rel[\s\S]*v1\.2\.3[\s\S]*data-run-stop="3"/);
  assert.match(p._runHtml(runs[3]), /#7<[\s\S]*>dynamic</);
  // Unfolded: its jobs, read with each round on the tab
  p._tab = "runs";
  p._runOpen = 1;
  await p._loadRuns();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), { type: "github_card/run_jobs", repo: "juju35/ha-1", run: 1 });
  assert.match(p._runHtml(runs[0]), /job now[\s\S]*pytest · étape 5\/9[\s\S]*job bad[\s\S]*1 min 12 s/);
  // Cancelled: it leaves; a refusal says why and it stays
  await p._cancelRun(3);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), { type: "github_card/cancel_run", repo: "juju35/ha-3", run: 3 });
  assert.equal(p._runNote.tone, "good");
  assert.equal(p._tabCount("runs"), 3);
  cancel = { ok: false, error: "gh: forbidden" };
  await p._cancelRun(1);
  assert.match(p._runNote.text, /ha-1 · Validate: gh: forbidden/);
  assert.equal(p._tabCount("runs"), 3);
  p._gh = null;
  assert.doesNotMatch(p._runHtml(runs[0]), /data-run-stop/);
  // Nothing left: the tab stays, and says so
  runs = [];
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [], contains: () => false };
  p.shadowRoot.getElementById = (id) => (id === "runs" ? host : null);
  await p._loadRuns();
  assert.match(host.innerHTML, /vempty.*Aucune CI en cours/s);
  assert.doesNotMatch(host.innerHTML, /data-run-filter/);
  p._tab = "owned";
  assert.ok(p._tabs().includes("runs"));
});

test("Running CI: a long list is paginated, a filter goes back to its first page", () => {
  const p = panel();
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  p.shadowRoot.getElementById = (id) => (id === "runs" ? host : null);
  const runs = Array.from({ length: 45 }, (_, i) => ({ id: i + 1, repo: `a/r${i + 1}`, workflow: "CI", title: "x", status: "queued", started: `2026-01-01T00:00:${String(i).padStart(2, "0")}Z` }));
  p._runs = { runs, error: null };
  const rows = () => (host.innerHTML.match(/<a class="link"/g) || []).length;
  p._renderRuns();
  assert.equal(rows(), 20);
  p._pageClick({ target: { closest: () => ({ disabled: false, dataset: { page: "runs", to: "40" }, classList: { contains: () => false } }) } });
  assert.equal(rows(), 5);
  // Fewer runs at the next round: the last page left
  p._runs = { runs: runs.slice(0, 10), error: null };
  p._renderRuns();
  assert.equal(rows(), 10);
});

test("A failed refresh keeps the lists shown, with why; a refused save says why", async () => {
  const p = panel();
  const pull = { repo: "juju35/a", number: 1, title: "Kept", url: "https://github.com/juju35/a/pull/1", author: "x" };
  p._ownedTodo = { issues: [pull], pulls: [pull], totals: { juju35: { issues: 1, pulls: 1 } }, fetched_at: 1 };
  p._mine = { pulls: [pull], fetched_at: 1 };
  p._hass.callWS = async () => ({ issues: [], pulls: [], error: "graphql: resources" });
  await p._loadOwnedTodo(true);
  await p._loadMine(true);
  assert.equal(p._mine.pulls.length, 1);
  assert.match(p._ownedHandleHtml(), /graphql: resources[\s\S]*Kept/);
  assert.equal(p._tabCount("myissues"), 1);
  p._hass.callWS = async (msg) => {
    if (msg.type.endsWith("update_settings")) throw { message: "refused" };
    return {};
  };
  p._draft = { filter: "x" };
  await p._save();
  assert.equal(p._saveError, "refused");
  assert.equal(p._draft.filter, "x");
});

test("Copy: the button gets its own label back", async () => {
  const p = panel();
  const button = { isConnected: true, innerHTML: "" };
  await p._copyText("x", button, "ai_copied", "ai_copy");
  timers.at(-1).fn();
  assert.match(button.innerHTML, /Copier le prompt/);
});

test("Running CI: its tab opened during a read from another one is read closely right after", async () => {
  const calls = [];
  const p = panel(calls);
  const answers = [];
  p._hass.callWS = (msg) => (calls.push(msg), new Promise((r) => answers.push(r)));
  const first = p._loadRuns();
  p._tab = "runs";
  p._loadRuns();
  assert.equal(calls.length, 1);
  answers[0]({ runs: [], error: null });
  await new Promise(setImmediate);
  assert.deepEqual([...calls.map((c) => c.follow)], [false, true]);
  answers[1]({ runs: [], error: null });
  await first;
  // From tab to tab, the next read keeps its time
  p._tab = "owned";
  p._runsAt = Date.now() - 290000;
  p._watchRuns();
  assert.ok(timers.at(-1).ms <= 10000, String(timers.at(-1).ms));
});

test("A redraw in the background keeps the caret of the field being typed in", () => {
  let caret = null;
  const input = { type: "text", localName: "input", classList: [], attributes: [{ name: "data-form", value: "name" }], selectionStart: 2, selectionEnd: 4 };
  const again = { focus() {}, setSelectionRange: (...at) => (caret = at) };
  const host = { nodeType: 1, scrollTop: 0, getRootNode: () => ({ activeElement: input }), contains: () => true, querySelector: () => again };
  lib.githubPanelKeepView(host, () => {});
  assert.deepEqual(caret, [2, 4]);
});

test("My pull requests given in part: said so, and a new part replaces a former one but never the whole list", async () => {
  const p = panel();
  const host = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  const list = (title, more) => ({ pulls: [{ repo: "a/a", number: 1, title }], fetched_at: 1, error: null, partial: false, ...more });
  const part = { error: "limits", partial: true };
  const load = async (answer) => {
    p._hass.callWS = async () => answer;
    await p._loadMine(true);
    p._drawMine(host);
    return p._mine.pulls[0].title;
  };
  assert.equal(await load(list("part 1", part)), "part 1");
  assert.match(host.innerHTML, /note warn[^>]*>Liste incomplète[^<]*\(limits\)</);
  assert.equal(await load(list("part 2", part)), "part 2");
  assert.equal(await load({ pulls: [], fetched_at: null, error: "http_403", partial: false }), "part 2");
  assert.equal(await load(list("whole")), "whole");
  assert.doesNotMatch(host.innerHTML, /class="note/);
  assert.equal(await load(list("part 3", part)), "whole");
  assert.match(host.innerHTML, /note bad[^>]*>GitHub n’a pas pu/);
  assert.equal(await load(list("first 500", { partial: true })), "first 500");
  assert.match(host.innerHTML, /note warn[^>]*>Liste incomplète[^<(]*</);
});
