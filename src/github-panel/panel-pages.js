import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// Items per page of the long lists of issues and pull requests, to choose under them (0: all); the first one by default
const GITHUB_PANEL_PAGE_SIZES = [20, 50, 100, 0];

// The long lists of issues and pull requests, one page at a time (the lists are loaded whole: turning a page asks
// GitHub nothing; the counts and "Copy the links" are about every item).
// Its methods join GitHubPanel (githubPanelMixin), like each tab's.
class GitHubPanelPages {
  /** The number of items per page chosen (one choice for every list, kept by the browser); Infinity: all. */
  _pageSize() {
    if (this._perPage === undefined) {
      this._perPage = GITHUB_PANEL_PAGE_SIZES[0];
      try {
        const saved = localStorage.getItem("github_card.page_size");
        if (saved !== null && GITHUB_PANEL_PAGE_SIZES.includes(Number(saved))) this._perPage = Number(saved);
      } catch (_err) {
        // no storage: the default
      }
    }
    return this._perPage || Infinity;
  }

  /** The items of the current page of the list `key`, the position of the first one, and the pager under them (empty
   * when everything fits on the smallest page). `_pages` holds the position of an item of the page, so that another
   * number per page stays around it; it is brought back in range when the list got shorter. */
  _page(key, items) {
    if (items.length <= GITHUB_PANEL_PAGE_SIZES[0]) return { rows: items, from: 0, pager: "" };
    const size = this._pageSize();
    const all = size >= items.length;
    const at = Math.min(this._pages.get(key) || 0, items.length - 1);
    const from = all ? 0 : at - (at % size);
    const rows = all ? items : items.slice(from, from + size);
    const esc = githubPanelEsc;
    const nf = (n) => this._nf(false).format(n);
    const span = this._t("pg_range", { from: nf(from + 1), to: nf(from + rows.length), total: nf(items.length) });
    const page = all ? "" : ` · ${this._t("pg_page", { n: nf(from / size + 1), total: nf(Math.ceil(items.length / size)) })}`;
    const range = esc(`${span}${page}`);
    const button = (dir, to, label) =>
      `<button class="act quiet pg ${dir}" data-page="${esc(key)}" data-to="${to}" title="${esc(this._t(label))}" aria-label="${esc(this._t(label))}"${to < 0 || to >= items.length ? " disabled" : ""}>${githubPanelIcon("chevron")}</button>`;
    const sizes = GITHUB_PANEL_PAGE_SIZES.map(
      (n) => `<option value="${n}"${n === this._perPage ? " selected" : ""}>${esc(n ? this._t("pg_size", { n }) : this._t("pg_all"))}</option>`,
    ).join("");
    const label = esc(this._t("pg_size_label"));
    return {
      rows,
      from,
      pager: `<nav class="pager" aria-label="${range}">${all ? "" : button("prev", from - size, "pg_prev")}<span role="status">${range}</span>${all ? "" : button("next", from + size, "pg_next")}
        <select class="pgs" data-size="${esc(key)}" title="${label}" aria-label="${label}">${sizes}</select></nav>`,
    };
  }

  /** Another number of items per page: every list takes it, each around the items it was showing. */
  _pageSizeChange(ev) {
    const select = ev.target?.closest?.("select[data-size]");
    if (!select) return;
    this._perPage = Number(select.value);
    try {
      localStorage.setItem("github_card.page_size", select.value);
    } catch (_err) {
      // no storage: the choice lasts until the page is left
    }
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderMine();
    this._renderMyIssues();
    this._renderOwned();
    this._renderRuns();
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
    else if (key === "runs") this._renderRuns();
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
