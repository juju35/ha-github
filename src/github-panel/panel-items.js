import { githubPanelEsc, githubPanelIcon, githubPanelKeepView } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// Issues and Pull requests tabs: the open items of the followed repositories, the repository filter, the copy of
// their links.
// Its methods join GitHubPanel (githubPanelMixin): the panel stays one element, split per tab for reading.
class GitHubPanelItems {
  // ── Issues and Pull requests tabs ──

  /** Open issues or pull requests across the followed repositories, for the tab badge; null for other tabs or before loading. */
  _tabCount(tab) {
    if (tab === "runs") return this._runs?.runs?.length || null;
    if (tab === "branches") return this._branches?.fetched_at ? this._branchOld().length : null;
    if (tab === "mine") return this._mine?.fetched_at ? this._mine.pulls.length : null;
    // My repositories: the open pull requests of others (its To handle); My issues: the open issues — of all my
    // repositories, To handle's counts
    if (tab === "owned" || tab === "myissues") {
      const t = this._ownedTodo;
      if (!t || t.busy || (t.error && !t.fetched_at)) return null;
      const key = tab === "owned" ? "pulls" : "issues";
      const open = Object.values(t.totals || {}).reduce((n, c) => n + (c[key] || 0), 0);
      // My issues: the closed issues with an unread comment after closing too
      return tab === "myissues" ? open + (t.closed || []).filter((i) => !i.read).length : open;
    }
    if (tab !== "issues" && tab !== "pulls") return null;
    if (!this._items || this._items.error) return null;
    return Object.values(this._items.totals || {}).reduce((n, t) => n + (t[tab] || 0), 0);
  }

  /** Refresh the open-count badge on the tabs that have one, after their items
   * load. */
  _updateTabBadges() {
    const root = this.shadowRoot;
    if (!root) return;
    for (const tab of ["owned", "runs", "myissues", "mine", "issues", "pulls", "branches"]) {
      const button = root.getElementById?.(`tabbtn-${tab}`);
      if (!button) continue;
      const count = this._tabCount(tab);
      let badge = button.querySelector(".badge");
      if (count) {
        if (!badge) {
          badge = document.createElement("span");
          badge.className = "badge";
          badge.setAttribute("aria-hidden", "true");
          button.appendChild(badge);
        }
        badge.textContent = String(count);
      } else if (badge) {
        badge.remove();
      }
    }
  }

  // The Refresh button: query GitHub now (out of the poller's cycle). The fresh items come back both as the
  // result and, because the server dispatches an update, through the items subscription.
  async _refreshItems() {
    const former = this._items;
    this._itemsBusy = true;
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    try {
      this._items = await this._hass.callWS({ type: "github_card/items", refresh: true });
    } catch (err) {
      this._items = this._dropped(err) ? former : { issues: [], pulls: [], totals: {}, error: this._errorText(err) };
    }
    // Not read this time: the former lists stay, with why
    if (this._items?.error && former?.fetched_at) this._items = { ...former, error: this._items.error };
    this._itemsBusy = false;
    this._renderItems("issues");
    this._renderItems("pulls");
    this._renderHandle();
    this._updateTabBadges();
  }

  /** "3 days ago" in the panel's language. */
  _ago(iso) {
    const seconds = (Date.parse(iso) - Date.now()) / 1000;
    if (!Number.isFinite(seconds)) return "";
    const steps = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
    const [unit, size] = steps.find(([, n]) => Math.abs(seconds) >= n) || ["second", 1];
    return this._rtf().format(Math.round(seconds / size), unit);
  }

  /** The number formatter of the panel's language, compact (1,8 k) or full (1 840), made once per language: creating
   * one costs about 100 times formatting with it, and the counters are formatted on every state update. */
  _nf(compact) {
    const key = `${this._lang()}|${compact ? "c" : "f"}`;
    this._formatters ||= new Map();
    let f = this._formatters.get(key);
    if (!f) {
      const options = compact ? { notation: "compact", maximumFractionDigits: 1 } : undefined;
      try {
        f = new Intl.NumberFormat(this._lang(), options);
      } catch (_err) {
        f = new Intl.NumberFormat("en", options);
      }
      this._formatters.set(key, f);
    }
    return f;
  }

  /** The relative time formatter of the panel's language ("3 hours ago"), made once per language. */
  _rtf() {
    const key = `${this._lang()}|rt`;
    this._formatters ||= new Map();
    let f = this._formatters.get(key);
    if (!f) {
      try {
        f = new Intl.RelativeTimeFormat(this._lang(), { numeric: "auto" });
      } catch (_err) {
        f = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
      }
      this._formatters.set(key, f);
    }
    return f;
  }

  // `hideAuthor`: the My pull requests tab, where every pull request is the viewer's own, so "by me" is noise.

  _itemHtml(item, kind, hideAuthor = false, hideRepo = false) {
    const row = this._itemRowHtml(item, kind, hideAuthor, hideRepo);
    const linked = this._linkedHtml(item, kind);
    return linked ? `<div class="irow">${row}${linked}</div>` : row;
  }

  _itemRowHtml(item, kind, hideAuthor, hideRepo) {
    const esc = githubPanelEsc;
    const meta = [
      hideRepo ? `#${esc(item.number)}` : `${esc(item.repo)} #${esc(item.number)}`,
      item.author && !hideAuthor ? esc(this._t("by", { author: item.author })) : "",
      item.updated ? esc(this._t("updated", { when: this._ago(item.updated) })) : "",
      item.note ? esc(item.note) : "",
    ].filter(Boolean);
    const pills = [];
    if (kind === "pulls") {
      const review = item.draft
        ? ["muted", "draft"]
        : { APPROVED: ["good", "approved"], CHANGES_REQUESTED: ["bad", "changes_requested"], REVIEW_REQUIRED: ["warn", "review_required"] }[item.review];
      if (review) pills.push(`<span class="rev ${review[0]}">${esc(this._t(review[1]))}</span>`);
      // The rolled-up state of the pull request's checks (My pull requests tab; absent elsewhere)
      const checks = {
        SUCCESS: ["good", "checks_passing"],
        FAILURE: ["bad", "checks_failing"],
        ERROR: ["bad", "checks_failing"],
        PENDING: ["warn", "checks_pending"],
        EXPECTED: ["warn", "checks_pending"],
      }[item.checks];
      if (checks) pills.push(`<span class="rev ${checks[0]}">${esc(this._t(checks[1]))}</span>`);
    }
    if (kind === "pulls" && item.mergeable === "CONFLICTING") pills.push(`<span class="rev bad">${esc(this._t("m_conflicts_pill"))}</span>`);
    if (kind === "pulls" && item.behind) pills.push(`<span class="rev warn">${esc(this._t("m_behind_pill"))}</span>`);
    for (const label of item.labels || []) {
      const color = /^[0-9a-f]{6}$/i.test(label.color) ? `#${label.color}` : "var(--secondary-text-color)";
      pills.push(`<span class="lbl" style="--c:${color}">${esc(label.name)}</span>`);
    }
    if (item.comments) pills.push(`<span class="com" title="${esc(this._t("comments", { n: item.comments }))}">${githubPanelIcon("comment")}${esc(item.comments)}</span>`);
    const url = /^https:\/\/github\.com\//.test(item.url) ? item.url : `https://github.com/${item.repo}`;
    const tone = item.draft ? "" : kind === "pulls" ? "acc" : kind === "closed" ? "done" : "good";
    return `<a class="row item${item.draft ? " draft" : ""}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">
        <span class="ic ${tone}">${githubPanelIcon(kind === "pulls" ? "pr" : "issue")}</span>
        <div class="who"><span class="n t">${esc(item.title)}</span><span class="s">${meta.join(" · ")}</span></div>
        ${pills.length ? `<span class="cnt">${pills.join("")}</span>` : ""}
      </a>`;
  }

  /** The pull requests linked to an issue, or the issues linked to a pull request (`kind`: pulls), under it: their
   * number, title and state, each a link of its own. */
  _linkedHtml(item, kind) {
    const issues = kind === "pulls";
    const esc = githubPanelEsc;
    const states = { open: ["good", "lp_open"], draft: ["muted", "draft"], merged: ["mrgd", "lp_merged"], closed: [issues ? "mrgd" : "bad", "lp_closed"] };
    const rows = (item.linked || []).map((p) => {
      const url = /^https:\/\/github\.com\//.test(p.url) ? p.url : `https://github.com/${p.repo}/${issues ? "issues" : "pull"}/${encodeURIComponent(p.number)}`;
      const [tone, label] = states[p.state] || states.closed;
      // The repository only when it is another one than the issue's
      const where = p.repo && p.repo !== item.repo ? `${p.repo} ` : "";
      return `<a class="lpr" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${githubPanelIcon(issues ? "issue" : p.state === "merged" ? "merge" : "pr")}<span class="num">${esc(where)}#${esc(p.number)}</span><span class="t">${esc(p.title)}</span><span class="rev ${tone}">${esc(this._t(label))}</span></a>`;
    });
    return rows.length ? `<div class="lprs" role="group" aria-label="${esc(this._t(issues ? "lp_issues" : "lp_label"))}">${rows.join("")}</div>` : "";
  }

  /** When the items were last fetched, for the header's line: "updated 4 minutes ago". */
  _fetchedLine(data) {
    return data?.fetched_at ? this._t("updated", { when: this._ago(new Date(data.fetched_at * 1000).toISOString()) }) : "";
  }


  _renderItems(kind) {
    this._syncScene();
    const host = this.shadowRoot.getElementById?.(kind);
    if (!host) return;
    githubPanelKeepView(host, () => this._drawItems(kind, host));
  }

  _drawItems(kind, host) {
    const esc = githubPanelEsc;
    const followed = this._overview?.followed || [];
    const icon = kind === "pulls" ? "pr" : "issue";
    const tone = kind === "pulls" ? "" : "var(--tone-good)";
    const view = (pill, sub, body, tools = "", action = "") =>
      `<div class="card list view">${this._viewHead(this._banner(icon, this._t(kind), pill, sub, tone), tools, action, this._itemsBusy)}${body}</div>`;
    // Never fetched yet (pending): the background poller has not delivered the first items.
    if (!this._items || this._items.pending) {
      host.innerHTML = view(null, this._t("loading"), "");
      return;
    }
    if (this._overview && !followed.length) {
      host.innerHTML = view(null, "", `<div class="note">${esc(this._t("no_followed"))}</div>`);
      return;
    }
    const all = this._items[kind] || [];
    const items = this._itemRepo ? all.filter((i) => i.repo === this._itemRepo) : all;
    const totalsAll = this._items.totals || {};
    const totals = Object.entries(totalsAll).filter(([repo]) => !this._itemRepo || repo === this._itemRepo);
    const total = totals.reduce((n, [, t]) => n + (t[kind] || 0), 0);
    const grand = Object.values(totalsAll).reduce((n, t) => n + (t[kind] || 0), 0);
    // Only the repositories with open items get a chip, the busiest first and five at most (there can be dozens of
    // followed repositories); the others are behind "+ N more", with a search that also finds the ones at 0.
    const count = (r) => totalsAll[r]?.[kind] || 0;
    const busy = [...new Set([...followed, ...Object.keys(totalsAll)])]
      .filter((r) => count(r) > 0 || r === this._itemRepo)
      .sort((a, b) => count(b) - count(a) || a.localeCompare(b));
    const quiet = [...new Set([...followed, ...Object.keys(totalsAll)])].filter((r) => !busy.includes(r)).sort((a, b) => a.localeCompare(b));
    const shown = busy.slice(0, 5);
    const rest = busy.slice(5);
    const chip = (repo, label, n, hidden) =>
      `<button class="chip" data-repo="${esc(repo)}" aria-pressed="${repo === (this._itemRepo || "")}"${hidden ? " hidden data-quiet" : ""}>${esc(label)}${n ? ` <em>${esc(this._compact(n))}</em>` : ""}</button>`;
    const more = rest.length || quiet.length
      ? `<details class="more"><summary class="chip">${esc(this._t("more_repos", { n: rest.length }))}${githubPanelIcon("chevron")}</summary><div class="pop">
          <label class="search">${githubPanelIcon("search")}<input type="search" placeholder="${esc(this._t("search"))}" aria-label="${esc(this._t("search"))}"></label>
          ${rest.map((r) => chip(r, r, count(r))).join("")}${quiet.map((r) => chip(r, r, 0, true)).join("")}</div></details>`
      : "";
    const chips = grand || this._itemRepo
      ? [chip("", this._t("all_repos"), grand)].concat(shown.map((r) => chip(r, r, count(r)))).join("") + (rest.length ? more : "")
      : "";
    const { rows, pager } = this._page(kind, items);
    // At most 50 of each repository are loaded: the rest of the one filtered on is on GitHub
    const left = this._itemRepo ? total - items.length : 0;
    const onGitHub = left > 0 ? `<a class="more-gh" href="https://github.com/${esc(this._itemRepo)}/${kind}" target="_blank" rel="noopener noreferrer">${esc(this._t("o_more", { n: this._compact(left) }))}</a>` : "";
    const { error } = this._items;
    const note = error ? `<div class="note bad" role="status">${esc(this._t("items_error", { error }))}</div>` : "";
    // Never read: how many there are is unknown
    const unread = error && !this._items.fetched_at;
    const pill = unread ? null : { tone: error ? "bad" : grand ? (kind === "pulls" ? "" : "good") : "muted", text: this._t("open_n", { n: this._compact(grand) }) };
    const copy = items.length ? `<button class="act quiet" data-action="copy-links">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>` : "";
    const list = items.length
      ? `<div class="rows">${rows.map((i) => this._itemHtml(i, kind)).join("")}</div>${pager}${onGitHub}`
      : `${unread ? "" : this._emptyHtml(this._t(kind === "pulls" ? "no_pulls" : "no_issues"))}${onGitHub}`;
    host.innerHTML = view(pill, this._fetchedLine(this._items), `${note}${chips ? `<div class="chips">${chips}</div>` : ""}${list}`, copy, "refresh");
    // The search of "+ N more": the repositories with open items, and those at 0 once their name is typed
    host.querySelector(".more input")?.addEventListener("input", (ev) => {
      const q = ev.target.value.trim().toLowerCase();
      for (const b of host.querySelectorAll(".more .pop .chip")) {
        const match = !q || b.dataset.repo.toLowerCase().includes(q);
        b.hidden = b.hasAttribute("data-quiet") ? !q || !match : !match;
      }
    });
    this._renderHead();
    for (const button of host.querySelectorAll("button.chip"))
      button.addEventListener("click", () => {
        this._itemRepo = button.dataset.repo;
        this._firstPage("issues", "pulls");
        this._renderItems("issues");
        this._renderItems("pulls");
    this._renderHandle();
      });
    host.querySelector("[data-action=refresh]")?.addEventListener("click", () => this._refreshItems());
    host.querySelector("[data-action=copy-links]")?.addEventListener("click", (ev) => this._copyLinks(items, ev.currentTarget));
  }

  /**
   * The links of the items listed (the repository filter applied), one per line, to the clipboard; the button says
   * "Links copied" for two seconds. Without the Clipboard API (Home Assistant over plain http), through a hidden
   * text area.
   */
  async _copyLinks(items, button) {
    const text = items.map((i) => (/^https:\/\/github\.com\//.test(i.url) ? i.url : `https://github.com/${i.repo}`)).join("\n");
    return this._copyText(text, button, "links_copied", "copy_links");
  }

  /** `done` and `again`: the button's label once copied, then two seconds later. */
  async _copyText(text, button, done, again) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (_err) {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      this.shadowRoot.appendChild(area);
      area.select();
      try {
        ok = document.execCommand("copy");
      } catch (_e) {
        ok = false;
      }
      area.remove();
    }
    if (!ok || !button?.isConnected) return;
    const label = githubPanelEsc(this._t(done));
    button.innerHTML = `${githubPanelIcon("check")}${label}`;
    // One timer per button: a tab may have two of them
    this._copyTimers ||= new WeakMap();
    clearTimeout(this._copyTimers.get(button));
    const timer = setTimeout(() => {
      if (button.isConnected) button.innerHTML = `${githubPanelIcon("copy")}${githubPanelEsc(this._t(again))}`;
    }, 2000);
    this._copyTimers.set(button, timer);
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelItems);
