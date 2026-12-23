import { githubPanelEsc, githubPanelIcon, githubPanelKeepView } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// My issues tab: every open issue of all my repositories (followed or not), most recently updated first — the
// issues of To handle of My repositories (the same GitHub search, cached by the integration), on their own tab.
// Under them, the closed issues commented after their closing (by someone else): marked read, one stays hidden until
// a newer comment comes (the integration keeps the marks).
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelMyIssues {
  // ── My issues tab ──

  /** The open issues of my repositories, newest first. */
  _myIssues() {
    const issues = [...(this._ownedTodo?.issues || [])];
    return issues.sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || "")));
  }

  /** The closed issues commented after closing, the ones not read yet first-class (the read ones when shown). */
  _closedCommented(read = false) {
    return (this._ownedTodo?.closed || []).filter((i) => Boolean(i.read) === read);
  }

  _closedHtml() {
    const esc = githubPanelEsc;
    const unread = this._closedCommented();
    const read = this._closedCommented(true);
    if (!unread.length && !read.length) return "";
    const rows = (list, isRead) => {
      const page = this._page(isRead ? "my-closed-read" : "my-closed", list);
      return page.rows.map((i, k) => {
        const n = page.from + k; // its position in the whole list
        const comment = i.comment || {};
        const shown = { ...i, author: "", updated: null,
          url: comment.url || i.url, note: this._t("commented_after_close", { author: comment.author || "?", when: this._ago(comment.at) }) };
        const label = this._t(isRead ? "mark_unread" : "mark_read");
        return `<div class="crow${isRead ? " dim" : ""}">${this._itemHtml(shown, "closed")}
          <button class="rd" data-closed="${isRead ? "read" : "unread"}" data-n="${n}" title="${esc(label)}" aria-label="${esc(label)}">${githubPanelIcon(isRead ? "eye" : "eyeoff")}</button></div>`;
      }).join("") + page.pager;
    };
    const toggle = read.length
      ? `<button class="act quiet" data-action="closed-show-read">${githubPanelIcon(this._showRead ? "eyeoff" : "eye")}${esc(this._t(this._showRead ? "hide_read" : "show_read", { n: read.length }))}</button>`
      : "";
    const body = unread.length ? rows(unread, false) : `<div class="note">${esc(this._t("no_closed_comments"))}</div>`;
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("closed_comments"))}${unread.length ? ` · ${unread.length}` : ""}</h2><span class="grow"></span>${toggle}</div>
        <div class="rows">${body}${this._showRead ? rows(read, true) : ""}</div>
      </div>`;
  }

  /** Mark a closed issue read up to its latest comment, or unread: shown at once, saved by the integration. */
  async _markClosed(item, read) {
    item.read = read;
    this._renderMyIssues();
    this._updateTabBadges();
    try {
      await this._hass.callWS({ type: "github_card/closed_read", issue: item.id, at: read ? item.comment?.at || null : null });
    } catch (_err) {
      item.read = !read;
      this._renderMyIssues();
      this._updateTabBadges();
    }
  }

  /** The read marks changed (on this device or another): each closed issue read up to its latest comment or not. */
  _applyClosedMarks(marks) {
    const closed = this._ownedTodo?.closed;
    if (!closed?.length) return;
    for (const item of closed) item.read = String(marks?.[item.id] || "") >= String(item.comment?.at || "");
    this._renderMyIssues();
    this._updateTabBadges();
  }

  _renderMyIssues() {
    this._syncScene();
    const host = this.shadowRoot?.getElementById?.("myissues");
    if (!host) return;
    githubPanelKeepView(host, () => this._drawMyIssues(host));
  }

  _drawMyIssues(host) {
    const esc = githubPanelEsc;
    const t = this._ownedTodo;
    const top = (pill, sub, body) => `<div class="card top">${this._banner("issue", this._t("myissues"), pill, sub)}<div class="cbody">${body}</div></div>`;
    if (!t || t.busy) {
      host.innerHTML = top(null, this._t("loading"), "");
      return;
    }
    const issues = this._myIssues();
    const { rows, pager } = this._page("my-issues", issues);
    const notes = t.error ? `<div class="note bad" role="status">${esc(this._t("items_error", { error: t.error }))}</div>` : "";
    const copy = issues.length
      ? `<button class="act quiet" data-action="copy-myissues">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>`
      : "";
    host.innerHTML = `
      ${top({ tone: t.error ? "bad" : issues.length ? "" : "muted", text: this._t("open_n", { n: issues.length }) }, this._fetchedLine(t),
        `<div class="chips"><span class="grow"></span><button class="act quiet" data-action="myissues-refresh">${githubPanelIcon("refresh")}${esc(this._t("refresh"))}</button></div>${notes}`)}
      <div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("open_n", { n: issues.length }))}</h2><span class="grow"></span>${issues.length ? this._aiButton("issues", this._t("ai_issues")) : ""}${copy}</div>${this._aiSheetHtml("issues")}
        <div class="rows">${issues.length ? rows.map((i) => this._itemHtml(i, "issues")).join("") : `<div class="note">${esc(this._t("no_myissues"))}</div>`}</div>${pager}
      </div>
      ${this._closedHtml()}`;
    host.querySelector("[data-action=myissues-refresh]")?.addEventListener("click", () => this._loadOwnedTodo(true));
    host.querySelector("[data-action=closed-show-read]")?.addEventListener("click", () => {
      this._showRead = !this._showRead;
      this._renderMyIssues();
    });
    for (const button of host.querySelectorAll("button[data-closed]")) {
      button.addEventListener("click", () => {
        const isRead = button.dataset.closed === "read";
        const item = this._closedCommented(isRead)[Number(button.dataset.n)];
        if (item) this._markClosed(item, !isRead);
      });
    }
    host.querySelector("[data-action=copy-myissues]")?.addEventListener("click", (ev) => this._copyLinks(this._myIssues(), ev.currentTarget));
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelMyIssues);
