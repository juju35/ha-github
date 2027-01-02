/*
 * GitHub panel for Home Assistant (administrators only)
 * https://github.com/juju35/ha-github
 *
 * Eight tabs under the toolbar, as in Smart Comfort and IPTV (text tabs, the active one underlined, the tab in the
 * address, Settings last):
 * - Repositories: the repositories of other accounts to follow with the core GitHub integration — your starred ones
 *   suggested (if chosen), any other added by its name or address (github_card/add_repository); yours are followed from
 *   My repositories. Follow or stop following one, the ticked ones or all of them at once (one reload of the GitHub
 *   integration for the whole change), through the github_card/* WebSocket commands. Each followed repository shows
 *   its live counters and unfolds the GitHub Card's details; the head gives the totals (stars, open issues and pull
 *   requests), the GitHub account (followers…) closes the list;
 * - My repositories: every repository of your GitHub account, followed or not, with the counters and latest activity
 *   of the Repositories tab, read from the GitHub API (github_card/owned, cached 5 minutes; loaded when the tab opens,
 *   Refresh asks GitHub again);
 * - Running CI: the workflow runs under way or queued of your repositories, the releases first, their jobs unfolded, a
 *   Cancel button (github_card/runs, run_jobs, cancel_run);
 * - Issues and Pull requests: the open ones of the followed repositories, most recently updated first, from the
 *   GitHub API (github_card/items, cached 5 minutes by the integration; Refresh asks GitHub again);
 * - My pull requests: the open pull requests you authored, in any repository (not only the followed ones), from a
 *   GitHub search (github_card/mine, cached 5 minutes; loaded when the tab opens, Refresh asks GitHub again);
 * - Branches: the branches of your own repositories (the default ones left out) whose last commit is older than
 *   the age set in Settings, with their open pull request, the merged ones told apart; tick some and delete them (github_card/branches,
 *   github_card/delete_branches);
 * - New repository: shown only when the GitHub CLI (gh) is installed on the Home Assistant host and signed in
 *   (github_card/gh_status); creates a repository with gh — name, owner, description, website, topics, visibility
 *   (github_card/create_repo);
 * - Settings: which repositories are offered (name patterns, starred ones, archived ones ignored), the new issue / pull request
 *   notifications, and the title bar hidden (the tabs and the menu button stay).
 */

export const GITHUB_PANEL_VERSION = "3.11.0";
// No Activity tab since 2.3.0: the Repositories tab shows the same; /github-config/activity opens Repositories.
// Your own first (repositories, issues, pull requests), then the followed repositories of other accounts and theirs
export const GITHUB_PANEL_TABS = ["owned", "runs", "myissues", "mine", "repos", "issues", "pulls", "branches", "create", "settings"];
// The tab of the base address (/github-config), the first one
export const GITHUB_PANEL_HOME = "owned";
// Upper bound of the minimum age of the Branches tab, in days (kept in step with const.py)
export const GITHUB_PANEL_MAX_BRANCH_AGE = 3650;
// Topics of a new repository: at most this many (kept in step with gh_cli.py)
export const GITHUB_PANEL_MAX_TOPICS = 20;
// Protections of a new repository, in the order they are applied (kept in step with REPO_PROTECTIONS of const.py),
// and their defaults when the settings are not loaded yet
export const GITHUB_PANEL_PROTECTIONS = [
  "repo_empty_commit", "repo_squash_only", "repo_squash_pr", "repo_delete_branch", "repo_auto_merge", "repo_no_wiki",
  "repo_protect_branch", "repo_protect_tags",
];
export const GITHUB_PANEL_PROTECTION_DEFAULTS = {
  repo_empty_commit: true, repo_squash_only: true, repo_squash_pr: true, repo_delete_branch: true, repo_auto_merge: false,
  repo_no_wiki: true, repo_protect_branch: true, repo_protect_tags: true,
};
// Bounds of the items refresh interval, in minutes (kept in step with const.py)
export const GITHUB_PANEL_MIN_REFRESH = 1;
export const GITHUB_PANEL_MAX_REFRESH = 1440;
// Orders of the Repositories tab (see GitHubPanel._rows)
export const GITHUB_PANEL_SORTS = ["followed", "name", "stars", "issues", "pulls"];
// Orders of the My repositories tab (see GitHubPanel._ownedRows)
export const GITHUB_PANEL_OWNED_SORTS = ["name", "pushed", "stars", "issues", "pulls"];
