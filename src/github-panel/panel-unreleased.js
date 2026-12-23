import { githubPanelEsc, githubPanelIcon } from "./helpers.js";
import { githubPanelMixin } from "./helpers.js";
import { GitHubPanel } from "./panel.js";

// Until the settings are read (DEFAULT_RELEASE_IGNORE of const.py)
const GITHUB_PANEL_RELEASE_IGNORE = "ci, docs, test, style, chore(deps), chore(deps-dev)";
// The commits listed under an unfolded repository
const GITHUB_PANEL_UNRELEASED_ROWS = 10;

// My repositories waiting for a release: commits on the default branch since the latest one, those that change nothing
// for the users (Settings) left out.
// Its methods join GitHubPanel (githubPanelMixin), like each tab's.
class GitHubPanelUnreleased {
  /** The type, scope and "!" of a commit title (Conventional Commits); type "" for another title. */
  _commitKind(title) {
    const m = /^([a-z]+)(?:\(([^)]*)\))?(!)?:/i.exec(String(title || ""));
    return m ? { type: m[1].toLowerCase(), scope: (m[2] || "").toLowerCase(), breaking: Boolean(m[3]) } : { type: "", scope: "", breaking: false };
  }

  /** The commits of a repository waiting for a release, newest first. A merge commit only carries others. */
  _waitingCommits(r) {
    const commits = r?.unreleased?.commits || [];
    if (!commits.length || r.archived) return [];
    const ignored = new Set(String(this._settings?.release_ignore ?? GITHUB_PANEL_RELEASE_IGNORE).toLowerCase().split(",").map((v) => v.trim()).filter(Boolean));
    return commits.filter((c) => {
      const { type, scope, breaking } = this._commitKind(c.title);
      if (breaking) return true;
      if (!type) return !/^Merge (branch|pull request|remote-tracking|tag) /.test(c.title);
      return !ignored.has(type) && !ignored.has(`${type}(${scope})`);
    });
  }

  /** 1 when the repository waits for a release, else 0. */
  _ownedWaiting(r) {
    return this._waitingCommits(r).length ? 1 : 0;
  }

  /** Their number per type, the most frequent first: "feat 2 · fix 1". */
  _waitingKinds(commits) {
    const kinds = new Map();
    for (const c of commits) {
      const kind = this._commitKind(c.title);
      const type = `${kind.type || "…"}${kind.breaking ? "!" : ""}`;
      kinds.set(type, (kinds.get(type) || 0) + 1);
    }
    return [...kinds].sort((a, b) => b[1] - a[1]).map(([type, n]) => `${type} ${n}`).join(" · ");
  }

  /** The version its commits make: breaking → major, feat → minor, else patch ("" when the tag is not a version). */
  _nextVersion(r) {
    const m = /^(\D*)(\d+)\.(\d+)\.(\d+)$/.exec(String(r.unreleased?.tag || ""));
    if (!m) return "";
    const [major, minor, patch] = m.slice(2).map(Number);
    const kinds = this._waitingCommits(r).map((c) => this._commitKind(c.title));
    if (kinds.some((k) => k.breaking)) return `${m[1]}${major + 1}.0.0`;
    return kinds.some((k) => k.type === "feat") ? `${m[1]}${major}.${minor + 1}.0` : `${m[1]}${major}.${minor}.${patch + 1}`;
  }

  _compareUrl(r) {
    const path = (v) => String(v).split("/").map(encodeURIComponent).join("/");
    return `https://github.com/${r.name}/compare/${path(r.unreleased.tag)}...${path(r.branch || "HEAD")}`;
  }

  /** On the row: how many commits wait and the version they make, a link to them on GitHub. */
  _waitingFlagHtml(r) {
    const commits = this._waitingCommits(r);
    if (!commits.length) return "";
    const esc = githubPanelEsc;
    const next = this._nextVersion(r);
    const tip = `${this._t("o_waiting_since", { tag: r.unreleased.tag })} · ${this._waitingKinds(commits)}`;
    return `<a class="rev flag wait" href="${esc(this._compareUrl(r))}" target="_blank" rel="noopener noreferrer" title="${esc(tip)}">${esc(this._t("o_to_release", { n: commits.length }))}${next ? ` → ${esc(next)}` : ""}</a>`;
  }

  /** In its details: the commits that wait, before its latest activity. */
  _waitingDetailHtml(r) {
    const commits = this._waitingCommits(r);
    if (!commits.length) return "";
    const esc = githubPanelEsc;
    const rows = commits.slice(0, GITHUB_PANEL_UNRELEASED_ROWS).map((c) => {
      const { type } = this._commitKind(c.title);
      const tone = type === "feat" ? "good" : type === "fix" ? "warn" : "muted";
      return `<a class="wcommit" href="https://github.com/${esc(r.name)}/commit/${esc(c.sha)}" target="_blank" rel="noopener noreferrer"><span class="rev ${tone}">${esc(type || "…")}</span><span class="t">${esc(type ? c.title.slice(c.title.indexOf(":") + 1).trim() : c.title)}</span><code>${esc(String(c.sha).slice(0, 7))}</code></a>`;
    });
    const left = commits.length - rows.length;
    const more = left > 0 ? `<a class="more-gh" href="${esc(this._compareUrl(r))}" target="_blank" rel="noopener noreferrer">${esc(this._t("o_more", { n: left }))}</a>` : "";
    return `<div class="rsec wsec"><h3 class="rhead">${githubPanelIcon("release")}${esc(this._t("o_waiting_since", { tag: r.unreleased.tag }))} · ${commits.length}<span class="grow"></span>${this._aiButton(`release\n${r.name}`, this._t("ai_release", { version: this._nextVersion(r) }), r.ci?.state === "success" ? "" : this._t("ai_ci_wait"))}</h3>${r.ci?.state === "success" ? this._aiSheetHtml(`release\n${r.name}`) : ""}<div class="wlist">${rows.join("")}</div>${more}</div>`;
  }
}

githubPanelMixin(GitHubPanel, GitHubPanelUnreleased);
