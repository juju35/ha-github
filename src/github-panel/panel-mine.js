import { githubPanelEsc, githubPanelIcon, githubPanelKeepView } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// My pull requests tab: the open pull requests you authored, in any repository.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelMine {
  // ── My pull requests tab ──

  // Load my open pull requests (any repository), for the tab and its badge: when the panel opens, then with To handle
  // (the server caches them for a few minutes); the Refresh button (refresh=true) asks GitHub again.
  async _loadMine(refresh = false) {
    if (!this._hass || (this._mineBusy && !refresh)) return;
    this._mineBusy = true;
    this._renderMine();
    const former = this._mine;
    try {
      this._mine = await this._hass.callWS({ type: "github_card/mine", refresh });
    } catch (err) {
      this._mine = this._dropped(err) ? former : { pulls: [], error: this._errorText(err) };
    }
    // Not read this time, or only a part of what was: the former list stays, with why (a former part gives way to a new one)
    const { error, fetched_at: read, partial } = this._mine || {};
    if (error && former?.fetched_at && (!read || (partial && !former.partial))) this._mine = { ...former, error };
    this._mineBusy = false;
    this._renderMine();
    this._updateTabBadges();
  }


  _renderMine() {
    this._syncScene();
    const host = this.shadowRoot?.getElementById?.("mine");
    if (!host) return;
    githubPanelKeepView(host, () => this._drawMine(host));
  }

  _drawMine(host) {
    const esc = githubPanelEsc;
    const head = (pill, sub, action, tools = "") => this._viewHead(this._banner("pr", this._t("mine"), pill, sub), tools, action, this._mineBusy);
    // Not opened yet, or the fetch is in flight: show loading.
    if (!this._mine || this._mine.pending || (this._mineBusy && !this._mine.pulls)) {
      host.innerHTML = `<div class="card list view">${head(null, this._t("loading"))}</div>`;
      return;
    }
    const pulls = this._mine.pulls || [];
    const { rows, pager } = this._page("mine", pulls);
    const bot = this._botHtml();
    const { error, partial } = this._mine;
    const why = partial ? `${this._t("mine_partial")}${error ? ` (${error})` : ""}` : error && this._t("items_error", { error });
    const note = why ? `<div class="note ${partial ? "warn" : "bad"}" role="status">${esc(why)}</div>` : "";
    // Never read: how many there are is unknown
    const unread = error && !this._mine.fetched_at;
    const pill = unread ? null : { tone: error ? "bad" : pulls.length ? "" : "muted", text: this._t("open_n", { n: pulls.length }) };
    const copy = pulls.length
      ? `<button class="act quiet" data-action="copy-mine">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>`
      : "";
    host.innerHTML = `
      <div class="card list view">${head(pill, this._fetchedLine(this._mine), "refresh", copy)}${note}${bot}
        ${pulls.length ? `<div class="rows">${rows.map((i) => this._pullHtml(i, "mine", true)).join("")}</div>${pager}` : unread ? "" : this._emptyHtml(this._t("no_mine"))}
      </div>`;
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => {
      this._loadMine(true);
      this._loadOwnedTodo(true);
    });
    host.querySelector("[data-action=copy-mine]")?.addEventListener("click", (ev) => this._copyLinks(this._mine?.pulls || [], ev.currentTarget));
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelMine);
