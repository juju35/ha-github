import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// The answers of github_card/merge_pull with a text of their own (any other one is gh's message)
const GITHUB_PANEL_MERGE_ERRORS = ["closed", "permission", "draft", "conflicts", "checks_failing", "checks_pending", "moved", "behind", "blocked", "unknown", "not_found", "timeout"];
// How often the Merge buttons waiting for their checks are read again while their tab is shown
export const GITHUB_PANEL_WATCH_MS = 30000;
// Failed checks, conflicts, a draft: they wait for a push, not for time, so they are read less often
export const GITHUB_PANEL_WATCH_SLOW_MS = 300000;

// Merging an open pull request from its row (My pull requests, and My repositories: To handle and an unfolded
// repository), with gh and after a confirmation under the row. The integration reads its state again on GitHub
// right before merging.
// Its methods join GitHubPanel (githubPanelMixin), like each tab's.
class GitHubPanelMerge {
  /** Why a pull request cannot be merged as last read (a text's key), or "". */
  _mergeBlocked(item) {
    if (item.draft) return "m_draft";
    if (item.mergeable === "CONFLICTING") return "m_conflicts";
    if (item.checks === "FAILURE" || item.checks === "ERROR") return "m_checks_failing";
    if (item.checks === "PENDING" || item.checks === "EXPECTED") return "m_checks_pending";
    return "";
  }

  /** A pull request's row with its Merge button (gh signed in, and a repository you may write to), then its
   * confirmation or its error under it. `scope`: the list it is in (the same one can show in two lists). */
  _pullHtml(item, scope, hideAuthor = false, hideRepo = false) {
    if (!this._gh?.authenticated || !item.can_merge || !item.sha) return this._itemHtml(item, "pulls", hideAuthor, hideRepo);
    const row = this._itemRowHtml(item, "pulls", hideAuthor, hideRepo);
    const esc = githubPanelEsc;
    const key = `${scope}\n${item.repo}\n${item.number}`;
    const m = this._merge?.key === key ? this._merge : null;
    const blocked = this._mergeBlocked(item);
    const under = m && !m.busy ? this._mergeAskHtml(item, m, blocked) : "";
    // Behind its base branch, whose rules want it up to date: updated first, Merge comes back once its checks pass
    const update = !blocked && item.behind;
    const title = esc(blocked ? this._t(blocked) : update ? this._t("m_behind", { base: item.base || "main" }) : this._t("m_merge"));
    const [label, busy, icon] = update ? ["m_update", "m_updating", "refresh"] : ["m_merge", "m_merging", "merge"];
    const button = under
      ? ""
      : `<button class="act mg${update ? " up" : ""}" data-merge="ask" data-key="${esc(key)}" data-sha="${esc(item.sha)}" title="${title}" aria-label="${title}"${blocked || this._merge?.busy ? " disabled" : ""}>${githubPanelIcon(icon)}<span>${esc(this._t(m?.busy ? busy : label))}</span></button>`;
    return `<div class="mrow${under ? " asking" : ""}"><div class="crow">${row}${button}</div>${this._linkedHtml(item, "pulls")}${under}</div>`;
  }

  /** The text of an answer of github_card/merge_pull or update_branch (gh's own message when it has none). */
  _mergeWhy(error, base = "main") {
    if (GITHUB_PANEL_MERGE_ERRORS.includes(error)) return this._t(`m_${error}`, { base });
    return /^gh_(missing|not_authenticated)$/.test(error) ? this._t(`c_err_${error}`) : error;
  }

  /** Under the row: the confirmation, or why the merge was refused (with Merge again when nothing blocks it now). */
  _mergeAskHtml(item, m, blocked) {
    const esc = githubPanelEsc;
    const update = !blocked && item.behind;
    const base = item.base || "main";
    const changes = !update && item.review === "CHANGES_REQUESTED";
    const text = m.error
      ? `<div class="note bad" role="alert">${esc(this._t(m.update ? "m_update_failed" : "m_failed", { error: this._mergeWhy(m.error, base) }))}</div>`
      : `<div class="note"><b>${esc(this._t(update ? "m_update_confirm" : "m_confirm", { number: item.number, base }))}</b> ${esc(this._t(update ? "m_method_update" : `m_method_${item.method || "merge"}`))}</div>${changes ? `<div class="note warn">${esc(this._t("m_changes"))}</div>` : ""}`;
    const go = blocked ? "" : `<button class="act mgo${update ? " up" : ""}" data-merge="go" data-update="${update ? 1 : ""}">${githubPanelIcon(update ? "refresh" : "merge")}${esc(this._t(update ? "m_update" : "m_merge"))}</button>`;
    return `<div class="mask${m.error || changes ? " warn" : ""}"><div class="mtext">${text}</div>
        <div class="b"><button class="act quiet" data-merge="cancel">${esc(this._t("cancel"))}</button>${go}</div></div>`;
  }

  /** The Merge, Cancel and confirmed Merge buttons (one listener for every list). */
  _mergeClick(ev) {
    const button = ev.target?.closest?.("[data-merge]");
    if (!button || button.disabled || this._merge?.busy) return;
    if (button.dataset.merge === "go") {
      // What the button said when it was pressed, whatever was read meanwhile
      this._mergePull(Boolean(button.dataset.update));
      return;
    }
    const asked = this._merge?.key;
    // The commit shown is the one confirmed: a list reloaded meanwhile does not change it
    this._merge = button.dataset.merge === "ask" ? { key: button.dataset.key, sha: button.dataset.sha } : null;
    this._renderMerge();
    this._mergeFocus(this._merge ? null : asked);
  }

  _renderMerge() {
    this._renderMine();
    this._renderOwned();
    this._updateTabBadges();
  }

  /** The lists holding pull requests with a Merge button. */
  _mergeLists() {
    return [this._mine, this._ownedTodo, ...this._repoItems.values()].filter((l) => l?.pulls);
  }

  /** The keyboard's place after a redraw: the question's Cancel, else the Merge button `key` (Cancel pressed), else the
   * tab (its row is gone). */
  _mergeFocus(key) {
    const root = this.shadowRoot;
    const button = this._merge
      ? root.querySelector?.("[data-merge=cancel]")
      : [...(root.querySelectorAll?.("[data-merge=ask]") || [])].find((b) => b.dataset.key === key && !b.disabled);
    (button || root.getElementById?.(`tabbtn-${this._tab}`))?.focus?.({ preventScroll: true });
  }

  /** `focus()` only when the focus went with the button pressed: not taken from what is used meanwhile (the search,
   * another tab). */
  _mergeFocusLost(focus) {
    if (this.shadowRoot.activeElement) return;
    if (typeof document === "undefined" || !document.activeElement || document.activeElement === document.body) focus();
  }

  /** The list a Merge button is in: the same pull request can be in two, loaded at different times. */
  _mergeList(scope, repo) {
    return { mine: this._mine, handle: this._ownedTodo, repo: this._repoItems.get(repo) }[scope];
  }

  /** The pull request `number` of `repo` in every list: `state` as just read on GitHub, or null: no longer open.
   * Returns whether a list changed. */
  _applyPull(repo, number, state) {
    const same = (i) => i.repo === repo && i.number === number;
    let changed = false;
    for (const list of this._mergeLists()) {
      const found = list.pulls.filter(same);
      if (!found.length) continue;
      if (state) {
        for (const i of found) {
          changed ||= Object.entries(state).some(([k, v]) => i[k] !== v);
          Object.assign(i, state);
        }
        continue;
      }
      changed = true;
      list.pulls = list.pulls.filter((i) => !same(i));
      // The counts, per repository or for the whole account (To handle)
      for (const [name, t] of Object.entries(list.totals || {})) if (name === repo || !name.includes("/")) t.pulls = Math.max(0, (t.pulls || 0) - 1);
    }
    const row = state ? null : (this._owned?.repositories || []).find((r) => r.name === repo);
    if (changed && row?.stats?.pulls_count) row.stats.pulls_count -= 1;
    return changed;
  }

  /** Merge the pull request being confirmed, or update its branch (`update`); refused: its row takes the state just read on GitHub. */
  async _mergePull(update = false) {
    const { key, sha } = this._merge || {};
    if (!key || this._merge.busy || !this._gh?.authenticated) return;
    const [scope, repo, n] = key.split("\n");
    const number = Number(n);
    const item = this._mergeList(scope, repo)?.pulls?.find((i) => i.repo === repo && i.number === number);
    if (!item || this._mergeBlocked(item)) {
      // Gone, or blocked since the question: the row says it
      this._merge = null;
      this._renderMerge();
      return;
    }
    this._merge = { key, sha, update, busy: true };
    this._renderMerge();
    let result;
    try {
      result = await this._hass.callWS({ type: `github_card/${update ? "update_branch" : "merge_pull"}`, repo, number, sha });
    } catch (err) {
      result = { ok: false, error: this._errorText(err) };
    }
    if (update && result?.ok) {
      // Its new commit, its checks to wait for: Merge is enabled once they pass (_watchPulls)
      this._applyPull(repo, number, result.pull);
      this._merge = null;
    } else if (result?.ok || result?.error === "closed") {
      this._applyPull(repo, number, null);
      this._merge = null;
    } else {
      if (result?.pull) this._applyPull(repo, number, result.pull);
      this._merge = { key, sha: result?.pull?.sha || sha, update, error: result?.error || "error" };
    }
    this._renderMerge();
    this._mergeFocusLost(() => this._mergeFocus());
  }

  // ── The Merge buttons waiting for their checks ──

  /** The pull requests of the tab shown whose Merge button is disabled, or whose merge was refused: the ones whose
   * checks run first, at most 100. */
  _blockedPulls() {
    const host = this.shadowRoot?.getElementById?.(this._tab);
    const keys = [...(host?.querySelectorAll?.("[data-merge=ask][disabled]") || [])].map((b) => b.dataset.key);
    if (this._merge?.error) keys.unshift(this._merge.key);
    // Dependabot's too: its strip counts them all, in My pull requests as well, which does not list them
    if (this._gh?.authenticated) for (const i of this._botPulls()) if (this._mergeBlocked(i)) keys.push(`handle\n${i.repo}\n${i.number}`);
    const pulls = new Map();
    for (const key of keys) {
      const [scope, repo, n] = key.split("\n");
      const number = Number(n);
      const item = this._mergeList(scope, repo)?.pulls?.find((i) => i.repo === repo && i.number === number);
      const waits = item && this._mergeBlocked(item) === "m_checks_pending" ? 0 : 1;
      const id = `${repo}#${n}`;
      if (!pulls.has(id) || waits < pulls.get(id).waits) pulls.set(id, { waits, repo, number });
    }
    return [...pulls.values()].sort((a, b) => a.waits - b.waits).slice(0, 100).map(({ repo, number, waits }) => ({ repo, number, waits }));
  }

  /** Read them again on GitHub: a button is enabled as soon as the checks pass, without Refresh. */
  async _checkPulls(timer = false) {
    if (!this._hass || this._merge?.busy || this._checking || !["mine", "owned"].includes(this._tab)) return;
    let pulls = this._blockedPulls();
    if (timer && Date.now() - (this._slowChecked || 0) < GITHUB_PANEL_WATCH_SLOW_MS) pulls = pulls.filter((p) => !p.waits);
    else this._slowChecked = Date.now();
    if (!pulls.length) return;
    this._checking = true;
    try {
      // 20 at a time, the most a command takes
      const batches = [];
      for (let i = 0; i < pulls.length; i += 20) batches.push(pulls.slice(i, i + 20));
      const answers = await Promise.all(batches.map((batch) => this._hass.callWS({ type: "github_card/pull_states", pulls: batch.map(({ repo, number }) => ({ repo, number })) })));
      const read = answers.flatMap((a) => a?.pulls || []);
      let changed = false;
      for (const p of read) {
        if (!this._applyPull(p.repo, p.number, p.open ? p.state : null)) continue;
        changed = true;
        // The refusal shown was about its previous state
        if (this._merge?.error && this._merge.key.endsWith(`\n${p.repo}\n${p.number}`)) this._merge = null;
      }
      if (changed && !this._merge?.busy) this._renderMerge();
    } catch (_err) {
      // GitHub or the connection away: the next round reads them
    } finally {
      this._checking = false;
    }
  }

  /** Read them every 30 s while their tab is shown (nothing is asked when no button waits, or in a hidden window). */
  _watchPulls() {
    clearTimeout(this._watchTimer);
    if (!["mine", "owned"].includes(this._tab)) return;
    this._watchTimer = setTimeout(async () => {
      if (!this.isConnected) return;
      if (typeof document === "undefined" || document.visibilityState !== "hidden") await this._checkPulls(true);
      if (this.isConnected) this._watchPulls();
    }, GITHUB_PANEL_WATCH_MS);
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelMerge);
