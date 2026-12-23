import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// The answers of github_card/merge_pull with a text of their own (any other one is gh's message)
const GITHUB_PANEL_MERGE_ERRORS = ["closed", "permission", "draft", "conflicts", "checks_failing", "checks_pending", "moved", "blocked", "unknown"];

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
    const row = this._itemHtml(item, "pulls", hideAuthor, hideRepo);
    if (!this._gh?.authenticated || !item.can_merge || !item.sha) return row;
    const esc = githubPanelEsc;
    const key = `${scope}\n${item.repo}\n${item.number}`;
    const m = this._merge?.key === key ? this._merge : null;
    const blocked = this._mergeBlocked(item);
    const under = m && !m.busy ? this._mergeAskHtml(item, m, blocked) : "";
    const title = esc(this._t(blocked || "m_merge"));
    const button = under
      ? ""
      : `<button class="act mg" data-merge="ask" data-key="${esc(key)}" title="${title}" aria-label="${title}"${blocked || this._merge?.busy ? " disabled" : ""}>${githubPanelIcon("merge")}<span>${esc(this._t(m?.busy ? "m_merging" : "m_merge"))}</span></button>`;
    return `<div class="mrow${under ? " asking" : ""}"><div class="crow">${row}${button}</div>${under}</div>`;
  }

  /** Under the row: the confirmation, or why the merge was refused (with Merge again when nothing blocks it now). */
  _mergeAskHtml(item, m, blocked) {
    const esc = githubPanelEsc;
    const changes = item.review === "CHANGES_REQUESTED";
    const why = (e) => (GITHUB_PANEL_MERGE_ERRORS.includes(e) ? this._t(`m_${e}`) : /^gh_(missing|not_authenticated)$/.test(e) ? this._t(`c_err_${e}`) : e);
    const text = m.error
      ? `<div class="note bad" role="alert">${esc(this._t("m_failed", { error: why(m.error) }))}</div>`
      : `<div class="note"><b>${esc(this._t("m_confirm", { number: item.number, base: item.base || "main" }))}</b> ${esc(this._t(`m_method_${item.method || "merge"}`))}</div>${changes ? `<div class="note warn">${esc(this._t("m_changes"))}</div>` : ""}`;
    const go = blocked ? "" : `<button class="act mgo" data-merge="go">${githubPanelIcon("merge")}${esc(this._t("m_merge"))}</button>`;
    return `<div class="mask${m.error || changes ? " warn" : ""}"><div class="mtext">${text}</div>
        <div class="b"><button class="act quiet" data-merge="cancel">${esc(this._t("cancel"))}</button>${go}</div></div>`;
  }

  /** The Merge, Cancel and confirmed Merge buttons (one listener for every list). */
  _mergeClick(ev) {
    const button = ev.target?.closest?.("[data-merge]");
    if (!button || button.disabled || this._merge?.busy) return;
    if (button.dataset.merge === "go") {
      this._mergePull();
      return;
    }
    this._merge = button.dataset.merge === "ask" ? { key: button.dataset.key } : null;
    this._renderMerge();
    if (this._merge) this.shadowRoot.querySelector?.("[data-merge=cancel]")?.focus?.({ preventScroll: true });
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

  /** Merge the pull request being confirmed; refused: its row takes the state just read on GitHub. */
  async _mergePull() {
    const { key } = this._merge || {};
    if (!key || this._merge.busy || !this._gh?.authenticated) return;
    const [, repo, n] = key.split("\n");
    const same = (i) => i.repo === repo && String(i.number) === n;
    const item = this._mergeLists().flatMap((l) => l.pulls).find(same);
    if (!item || this._mergeBlocked(item)) return;
    this._merge = { key, busy: true };
    this._renderMerge();
    let result;
    try {
      result = await this._hass.callWS({ type: "github_card/merge_pull", repo, number: item.number, sha: item.sha });
    } catch (err) {
      result = { ok: false, error: this._errorText(err) };
    }
    if (result?.ok || result?.error === "closed") {
      for (const list of this._mergeLists()) {
        const left = list.pulls.filter((i) => !same(i));
        if (left.length === list.pulls.length) continue;
        list.pulls = left;
        // The counts, per repository or for the whole account (To handle)
        for (const [name, t] of Object.entries(list.totals || {})) if (name === repo || !name.includes("/")) t.pulls = Math.max(0, (t.pulls || 0) - 1);
      }
      const row = (this._owned?.repositories || []).find((r) => r.name === repo);
      if (row?.stats?.pulls_count) row.stats.pulls_count -= 1;
      this._merge = null;
    } else {
      if (result?.pull) for (const list of this._mergeLists()) for (const i of list.pulls.filter(same)) Object.assign(i, result.pull);
      this._merge = { key, error: result?.error || "error" };
    }
    this._renderMerge();
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelMerge);
