import { githubPanelEsc, githubPanelIcon, githubPanelKeepView } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";
import { GITHUB_PANEL_WATCH_MS, GITHUB_PANEL_WATCH_SLOW_MS } from "./panel-merge.js";

// Running CI tab: the workflow runs under way or queued of my repositories, the releases first.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelRuns {
  /** The runs under way: followed closely while their tab is open; elsewhere, only whether there are some. */
  async _loadRuns(refresh = false) {
    if (!this._hass) return;
    if (this._runsBusy) {
      // Its tab opened meanwhile: read closely once the answer is there
      this._runsAgain ||= this._tab === "runs";
      return;
    }
    this._runsAt = Date.now();
    this._runsBusy = true;
    if (refresh) this._renderRuns();
    const follow = this._tab === "runs";
    try {
      const answer = await this._hass.callWS({ type: "github_card/runs", refresh, follow });
      this._runs = { ...answer, runs: answer?.runs || [] };
      if (this._runOpen && follow) await this._loadJobs(this._runOpen);
    } catch (err) {
      if (!this._dropped(err)) this._runs = { runs: this._runs?.runs || [], error: this._errorText(err) };
    }
    this._runsBusy = false;
    if (this._runsAgain) {
      this._runsAgain = false;
      if (!follow) return this._loadRuns();
    }
    const host = this.shadowRoot?.getElementById?.("runs");
    if (host) githubPanelKeepView(host, () => this._renderRuns());
    this._updateTabBadges();
  }

  /** Read again while the panel is shown: every 30 s on the tab, every 5 minutes on the others. */
  _watchRuns() {
    clearTimeout(this._runsTimer);
    // From the last read: going from tab to tab does not put it off
    const every = this._tab === "runs" ? GITHUB_PANEL_WATCH_MS : GITHUB_PANEL_WATCH_SLOW_MS;
    const left = Math.max(1000, every - (Date.now() - (this._runsAt || Date.now())));
    this._runsTimer = setTimeout(async () => {
      if (!this.isConnected) return;
      if (typeof document === "undefined" || document.visibilityState !== "hidden") await this._loadRuns();
      else this._runsAt = Date.now();
      if (this.isConnected) this._watchRuns();
    }, left);
  }

  /** The jobs of the unfolded run. */
  async _loadJobs(id) {
    const run = this._runs?.runs?.find((r) => r.id === id);
    if (!run) return;
    try {
      this._runJobs.set(id, await this._hass.callWS({ type: "github_card/run_jobs", repo: run.repo, run: id }));
    } catch (err) {
      if (!this._dropped(err)) this._runJobs.set(id, { jobs: [], error: this._errorText(err) });
    }
  }

  async _cancelRun(id) {
    const run = this._runs?.runs?.find((r) => r.id === id);
    this._runAsk = null;
    if (!run || this._runKill) return;
    this._runKill = id;
    this._renderRuns();
    let result;
    try {
      result = await this._hass.callWS({ type: "github_card/cancel_run", repo: run.repo, run: id });
    } catch (err) {
      result = { ok: false, error: this._errorText(err) };
    }
    this._runKill = null;
    const name = `${run.repo.split("/")[1]} · ${run.workflow}`;
    const error = String(result?.error || "error");
    const why = error === "over" ? this._t("r_over") : /^gh_(missing|not_authenticated)$/.test(error) ? this._t(`c_err_${error}`) : error;
    this._runNote = result?.ok ? { tone: "good", text: `${name}: ${this._t("r_cancelled")}` } : { tone: "bad", text: `${name}: ${why}` };
    if (result?.ok || error === "over") this._runs = { ...this._runs, runs: this._runs.runs.filter((r) => r.id !== id) };
    this._renderRuns();
    this._updateTabBadges();
  }

  /** "3 min 12 s" since `iso`. */
  _runTime(iso) {
    return this._runLength(Math.max(0, Math.round((Date.now() - Date.parse(iso || "")) / 1000)));
  }

  _runLength(s) {
    if (!Number.isFinite(s)) return "";
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    return m < 60 ? `${m} min ${String(s % 60).padStart(2, "0")} s` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
  }

  /** The releases first, then what runs, then what waits; the oldest first. */
  _runRows() {
    const rank = (r) => (r.release ? 0 : 2) + (r.status === "in_progress" ? 0 : 1);
    const keep = { run: (r) => r.status === "in_progress", wait: (r) => r.status !== "in_progress", rel: (r) => r.release }[this._runFilter] || (() => true);
    return (this._runs?.runs || []).filter(keep).sort((a, b) => rank(a) - rank(b) || String(a.started).localeCompare(String(b.started)));
  }

  _jobHtml(j) {
    const esc = githubPanelEsc;
    const [cls, icon] = j.status === "in_progress" ? ["now", "spin"] : j.status !== "completed" ? ["", "clock"] : ["success", "skipped", "neutral"].includes(j.conclusion) ? ["done", "check"] : ["bad", "alert"];
    const step = j.status === "in_progress" ? `${j.step || ""}${j.total ? ` · ${this._t("r_step", { n: Math.min(j.done + 1, j.total), total: j.total })}` : ""}` : j.status === "completed" ? "" : this._t("r_queued");
    return `<div class="job ${cls}">${githubPanelIcon(icon)}<span class="jn">${esc(j.name)}</span><span class="js">${esc(step)}</span><span class="jt">${esc(j.status === "in_progress" ? this._runTime(j.started) : this._runLength(j.seconds ?? NaN))}</span></div>`;
  }

  _jobsHtml(id) {
    const read = this._runJobs.get(id);
    const note = (text) => `<div class="note">${githubPanelEsc(text)}</div>`;
    if (!read) return note(this._t("loading"));
    if (read.error) return note(this._t("error", { error: read.error }));
    return read.jobs.length ? read.jobs.map((j) => this._jobHtml(j)).join("") : note(this._t("r_queued"));
  }

  _runHtml(r) {
    const esc = githubPanelEsc;
    const running = r.status === "in_progress";
    const open = this._runOpen === r.id;
    const [, repo] = String(r.repo).split("/");
    const ref = r.pr ? `<span class="rev warn">${githubPanelIcon("pr")}#${esc(r.pr)}</span>` : `<span class="rev muted" title="${esc(r.branch)}">${githubPanelIcon("branch")}${esc(r.branch)}</span>`;
    const kind = { workflow_dispatch: "r_manual", schedule: "r_schedule", pull_request: "r_pr", push: "r_push" }[r.event];
    const event = kind ? this._t(kind) : r.event;
    const state = this._t(running ? "r_running" : "r_queued");
    const stop = this._gh?.authenticated ? `<button class="act quiet stop" data-run-stop="${esc(r.id)}" title="${esc(this._t("r_cancel"))}" aria-label="${esc(this._t("r_cancel"))}"${this._runKill ? " disabled" : ""}>${githubPanelIcon("close")}<span>${esc(this._t("r_cancel"))}</span></button>` : "";
    const ask = this._runAsk === r.id
      ? `<div class="row confirm" data-run="${esc(r.id)}"><div class="note">${esc(this._t(r.release ? "r_ask_release" : "r_ask", { workflow: r.workflow, repo }))}</div><div class="b"><button class="act quiet" data-run-keep>${esc(this._t("r_keep"))}</button><button class="act bad" data-run-kill="${esc(r.id)}">${esc(this._t("r_cancel_run"))}</button></div></div>`
      : "";
    return `<div class="row${open ? " open" : ""}${r.release ? " rel" : ""}" data-run="${esc(r.id)}"><button class="chev" data-run-open="${esc(r.id)}" aria-expanded="${open}" aria-label="${esc(this._t("details"))}">${githubPanelIcon("chevron")}</button>
        <span class="ic ${running ? "run" : "wait"}" title="${esc(state)}">${githubPanelIcon(running ? "spin" : "clock")}</span>
        <button class="who" data-run-open="${esc(r.id)}"><span class="n">${esc(repo)} · ${esc(r.workflow)}</span><span class="s" title="${esc(r.title)}">${esc(r.title === r.workflow ? event : r.title)}</span></button>
        <span class="rmeta">${r.release ? `<span class="rev info2">${githubPanelIcon("release")}${esc(r.version || this._t("release"))}</span>` : ""}${ref}<span class="rev muted ev">${esc(event)}</span><span class="dur" title="${esc(state)}">${esc(this._runTime(r.started))}</span></span>
        ${stop}<a class="link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="${esc(this._t("open_github"))}" aria-label="${esc(this._t("open_github"))}">${githubPanelIcon("open")}</a></div>${ask}
      ${open ? `<div class="detail jobs" data-run="${esc(r.id)}">${this._jobsHtml(r.id)}</div>` : ""}`;
  }

  _renderRuns() {
    this._syncScene();
    const host = this.shadowRoot?.getElementById?.("runs");
    if (!host) return;
    const esc = githubPanelEsc;
    const all = this._runs?.runs || [];
    const n = (test) => all.filter(test).length;
    const running = n((r) => r.status === "in_progress");
    const filters = [["", "b_f_all", all.length], ["run", "r_running", running], ["wait", "r_queued", all.length - running], ["rel", "r_releases", n((r) => r.release)]]
      .map(([id, key, count]) => `<button class="chip" data-run-filter="${id}" aria-pressed="${id === this._runFilter}">${esc(this._t(key))} <em>${count}</em></button>`)
      .join("");
    const notes = [this._runNote, this._runs?.error && { tone: "bad", text: this._t("items_error", { error: this._runs.error }) }]
      .filter(Boolean)
      .map((x) => `<div class="note ${x.tone}" role="status">${esc(x.text)}</div>`)
      .join("");
    const pill = !this._runs || (this._runs.error && !all.length) ? null : { tone: all.length ? "warn" : "good", text: all.length ? this._t("r_summary", { n: running, m: all.length - running }) : "0" };
    const { rows, pager } = this._page("runs", this._runRows());
    const list = rows.length ? `<div class="rows">${rows.map((r) => this._runHtml(r)).join("")}</div>${pager}` : !this._runs ? `<div class="note">${esc(this._t("loading"))}</div>` : pill ? this._emptyHtml(this._t("r_none")) : "";
    // In place: a run that goes on keeps its spinner turning and the button its focus
    const html = `<div class="card list view">${this._viewHead(this._banner("play", this._t("runs"), pill, this._t("r_sub")), "", "refresh", this._runsBusy)}${notes}
      ${all.length ? `<div class="chips bfilter" role="group">${filters}</div>` : ""}${list}</div>`;
    githubPanelDraw(host, html);
    const redraw = () => githubPanelKeepView(host, () => this._renderRuns());
    const on = (sel, act) => {
      for (const b of host.querySelectorAll(sel)) if (githubPanelUnbound(b, sel)) b.addEventListener("click", () => { act(b.dataset); redraw(); });
    };
    on("[data-run-filter]", (d) => { this._runFilter = d.runFilter; this._firstPage("runs"); });
    on("[data-run-open]", (d) => {
      const id = Number(d.runOpen);
      this._runOpen = this._runOpen === id ? null : id;
      if (this._runOpen) this._loadJobs(id).then(redraw);
    });
    on("[data-run-stop]", (d) => { this._runAsk = Number(d.runStop); this._runNote = null; });
    on("[data-run-keep]", () => { this._runAsk = null; });
    const once = (sel, act) => {
      const b = host.querySelector(sel);
      if (b && githubPanelUnbound(b, sel)) b.addEventListener("click", () => act(b.dataset));
    };
    once("[data-run-kill]", (d) => this._cancelRun(Number(d.runKill)));
    once("[data-action=refresh]", () => this._loadRuns(true));
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelRuns);
