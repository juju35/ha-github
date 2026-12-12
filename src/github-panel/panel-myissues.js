import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// My issues tab: every open issue of all my repositories (followed or not), most recently updated first — the
// issues of To handle of My repositories (the same GitHub search, cached by the integration), on their own tab.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelMyIssues {
  // ── My issues tab ──

  /** The open issues of my repositories, newest first. */
  _myIssues() {
    const issues = [...(this._ownedTodo?.issues || [])];
    return issues.sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || "")));
  }

  _renderMyIssues() {
    const host = this.shadowRoot?.getElementById?.("myissues");
    if (!host) return;
    const esc = githubPanelEsc;
    const t = this._ownedTodo;
    const top = (pill, sub, body) => `<div class="card top">${this._banner("issue", this._t("myissues"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!t || t.busy) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const issues = this._myIssues();
    const notes = t.error ? `<div class="note bad" role="status">${esc(this._t("items_error", { error: t.error }))}</div>` : "";
    const copy = issues.length
      ? `<button class="act quiet" data-action="copy-myissues">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>`
      : "";
    host.innerHTML = `
      ${top({ tone: t.error ? "bad" : issues.length ? "" : "muted", text: this._t("open_n", { n: issues.length }) }, this._fetchedLine(t),
        `<div class="chips"><span class="grow"></span><button class="act quiet" data-action="myissues-refresh">${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("open_n", { n: issues.length }))}</h2><span class="grow"></span>${copy}</div>
        <div class="rows">${issues.length ? issues.map((i) => this._itemHtml(i, "issues")).join("") : `<div class="note">${esc(this._t("no_myissues"))}</div>`}</div>
      </div>`;
    host.querySelector("[data-action=myissues-refresh]")?.addEventListener("click", () => this._loadOwnedTodo(true));
    host.querySelector("[data-action=copy-myissues]")?.addEventListener("click", (ev) => this._copyLinks(this._myIssues(), ev.currentTarget));
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelMyIssues);
