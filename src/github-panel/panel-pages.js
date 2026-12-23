import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// Items per page of the lists of issues and pull requests
const GITHUB_PANEL_PAGE = 20;

// The long lists of issues and pull requests, one page at a time (the lists are loaded whole: turning a page asks
// GitHub nothing; the counts and "Copy the links" are about every item).
// Its methods join GitHubPanel (githubPanelMixin), like each tab's.
class GitHubPanelPages {
  /** The items of the current page of the list `key`, the position of the first one, and the pager under them (empty
   * when everything fits on a page). The page is brought back in range when the list got shorter. */
  _page(key, items) {
    const last = Math.max(0, Math.ceil(items.length / GITHUB_PANEL_PAGE) - 1);
    const page = Math.min(this._pages.get(key) || 0, last);
    const from = page * GITHUB_PANEL_PAGE;
    const rows = items.slice(from, from + GITHUB_PANEL_PAGE);
    if (!last) return { rows, from, pager: "" };
    const esc = githubPanelEsc;
    const range = esc(this._t("pg_range", { from: this._nf(false).format(from + 1), to: this._nf(false).format(from + rows.length), total: this._nf(false).format(items.length) }));
    const button = (dir, to, label) =>
      `<button class="act quiet pg ${dir}" data-page="${esc(key)}" data-to="${to}" title="${esc(this._t(label))}" aria-label="${esc(this._t(label))}"${to < 0 || to > last ? " disabled" : ""}>${githubPanelIcon("chevron")}</button>`;
    return { rows, from, pager: `<nav class="pager" aria-label="${range}">${button("prev", page - 1, "pg_prev")}<span role="status">${range}</span>${button("next", page + 1, "pg_next")}</nav>` };
  }

  /** The lists back to their first page (the repository filter changed). */
  _firstPage(...keys) {
    for (const key of keys) this._pages.delete(key);
  }

  _pageClick(ev) {
    const button = ev.target?.closest?.("[data-page]");
    if (!button || button.disabled) return;
    const { page: key, to } = button.dataset;
    const dir = button.classList.contains("prev") ? "prev" : "next";
    this._pages.set(key, Number(to));
    if (key === "issues" || key === "pulls") this._renderItems(key);
    else if (key === "mine") this._renderMine();
    else if (key.startsWith("my-")) this._renderMyIssues();
    else this._renderOwned();
    // The focus stays on the pager, and the list shows from its first row
    const buttons = [...(this.shadowRoot.querySelectorAll?.("[data-page]") || [])].filter((b) => b.dataset.page === key && !b.disabled);
    const again = buttons.find((b) => b.classList.contains(dir)) || buttons[0];
    again?.focus?.({ preventScroll: true });
    const list = again?.closest?.(".rsec, .card");
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelPages);
