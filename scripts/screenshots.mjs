// Renders the cards with mock GitHub data and saves the README screenshots.
// Usage: npm run build && npm run screenshots
// Then records the header animations into screenshots/*.gif, light and dark (needs ffmpeg).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { accountOnly, devices, entities, states } from "./mock-states.mjs";
import { shots } from "./screenshot-shots.mjs";
import { writeIfChanged } from "./screenshot-write.mjs";
import { mine } from "./shard.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
// Every page reads the same fixed moment, whatever the day of the run: the ages drawn (branches, "3 weeks ago") would
// otherwise change the captures every day. Later than every date of the mock data.
const NOW = Date.UTC(2026, 11, 24, 11, 0);
const cardJs = readFileSync(`${root}custom_components/github_card/frontend/github-card.js`, "utf8");
const panelJs = readFileSync(`${root}custom_components/github_card/frontend/github-panel.js`, "utf8");

const THEMES = {
  light: {
    "--primary-background-color": "#e8eaed",
    "--secondary-background-color": "#ececec",
    "--card-background-color": "#ffffff",
    "--primary-text-color": "#212121",
    "--secondary-text-color": "#727272",
    "--divider-color": "rgba(0,0,0,.12)",
  },
  dark: {
    "--primary-background-color": "#111111",
    "--secondary-background-color": "#282828",
    "--card-background-color": "#1c1c1c",
    "--primary-text-color": "#e1e1e1",
    "--secondary-text-color": "#9b9b9b",
    "--divider-color": "rgba(225,225,225,.12)",
  },
};

// Minimal stand-in for Home Assistant's <ha-card>.
const HA_CARD = `customElements.define("ha-card", class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML =
      "<style>:host{display:block;background:var(--card-background-color);border-radius:12px;" +
      "border:1px solid var(--divider-color);color:var(--primary-text-color);overflow:hidden}</style><slot></slot>";
  }
});`;

const page_html = (theme, width) => `<!doctype html><html><head><meta charset="utf-8">
<style>
  :root { --app-header-background-color: ${theme === "dark" ? "#1c1c1c" : "#03a9f4"}; --app-header-text-color: ${theme === "dark" ? "#e1e1e1" : "#ffffff"};
          --primary-color: #03a9f4; ${Object.entries(THEMES[theme]).map(([k, v]) => `${k}:${v};`).join("")} }
  body { margin: 0; padding: 16px; background: var(--primary-background-color); color: var(--primary-text-color);
         font-family: Roboto, "Segoe UI", Helvetica, Arial, sans-serif; width: ${width}px; }
</style></head><body><div id="root"></div></body></html>`;


// Answers of the panel's commands: the card's three mock repositories followed, starred repositories of other accounts suggested.
// An open pull request and issue of ha-parcel, in To handle and in its unfolded row (My repositories)
const PARCEL_PR = { repo: "juju35/ha-parcel", number: 98, title: "Add the carrier logos", url: "https://github.com/juju35/ha-parcel/pull/98", author: "octo-dev",
  updated: new Date(NOW - 2 * 3600e3).toISOString(), comments: 2, labels: [{ name: "enhancement", color: "a2eeef" }], draft: false, review: "APPROVED",
  checks: "SUCCESS", mergeable: "MERGEABLE", sha: "c0ffee42d1b7", base: "main", method: "squash", can_merge: true,
  linked: [{ repo: "juju35/ha-parcel", number: 101, title: "Support a new carrier", url: "https://github.com/juju35/ha-parcel/issues/101", state: "open" }] };
const PARCEL_ISSUE = { repo: "juju35/ha-parcel", number: 101, title: "Support a new carrier", url: "https://github.com/juju35/ha-parcel/issues/101", author: "sample-user",
  updated: new Date(NOW - 5 * 3600e3).toISOString(), comments: 4, labels: [{ name: "carrier", color: "fbca04" }],
  linked: [{ repo: "juju35/ha-parcel", number: 98, title: "Add the carrier logos", url: "https://github.com/juju35/ha-parcel/pull/98", state: "open" }] };
const panelMock = {
  "github_card/repositories": {
    configured: true,
    state: "loaded",
    login: "juju35",
    followed: ["home-assistant/core", "juju35/ha-parcel", "juju35/ha-weather-card"],
    offered: ["esphome/esphome", "home-assistant/frontend", "music-assistant/server", "zigbee2mqtt/zigbee2mqtt"],
    offered_error: false,
    // The row sensors of the followed repositories: the mock states' entity ids (sensor.<owner>_<repo>_<key>)
    sensors: Object.fromEntries(
      ["home-assistant/core", "juju35/ha-parcel", "juju35/ha-weather-card"].map((repo) => [
        repo,
        Object.fromEntries(
          ["stargazers_count", "forks_count", "subscribers_count", "issues_count", "pulls_count", "merged_pulls_count", "discussions_count",
            "latest_release_downloads", "latest_release", "latest_tag", "latest_commit", "latest_pull_request", "latest_issue", "latest_discussion"]
            .map((key) => [key, `sensor.${repo.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${key}`])
            .filter(([, id]) => states[id]),
        ),
      ]),
    ),
  },
  "github_card/items": {
    issues: [
      { repo: "home-assistant/core", number: 155398, title: "Energy dashboard shows the wrong unit after an update", url: "https://github.com/home-assistant/core/issues/155398",
        author: "octocat", updated: new Date(NOW - 2 * 3600e3).toISOString(), comments: 7, labels: [{ name: "integration: energy", color: "fbca04" }, { name: "bug", color: "d73a4a" }] },
      { repo: "juju35/ha-parcel", number: 94, title: "Carrier logo missing for a new carrier", url: "https://github.com/juju35/ha-parcel/issues/94",
        author: "octocat", updated: new Date(NOW - 26 * 3600e3).toISOString(), comments: 2, labels: [{ name: "enhancement", color: "a2eeef" }] },
      { repo: "juju35/ha-weather-card", number: 31, title: "Pollen levels: show the forecast for tomorrow", url: "https://github.com/juju35/ha-weather-card/issues/31",
        author: "hubot", updated: new Date(NOW - 5 * 86400e3).toISOString(), comments: 0, labels: [] },
    ],
    pulls: [
      { repo: "home-assistant/core", number: 155412, title: "Add diagnostics to the GitHub integration", url: "https://github.com/home-assistant/core/pull/155412",
        author: "octocat", updated: new Date(NOW - 40 * 60e3).toISOString(), comments: 3, labels: [{ name: "integration: github", color: "fbca04" }], draft: false, review: "APPROVED" },
      { repo: "juju35/ha-parcel", number: 97, title: "Translations: Greek and Latvian", url: "https://github.com/juju35/ha-parcel/pull/97",
        author: "hubot", updated: new Date(NOW - 20 * 3600e3).toISOString(), comments: 1, labels: [{ name: "i18n", color: "0e8a16" }], draft: false, review: "REVIEW_REQUIRED" },
      { repo: "home-assistant/core", number: 155380, title: "Bump the recorder schema to version 52", url: "https://github.com/home-assistant/core/pull/155380",
        author: "octocat", updated: new Date(NOW - 3 * 86400e3).toISOString(), comments: 0, labels: [], draft: true, review: null },
    ],
    totals: { "home-assistant/core": { issues: 2614, pulls: 642 }, "juju35/ha-parcel": { issues: 3, pulls: 1 }, "juju35/ha-weather-card": { issues: 1, pulls: 0 } },
    fetched_at: NOW / 1000,
    error: null,
  },
  "github_card/mine": {
    pulls: [
      // Mergeable (its confirmation is shown), then one whose checks still run
      { repo: "juju35/ha-weather-card", number: 52, title: "Keep the order of the pollen levels", url: "https://github.com/juju35/ha-weather-card/pull/52",
        updated: new Date(NOW - 12 * 60e3).toISOString(), comments: 0, labels: [], draft: false, review: null, checks: "SUCCESS",
        mergeable: "MERGEABLE", sha: "c0ffee42d1b7", base: "main", method: "squash", can_merge: true },
      { repo: "juju35/ha-iptv", number: 64, title: "Programme guide offset", url: "https://github.com/juju35/ha-iptv/pull/64",
        updated: new Date(NOW - 25 * 60e3).toISOString(), comments: 0, labels: [], draft: false, review: null, checks: "PENDING",
        mergeable: "MERGEABLE", sha: "c0ffee42d1b8", base: "main", method: "squash", can_merge: true },
      { repo: "home-assistant/core", number: 155412, title: "Add diagnostics to the GitHub integration", url: "https://github.com/home-assistant/core/pull/155412",
        updated: new Date(NOW - 40 * 60e3).toISOString(), comments: 3, labels: [{ name: "integration: github", color: "fbca04" }], draft: false, review: "REVIEW_REQUIRED", checks: "SUCCESS" },
      { repo: "home-assistant/home-assistant.io", number: 41022, title: "Document the GitHub Card refresh interval", url: "https://github.com/home-assistant/home-assistant.io/pull/41022",
        updated: new Date(NOW - 22 * 3600e3).toISOString(), comments: 1, labels: [{ name: "current", color: "0e8a16" }], draft: false, review: "CHANGES_REQUESTED", checks: "FAILURE" },
      { repo: "juju35/ha-parcel", number: 97, title: "Translations: Greek and Latvian", url: "https://github.com/juju35/ha-parcel/pull/97",
        updated: new Date(NOW - 3 * 86400e3).toISOString(), comments: 0, labels: [{ name: "i18n", color: "5319e7" }], draft: true, review: null, checks: "PENDING" },
    ],
    viewer: "juju35",
    fetched_at: NOW / 1000,
    error: null,
  },
  // All my repositories, followed or not, with the counters and latest activity of the Repositories tab
  "github_card/rate": { rest: { remaining: 4812, limit: 5000, reset: Date.UTC(2026, 10, 27, 9, 30) / 1000 }, graphql: { remaining: 4390, limit: 5000, reset: Date.UTC(2026, 10, 27, 9, 30) / 1000 } },
  "github_card/owned": {
    account: { followers: 128, following: 34, public_repos: 42, public_gists: 6 },
    repositories: [
      ["ha-calendar-card", 38, 2, 0, null, "2026-11-25T10:00:00Z", {}],
      ["ha-iptv", 126, 4, 2, 880, "2026-11-26T18:00:00Z", { release: "v3.2.0", ci: "failure" }],
      ["ha-parcel", 1840, 3, 1, 12400, "2026-11-27T08:00:00Z", { release: "v1.4.0", waiting: ["feat: carrier logos in the mini card", "fix: keep the order of the parcels", "perf: draw the list once"] }],
      ["ha-weather-card", 412, 1, 0, 3100, "2026-11-20T10:00:00Z", { release: "v2.9.1", ci: "pending" }],
      ["dotfiles", 3, 0, 0, null, "2026-09-02T10:00:00Z", { private: true }],
      ["old-addon", 17, 0, 0, null, "2025-03-02T10:00:00Z", { archived: true, fork: true }],
    ].map(([name, stars, issues, pulls, downloads, pushed, f]) => ({
      name: `juju35/${name}`,
      description: "",
      private: Boolean(f.private),
      fork: Boolean(f.fork),
      archived: Boolean(f.archived),
      pushed,
      // The CI of the default branch: failing on one repository (shown first), running on another, passing elsewhere
      ci: f.archived ? null : { state: f.ci || "success", branch: "main", url: `https://github.com/juju35/${name}/commit/c0ffee42d1b7/checks` },
      // Commits since its latest release: it waits for one
      branch: "main",
      unreleased: f.waiting ? { tag: f.release, ahead: f.waiting.length, commits: f.waiting.map((title, i) => ({ title, sha: `c0ffee${i}d1b7` })) } : null,
      stats: { stargazers_count: stars, forks_count: Math.round(stars / 9), subscribers_count: Math.round(stars / 40) + 1, issues_count: issues, pulls_count: pulls,
        merged_pulls_count: stars % 97, discussions_count: 0, latest_release_downloads: downloads },
      latest: {
        ...(f.release ? { latest_release: { state: f.release, tag: f.release, url: `https://github.com/juju35/${name}/releases/tag/${f.release}` },
          latest_tag: { state: f.release, url: `https://github.com/juju35/${name}/releases/tag/${f.release}` } } : {}),
        latest_commit: { state: "fix: keep the order of the list", sha: "c0ffee42d1b7", url: `https://github.com/juju35/${name}/commit/c0ffee42d1b7` },
        ...(issues ? { latest_issue: { state: "Support a new carrier", number: 101, url: `https://github.com/juju35/${name}/issues/101` } } : {}),
      },
    })),
    login: "juju35",
    fetched_at: Date.UTC(2026, 10, 27, 9, 0) / 1000,
    error: null,
  },
  // To handle in My repositories: the latest open items of all my repositories
  "github_card/owned_todo": {
    pulls: [
      PARCEL_PR,
      // Dependabot's: one ready, one running its checks
      ...[["ha-weather-card", 53, "SUCCESS"], ["ha-calendar-card", 15, "PENDING"]].map(([name, number, checks]) => ({
        repo: `juju35/${name}`, number, title: "chore(deps): bump the actions group with 3 updates", url: `https://github.com/juju35/${name}/pull/${number}`, author: "dependabot", dependabot: true,
        updated: new Date(NOW - number * 3600e3).toISOString(), comments: 0, labels: [{ name: "dependencies", color: "0366d6" }], draft: false, review: null, checks, mergeable: "MERGEABLE",
        sha: "c0ffee42d1b9", base: "main", method: "squash", can_merge: true })),
      { repo: "juju35/ha-iptv", number: 61, title: "Spanish translation", url: "https://github.com/juju35/ha-iptv/pull/61", author: "sample-user",
        updated: new Date(NOW - 30 * 3600e3).toISOString(), comments: 0, labels: [{ name: "i18n", color: "0e8a16" }], draft: false, review: "REVIEW_REQUIRED" },
    ],
    issues: [
      PARCEL_ISSUE,
      { repo: "juju35/ha-calendar-card", number: 12, title: "Week view starts on Sunday", url: "https://github.com/juju35/ha-calendar-card/issues/12", author: "another-user",
        updated: new Date(NOW - 2 * 86400e3).toISOString(), comments: 1, labels: [{ name: "bug", color: "d73a4a" }],
        linked: [{ repo: "juju35/ha-calendar-card", number: 14, title: "First day of the week from Home Assistant", url: "https://github.com/juju35/ha-calendar-card/pull/14", state: "draft" }, { repo: "juju35/ha-calendar-card", number: 13, title: "Read the first day of the week", url: "https://github.com/juju35/ha-calendar-card/pull/13", state: "merged" }] },
      { repo: "juju35/ha-iptv", number: 58, title: "EPG for Stalker portals", url: "https://github.com/juju35/ha-iptv/issues/58", author: "octo-dev",
        updated: new Date(NOW - 4 * 86400e3).toISOString(), comments: 3, labels: [] },
    ],
    totals: { juju35: { issues: 3, pulls: 4 } },
    fetched_at: Date.UTC(2026, 10, 27, 9, 0) / 1000,
    error: null,
  },
  // The open items of the repository unfolded in My repositories
  "github_card/repo_items": {
    pulls: [
      PARCEL_PR,
    ],
    issues: [
      PARCEL_ISSUE,
      { repo: "juju35/ha-parcel", number: 95, title: "Delivery date shown in UTC", url: "https://github.com/juju35/ha-parcel/issues/95", author: "another-user",
        updated: new Date(NOW - 3 * 86400e3).toISOString(), comments: 1, labels: [{ name: "bug", color: "d73a4a" }] },
      { repo: "juju35/ha-parcel", number: 88, title: "Group parcels by sender", url: "https://github.com/juju35/ha-parcel/issues/88", author: "octo-dev",
        updated: new Date(NOW - 9 * 86400e3).toISOString(), comments: 0, labels: [] },
    ],
    totals: { "juju35/ha-parcel": { issues: 3, pulls: 1 } },
    fetched_at: Date.UTC(2026, 10, 27, 9, 0) / 1000,
    error: null,
  },
  // Branches of my repositories (the default ones left out), oldest first
  "github_card/runs": {
    runs: [
      { id: 1, repo: "juju35/ha-weather-card", workflow: "Release", event: "workflow_dispatch", branch: "main", pr: null, title: "feat: wind gusts (2.10.0)", status: "queued", release: true, version: "v2.10.0", ago: 95 },
      { id: 2, repo: "juju35/ha-parcel", workflow: "Validate", event: "push", branch: "main", pr: null, title: "feat: carrier logos in the mini card (1.5.0)", status: "in_progress", release: false, version: null, ago: 192 },
      { id: 3, repo: "juju35/ha-iptv", workflow: "Tests", event: "pull_request", branch: "i18n/es", pr: 61, title: "Spanish translation", status: "in_progress", release: false, version: null, ago: 48 },
      { id: 4, repo: "juju35/ha-calendar-card", workflow: "Lint", event: "schedule", branch: "main", pr: null, title: "docs: readme layout", status: "queued", release: false, version: null, ago: 15 },
    ].map(({ ago, ...run }) => ({ ...run, started: new Date(NOW - ago * 1000).toISOString(), url: `https://github.com/${run.repo}/actions/runs/${run.id}` })),
    fetched_at: NOW / 1000,
    error: null,
  },
  "github_card/run_jobs": {
    jobs: [
      { name: "Lint", status: "completed", conclusion: "success", step: "", done: 6, total: 6, started: null, seconds: 38 },
      { name: "Tests", status: "in_progress", conclusion: null, step: "Run the tests", done: 4, total: 9, started: new Date(NOW - 141000).toISOString(), seconds: null },
      { name: "Screenshots", status: "queued", conclusion: null, step: "", done: 0, total: 0, started: null, seconds: null },
    ],
    error: null,
  },
  "github_card/branches": {
    branches: [
      { repo: "juju35/ha-parcel", branch: "feat/carrier-logos", date: "2026-03-02T10:00:00Z", default: "main", pr: null, state: "merged", merged_pr: { number: 88, url: "https://github.com/juju35/ha-parcel/pull/88" }, ahead: 4 },
      { repo: "juju35/ha-weather-card", branch: "fix/pollen-colors", date: "2026-08-14T10:00:00Z", default: "main", pr: { number: 42, url: "https://github.com/juju35/ha-weather-card/pull/42" }, state: "unmerged", merged_pr: null, ahead: 3 },
      { repo: "juju35/ha-iptv", branch: "ci/manual-release", date: "2026-10-30T10:00:00Z", default: "main", pr: null, state: "contained", merged_pr: null, ahead: 0 },
      { repo: "juju35/ha-calendar-card", branch: "docs/readme-layout", date: "2026-11-12T10:00:00Z", default: "main", pr: null, state: "since", merged_pr: { number: 12, url: "https://github.com/juju35/ha-calendar-card/pull/12" }, ahead: 6 },
    ],
    repositories: 24,
    fetched_at: Date.UTC(2026, 10, 27, 9, 0) / 1000,
    error: null,
  },
  // The GitHub CLI signed in on the Home Assistant host: the New repository tab shows
  "github_card/gh_status": { installed: true, authenticated: true, login: "juju35", error: null },
  "github_card/settings": { settings: { filter: "", suggest_starred: true, ignore_archived: true, notify_issues: true, notify_pulls: false, notify_releases: false, refresh_minutes: 15, hide_toolbar: false,
    repo_visibility: "public", repo_homepage: "https://example.org/projects/{name}/", repo_topics: "home-assistant", repo_empty_commit: true,
    repo_squash_only: true, repo_squash_pr: true, repo_delete_branch: true, repo_auto_merge: false, repo_no_wiki: true,
    repo_protect_branch: true, repo_protect_tags: true, repo_rulesets_from: "", branch_age_days: 7, ai_assistant: "claude_code", release_ignore: "ci, docs, test, style, chore" } },
};

// --disable-partial-raster: a repaint redraws whole tiles. With partial raster, only the changed area of a tile is
// redrawn over its previous content, so an anti-aliased edge depended on the frames drawn before (CI timing).
const browser = await chromium.launch({
  args: ["--disable-partial-raster"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
// Mounts shot `s` on a fresh page (the card's script declares classes and custom elements once per page), settles
// it and clears the focus ring; returns the page ready to capture.
async function openCard(s) {
  const page = await browser.newPage({ deviceScaleFactor: 2, viewport: s.phone ? { width: s.width + 32, height: s.height + 32 } : { width: 1000, height: 2000 } });
  await page.clock.setFixedTime(NOW);
  page.on("pageerror", (err) => console.error(`${s.file}: ${err.message}`));
  await page.setContent(page_html(s.theme, s.width));
  await page.addScriptTag({ content: HA_CARD });
  await page.addScriptTag({ content: cardJs });
  if (s.panel) await page.addScriptTag({ content: panelJs });
  await page.evaluate(
    ({ type, config, states, entities, devices, open, zoom, merge, panel, mock, expand, select, form, branches, runOpen, merging, ownedOpen, sidebar, phone, dark }) => {
      if (sidebar) {
        // A faithful mock of Home Assistant's sidebar entry with the count badge (open issues + pull requests),
        // amber here because there are open issues, like the native notifications count. No real sidebar is mounted.
        const GITHUB =
          "M12,2A10,10 0 0,0 2,12C2,16.42 4.87,20.17 8.84,21.5C9.34,21.58 9.5,21.27 9.5,21C9.5,20.77 9.5,20.14 9.5,19.31C6.73,19.91 6.14,17.97 6.14,17.97C5.68,16.81 5.03,16.5 5.03,16.5C4.12,15.88 5.1,15.9 5.1,15.9C6.1,15.97 6.63,16.93 6.63,16.93C7.5,18.45 8.97,18 9.54,17.76C9.63,17.11 9.89,16.67 10.17,16.42C7.95,16.17 5.62,15.31 5.62,11.5C5.62,10.39 6,9.5 6.65,8.79C6.55,8.54 6.2,7.5 6.75,6.15C6.75,6.15 7.59,5.88 9.5,7.17C10.29,6.95 11.15,6.84 12,6.84C12.85,6.84 13.71,6.95 14.5,7.17C16.41,5.88 17.25,6.15 17.25,6.15C17.8,7.5 17.45,8.54 17.35,8.79C18,9.5 18.38,10.39 18.38,11.5C18.38,15.32 16.04,16.16 13.81,16.41C14.17,16.72 14.5,17.33 14.5,18.26C14.5,19.6 14.5,20.68 14.5,21C14.5,21.27 14.66,21.59 15.17,21.5C19.14,20.16 22,16.42 22,12A10,10 0 0,0 12,2Z";
        const HOME = "M10,20V14H14V20H19V12H22L12,3L2,12H5V20H10Z";
        const COG =
          "M12,15.5A3.5,3.5 0 0,1 8.5,12A3.5,3.5 0 0,1 12,8.5A3.5,3.5 0 0,1 15.5,12A3.5,3.5 0 0,1 12,15.5M19.43,12.97C19.47,12.65 19.5,12.33 19.5,12C19.5,11.67 19.47,11.34 19.43,11L21.54,9.37C21.73,9.22 21.78,8.95 21.66,8.73L19.66,5.27C19.54,5.05 19.27,4.96 19.05,5.05L16.56,6.05C16.04,5.66 15.5,5.32 14.87,5.07L14.5,2.42C14.46,2.18 14.25,2 14,2H10C9.75,2 9.54,2.18 9.5,2.42L9.13,5.07C8.5,5.32 7.96,5.66 7.44,6.05L4.95,5.05C4.73,4.96 4.46,5.05 4.34,5.27L2.34,8.73C2.21,8.95 2.27,9.22 2.46,9.37L4.57,11C4.53,11.34 4.5,11.67 4.5,12C4.5,12.33 4.53,12.65 4.57,12.97L2.46,14.63C2.27,14.78 2.21,15.05 2.34,15.27L4.34,18.73C4.46,18.95 4.73,19.03 4.95,18.95L7.44,17.94C7.96,18.34 8.5,18.68 9.13,18.93L9.5,21.58C9.54,21.82 9.75,22 10,22H14C14.25,22 14.46,21.82 14.5,21.58L14.87,18.93C15.5,18.67 16.04,18.34 16.56,17.94L19.05,18.95C19.27,19.03 19.54,18.95 19.66,18.73L21.66,15.27C21.78,15.05 21.73,14.78 21.54,14.63L19.43,12.97Z";
        const icon = (path, color) =>
          `<svg viewBox="0 0 24 24" style="width:24px;height:24px;flex:none;fill:${color};"><path d="${path}"></path></svg>`;
        const row = (path, label, on, badge) =>
          `<div style="display:flex;align-items:center;gap:14px;padding:10px 16px;font-size:14px;` +
          (on
            ? `background:rgba(3,169,244,.12);border-left:3px solid var(--primary-color);padding-left:13px;color:var(--primary-color);"`
            : `color:var(--secondary-text-color);"`) +
          `>${icon(path, on ? "var(--primary-color)" : "var(--secondary-text-color)")}` +
          `<span style="flex:1;${on ? "" : "color:var(--primary-text-color);"}">${label}</span>` +
          (badge
            ? `<span class="badge" style="min-width:18px;height:18px;box-sizing:border-box;padding:0 5px;display:inline-flex;align-items:center;justify-content:center;border-radius:9px;font-size:11px;font-weight:500;line-height:1;background:var(--warning-color);color:rgba(0,0,0,.87);">${badge}</span>`
            : "") +
          `</div>`;
        document.getElementById("root").innerHTML =
          `<div style="--warning-color:#ffa600;width:224px;background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:12px;overflow:hidden;">` +
          `<div style="padding:14px 16px;font-weight:500;color:var(--primary-text-color);border-bottom:1px solid var(--divider-color);">Home Assistant</div>` +
          `<div style="padding:6px 0;">${row(HOME, "Overview", false, "")}${row(GITHUB, "GitHub", true, "3")}${row(COG, "Settings", false, "")}</div>` +
          `</div>`;
        return;
      }
      if (panel) {
        // The sidebar panel, its WebSocket commands answered with the mock repositories and settings.
        const el = document.createElement("github-panel");
        el.panel = { url_path: "github-config", config: { version: "test" } };
        el.route = { path: `/${panel}` };
        el._expanded = expand || null;
        // Repositories ticked to follow them together
        if (select) el._selected = new Set(select);
        // The New repository form, filled in
        if (form) el._form = { ...el._form, ...form };
        // Branches ticked to delete them together
        if (branches) el._branchSel = new Set(branches);
        // The run unfolded in Running CI
        if (runOpen) el._runOpen = runOpen;
        // The pull request whose merge is being confirmed
        if (merging) el._merge = { key: merging };
        // The repository unfolded in My repositories
        if (ownedOpen) {
          el._ownedOpen = ownedOpen;
          el._repoItems.set(ownedOpen, mock["github_card/repo_items"]);
        }
        if (phone) mock["github_card/settings"].settings.phone_header = phone;
        el.hass = {
          states, entities, devices, language: "en", locale: { language: "en" },
          themes: { darkMode: dark },
          // The issues and pull requests come through their subscription, as from the background poller
          connection: {
            subscribeMessage: (cb, msg) => {
              if (msg?.type === "github_card/subscribe_items") setTimeout(() => cb(mock["github_card/items"]));
              return Promise.resolve(() => {});
            },
          },
          callWS: async (msg) => mock[msg.type],
        };
        document.getElementById("root").appendChild(el);
        return;
      }
      const el = document.createElement(type);
      el.setConfig({ type: `custom:${type}`, ...config });
      el.hass = { states, entities, devices, language: "en", locale: { language: "en" }, panels: { "github-config": {} }, themes: { darkMode: dark } };
      document.getElementById("root").appendChild(el);
      // The repository shown unfolded, or the zoom of the mini card on a repository (as a click on its line does).
      // A pull request just merged: the merge drawn for ten minutes, as when the merged count goes up.
      if (merge) {
        el._mergedAt = Date.now();
        el._update();
      }
      if (zoom) el._setZoom(true, zoom);
      else if (open) {
        el._openRepo = open;
        el._update();
      }
    },
    { type: s.type, config: s.config, states, entities: s.accountOnly ? accountOnly : entities, devices, open: s.open, zoom: s.zoom, merge: s.merge, panel: s.panel, phone: s.phone, mock: panelMock, expand: s.expand, select: s.select, form: s.form, branches: s.branches, runOpen: s.runOpen, merging: s.merging, ownedOpen: s.ownedOpen, sidebar: s.sidebar, dark: s.theme === "dark" }
  );
  await page.waitForTimeout(800);
  return page;
}

for (const s of shots.filter(mine)) {
  const page = await openCard(s);
  const box = await page.locator("#root").boundingBox();
  // A card with the 16 px of theme background around it; a panel edge to edge, as the other ha-* panels
  const clip = s.panel
    ? { x: box.x, y: box.y, width: Math.ceil(box.width), height: s.height || Math.ceil(box.height) }
    : { x: 0, y: 0, width: s.width + 32, height: Math.ceil(box.height) + 32 };
  const png = await page.screenshot({
    clip,
    animations: "disabled",
  });
  // Rewritten only when the pixels change: an identical picture never shows up as a modified file.
  const written = writeIfChanged(`${root}screenshots/${s.file}.png`, png);
  console.log(`screenshots/${s.file}.png${written ? "" : " (unchanged)"}`);
  await page.close();
}

// Animated captures: the full card's header, one GIF per state, light and dark. The CSS animations are paused and
// stepped frame by frame over a 7.2 s loop; each animation runs a whole number of its cycles in it (the closest to its
// real speed), so every GIF loops seamlessly whatever the machine's speed.
const FPS = 15;
const LOOP = 7200;
const WEATHER = { title: "ha-weather", repositories: ["juju35/ha-weather-card"], show_account: false };
const GIFS = [
  // Open issues and pull requests: commits pop along the graph, the head commit pulses, the amber count blinks.
  { name: "anim-issues", config: {} },
  // Nothing open: the same flow, without a count.
  { name: "anim-nothing-open", config: WEATHER },
  // A pull request just merged: the branch draws in and joins main.
  { name: "anim-merged", config: WEATHER, merge: true },
  // Night picture.
  { name: "anim-night", config: { illustration_theme: "night" } },
  // The panel's top bar: one picture per tab, day and night follow the theme.
  { name: "anim-panel-owned", panel: "owned", width: 960 },
  { name: "anim-panel-myissues", panel: "myissues", width: 960 },
  { name: "anim-panel-mine", panel: "mine", width: 960 },
  { name: "anim-panel-repos", panel: "repos", width: 960 },
  { name: "anim-panel-issues", panel: "issues", width: 960 },
  { name: "anim-panel-pulls", panel: "pulls", width: 960 },
  { name: "anim-panel-runs", panel: "runs", width: 960 },
  { name: "anim-panel-branches", panel: "branches", width: 960 },
  { name: "anim-panel-create", panel: "create", width: 960 },
  { name: "anim-panel-settings", panel: "settings", width: 960 },
];

// Pauses every CSS animation of the page (shadow trees walked by hand) at `frac` of the loop, then waits until the
// paused state is drawn: transform and opacity animations run on the compositor, which applies a new currentTime a
// frame later — a capture taken at once can catch the previous frame, and that one pixel off changes the palette of
// the whole GIF from one run to the next.
const freeze = (page, frac) =>
  page.evaluate(
    async ({ f, loop }) => {
      // Each root's getAnimations() (the document's and every shadow root's) includes the animations of ::before /
      // ::after, which Element.getAnimations() leaves out: they kept running and were caught at any phase.
      const set = new Set();
      const walk = (root) => {
        for (const a of root.getAnimations()) set.add(a);
        for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
      };
      walk(document);
      const anims = [...set];
      for (const a of anims) {
        const d = a.effect.getTiming().duration;
        a.pause();
        a.currentTime = (10 + f * Math.max(1, Math.round(loop / d))) * d;
      }
      await Promise.all(anims.map((a) => a.ready));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    { f: frac, loop: LOOP },
  );

for (const g of GIFS) {
  for (const theme of ["light", "dark"].filter(mine)) {
    const file = `${g.name}${theme === "dark" ? "-dark" : ""}`;
    const s = g.panel
      ? { file, theme, panel: g.panel, width: g.width }
      : { file, theme, type: "github-card", width: 460, config: { illustration_theme: "day", ...g.config }, merge: g.merge };
    const page = await openCard(s);
    // The header with the 16 px of theme background around the card; the panel's top bar alone.
    const box = await page.evaluate((panel) => {
      const r = document.querySelector("#root > *").shadowRoot.querySelector(panel ? ".topbar" : ".banner").getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, bottom: r.bottom };
    }, Boolean(g.panel));
    const clip = g.panel
      ? { x: box.x, y: box.y, width: box.width, height: Math.ceil(box.bottom - box.y) }
      : { x: 0, y: 0, width: s.width + 32, height: Math.ceil(box.bottom) };
    const dir = mkdtempSync(join(tmpdir(), "gh-frames-"));
    const frames = Math.round((FPS * LOOP) / 1000);
    for (let i = 0; i < frames; i++) {
      await freeze(page, i / frames);
      await page.screenshot({ path: join(dir, `f${String(i).padStart(3, "0")}.png`), clip });
    }
    // A deterministic GIF: palette from the frames only, ordered dithering, bit-exact muxing.
    execFileSync("ffmpeg", [
      "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(dir, "f%03d.png"),
      "-vf", `scale=${Math.round(clip.width)}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`,
      "-fflags", "+bitexact", "-flags", "+bitexact", "-loop", "0", join(dir, "out.gif"),
    ]);
    const written = writeIfChanged(`${root}screenshots/${file}.gif`, readFileSync(join(dir, "out.gif")));
    console.log(`screenshots/${file}.gif${written ? "" : " (unchanged)"}`);
    rmSync(dir, { recursive: true });
    await page.close();
  }
}

await browser.close();
