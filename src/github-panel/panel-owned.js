import { GITHUB_PANEL_OWNED_SORTS } from "./core.js";
import { GITHUB_PANEL_ACCOUNT_STATS, GITHUB_PANEL_LATEST, GITHUB_PANEL_REPO_STATS, githubPanelEsc, githubPanelIcon, githubPanelKeepView, githubPanelSetHtml } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// My repositories tab: every repository you own, followed or not, its counters, details and open items, To
// handle, the search in place, Follow / Stop following.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelOwned {
  // ── My repositories tab ──

  // Every repository I own, followed or not, with the counters and latest activity of the Repositories tab (from the
  // GitHub API, not the GitHub integration's sensors); loaded the first time the tab opens (cached by the integration
  // a few minutes), Refresh asks GitHub again.
  async _loadOwned(refresh = false) {
    if (!this._hass) return;
    if (!refresh && !this._ownedTodo) this._loadOwnedTodo();
    this._ownedBusy = true;
    this._renderOwned();
    try {
      const result = await this._hass.callWS({ type: "github_card/owned", refresh });
      if (result.error) throw result.error;
      this._owned = result;
      this._ownedLost = false;
    } catch (err) {
      this._ownedLost = this._dropped(err);
      if (!this._ownedLost) this._owned = { repositories: this._owned?.repositories ?? [], error: this._errorText(err) };
    }
    this._ownedBusy = false;
    this._renderOwned();
    this._loadRate();
  }

  /** The GitHub requests left this hour, asked again after each load and when the tab opens (GitHub does not count it). */
  async _loadRate() {
    if (!this._hass) return;
    try {
      this._rate = await this._hass.callWS({ type: "github_card/rate" });
    } catch (_err) {
      return; // an older integration: the former ones stay
    }
    const slot = this.shadowRoot?.querySelector?.("#owned .rate");
    if (slot) githubPanelSetHtml(slot, this._rateHtml());
  }

  /** "REST 4,812 / 5,000 · GraphQL …": amber under a fifth, red under a twentieth; when it starts again in the tooltip. */
  _rateHtml() {
    const esc = githubPanelEsc;
    const items = [["rest", "REST"], ["graphql", "GraphQL"]].filter(([key]) => this._rate?.[key]?.limit).map(([key, name]) => {
      const { remaining, limit, reset } = this._rate[key];
      const tone = remaining < limit / 20 ? "bad" : remaining < limit / 5 ? "warn" : "good";
      const time = new Date(reset * 1000).toLocaleTimeString(this._lang(), { hour: "2-digit", minute: "2-digit" });
      const n = (v) => this._nf(false).format(v);
      return `<span class="rev ${tone}" title="${esc(this._t("api_reset", { time }))}">${name} ${esc(n(remaining))} / ${esc(n(limit))}</span>`;
    });
    return items.length ? `<span>${esc(this._t("api_left"))}</span>${items.join("")}` : "";
  }

  /** To handle in My repositories: the latest open pull requests of others on all my repositories (followed or not),
   * from a GitHub search; the issues have their own tab (My issues); nothing before it loads. */
  _ownedHandleHtml() {
    const t = this._ownedTodo;
    if (!t || t.busy) return "";
    const why = this._todoError("pulls");
    const error = why ? `<div class="card list"><div class="note bad" role="status">${githubPanelEsc(why)}</div></div>` : "";
    if (error && this._todoUnread("pulls")) return error;
    return error + this._handleCardHtml(this._ownedPulls(), Infinity, "copy-owned-handle", "nothing_to_handle_owned", "handle");
  }

  /** Why these lists of To handle (issues, pulls, closed) were not read this time; "" when they were. */
  _todoError(...kinds) {
    const t = this._ownedTodo;
    const error = t?.error || kinds.map((kind) => t?.failed?.[kind]).find(Boolean);
    if (!error) return "";
    // GitHub limits the requests: when it can be asked again
    const at = (t.retry_at || 0) * 1000;
    if (at <= Date.now()) return this._t("items_error", { error });
    // The next whole minute: at the time shown, GitHub can be asked
    const time = new Date(Math.ceil(at / 60000) * 60000).toLocaleTimeString(this._lang(), { hour: "2-digit", minute: "2-digit" });
    return this._t("items_wait", { time });
  }

  /** This list of To handle was never read: how many there are is unknown. */
  _todoUnread(kind) {
    const t = this._ownedTodo;
    return Boolean((t?.error && !t.fetched_at) || t?.unread?.includes(kind));
  }

  /** To handle's items without the issues (in My issues). */
  _ownedPulls() {
    return { pulls: this._ownedTodo?.pulls || [], issues: [] };
  }

  _bindOwnedHandle(host) {
    host.querySelector("[data-action=copy-owned-handle]")?.addEventListener("click", (ev) =>
      this._copyLinks(this._handleItems(this._ownedPulls(), Infinity).map(([i]) => i), ev.currentTarget),
    );
  }

  /** Load To handle of My repositories (cached by the integration a few minutes; `refresh` asks GitHub again). */
  async _loadOwnedTodo(refresh = false) {
    if (!this._hass) return;
    this._ownedTodo = { ...(this._ownedTodo || {}), busy: !this._ownedTodo?.fetched_at };
    const former = this._ownedTodo;
    if (refresh) {
      this._todoBusy = (this._todoBusy || 0) + 1;
      this._renderMyIssues();
    }
    try {
      this._ownedTodo = await this._hass.callWS({ type: "github_card/owned_todo", refresh });
    } catch (err) {
      this._ownedTodo = this._dropped(err) ? former : { issues: [], pulls: [], error: this._errorText(err) };
    }
    // Not read this time: the former lists stay, with why
    if (this._ownedTodo.error && former?.fetched_at) this._ownedTodo = { ...former, busy: false, error: this._ownedTodo.error, retry_at: this._ownedTodo.retry_at };
    if (refresh) this._todoBusy -= 1;
    const slot = this.shadowRoot?.getElementById?.("owned-handle");
    if (slot && githubPanelSetHtml(slot, this._ownedHandleHtml())) this._bindOwnedHandle(slot);
    this._renderMyIssues();
    // Its Dependabot strip
    if (this._mine) this._renderMine();
    this._updateTabBadges();
  }

  /** My repositories, the archived ones left out when Settings say so (the list, its count and its totals). */
  _ownedShown() {
    const all = this._owned?.repositories || [];
    return this._settings?.owned_hide_archived ? all.filter((r) => !r.archived) : all;
  }

  /** My repositories matching the search, in the chosen order (by name, or by a counter, highest first). */
  _ownedRows(search = true) {
    const q = search ? this._ownedQuery.trim().toLowerCase() : "";
    const rows = this._ownedShown().filter((r) => !q || `${r.name} ${r.description || ""}`.toLowerCase().includes(q));
    // The repositories whose default branch's CI fails come first, then those waiting for a release, whatever the order
    const waiting = new Map(rows.map((r) => [r, this._ownedWaiting(r)]));
    const failing = (a, b) => this._ownedCiFailing(b) - this._ownedCiFailing(a) || waiting.get(b) - waiting.get(a);
    const byName = (a, b) => a.name.localeCompare(b.name);
    const key = { stars: "stargazers_count", issues: "issues_count", pulls: "pulls_count" }[this._ownedSort];
    if (this._ownedSort === "pushed") return rows.sort((a, b) => failing(a, b) || String(b.pushed || "").localeCompare(String(a.pushed || "")) || byName(a, b));
    if (key) return rows.sort((a, b) => failing(a, b) || (b.stats?.[key] ?? -1) - (a.stats?.[key] ?? -1) || byName(a, b));
    return rows.sort((a, b) => failing(a, b) || byName(a, b));
  }

  /** 1 when the CI of the repository's default branch fails (its last commit's checks), else 0. */
  _ownedCiFailing(r) {
    return r?.ci?.state === "failure" ? 1 : 0;
  }

  /** A counter of one of my repositories, or its latest release's name (for the row). */
  _ownedValue(r, key) {
    if (key === "latest_release") return r.latest?.latest_release?.state ?? null;
    // Rows, totals and details all use the cumulative Marketplace count.
    if (key === "latest_release_downloads") return r.stats?.downloads_total ?? null;
    return r.stats?.[key] ?? null;
  }

  /** The head's counters, in pairs: what I maintain (public repositories and gists, open issues and pull requests), then
   * its audience (stars and downloads, followers and following). Without the account's when GitHub did not say. */
  _ownedTilesHtml(sum) {
    const [stars, issues, pulls, downloads] = this._kpiTiles(sum, true);
    const [followers, following, repos, gists] = this._accountTiles();
    return [repos, gists, issues, pulls, stars, downloads, followers, following].filter(Boolean).join("");
  }

  _accountTiles() {
    const account = this._owned?.account;
    if (!account) return [];
    const esc = githubPanelEsc;
    return GITHUB_PANEL_ACCOUNT_STATS.map(([key, label, icon, tone]) =>
      `<div class="tile"><span class="ic ${tone}">${githubPanelIcon(icon)}</span><div class="kv"><b>${esc(this._compact(account[key] ?? 0))}</b><span>${esc(this._t(label))}</span></div></div>`,
    );
  }

  _ownedDetailHtml(r) {
    const tiles = this._statTilesHtml(GITHUB_PANEL_REPO_STATS, (key) => ({ v: this._ownedValue(r, key) }));
    const latest = GITHUB_PANEL_LATEST.map(([key, icon]) => [key, icon, r.latest?.[key] || null]);
    return `${this._aiAuditHtml(r)}${this._waitingDetailHtml(r)}${this._detailBodyHtml(tiles, latest)}${this._repoItemsHtml(r.name)}`;
  }

  /** The open pull requests, then the open issues, of a repository unfolded in My repositories (loaded on unfolding). */
  _repoItemsHtml(repo) {
    const esc = githubPanelEsc;
    const data = this._repoItems.get(repo);
    if (!data || data.busy) return `<div class="ritems"><div class="note" role="status">${esc(this._t("loading"))}</div></div>`;
    if (data.error) return `<div class="ritems"><div class="note bad" role="status">${esc(this._t("items_error", { error: data.error }))}</div></div>`;
    const total = data.totals?.[Object.keys(data.totals || {})[0]] || {};
    const section = (kind, list, n, none) => {
      const { rows, pager } = this._page(`repo-${kind}\n${repo}`, list);
      const more = n > list.length ? `<a class="more-gh" href="https://github.com/${esc(repo)}/${kind === "pulls" ? "pulls" : "issues"}" target="_blank" rel="noopener noreferrer">${esc(this._t("o_more", { n: n - list.length }))}</a>` : "";
      return `<div class="rsec"><h3 class="rhead">${githubPanelIcon(kind === "pulls" ? "pr" : "issue")}${esc(this._t(kind))} · ${esc(n)}</h3>
        <div class="rows">${list.length ? rows.map((i) => (kind === "pulls" ? this._pullHtml(i, "repo", false, true) : this._itemHtml(i, kind, false, true))).join("") : `<div class="note">${esc(this._t(none))}</div>`}</div>${pager}${more}</div>`;
    };
    const pulls = data.pulls || [];
    const issues = data.issues || [];
    return `<div class="ritems">${section("pulls", pulls, total.pulls ?? pulls.length, "no_pulls")}${section("issues", issues, total.issues ?? issues.length, "no_issues")}</div>`;
  }

  /** Load the open items of `repo` (once, unless `refresh`), then redraw its details if still unfolded. */
  async _loadRepoItems(repo, refresh = false) {
    if (!this._hass || (!refresh && this._repoItems.has(repo))) return;
    // Only the latest request of a repository is kept: an older answer arriving last (a Refresh while loading) is dropped
    const seq = (this._repoItemsSeq = (this._repoItemsSeq || 0) + 1);
    this._repoItems.set(repo, { busy: true, seq });
    let data;
    try {
      data = await this._hass.callWS({ type: "github_card/repo_items", repo, refresh });
    } catch (err) {
      // Dropped with the connection: forgotten, so it is read again with the next load
      data = this._dropped(err) ? null : { error: this._errorText(err) };
    }
    if (this._repoItems.get(repo)?.seq !== seq) return;
    if (!data) {
      this._repoItems.delete(repo);
      return;
    }
    this._repoItems.set(repo, data);
    if (this._ownedOpen === repo) this._renderOwned();
  }

  _ownedRowHtml(r) {
    const esc = githubPanelEsc;
    const open = this._ownedOpen === r.name;
    const flags = [
      this._overview?.followed?.includes(r.name) ? ["followed", "good"] : null,
      r.private ? ["o_private", "muted"] : null,
      r.fork ? ["o_fork", "muted"] : null,
      r.archived ? ["o_archived", "warn"] : null,
    ]
      .filter(Boolean)
      .map(([key, tone]) => `<span class="rev flag ${tone}">${esc(this._t(key))}</span>`)
      .join("");
    // A failing CI on the default branch, or one still running: its checks open on GitHub
    const ciFlag = (tone, label, tip) =>
      `<a class="rev flag ${tone} ci" href="${esc(r.ci.url)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t(tip, { branch: r.ci.branch || "main" }))}">${esc(this._t(label))}</a>`;
    const ci = this._ownedCiFailing(r) ? ciFlag("bad", "checks_failing", "o_ci_failing_on") : "";
    const running = r.ci?.state === "pending" ? ciFlag("warn", "checks_pending", "o_ci_running_on") : "";
    const wait = this._waitingFlagHtml(r);
    // The flag gives the next version (the latest one in its tooltip and the details): the latest one leaves the row
    const next = wait && this._nextVersion(r);
    const link = `<a class="link" href="https://github.com/${esc(r.name)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a>`;
    const details = esc(this._t("details"));
    // Your repositories are followed (or no longer) from here; stopping asks first, as in Repositories
    const followed = Boolean(this._overview?.followed?.includes(r.name));
    const disabled = this._busy || !this._overview?.configured ? " disabled" : "";
    if (this._ownedConfirm === r.name)
      return `<div class="row confirm"><div class="note">${esc(this._t("confirm_unfollow", { repo: r.name }))}</div>
          <div class="b"><button class="act quiet" data-action="owned-cancel">${esc(this._t("cancel"))}</button>
          <button class="act bad" data-action="owned-unfollow-confirmed" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button></div></div>`;
    const follow = followed
      ? `<button class="act quiet" data-action="owned-unfollow" data-repo="${esc(r.name)}"${disabled}>${esc(this._t("unfollow"))}</button>`
      : `<button class="act" data-action="owned-follow" data-repo="${esc(r.name)}"${disabled}>${githubPanelIcon("plus")}${esc(this._t("follow"))}</button>`;
    return `<div class="row${open ? " open" : ""}${r.archived ? " dim" : ""}${ci ? " ci-bad" : wait ? " rel-wait" : ""}" data-owned="${esc(r.name)}" data-ci="${ci ? "failure" : ""}" data-wait="${wait ? 1 : ""}" data-text="${esc(`${r.name} ${r.description || ""}`.toLowerCase())}">
        <button class="chev" data-action="owned-expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${details}" aria-label="${details}">${githubPanelIcon("chevron")}</button>
        <span class="ic${r.archived ? "" : " acc"}">${githubPanelIcon("code")}</span>
        <button class="who fold" data-action="owned-expand" data-repo="${esc(r.name)}" aria-expanded="${open}" title="${esc(r.description || this._t("details"))}">${this._repoWho(r.name)}</button>
        ${ci}${wait}${running}${flags}<span class="info">${this._countsHtml((key) => (key === "latest_release" && next ? null : this._ownedValue(r, key)))}</span>${link}${follow}</div>
      ${open ? `<div class="detail" data-repo="${esc(r.name)}">${this._ownedDetailHtml(r)}</div>` : ""}`;
  }

  /** The search applied to the rows in place (hidden or shown), without redrawing the tab: typing stays fluid with a
   * hundred repositories, and the field keeps its focus. A redraw (sort, refresh) applies it through `_ownedRows`. */
  _filterOwned(host) {
    const q = this._ownedQuery.trim().toLowerCase();
    const rows = [...(host.querySelectorAll?.(".row[data-owned]") || [])];
    let shown = 0;
    for (const row of rows) {
      const show = (!q || row.dataset.text.includes(q)) && (!this._ownedCiOnly || row.dataset.ci === "failure") && (!this._ownedWaitOnly || Boolean(row.dataset.wait));
      row.hidden = !show;
      const next = row.nextElementSibling;
      if (next?.classList?.contains("detail")) next.hidden = !show;
      if (show) shown += 1;
    }
    const count = host.querySelector?.(".owned-count");
    // "55 / 193" while the search or a filter hides some
    if (count) count.textContent = shown < rows.length ? `${shown} / ${rows.length}` : String(shown);
    const empty = host.querySelector?.(".owned-empty");
    if (empty) empty.hidden = shown > 0;
  }

  /** Follow, or stop following after a confirmation, one of my repositories (one reload of the GitHub integration). */
  async _ownedFollowAction(action, repo) {
    if (action === "owned-follow") return this._follow([repo], []);
    if (action === "owned-unfollow") this._ownedConfirm = repo;
    if (action === "owned-cancel") this._ownedConfirm = null;
    if (action === "owned-unfollow-confirmed") {
      this._ownedConfirm = null;
      return this._follow([], [repo]);
    }
    this._renderOwned();
  }

  _renderOwned() {
    this._syncScene();
    const host = this.shadowRoot?.getElementById?.("owned");
    if (!host) return;
    // The search field keeps its focus and its caret, whatever draws the tab again
    githubPanelKeepView(host, () => this._drawOwned(host));
  }

  _drawOwned(host) {
    const esc = githubPanelEsc;
    const top = (pill, sub, body, tools = "", action = "") =>
      `<div class="card top">${this._viewHead(this._banner("account", this._t("owned"), pill, sub), tools, action, this._ownedBusy)}<div class="cbody">${body}</div></div>`;
    if (!this._owned || (this._ownedBusy && !this._owned.repositories)) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const all = this._ownedShown();
    // Every row is drawn, the search hides the others in place (see _filterOwned)
    const rows = this._ownedRows(false);
    const sum = (key) => {
      const values = all.map((r) => this._ownedValue(r, key)).filter((v) => typeof v === "number");
      return values.length ? values.reduce((a, b) => a + b, 0) : null;
    };
    const notes = this._owned.error ? `<div class="note bad" role="status">${esc(this._t("items_error", { error: this._owned.error }))}</div>` : "";
    const sub = [this._owned.login ? `github.com/${this._owned.login}` : "", this._fetchedLine(this._owned)].filter(Boolean).join(" · ");
    // The repositories whose CI fails on the default branch: their count, a filter that shows only them
    const failing = all.filter((r) => this._ownedCiFailing(r)).length;
    if (!failing) this._ownedCiOnly = false;
    const ciChip = failing
      ? `<button class="act ci-chip" data-action="owned-ci-only" aria-pressed="${Boolean(this._ownedCiOnly)}">${githubPanelIcon("alert")}${esc(this._t("o_ci_failing", { n: failing }))}${this._ownedCiOnly ? githubPanelIcon("close") : ""}</button>`
      : "";
    // The same for those waiting for a release
    const waiting = all.filter((r) => this._ownedWaiting(r)).length;
    if (!waiting) this._ownedWaitOnly = false;
    const waitChip = waiting
      ? `<button class="act ci-chip wait-chip" data-action="owned-wait-only" aria-pressed="${Boolean(this._ownedWaitOnly)}">${githubPanelIcon("release")}${esc(this._t("o_waiting", { n: waiting }))}${this._ownedWaitOnly ? githubPanelIcon("close") : ""}</button>`
      : "";
    // The rows a filter keeps are already the first ones: the head of the list says it is on, and turns it off
    const clear = this._ownedCiOnly || this._ownedWaitOnly
      ? `<button class="act" data-action="owned-all">${githubPanelIcon("close")}${esc(this._t("all_repos"))}</button>`
      : "";
    const sorts = GITHUB_PANEL_OWNED_SORTS.map(
      (v) => `<button data-owned-sort="${v}" aria-pressed="${v === this._ownedSort}">${esc(this._t(`sort_${v}`))}</button>`,
    ).join("");
    host.innerHTML = `
      ${top({ tone: this._owned.error || failing ? "bad" : "", text: [this._t("b_repos", { n: all.length }), failing ? this._t("o_ci_failing", { n: failing }) : ""].filter(Boolean).join(" · ") }, sub,
        `<div class="kpis">${this._ownedTilesHtml(sum)}</div><div class="rate">${this._rateHtml()}</div>
        <div class="chips"><label class="search">${githubPanelIcon("search")}<input type="search" data-owned-search placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}" value="${esc(this._ownedQuery)}"></label>
          ${ciChip}${waitChip}</div>${waiting ? this._aiSheetHtml("releases") : ""}${this._aiSheetHtml("audits")}${notes}`,
        `${waiting ? this._aiButton("releases", this._t("ai_releases")) : ""}${this._aiAuditable().length ? this._aiButton("audits", this._t("ai_audit_all")) : ""}`, "owned-refresh")}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("owned"))} · <span class="owned-count">${rows.length}</span></h2>${clear}
          <div class="seg" role="group" aria-label="${esc(this._t("sort_label"))}">${sorts}</div></div>
        <div class="rows">${rows.map((r) => this._ownedRowHtml(r)).join("")}<div class="note owned-empty"${rows.length ? " hidden" : ""}>${esc(this._t("empty"))}</div></div>
      </div>`;
    this._filterOwned(host);
    // To handle, between the head and the list, as in Repositories
    host.querySelector(".card.top")?.insertAdjacentHTML("afterend", `<div id="owned-handle">${this._ownedHandleHtml()}</div>`);
    this._bindOwnedHandle(host);
    host.querySelector("[data-action=owned-refresh]")?.addEventListener("click", () => {
      // The open items of the other repositories are asked again when they are unfolded next
      this._repoItems.clear();
      this._loadOwned(true);
      this._loadOwnedTodo(true);
      if (this._ownedOpen) this._loadRepoItems(this._ownedOpen, true);
    });
    const filter = (action, ciOnly, waitOnly) =>
      host.querySelector(`[data-action=${action}]`)?.addEventListener("click", () => {
        this._ownedCiOnly = ciOnly;
        this._ownedWaitOnly = waitOnly;
        this._renderOwned();
        // The list may start at the bottom of the screen, or below: what the filter keeps comes into view
        const list = host.querySelector(".owned-count")?.closest?.(".card");
        if ((ciOnly || waitOnly) && list && list.getBoundingClientRect().top > window.innerHeight / 2) list.scrollIntoView({ block: "start" });
      });
    // One at a time: a repository rarely waits for a release with a failing CI
    filter("owned-ci-only", !this._ownedCiOnly, false);
    filter("owned-wait-only", false, !this._ownedWaitOnly);
    filter("owned-all", false, false);
    const search = host.querySelector("input[data-owned-search]");
    search?.addEventListener("input", () => {
      this._ownedQuery = search.value;
      this._filterOwned(host);
    });
    for (const button of host.querySelectorAll("[data-owned-sort]"))
      button.addEventListener("click", () => {
        this._ownedSort = GITHUB_PANEL_OWNED_SORTS.includes(button.dataset.ownedSort) ? button.dataset.ownedSort : "name";
        try {
          localStorage.setItem("github_card.owned_sort", this._ownedSort);
        } catch (_err) {
          // no storage: the choice lasts until the page is left
        }
        this._renderOwned();
      });
    for (const button of host.querySelectorAll("[data-action^=owned-]:not([data-action=owned-expand]):not([data-action=owned-refresh]):not([data-action=owned-ci-only]):not([data-action=owned-wait-only]):not([data-action=owned-all])"))
      button.addEventListener("click", () => this._ownedFollowAction(button.dataset.action, button.dataset.repo));
    for (const button of host.querySelectorAll("[data-action=owned-expand]"))
      button.addEventListener("click", () => {
        // One repository unfolded at a time; its name again folds it
        this._ownedOpen = this._ownedOpen === button.dataset.repo ? null : button.dataset.repo;
        if (this._ownedOpen) this._loadRepoItems(this._ownedOpen);
        this._renderOwned();
      });
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelOwned);
