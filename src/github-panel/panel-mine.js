import { githubPanelEsc, githubPanelIcon, githubPanelKeepView } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// My pull requests tab: the open pull requests you authored, in any repository.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelMine {
  // ── My pull requests tab ──

  // Load my open pull requests (any repository). The server caches them for a few minutes; the first open of the
  // tab fetches them, the Refresh button (refresh=true) asks GitHub again.
  async _loadMine(refresh = false) {
    if (!this._hass) return;
    this._mineBusy = true;
    this._renderMine();
    const former = this._mine;
    try {
      this._mine = await this._hass.callWS({ type: "github_card/mine", refresh });
    } catch (err) {
      this._mine = { pulls: [], error: this._errorText(err) };
    }
    // Not read this time: the former list stays, with why
    if (this._mine.error && former?.fetched_at) this._mine = { ...former, error: this._mine.error };
    this._mineBusy = false;
    this._renderMine();
  }


  _renderMine() {
    this._syncScene();
    const host = this.shadowRoot?.getElementById?.("mine");
    if (!host) return;
    githubPanelKeepView(host, () => this._drawMine(host));
  }

  _drawMine(host) {
    const esc = githubPanelEsc;
    const top = (pill, sub, body) => `<div class="card top">${this._banner("pr", this._t("mine"), pill, sub)}<div class="cbody">${body}</div></div>`;
    // Not opened yet, or the fetch is in flight: show loading.
    if (!this._mine || this._mine.pending || (this._mineBusy && !this._mine.pulls)) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const pulls = this._mine.pulls || [];
    const { rows, pager } = this._page("mine", pulls);
    const bot = this._botHtml();
    const notes = [];
    if (this._mine.error) notes.push(`<div class="note bad" role="status">${esc(this._t("items_error", { error: this._mine.error }))}</div>`);
    host.innerHTML = `
      ${top({ tone: this._mine.error ? "bad" : pulls.length ? "" : "muted", text: this._t("open_n", { n: pulls.length }) }, this._fetchedLine(this._mine),
        `<div class="chips"><span class="grow"></span><button class="act quiet" data-action="refresh"${this._mineBusy ? " disabled" : ""}>${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes.join("")}`)}
      ${bot ? `<div class="card list">${bot}</div>` : ""}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("open_n", { n: pulls.length }))}</h2></div>
        <div class="rows">${pulls.length ? rows.map((i) => this._pullHtml(i, "mine", true)).join("") : `<div class="note">${esc(this._t("no_mine"))}</div>`}</div>${pager}
      </div>`;
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => {
      this._loadMine(true);
      this._loadOwnedTodo(true);
    });
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelMine);
