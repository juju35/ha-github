import { GITHUB_PANEL_SORTS } from "./core.js";
import { GITHUB_PANEL_LATEST, GITHUB_PANEL_REPO_STATS, GITHUB_PANEL_USER_STATS, githubPanelEsc, githubPanelIcon, githubPanelKeepView, githubPanelSetHtml } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// Repositories tab: the followed repositories of other accounts, the suggestions, Add a repository, their
// counters and details (also drawn by My repositories), To handle and the account.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelRepos {
  // ── Repositories tab ──

  /** Rows to show: followed and offered repositories matching the search, followed first, then by name. */
  /**
   * Rows to show: followed and offered repositories matching the search, in the chosen order. `followed` (the
   * default): followed first, then by name; `name`: all by name; `stars`, `issues`, `pulls`: the followed ones by
   * that live counter (highest first), then the others by name, which have no counter.
   */
  _rows() {
    const o = this._overview;
    const q = this._query.trim().toLowerCase();
    const rows = [...this._followedOthers().map((name) => ({ name, followed: true })), ...o.offered.map((name) => ({ name, followed: false }))]
      .filter((r) => !q || r.name.toLowerCase().includes(q));
    const byName = (a, b) => a.name.localeCompare(b.name);
    const key = { stars: "stargazers_count", issues: "issues_count", pulls: "pulls_count" }[this._sort];
    if (this._sort === "name") return rows.sort(byName);
    if (key) {
      const n = (r) => (r.followed ? this._number(r.name, key) : null) ?? -1;
      return rows.sort((a, b) => n(b) - n(a) || Number(b.followed) - Number(a.followed) || byName(a, b));
    }
    return rows.sort((a, b) => Number(b.followed) - Number(a.followed) || byName(a, b));
  }

  /** Whether `name` is a repository of the GitHub integration's account (followed from My repositories). */
  _isMine(name) {
    const login = this._overview?.login || this._owned?.login;
    return Boolean(login) && String(name).split("/")[0].toLowerCase() === login.toLowerCase();
  }

  /** The followed repositories of other accounts: the ones the Repositories tab lists (yours are in My repositories). */
  _followedOthers() {
    return (this._overview?.followed || []).filter((name) => !this._isMine(name));
  }

  /** The GitHub sensors the panel shows (followed repositories' rows and details, the account), kept per overview. */
  _watchedIds() {
    const o = this._overview;
    if (this._watched?.overview !== o) {
      const ids = [...Object.values(o?.sensors || {}).flatMap((m) => Object.values(m)), ...Object.values(o?.account || {})];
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
    return this._watchedIds().some((id) => before[id] !== after[id]);
  }

  /** A live counter of a followed repository (its GitHub sensor), or null. */
  _number(repo, key) {
    const s = this._hass?.states?.[this._overview?.sensors?.[repo]?.[key]];
    const v = Number(s?.state);
    return s && s.state !== "" && Number.isFinite(v) ? v : null;
  }


  /** A tab's header in its first card: its icon, title, status pill and a line under them (the illustration is the
   * panel's top bar). */
  _banner(icon, title, pill, sub, tone) {
    const esc = githubPanelEsc;
    const pillHtml = pill ? `<span class="stpill ${pill.tone || ""}" role="status">${esc(pill.text)}</span>` : "";
    return `<div class="thead"><span class="badge-ic"${tone ? ` style="--tone:${tone}"` : ""}>${githubPanelIcon(icon)}</span>
        <div class="btitles"><div class="brow"><span class="bname">${esc(title)}</span>${pillHtml}</div>${sub ? `<div class="bsub">${esc(sub)}</div>` : ""}</div></div>`;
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
    root.querySelector(".topbar .banner")?.classList.toggle("night", Boolean(this._hass?.themes?.darkMode));
    const pill = o?.configured ? `<span class="stpill" role="status">${esc(this._t("summary", { followed: o.followed.length, offered: o.offered.length }))}</span>` : "";
    const sub = [o?.login ? `github.com/${o.login}` : "", this._fetchedLine(this._items)].filter(Boolean).join(" · ");
    githubPanelSetHtml(info, `<span class="badge-ic">${githubPanelIcon("code")}</span>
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
  }

  /** "1.8K" in the panel's language. */
  _compact(n) {
    try {
      return this._nf(true).format(n);
    } catch (_err) {
      return String(n);
    }
  }

  /** The sum of a live counter over the followed repositories, or null when none is known. */
  _sum(key) {
    const values = this._followedOthers().map((r) => this._number(r, key)).filter((v) => v !== null);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  }

  /** The Repositories header's tiles: stars, open issues, open pull requests and downloads of the followed repositories. */
  _kpisHtml() {
    return this._kpiTilesHtml((key) => this._sum(key));
  }

  /** The header tiles of a list of repositories: `sum(key)` totals a counter over them (null when none is known). */
  _kpiTilesHtml(sum) {
    const esc = githubPanelEsc;
    const tile = (key, icon, tone, label) => {
      const v = sum(key);
      return `<div class="tile"><span class="ic ${tone}">${githubPanelIcon(icon)}</span><div class="kv"><b>${esc(v === null ? "—" : this._compact(v))}</b><span>${esc(this._t(label))}</span></div></div>`;
    };
    return [
      tile("stargazers_count", "star", "gold", "stars"),
      tile("issues_count", "issue", "good", "sort_issues"),
      tile("pulls_count", "pr", "acc", "sort_pulls"),
      tile("latest_release_downloads", "download", "blue", "downloads"),
    ].join("");
  }

  /** owner/name as two lines: the name, then the owner. */
  _repoWho(name) {
    const esc = githubPanelEsc;
    const [owner, repo] = String(name).split("/");
    return `<span class="n" title="${esc(name)}">${esc(repo || name)}</span><span class="s">${esc(owner)}</span>`;
  }

  _renderRepos() {
    const host = this.shadowRoot.getElementById?.("repos");
    if (!host) return;
    githubPanelKeepView(host, () => this._drawRepos(host));
  }

  _drawRepos(host) {
    const esc = githubPanelEsc;
    const o = this._overview;
    const top = (pill, sub, body) =>
      `<div class="card top">${this._banner("code", this._t("repos"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!o) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    if (!o.configured) {
      host.innerHTML = top({ tone: "warn", text: this._t("add_github") }, "", `<div class="note">${esc(this._t("no_github"))}</div>
        <div class="bar"><button class="act" data-action="add-github">${githubPanelIcon("plus")}${esc(this._t("add_github"))}</button></div>`);
      this._bindRepos(host);
      return;
    }
    const rows = this._rows();
    const toFollow = rows.filter((r) => !r.followed).map((r) => r.name);
    // The selection keeps only repositories still offered (a follow, other settings, another panel)
    for (const name of this._selected) if (!o.offered.includes(name)) this._selected.delete(name);
    const selected = [...this._selected];
    const notes = [];
    if (o.state && o.state !== "loaded") notes.push(`<div class="note warn">${esc(this._t("not_loaded", { state: o.state }))}</div>`);
    if (o.offered_error && o.state === "loaded") notes.push(`<div class="note warn">${esc(this._t("offered_error"))}</div>`);
    if (this._busy) notes.push(`<div class="note" role="status">${esc(this._t("working"))}</div>`);
    else if (this._message) {
      // A failed load: tried again on its own, or at once with Retry.
      const retry = this._message === this._loadError ? ` <button class="act quiet" data-action="retry">${esc(this._t("retry"))}</button>` : "";
      notes.push(`<div class="note ${this._message.tone}" role="status">${esc(this._message.text)}${retry}</div>`);
    }
    const disabled = this._busy ? " disabled" : "";
    const rowHtml = (r) => {
      const link = `<a class="link" href="https://github.com/${esc(r.name)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a>`;
      if (this._confirm === r.name)
        return `<div class="row confirm"><div class="note">${esc(this._t("confirm_unfollow", { repo: r.name }))}</div>
          <div class="b"><button class="act quiet" data-action="cancel">${esc(this._t("cancel"))}</button>
          <button class="act bad" data-action="unfollow-confirmed" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button></div></div>`;
      if (!r.followed) {
        const label = esc(this._t("select_repo", { repo: r.name }));
        const on = this._selected.has(r.name);
        const box = `<input type="checkbox" class="pick-repo" data-repo="${esc(r.name)}" aria-label="${label}" title="${label}"${on ? " checked" : ""}${disabled}>`;
        return `<div class="row${on ? " sel" : ""}">${box}<span class="ic">${githubPanelIcon("code")}</span><div class="who">${this._repoWho(r.name)}</div>${link}
          <button class="act" data-action="follow" data-repo="${esc(r.name)}"${disabled}>${githubPanelIcon("plus")}${esc(this._t("follow"))}</button></div>`;
      }
      // A followed repository: the chevron or its name unfolds the GitHub Card's counters and latest activity under the row
      const open = this._expanded === r.name;
      return `<div class="row${open ? " open" : ""}">
          <button class="chev" data-action="expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${esc(this._t("details"))}" aria-label="${esc(this._t("details"))}">${githubPanelIcon("chevron")}</button>
          <span class="ic acc">${githubPanelIcon("code")}</span>
          <button class="who fold" data-action="expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${esc(this._t("details"))}">${this._repoWho(r.name)}</button>
          <span class="info" data-repo="${esc(r.name)}">${this._infoHtml(r.name)}</span>${link}
          <button class="act quiet" data-action="unfollow" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button></div>
        ${open ? `<div class="detail" data-repo="${esc(r.name)}">${this._detailHtml(r.name)}</div>` : ""}`;
    };
    const followedRows = rows.filter((r) => r.followed);
    const offeredRows = rows.filter((r) => !r.followed);
    const loadFailed = this._message && this._message === this._loadError;
    const account = this._accountHtml();
    const sorts = GITHUB_PANEL_SORTS.map(
      (v) => `<button data-sort="${v}" aria-pressed="${v === this._sort}">${esc(this._t(`sort_${v}`))}</button>`,
    ).join("");
    host.innerHTML = `
      ${top(null, "", `<div class="kpis">${this._kpisHtml()}</div>${notes.join("")}`)}
      <div id="handle">${this._handleHtml()}</div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("followed_head"))} · ${this._followedOthers().length}</h2>
          <div class="seg" role="group" aria-label="${esc(this._t("sort_label"))}">${sorts}</div></div>
        <div class="rows">${followedRows.length ? followedRows.map(rowHtml).join("") : loadFailed ? "" : `<div class="note">${esc(this._t(this._followedOthers().length ? "empty" : "no_followed"))}</div>`}</div>
      </div>
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("to_follow"))} · ${o.offered.length}</h2>
          <label class="search">${githubPanelIcon("search")}<input type="search" placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}" value="${esc(this._query)}"></label>
          <span class="pick-acts">${this._pickActsHtml(selected.length, toFollow.length)}</span>
        </div>
        ${this._addRepoHtml()}
        <div class="rows">${offeredRows.length ? offeredRows.map(rowHtml).join("") : `<div class="note">${esc(this._t("empty"))}</div>`}</div>
      </div>
      <div class="card list account-card"${account ? "" : " hidden"}><div class="account-slot">${account}</div></div>`;
    this._bindRepos(host);
    this._renderHead();
  }

  /** Add a repository of another account by its name or address (checked on GitHub, then followed). */
  _addRepoHtml() {
    const esc = githubPanelEsc;
    const r = this._addResult;
    const note = r
      ? `<div class="note ${r.ok ? "good" : r.error === "already" ? "warn" : "bad"}" role="status">${esc(
          r.ok
            ? this._t("add_done", { repo: r.repo })
            : ["invalid", "not_found", "already"].includes(r.error)
              ? this._t(`add_err_${r.error}`, { repo: r.repo || "" })
              : this._t("error", { error: r.error }),
        )}</div>`
      : "";
    const busy = this._busy || this._adding ? " disabled" : "";
    return `<form class="addrepo" data-action="add-repo"><span class="ctl-l">${esc(this._t("add_repo"))}</span>
        <label class="field">${githubPanelIcon("plus")}<input type="text" data-add-repo placeholder="${esc(this._t("add_repo_hint"))}" aria-label="${esc(this._t("add_repo"))}" value="${esc(this._addText || "")}" spellcheck="false" autocomplete="off" autocapitalize="off"></label>
        <button class="act" type="submit"${busy}>${esc(this._t("follow"))}</button>${note}</form>`;
  }

  /** Follows the repository typed in the Add field, then lists again (it moves to Followed). */
  async _addRepo() {
    const text = (this._addText || "").trim();
    if (!text || this._adding || this._busy) return;
    this._adding = true;
    this._addResult = null;
    this._renderRepos();
    try {
      this._addResult = await this._hass.callWS({ type: "github_card/add_repository", repo: text });
    } catch (err) {
      this._addResult = { ok: false, error: err?.message || String(err) };
    }
    this._adding = false;
    if (this._addResult.ok) this._addText = "";
    await this._load();
  }

  /** Follow the selection / Follow all, redrawn alone when a box is ticked. */
  _pickActsHtml(selected, toFollow) {
    const esc = githubPanelEsc;
    const disabled = this._busy ? " disabled" : "";
    return `${selected ? `<button class="act" data-action="follow-selected"${disabled}>${githubPanelIcon("plus")}${esc(this._t("follow_selected", { n: selected }))}</button>` : ""}${
      toFollow > 1 ? `<button class="act quiet" data-action="follow-all"${disabled}>${esc(this._t("follow_all", { n: toFollow }))}</button>` : ""
    }`;
  }

  /** To handle: the latest open pull requests and issues of the followed repositories (the Issues and Pull
   * requests tabs hold the full lists); nothing before the items load or without followed repositories. */
  _handleHtml() {
    const items = this._items;
    if (!items || items.pending || items.error || !this._overview?.followed?.length) return "";
    return this._handleCardHtml(items, 6, "copy-handle", "nothing_to_handle");
  }

  /** The latest open pull requests and issues of `items` (at most `limit`), newest first, with the button that copies
   * their links (`action`). */
  _handleCardHtml(items, limit, action, none) {
    const esc = githubPanelEsc;
    const pending = this._handleItems(items, limit);
    const copy = pending.length
      ? `<button class="act quiet" data-action="${action}">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>`
      : "";
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("to_handle"))}${pending.length ? ` · ${pending.length}` : ""}</h2><span class="grow"></span>${copy}</div>
        <div class="rows">${pending.length ? pending.map(([i, kind]) => this._itemHtml(i, kind)).join("") : `<div class="note">${esc(this._t(none))}</div>`}</div>
      </div>`;
  }

  /** `[item, kind]` of the open pull requests and issues of `items`, most recently updated first, at most `limit`. */
  _handleItems(items, limit) {
    return [...(items?.pulls || []).map((i) => [i, "pulls"]), ...(items?.issues || []).map((i) => [i, "issues"])]
      .sort((a, b) => String(b[0].updated || "").localeCompare(String(a[0].updated || "")))
      .slice(0, limit);
  }

  /** Redraw only the To handle card (the items changed): the Repositories tab's search keeps its focus. */
  _renderHandle() {
    const slot = this.shadowRoot?.getElementById?.("handle");
    if (!githubPanelSetHtml(slot, this._handleHtml())) return;
    slot.querySelector("[data-action=copy-handle]")?.addEventListener("click", (ev) =>
      this._copyLinks(this._handleItems(this._items, 6).map(([i]) => i), ev.currentTarget),
    );
  }

  /** Live counters of a followed repository, from its GitHub sensors: stars, open issues, open pull requests, release. */
  _infoHtml(repo) {
    const ids = this._overview?.sensors?.[repo] || {};
    return this._countsHtml((key) => {
      const s = this._hass?.states?.[ids[key]];
      return s && s.state !== "unavailable" && s.state !== "unknown" ? s.state : null;
    });
  }

  /** A row's counters from `value(key)` (a string or a number, null when unknown): stars, open issues, open pull
   * requests, release, downloads. */
  _countsHtml(value) {
    const count = (key, icon, label, cls) => {
      const raw = value(key);
      if (raw === null || raw === undefined || raw === "") return "";
      const v = String(raw);
      const n = Number(v);
      let text = v;
      try {
        text = Number.isFinite(n) ? this._nf(true).format(n) : v;
      } catch (_err) {
        // unknown locale: the raw value
      }
      return `<span class="${cls}" title="${githubPanelEsc(`${this._t(label)}: ${v}`)}">${githubPanelIcon(icon)}${githubPanelEsc(text)}</span>`;
    };
    return [
      count("stargazers_count", "star", "stars", "star"),
      count("issues_count", "issue", "issues", "ok"),
      count("pulls_count", "pr", "pulls", "pr"),
      count("latest_release", "tag", "release", "tag"),
      count("latest_release_downloads", "download", "downloads", "dl"),
    ].join("");
  }

  /** A GitHub sensor's live state object, or undefined. */
  _state(id) {
    return id ? this._hass?.states?.[id] : undefined;
  }

  /** Counter tiles of the sensors given (a tile opens its sensor's more-info dialog). */
  _tilesHtml(ids, stats) {
    return this._statTilesHtml(
      stats.filter(([key]) => ids[key]),
      (key) => {
        const s = this._state(ids[key]);
        return { v: s && s.state !== "" && Number.isFinite(Number(s.state)) ? Number(s.state) : null, entity: ids[key] };
      },
    );
  }

  /** Counter tiles (icon in its colour, label, compact value, exact value in the tooltip): `get(key)` gives the
   * value (null: unknown) and, for a sensor, its entity. */
  _statTilesHtml(stats, get) {
    const esc = githubPanelEsc;
    const tiles = stats.map(([key, label, icon, cls]) => {
      const { v, entity } = get(key);
      let full = v === null ? "—" : String(v);
      try {
        if (v !== null) full = this._nf(false).format(v);
      } catch (_err) {
        // unknown locale: the plain number
      }
      const title = esc(`${this._t(label)}: ${full}`);
      const attrs = entity ? ` data-entity="${esc(entity)}" role="button" tabindex="0"` : "";
      return `<div class="dt-tile c-${cls}"${attrs} title="${title}" aria-label="${title}">${githubPanelIcon(icon)}<div>
          <div class="k">${esc(this._t(label))}</div><div class="v">${v === null ? "—" : esc(this._compact(v))}</div></div></div>`;
    });
    return tiles.length ? `<div class="dt-tiles">${tiles.join("")}</div>` : "";
  }

  /** A link to a GitHub page (web links only: a state attribute never becomes a javascript: URL). */
  _ghLink(url) {
    const u = /^https?:\/\//i.test(String(url || "")) ? String(url) : "";
    const title = githubPanelEsc(this._t("open_github"));
    return u ? `<a class="dt-link" href="${githubPanelEsc(u)}" target="_blank" rel="noopener noreferrer" title="${title}" aria-label="${title}">${githubPanelIcon("open")}</a>` : "";
  }

  /** The unfolded repository: its counters, then its latest release, tag, commit, pull request, issue and discussion. */
  _detailHtml(repo) {
    const ids = this._overview?.sensors?.[repo] || {};
    const latest = GITHUB_PANEL_LATEST.filter(([key]) => ids[key]).map(([key, icon]) => {
      const s = this._state(ids[key]);
      const unknown = !s || s.state === "unavailable" || s.state === "unknown";
      return [key, icon, unknown ? null : { state: s.state, ...(s.attributes || {}) }, ids[key]];
    });
    return this._detailBodyHtml(this._tilesHtml(ids, GITHUB_PANEL_REPO_STATS), latest);
  }

  /** The details' body: the tiles, then the latest activity — `[key, icon, { state, sha, number, tag, url } | null
   * (unknown), entity?]` (a row with an entity opens its more-info dialog). */
  _detailBodyHtml(tiles, latest) {
    const esc = githubPanelEsc;
    const rows = latest.map(([key, icon, a, entity]) => {
      let value = a ? esc(String(a.state).split("\n")[0]) : "—";
      if (a && key === "latest_commit" && a.sha) value += `<small>${esc(String(a.sha).slice(0, 7))}</small>`;
      if (a && a.number !== undefined && a.number !== null) value += `<small>#${esc(a.number)}</small>`;
      if (a && key === "latest_release" && a.tag && a.tag !== a.state) value += `<small>${esc(a.tag)}</small>`;
      const label = esc(this._t(`d_${key}`));
      const attrs = entity ? ` data-entity="${esc(entity)}" role="button" tabindex="0"` : "";
      return `<div class="dt-row"${attrs} title="${label}">
          ${githubPanelIcon(icon)}<span class="k">${label}</span><span class="v">${value}</span>${a ? this._ghLink(a.url) : ""}</div>`;
    });
    const body = `${tiles}${rows.length ? `<div class="dt-latest">${rows.join("")}</div>` : ""}`;
    return body ? `<div class="dt">${body}</div>` : "";
  }

  /** The GitHub account (followers, following, public repositories and gists) under the lists: empty without its
   * sensors (disabled by default in the GitHub integration), and its card hidden then. */
  _accountHtml() {
    const ids = this._overview?.account || {};
    if (!Object.values(ids).some((id) => this._state(id))) return "";
    const tiles = this._tilesHtml(ids, GITHUB_PANEL_USER_STATS);
    if (!tiles) return "";
    const login = this._overview?.login || "";
    const label = githubPanelEsc(login ? `${this._t("d_account")} · ${login}` : this._t("d_account"));
    const link = login ? this._ghLink(`https://github.com/${login}`) : "";
    return `<div class="dt"><div><div class="dt-sec">${githubPanelIcon("account")}<span class="label" title="${label}">${label}</span>${link}</div>${tiles}</div></div>`;
  }

  /** Totals of the followed repositories for the head: stars, and open issues and pull requests. */
  _totalsHtml() {
    const sum = (key) => this._sum(key);
    const fmt = (n) => this._compact(n);
    const stars = sum("stargazers_count");
    const issues = sum("issues_count");
    const pulls = sum("pulls_count");
    const parts = [];
    if (stars !== null) parts.push(`<span title="${githubPanelEsc(`${this._t("stars")}: ${stars}`)}">${githubPanelIcon("star")}${fmt(stars)}</span>`);
    if (issues !== null || pulls !== null)
      parts.push(`<span>${githubPanelEsc(this._t("open_n", { n: fmt((issues || 0) + (pulls || 0)) }))}</span>`);
    return parts.join("");
  }

  /** Total downloads of the followed repositories, shown at the foot of the Repositories tab. */
  _downloadsTotalHtml() {
    const values = this._followedOthers()
      .map((r) => this._number(r, "latest_release_downloads"))
      .filter((v) => v !== null);
    if (!values.length) return "";
    const total = values.reduce((a, b) => a + b, 0);
    let n = String(total);
    try {
      n = this._nf(false).format(total);
    } catch (_err) {
      // unknown locale: the plain number
    }
    return `${githubPanelIcon("download")}<span>${githubPanelEsc(this._t("total_downloads", { n }))}</span>`;
  }

  /** Counters of the rows follow the sensors without rebuilding the list (the search field keeps its focus). */
  _updateInfo() {
    // Compared with the markup last set, not innerHTML (never equal once parsed): rewritten only when a counter changed
    githubPanelSetHtml(this.shadowRoot.querySelector?.("#repos .kpis"), this._kpisHtml());
    const slot = this.shadowRoot.querySelector?.("#repos .account-slot");
    if (slot) {
      const html = this._accountHtml();
      githubPanelSetHtml(slot, html);
      slot.closest(".account-card").hidden = !html;
    }
    for (const span of this.shadowRoot.querySelectorAll?.("#repos .info") || []) githubPanelSetHtml(span, this._infoHtml(span.dataset.repo));
    for (const detail of this.shadowRoot.querySelectorAll?.("#repos .detail") || []) githubPanelSetHtml(detail, this._detailHtml(detail.dataset.repo));
  }

  _bindRepos(host) {
    host.querySelector("[data-action=copy-handle]")?.addEventListener("click", (ev) =>
      this._copyLinks(this._handleItems(this._items, 6).map(([i]) => i), ev.currentTarget),
    );
    const add = host.querySelector("form[data-action=add-repo]");
    add?.addEventListener("submit", (ev) => {
      ev.preventDefault();
      this._addRepo();
    });
    add?.querySelector("input[data-add-repo]")?.addEventListener("input", (ev) => {
      this._addText = ev.target.value;
    });
    for (const button of host.querySelectorAll("[data-sort]")) button.addEventListener("click", () => {
      this._sort = GITHUB_PANEL_SORTS.includes(button.dataset.sort) ? button.dataset.sort : "followed";
      // Remembered in this browser only, like the panel's other display choices
      try {
        localStorage.setItem("github_card.repos_sort", this._sort);
      } catch (_err) {
        // no storage (private window, blocked site data): the choice lasts until the page is left
      }
      this._renderRepos();
    });
    const input = host.querySelector("input[type=search]");
    input?.addEventListener("input", () => {
      this._query = input.value;
      const at = input.selectionStart;
      this._renderRepos();
      const again = this.shadowRoot.querySelector("#repos input[type=search]");
      again?.focus({ preventScroll: true });
      again?.setSelectionRange(at, at);
    });
    for (const box of host.querySelectorAll("input.pick-repo"))
      box.addEventListener("change", () => {
        if (box.checked) this._selected.add(box.dataset.repo);
        else this._selected.delete(box.dataset.repo);
        // Updated in place, not redrawn: the list stays where it was scrolled (Safari jumped to the top)
        const slot = host.querySelector(".pick-acts");
        if (!slot) return this._renderRepos();
        box.closest(".row")?.classList.toggle("sel", box.checked);
        slot.innerHTML = this._pickActsHtml(this._selected.size, this._rows().filter((r) => !r.followed).length);
        for (const button of slot.querySelectorAll("[data-action]"))
          button.addEventListener("click", () => this._repoAction(button.dataset.action, button.dataset.repo));
      });
    for (const button of host.querySelectorAll("[data-action]"))
      button.addEventListener("click", () => this._repoAction(button.dataset.action, button.dataset.repo));
  }

  _repoAction(action, repo) {
    if (action === "add-github") return this._navigate("/config/integrations/dashboard/add?domain=github");
    if (action === "retry") return this._reload();
    if (action === "follow") return this._follow([repo], []);
    // The ticked repositories, hidden by the search or not, in one command
    if (action === "follow-selected") return this._follow([...this._selected], []);
    if (action === "follow-all")
      return this._follow(
        this._rows()
          .filter((r) => !r.followed)
          .map((r) => r.name),
        [],
      );
    if (action === "unfollow") this._confirm = repo;
    if (action === "cancel") this._confirm = null;
    // One repository unfolded at a time; its name again folds it
    if (action === "expand") return this._toggleExpand(repo);
    if (action === "unfollow-confirmed") {
      this._confirm = null;
      return this._follow([], [repo]);
    }
    this._renderRepos();
  }

  /** Unfolds `repo` (folding the one open) in place, so the list keeps its scroll; redrawn if a row is missing. */
  _toggleExpand(repo) {
    const before = this._expanded;
    this._expanded = before === repo ? null : repo;
    const host = this.shadowRoot.getElementById?.("repos");
    const rows = [before, this._expanded].filter(Boolean).map((name) => [name, this._repoRow(host, name)]);
    if (!host?.querySelector || rows.some(([, row]) => !row)) return this._renderRepos();
    for (const [name, row] of rows) {
      const open = name === this._expanded;
      row.classList.toggle("open", open);
      for (const b of row.querySelectorAll('[data-action="expand"]')) b.setAttribute("aria-expanded", String(open));
      if (row.nextElementSibling?.classList.contains("detail")) row.nextElementSibling.remove();
      if (open) {
        const detail = document.createElement("div");
        detail.className = "detail";
        detail.dataset.repo = name;
        detail.innerHTML = this._detailHtml(name);
        row.after(detail);
      }
    }
  }

  /** The followed row of `repo` in the Repositories tab, or null. */
  _repoRow(host, repo) {
    for (const b of host?.querySelectorAll?.(".chev[data-repo]") || []) if (b.dataset.repo === repo) return b.closest(".row");
    return null;
  }

  /** Follows and unfollows in one command (one reload of the GitHub integration), then lists again. */
  async _follow(add, remove) {
    if (this._busy || (!add.length && !remove.length)) return;
    this._busy = true;
    this._message = null;
    this._renderRepos();
    this._renderOwned();
    try {
      const res = await this._hass.callWS({ type: "github_card/follow", add, remove });
      if (!res.ok) this._message = { tone: "bad", text: this._t("error", { error: res.error }) };
      else {
        this._selected.clear();
        const text = [this._t("done", { added: res.added.length, removed: res.removed.length })];
        if (res.skipped.length) text.push(this._t("skipped", { names: res.skipped.join(", ") }));
        this._message = { tone: res.skipped.length ? "warn" : "good", text: text.join(" · ") };
      }
    } catch (err) {
      this._message = { tone: "bad", text: this._t("error", { error: err?.message || err }) };
    }
    this._busy = false;
    // The followed repositories changed: show the items as loading until the background poller (triggered by the
    // follow on the server) pushes the new ones.
    this._items = null;
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    this._updateTabBadges();
    await this._load();
  }

  _navigate(path) {
    history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelRepos);
