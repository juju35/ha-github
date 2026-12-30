import { githubPanelEsc, githubPanelIcon, githubPanelKeepView } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// Seconds a list of branches will do: on the tab (what the integration keeps it for), and for its badge alone
const GITHUB_PANEL_BRANCHES_TAB_S = 300;
const GITHUB_PANEL_BRANCHES_BADGE_S = 3600;

// Branches tab: the old branches of your repositories, and deleting them with gh.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelBranches {
  // ── Branches tab ──

  // The branches of my own repositories, apart from the default ones; loaded the first time the tab opens (cached by
  // the integration a few minutes), Refresh asks GitHub again.
  async _loadBranches(refresh = false, maxAge = 0) {
    if (!this._hass) return;
    this._branchesBusy = true;
    this._renderBranches();
    const former = this._branches;
    try {
      this._branches = await this._hass.callWS({ type: "github_card/branches", refresh, ...(maxAge ? { max_age: maxAge } : {}) });
    } catch (err) {
      this._branches = this._dropped(err) ? former : { branches: [], error: this._errorText(err) };
    }
    if (this._branches?.error && former?.fetched_at) this._branches = { ...former, error: this._branches.error };
    this._branchesBusy = false;
    // Never read, the connection dropped: still loading, and what is ticked stays
    if (!this._branches) {
      this._renderBranches();
      return;
    }
    // A branch no longer listed is no longer ticked
    const keys = new Set((this._branches.branches || []).map((b) => this._branchKey(b)));
    for (const key of [...this._branchSel]) if (!keys.has(key)) this._branchSel.delete(key);
    this._renderBranches();
    this._updateTabBadges();
    // The tab was opened while its badge was read: a list that old will not do there
    if (maxAge && this._tab === "branches" && !this._branches.error && this._branchesStale()) await this._loadBranches();
  }

  _branchKey(b) {
    return `${b.repo}\n${b.branch}`;
  }

  /** The minimum age of Settings, in days (0: every branch). */
  _branchAge() {
    const n = Number(this._settings?.branch_age_days ?? 1);
    return Number.isFinite(n) && n >= 0 ? n : 1;
  }

  /** Nothing is lost by deleting it: merged by a pull request, or all its commits on the default branch. */
  _branchDone(b) {
    return b.state === "merged" || b.state === "contained";
  }

  /** The branches shown: `_branchFound()` with the filter applied. */
  _branchRows() {
    const rows = this._branchFound();
    if (!this._branchFilter) return rows;
    // One GitHub did not compare is neither: under All only
    return rows.filter((b) => (this._branchFilter === "done" ? this._branchDone(b) : b.state && !this._branchDone(b)));
  }

  /** What tells a merged branch from the others (nothing when GitHub did not say). */
  _branchStateHtml(b) {
    const esc = githubPanelEsc;
    const base = b.default || "main";
    const number = b.merged_pr?.number;
    if (b.state === "contained") return `<span class="rev good" title="${esc(this._t("b_contained_hint", { base }))}">${esc(this._t("b_contained", { base }))}</span>`;
    if (b.state === "unmerged") return `<span class="rev muted" title="${esc(this._t("b_ahead_hint", { n: b.ahead, base }))}">+${esc(b.ahead)}</span>`;
    if (b.state !== "merged" && b.state !== "since") return "";
    const url = /^https:\/\/github\.com\//.test(String(b.merged_pr?.url || "")) ? b.merged_pr.url : `https://github.com/${b.repo}/pull/${encodeURIComponent(number ?? "")}`;
    const [tone, key] = b.state === "merged" ? ["mrgd", "b_merged"] : ["warn", "b_since"];
    return `<a class="rev ${tone}" href="${esc(url)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t(`${key}_hint`, { number }))}">${esc(this._t(key, { number }))}</a>`;
  }

  /** The branches older than the age of Settings, oldest first: those of the tab and its badge. */
  _branchOld() {
    const days = this._branchAge();
    const cutoff = Date.now() - days * 86400000;
    return (this._branches?.branches || []).filter((b) => !(days > 0) || Date.parse(b.date || "") < cutoff);
  }

  /** Those matching the search. */
  _branchFound() {
    const q = this._branchQuery.trim().toLowerCase();
    return this._branchOld().filter((b) => !q || `${b.repo}/${b.branch}`.toLowerCase().includes(q));
  }

  /** For the badge, when the panel opens: this is the heaviest list to read, one of the last hour will do. */
  _loadBranchesBadge() {
    if (!this._branches && !this._branchesBusy) return this._loadBranches(false, GITHUB_PANEL_BRANCHES_BADGE_S);
  }

  /** Whether the tab has to read them: never read, or a while ago (for its badge). */
  _branchesStale() {
    return !(Date.now() / 1000 - (this._branches?.fetched_at || 0) < GITHUB_PANEL_BRANCHES_TAB_S);
  }

  _branchHtml(b) {
    const esc = githubPanelEsc;
    const key = this._branchKey(b);
    const on = this._branchSel.has(key);
    const [owner, repo] = String(b.repo).split("/");
    const t = Date.parse(b.date || "");
    const days = Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86400000)) : null;
    const label = esc(`${b.repo}/${b.branch}`);
    const tree = `https://github.com/${b.repo}/tree/${String(b.branch).split("/").map(encodeURIComponent).join("/")}`;
    const prUrl = /^https:\/\/github\.com\//.test(String(b.pr?.url || "")) ? b.pr.url : `https://github.com/${b.repo}/pull/${encodeURIComponent(b.pr?.number ?? "")}`;
    const pr = b.pr
      ? `<a class="rev warn" href="${esc(prUrl)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("b_open_pr", { number: b.pr.number }))}">${githubPanelIcon("pr")}#${esc(b.pr.number)}</a>`
      : "";
    const box = this._gh?.authenticated
      ? `<input type="checkbox" class="pick-repo" data-branch="${esc(key)}" aria-label="${label}" title="${label}"${on ? " checked" : ""}${this._branchBusy ? " disabled" : ""}>`
      : "";
    return `<div class="row${on && box ? " sel" : ""}">${box}
      <span class="ic">${githubPanelIcon("branch")}</span>
      <div class="who"><span class="n" title="${label}">${esc(b.branch)}</span><span class="s">${esc(repo || b.repo)} · ${esc(owner)}</span></div>
      <span class="bst">${this._branchStateHtml(b)}${pr}</span><span class="chip bdate" title="${esc(b.date || "")}">${esc((b.date || "").slice(0, 10))}${days === null ? "" : ` · ${esc(this._t("b_days", { n: days }))}`}</span>
      <a class="link" href="${esc(tree)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a></div>`;
  }

  _renderBranches() {
    this._syncScene();
    const host = this.shadowRoot?.getElementById?.("branches");
    // The search keeps its focus and its caret, whatever draws the tab again (the settings read again, GitHub's answer)
    if (host) githubPanelKeepView(host, () => this._drawBranches(host));
  }

  _drawBranches(host) {
    const esc = githubPanelEsc;
    const days = this._branchAge();
    const head = (pill, sub, tools, action) =>
      this._viewHead(this._banner("branch", this._t("branches"), pill, sub), tools, action, this._branchBusy || this._branchesBusy);
    if (!this._branches || (this._branchesBusy && !this._branches.branches)) {
      host.innerHTML = `<div class="card list view">${head(null, this._t("loading"))}</div>`;
      return;
    }
    const found = this._branchFound();
    const rows = this._branchRows();
    const done = found.filter((b) => this._branchDone(b)).length;
    const unknown = found.filter((b) => !b.state).length;
    const filters = [["", "b_f_all", found.length], ["done", "b_f_done", done], ["open", "b_f_open", found.length - done - unknown]]
      .map(([id, key, n]) => `<button class="chip" data-branch-filter="${id}" aria-pressed="${id === this._branchFilter}">${esc(this._t(key))} <em>${n}</em></button>`)
      .join("");
    const shown = new Set(rows.map((b) => this._branchKey(b)));
    const selected = [...this._branchSel].filter((k) => shown.has(k));
    const all = rows.some((b) => !b.pr) && rows.every((b) => b.pr || this._branchSel.has(this._branchKey(b)));
    const notes = [];
    if (this._branches.error) notes.push(`<div class="note bad" role="status">${esc(this._t("items_error", { error: this._branches.error }))}</div>`);
    // GitHub read some repositories or branches only in part: the list may lack some
    else if (this._branches.partial) notes.push(`<div class="note warn" role="status">${esc(this._t("b_partial"))}</div>`);
    if (unknown) notes.push(`<div class="note warn" role="status">${esc(this._t("b_unchecked", { n: unknown }))}</div>`);
    const lost = rows.filter((b) => this._branchSel.has(this._branchKey(b)) && !this._branchDone(b)).length;
    const r = this._branchResult;
    if (r) {
      const ok = r.results.filter((x) => x.ok).length;
      const failed = r.results.filter((x) => !x.ok);
      if (ok) notes.push(`<div class="note good" role="status">${esc(this._t("b_deleted", { n: ok }))}</div>`);
      if (failed.length) {
        const why = (e) =>
          e === "moved" ? this._t("b_moved") : e === "default_branch" ? this._t("b_default_branch") : e === "invalid" || e === "not_listed" ? this._t("b_invalid") : /^gh_(missing|not_authenticated)$/.test(e) ? this._t(`c_err_${e}`) : e;
        notes.push(`<div class="note bad" role="status">${esc(this._t("b_failed", { n: failed.length }))}</div>`);
        notes.push(...failed.map((x) => `<div class="note bad">${esc(`${x.repo}/${x.branch} — ${why(x.error)}`)}</div>`));
      }
    }
    // Deleting goes through the GitHub CLI (the GitHub integration's token may not delete branches): the boxes and the
    // Delete button show on the same condition as the New repository tab, gh signed in
    const gh = Boolean(this._gh?.authenticated);
    const busy = this._branchBusy || this._branchesBusy;
    const actions = this._branchConfirm
      ? `<div class="row confirm"><div class="note">${esc(this._t("b_confirm", { n: selected.length }))}${lost ? ` <b class="lost">${esc(this._t("b_confirm_lost", { n: lost }))}</b>` : ""}</div>
          <div class="b"><button class="act quiet" data-action="branch-cancel">${esc(this._t("cancel"))}</button>
          <button class="act bad" data-action="branch-delete-confirmed"${busy ? " disabled" : ""}>${esc(this._t("b_delete", { n: selected.length }))}</button></div></div>`
      : `<div class="bar"><label class="ball"><input type="checkbox" class="pick-repo" data-action="branch-all"${all ? " checked" : ""}${rows.length && !busy ? "" : " disabled"}>${esc(this._t("b_select_all"))}</label>
          <span class="grow"></span><button class="act bad" data-action="branch-delete"${selected.length && !busy ? "" : " disabled"}>${esc(this._t("b_delete", { n: selected.length }))}</button></div>`;
    const sub = [this._fetchedLine(this._branches), this._branches.repositories ? this._t("b_repos", { n: this._branches.repositories }) : ""].filter(Boolean).join(" · ");
    // The search stays when it finds nothing
    const searched = Boolean(this._branchQuery.trim());
    // Never read: how many there are is unknown
    const unread = this._branches.error && !this._branches.fetched_at;
    const pill = unread
      ? null
      : { tone: this._branches.error ? "bad" : found.length ? "warn" : "good", text: days > 0 && (found.length || searched) ? this._t("b_summary", { n: found.length, days }) : String(found.length) };
    const tools = found.length || searched
      ? `<label class="search">${githubPanelIcon("search")}<input type="search" data-branch-search placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}" value="${esc(this._branchQuery)}"></label>${rows.length ? this._aiButton("branches", this._t("ai_branches")) : ""}`
      : "";
    const list = rows.length
      ? `<div class="rows">${rows.map((b) => this._branchHtml(b)).join("")}</div>`
      : found.length || searched
        ? `<div class="note">${esc(this._t(found.length ? "b_f_none" : "empty"))}</div>`
        : unread
          ? ""
          : this._emptyHtml(this._t("b_clean"), days > 0 ? this._t(days === 1 ? "b_none_day" : "b_none", { days }) : "");
    host.innerHTML = `
      <div class="card list view">${head(pill, sub, tools, "refresh")}${this._aiSheetHtml("branches")}${notes.join("")}
        ${found.length ? `<div class="chips bfilter" role="group" aria-label="${esc(this._t("branches"))}">${filters}</div>` : ""}
        ${rows.length && gh ? actions : ""}
        ${list}
      </div>`;
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => {
      this._branchResult = null;
      this._loadBranches(true);
    });
    const search = host.querySelector("input[data-branch-search]");
    search?.addEventListener("input", () => {
      this._branchQuery = search.value;
      this._renderBranches();
    });
    for (const button of host.querySelectorAll("[data-branch-filter]"))
      button.addEventListener("click", () => {
        this._branchFilter = button.dataset.branchFilter;
        this._branchConfirm = false;
        this._renderBranches();
      });
    for (const box of host.querySelectorAll("input[data-branch]"))
      box.addEventListener("change", () => {
        if (box.checked) this._branchSel.add(box.dataset.branch);
        else this._branchSel.delete(box.dataset.branch);
        this._branchConfirm = false;
        this._renderBranches();
      });
    host.querySelector("[data-action=branch-all]")?.addEventListener("change", (ev) => {
      // Deleting the branch of an open pull request closes it: those are left for a tick of their own
      for (const b of rows.filter((x) => !x.pr || !ev.target.checked)) {
        if (ev.target.checked) this._branchSel.add(this._branchKey(b));
        else this._branchSel.delete(this._branchKey(b));
      }
      this._renderBranches();
    });
    host.querySelector("[data-action=branch-delete]")?.addEventListener("click", () => {
      this._branchConfirm = true;
      this._renderBranches();
    });
    host.querySelector("[data-action=branch-cancel]")?.addEventListener("click", () => {
      this._branchConfirm = false;
      this._renderBranches();
    });
    host.querySelector("[data-action=branch-delete-confirmed]")?.addEventListener("click", () => this._deleteBranches());
  }

  /** Delete the ticked branches that are shown (the search and the age applied), after the confirmation. */
  async _deleteBranches() {
    const shown = this._branchRows().filter((b) => this._branchSel.has(this._branchKey(b)));
    if (!shown.length || this._branchBusy || !this._gh?.authenticated) return;
    this._branchBusy = true;
    this._branchConfirm = false;
    this._branchResult = null;
    this._renderBranches();
    try {
      this._branchResult = await this._hass.callWS({
        type: "github_card/delete_branches",
        branches: shown.map((b) => ({ repo: b.repo, branch: b.branch, ...(b.sha ? { sha: b.sha } : {}) })),
      });
      if (!this._branchResult?.ok) this._branchResult = { results: shown.map((b) => ({ repo: b.repo, branch: b.branch, ok: false, error: this._branchResult?.error || "error" })) };
    } catch (err) {
      this._branchResult = { results: shown.map((b) => ({ repo: b.repo, branch: b.branch, ok: false, error: this._errorText(err) })) };
    }
    const gone = new Set(this._branchResult.results.filter((x) => x.ok).map((x) => `${x.repo}\n${x.branch}`));
    if (this._branches?.branches) this._branches = { ...this._branches, branches: this._branches.branches.filter((b) => !gone.has(this._branchKey(b))) };
    for (const key of gone) this._branchSel.delete(key);
    this._branchBusy = false;
    this._renderBranches();
    this._updateTabBadges();
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelBranches);
