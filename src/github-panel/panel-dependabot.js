import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// The open Dependabot pull requests of my repositories, merged together: a strip in To handle (My repositories) and
// in My pull requests, which does not list them (they are Dependabot's, not mine). One after the other, with the
// commands of the Merge button: each is read again on GitHub right before, and refused for the same reasons.
// Its methods join GitHubPanel (githubPanelMixin), like each tab's.
class GitHubPanelDependabot {
  /** The open Dependabot pull requests of my repositories that I may merge. */
  _botPulls() {
    return (this._ownedTodo?.pulls || []).filter((i) => i.dependabot && i.can_merge && i.sha);
  }

  /** What merging all does now: `merge` the ready ones, `update` one behind per repository — merging it puts the others
   * behind again, so rebasing them too would only run their checks for nothing —, none where one runs its checks. */
  _botPlan() {
    const plan = { merge: [], update: [], behind: 0, running: 0, blocked: 0 };
    const pulls = this._botPulls();
    const busy = new Set(pulls.filter((i) => this._mergeBlocked(i) === "m_checks_pending").map((i) => i.repo));
    for (const i of pulls) {
      const why = this._mergeBlocked(i);
      if (why) plan[why === "m_checks_pending" ? "running" : "blocked"] += 1;
      else if (!i.behind) plan.merge.push(i);
      else {
        plan.behind += 1;
        if (!busy.has(i.repo)) plan.update.push(i);
        busy.add(i.repo);
      }
    }
    return plan;
  }

  _botHtml() {
    const pulls = this._botPulls();
    const b = this._bot || {};
    if (!this._gh?.authenticated || (!pulls.length && !b.step)) return "";
    const esc = githubPanelEsc;
    const plan = this._botPlan();
    const n = plan.merge.length + plan.update.length;
    // Only branches to update: the button says so
    const only = !plan.merge.length && plan.update.length ? "_update" : "";
    const icon = githubPanelIcon(only ? "refresh" : "merge");
    const up = only ? " up" : "";
    const pill = (tone, key, count) => (count ? `<span class="rev ${tone}">${esc(this._t(key, { n: count }))}</span>` : "");
    let side = pulls.length
      ? `<button class="act mg botgo${up}" data-bot="ask"${n && !this._merge?.busy ? "" : " disabled"}>${icon}<span>${esc(this._t(`bot_all${only}`, { n }))}</span></button>`
      : "";
    let under = "";
    if (b.step === "ask") {
      side = "";
      const hint = plan.update.length && !only ? ` ${this._t("bot_behind_hint", { n: plan.update.length })}` : "";
      const go = n ? `<button class="act mgo${up}" data-bot="go">${icon}${esc(this._t(`bot_go${only}`))}</button>` : "";
      under = `<div class="mask"><div class="mtext"><div class="note"><b>${esc(this._t(`bot_confirm${only}`, { n }))}</b> ${esc(this._t(only ? "m_method_update" : "bot_check"))}${esc(hint)}</div></div>
        <div class="b"><button class="act quiet" data-bot="cancel">${esc(this._t("cancel"))}</button>${go}</div></div>`;
    } else if (b.step === "run") {
      side = `<button class="act quiet" data-bot="stop"${b.stop ? " disabled" : ""}>${esc(this._t("bot_stop"))}</button>`;
      under = `<div class="mask bot"><div class="mtext"><div class="note" role="status"><b>${b.done} / ${b.total}</b><span>${esc(b.current)}</span></div>
        <div class="bprog" role="progressbar" aria-valuemin="0" aria-valuemax="${b.total}" aria-valuenow="${b.done}"><i style="width:${Math.round((b.done / b.total) * 100)}%"></i></div></div></div>`;
    } else if (b.step === "done") {
      const line = (tone, name, text) => `<div class="note ${tone}">${githubPanelIcon(name)}<span>${esc(text)}</span></div>`;
      const lines = [
        b.merged ? line("good", "check", this._t("bot_merged", { n: b.merged })) : "",
        b.updated ? line("warn", "refresh", this._t("bot_updated", { n: b.updated })) : "",
        b.left ? line("", "pr", this._t("bot_left", { n: b.left })) : "",
        ...b.failed.map((f) => line("bad", "alert", `${f.repo} #${f.number} — ${this._mergeWhy(f.error, f.base)}`)),
      ].join("");
      under = `<div class="mask bot"><div class="mtext" role="status">${lines}</div>
        <div class="b"><button class="act quiet" data-bot="cancel">${esc(this._t("bot_close"))}</button></div></div>`;
    }
    return `<div class="mrow botrow${under ? " asking" : ""}"><div class="crow"><div class="row"><span class="ic blue">${githubPanelIcon("bot")}</span>
      <div class="who"><span class="n">Dependabot · ${pulls.length}</span><span class="s">${esc(this._t("bot_repos", { n: new Set(pulls.map((i) => i.repo)).size }))}</span></div>
      <span class="cnt">${pill("good", "bot_ready", plan.merge.length)}${pill("warn", "bot_behind", plan.behind)}${pill("warn", "bot_running", plan.running)}${pill("bad", "bot_blocked", plan.blocked)}</span></div>${side}</div>${under}</div>`;
  }

  /** Its Merge all, Cancel (or Close), confirmed Merge all and Stop buttons. */
  _botClick(ev) {
    const button = ev.target?.closest?.("[data-bot]");
    if (!button || button.disabled) return;
    const what = button.dataset.bot;
    if (what === "stop") {
      if (this._bot) this._bot.stop = true;
      this._renderMerge();
      return;
    }
    if (this._merge?.busy) return;
    if (what === "go") {
      this._botRun();
      return;
    }
    this._merge = null;
    this._bot = what === "ask" ? { step: "ask" } : null;
    this._renderMerge();
    this._botFocus();
  }

  _botFocus() {
    const host = this.shadowRoot.getElementById?.(this._tab);
    (host?.querySelector?.("[data-bot=cancel]") || host?.querySelector?.("[data-bot]:not([disabled])") || this.shadowRoot.getElementById?.(`tabbtn-${this._tab}`))?.focus?.({ preventScroll: true });
  }

  /** Merge the ready ones, then update one behind per repository. A refusal is noted and the next one follows; Stop
   * ends it after the current one. */
  async _botRun() {
    if (this._merge?.busy || !this._gh?.authenticated) return;
    const plan = this._botPlan();
    // What was shown when it was confirmed: a commit pushed meanwhile is refused
    const step = (update) => (i) => ({ repo: i.repo, number: i.number, sha: i.sha, base: i.base || "main", update });
    const queue = [...plan.merge.map(step(false)), ...plan.update.map(step(true))];
    if (!queue.length) return;
    const b = (this._bot = { step: "run", done: 0, total: queue.length, current: "", merged: 0, updated: 0, left: 0, failed: [], stop: false });
    // The other Merge buttons wait meanwhile
    this._merge = { key: "dependabot", busy: true };
    const updating = new Set();
    for (const p of queue) {
      if (b.stop) break;
      b.current = `${p.repo} #${p.number}`;
      this._renderMerge();
      let result = p.update ? null : await this._botCall("merge_pull", p);
      const behind = p.update || result?.error === "behind";
      if (behind && updating.has(p.repo)) {
        // Behind since another one of its repository was merged: after the one being updated
        if (result?.pull) this._applyPull(p.repo, p.number, result.pull);
        b.left += 1;
      } else {
        if (behind) {
          updating.add(p.repo);
          result = await this._botCall("update_branch", p);
        }
        if (result.ok) b[behind ? "updated" : "merged"] += 1;
        else if (result.error !== "closed") b.failed.push({ ...p, error: result.error || "error" });
        const gone = (result.ok && !behind) || result.error === "closed";
        if (gone || result.pull) this._applyPull(p.repo, p.number, gone ? null : result.pull);
      }
      b.done += 1;
    }
    b.step = "done";
    this._merge = null;
    this._renderMerge();
    this._mergeFocusLost(() => this._botFocus());
  }

  async _botCall(command, { repo, number, sha }) {
    try {
      return (await this._hass.callWS({ type: `github_card/${command}`, repo, number, sha })) || { ok: false };
    } catch (err) {
      return { ok: false, error: this._errorText(err) };
    }
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelDependabot);
