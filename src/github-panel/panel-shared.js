import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// What several tabs draw alike: the header card's banner, counters (compact numbers, tiles, the head's totals), a
// repository's details and To handle (Repositories and My repositories).
// Its methods join GitHubPanel (githubPanelMixin), like each tab's.
class GitHubPanelShared {
  /** "1.8K" in the panel's language. */
  _compact(n) {
    try {
      return this._nf(true).format(n);
    } catch (_err) {
      return String(n);
    }
  }

  /** The header tiles of a list of repositories: `sum(key)` totals a counter over them (null when none is known). */
  _kpiTilesHtml(sum) {
    return this._kpiTiles(sum).join("");
  }

  /** The same, one by one: stars, open issues, open pull requests, downloads. */
  _kpiTiles(sum, exactDownloads = false) {
    const esc = githubPanelEsc;
    const tile = (key, icon, tone, label) => {
      const v = sum(key);
      const exact = exactDownloads && key === "latest_release_downloads";
      return `<div class="tile"><span class="ic ${tone}">${githubPanelIcon(icon)}</span><div class="kv"><b>${esc(v === null ? "—" : exact ? this._nf(false).format(v) : this._compact(v))}</b><span>${esc(this._t(label))}</span></div></div>`;
    };
    return [
      tile("stargazers_count", "star", "gold", "stars"),
      tile("issues_count", "issue", "good", "sort_issues"),
      tile("pulls_count", "pr", "acc", "sort_pulls"),
      tile("latest_release_downloads", "download", "blue", "downloads"),
    ];
  }

  /** owner/name as two lines: the name, then the owner. */
  _repoWho(name) {
    const esc = githubPanelEsc;
    const [owner, repo] = String(name).split("/");
    return `<span class="n" title="${esc(name)}">${esc(repo || name)}</span><span class="s">${esc(owner)}</span>`;
  }

  /** Whether `name` is a repository of the GitHub integration's account (followed from My repositories). */
  _isMine(name) {
    const login = this._overview?.login || this._owned?.login;
    return Boolean(login) && String(name).split("/")[0].toLowerCase() === login.toLowerCase();
  }

  /** The latest open pull requests and issues of `items` (at most `limit`), newest first, with the button that copies
   * their links (`action`), a page at a time when `page` names the list. */
  _handleCardHtml(items, limit, action, none, page = "") {
    const esc = githubPanelEsc;
    const pending = this._handleItems(items, limit);
    const { rows, pager } = page ? this._page(page, pending) : { rows: pending, pager: "" };
    const copy = pending.length
      ? `<button class="act quiet" data-action="${action}">${githubPanelIcon("copy")}${esc(this._t("copy_links"))}</button>`
      : "";
    const ai = page === "handle" && pending.some(([i]) => !i.dependabot);
    return `<div class="card list">
        <div class="lhead"><h2 class="lname">${esc(this._t("to_handle"))}${pending.length ? ` · ${pending.length}` : ""}</h2><span class="grow"></span>${ai ? this._aiButton("pulls", this._t("ai_pulls")) : ""}${copy}</div>${ai ? this._aiSheetHtml("pulls") : ""}
        ${page === "handle" ? this._botHtml() : ""}<div class="rows">${pending.length ? rows.map(([i, kind]) => (kind === "pulls" ? this._pullHtml(i, "handle") : this._itemHtml(i, kind))).join("") : `<div class="note">${esc(this._t(none))}</div>`}</div>${pager}
      </div>`;
  }

  /** `[item, kind]` of the open pull requests and issues of `items`, most recently updated first, at most `limit`. */
  _handleItems(items, limit) {
    const newest = (a, b) => String(b[0].updated || "").localeCompare(String(a[0].updated || ""));
    const pulls = (items?.pulls || []).map((i) => [i, "pulls"]);
    const issues = (items?.issues || []).map((i) => [i, "issues"]);
    return [...pulls, ...issues].sort(newest).slice(0, limit);
  }

  /** A row's counters from `value(key)` (a string or a number, null when unknown): stars, open issues, open pull
   * requests, release, downloads. */
  _countsHtml(value) {
    const count = (key, icon, label, cls) => {
      const raw = value(key);
      if (raw === null || raw === undefined || raw === "") return "";
      const v = String(raw);
      const n = Number(v);
      let text = v;
      try {
        text = Number.isFinite(n) ? this._nf(true).format(n) : v;
      } catch (_err) {
        // unknown locale: the raw value
      }
      return `<span class="${cls}" title="${githubPanelEsc(`${this._t(label)}: ${v}`)}">${githubPanelIcon(icon)}${githubPanelEsc(text)}</span>`;
    };
    return [
      count("stargazers_count", "star", "stars", "star"),
      count("issues_count", "issue", "issues", "ok"),
      count("pulls_count", "pr", "pulls", "pr"),
      count("latest_release", "tag", "release", "tag"),
      count("latest_release_downloads", "download", "downloads", "dl"),
    ].join("");
  }

  /** Counter tiles (icon in its colour, label, compact value, exact value in the tooltip): `get(key)` gives the
   * value (null: unknown) and, for a sensor, its entity. */
  _statTilesHtml(stats, get) {
    const esc = githubPanelEsc;
    const tiles = stats.map(([key, label, icon, cls]) => {
      const { v, entity } = get(key);
      let full = v === null ? "—" : String(v);
      try {
        if (v !== null) full = this._nf(false).format(v);
      } catch (_err) {
        // unknown locale: the plain number
      }
      const title = esc(`${this._t(label)}: ${full}`);
      const attrs = entity ? ` data-entity="${esc(entity)}" role="button" tabindex="0"` : "";
      return `<div class="dt-tile c-${cls}"${attrs} title="${title}" aria-label="${title}">${githubPanelIcon(icon)}<div>
          <div class="k">${esc(this._t(label))}</div><div class="v">${v === null ? "—" : esc(this._compact(v))}</div></div></div>`;
    });
    return tiles.length ? `<div class="dt-tiles">${tiles.join("")}</div>` : "";
  }

  /** A link to a GitHub page (web links only: a state attribute never becomes a javascript: URL). */
  _ghLink(url) {
    const u = /^https?:\/\//i.test(String(url || "")) ? String(url) : "";
    const title = githubPanelEsc(this._t("open_github"));
    return u ? `<a class="dt-link" href="${githubPanelEsc(u)}" target="_blank" rel="noopener noreferrer" title="${title}" aria-label="${title}">${githubPanelIcon("open")}</a>` : "";
  }

  /** The details' body: the tiles, then the latest activity — `[key, icon, { state, sha, number, tag, url } | null
   * (unknown), entity?]` (a row with an entity opens its more-info dialog). */
  _detailBodyHtml(tiles, latest) {
    const esc = githubPanelEsc;
    const rows = latest.map(([key, icon, a, entity]) => {
      let value = a ? esc(String(a.state).split("\n")[0]) : "—";
      if (a && key === "latest_commit" && a.sha) value += `<small>${esc(String(a.sha).slice(0, 7))}</small>`;
      if (a && a.number !== undefined && a.number !== null) value += `<small>#${esc(a.number)}</small>`;
      if (a && key === "latest_release" && a.tag && a.tag !== a.state) value += `<small>${esc(a.tag)}</small>`;
      const label = esc(this._t(`d_${key}`));
      const attrs = entity ? ` data-entity="${esc(entity)}" role="button" tabindex="0"` : "";
      return `<div class="dt-row"${attrs} title="${label}">
          ${githubPanelIcon(icon)}<span class="k">${label}</span><span class="v">${value}</span>${a ? this._ghLink(a.url) : ""}</div>`;
    });
    const body = `${tiles}${rows.length ? `<div class="dt-latest">${rows.join("")}</div>` : ""}`;
    return body ? `<div class="dt">${body}</div>` : "";
  }

  /** A tab's header in its first card: its icon, title, status pill and a line under them (the illustration is the
   * panel's top bar). */
  _banner(icon, title, pill, sub, tone) {
    const esc = githubPanelEsc;
    const pillHtml = pill ? `<span class="stpill ${pill.tone || ""}" role="status">${esc(pill.text)}</span>` : "";
    return `<div class="thead"><span class="badge-ic"${tone ? ` style="--tone:${tone}"` : ""}>${githubPanelIcon(icon)}</span>
        <div class="btitles"><div class="brow"><span class="bname">${esc(title)}</span>${pillHtml}</div>${sub ? `<div class="bsub">${esc(sub)}</div>` : ""}</div></div>`;
  }

  /** The head of a tab made of one card: its banner, the buttons of its list (`tools`), then Refresh, a round icon
   * (`action`, spinning while `busy`; none without an action). */
  _viewHead(banner, tools, action, busy) {
    const label = githubPanelEsc(this._t("refresh"));
    const refresh = action
      ? `<button class="act quiet rf${busy ? " spin" : ""}" data-action="${action}" title="${label}" aria-label="${label}"${busy ? " disabled" : ""}>${githubPanelIcon("refresh")}</button>`
      : "";
    return `<div class="vhead">${banner}${tools ? `<div class="vtools">${tools}</div>` : ""}${refresh}</div>`;
  }

  /** An empty list: a green check, then why there is nothing. */
  _emptyHtml(title, text = "") {
    const esc = githubPanelEsc;
    return `<div class="vempty"><span class="ic ok">${githubPanelIcon("check")}</span><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ""}</div>`;
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelShared);
