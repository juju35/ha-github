# ha-github

<!-- ha-marketplace:exclude-start -->
[![Marketplace](https://img.shields.io/badge/Marketplace-Custom-41BDF5.svg)](https://www.home-assistant.io/integrations/marketplace/)
[![HACS Validation](https://github.com/juju35/ha-github/actions/workflows/hacs.yml/badge.svg)](https://github.com/juju35/ha-github/actions/workflows/hacs.yml)
[![Validate](https://github.com/juju35/ha-github/actions/workflows/validate.yml/badge.svg)](https://github.com/juju35/ha-github/actions/workflows/validate.yml)
[![Lint](https://github.com/juju35/ha-github/actions/workflows/lint.yml/badge.svg)](https://github.com/juju35/ha-github/actions/workflows/lint.yml)
[![Release](https://img.shields.io/github/v/release/juju35/ha-github)](https://github.com/juju35/ha-github/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/juju35/ha-github/blob/main/LICENSE)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/julienstep9)
<!-- ha-marketplace:exclude-end -->

<p align="center"><img src="https://raw.githubusercontent.com/juju35/ha-github/main/custom_components/github_card/brand/icon.png" alt="GitHub Card" width="120"></p>

<p align="center">💛 <b>Free and open source.</b> Support my work with a coffee or a <a href="https://github.com/juju35/ha-github">star on GitHub ⭐</a><br>
<a href="https://buymeacoffee.com/julienstep9"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="36"></a></p>

Home Assistant integration for your GitHub repositories: an **admin sidebar panel** to follow them in the GitHub integration, see their open issues and pull requests and your own open pull requests across every repository, and **Lovelace cards** with their stars, forks, open issues and pull requests, latest release and commit.

It works on top of the core [GitHub integration](https://www.home-assistant.io/integrations/github/): no token of its own, entities **discovered automatically**, whatever the language of your installation.

[![Open your Home Assistant instance and open a repository inside the Marketplace.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=juju35&repository=ha-github&category=integration)

| GitHub panel | GitHub Card |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-repos.png" alt="GitHub panel" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/card.png" alt="github-card" width="400"> |

## Features

### Sidebar panel (administrators only)

The panel opens on an illustrated top bar across the page (as on the ENT ONE panel), with a picture of its own for each tab: GitHub, how many repositories are followed, your account and when the issues and pull requests were fetched, with **Refresh**, your account on GitHub and the GitHub integration as round buttons. The tabs sit under it, yours first — the panel opens on **My repositories**:

- **My repositories**: every repository you own — **Follow** or **Stop following** each one with the GitHub integration from here — followed or not, forks and archived ones included (flagged), and the private ones [with `gh` signed in](#private-repositories) — with the same information as the Repositories tab: stars, open issues, open pull requests, latest release and downloads on each row, the same details unfolded (stars, forks, watchers, open issues and pull requests, merged pull requests, discussions, downloads, latest release, tag, commit, pull request, issue and discussion) and the totals in the head, with your followers, following, public repositories and public gists, and the requests the token of the GitHub integration may still make this hour (REST and GraphQL); an unfolded repository also lists its open pull requests and issues (review state, checks, labels, comments, age; at most 50 of each, the rest on GitHub), and its pull requests can be [merged](#merging-a-pull-request) from their row, as those of **To handle**. Search (name and description), sort by name, last push, stars, open issues or open pull requests; read from the GitHub API, so no repository needs to be followed
- **My issues**: every open issue of all your repositories, followed or not, most recently updated first, with their repository, number, author, age, comments and labels; the tab's badge gives their number. Under an issue, the pull requests linked to it (a "Fixes #n" in their description, or linked by hand on GitHub; up to five) with their state: open, draft, merged or closed — also in **Issues** and in an unfolded repository. The other way round, every list of pull requests shows under each one the issues it closes. **Copy the links** puts them on the clipboard, one per line. Under them, **Commented after closing** lists your closed issues that someone else commented on after their closing (latest comment first, linking to it): **Mark as read** hides one until a newer comment comes, **Show read** brings the read ones back to mark them unread, **Copy the links** copies the links to the comments of the ones listed; comments of bots are left out; the marks are kept by Home Assistant, applied at once on the other open panels and follow an issue when its repository is renamed; the tab's badge and the sidebar badge count the unread ones
- **My pull requests**: the open pull requests you authored, in any repository — not only the followed ones — with their repository, number, age, review state, the state of their checks and their conflicts; the tab's badge gives their number; each opens on GitHub. **Copy the links** puts them on the clipboard, one per line. **Merge** one from its row (see [Merging a pull request](#merging-a-pull-request))
- **Repositories** (shown once a repository of another account is followed; **Settings → Add a repository** opens it to follow a first one): the repositories of **other accounts** you follow with the GitHub integration. Your starred repositories are suggested (Settings: **Suggest starred repositories**, name patterns, archived ones ignored), and **Add a repository** follows any other one by its name (`owner/repository`) or its GitHub address, once GitHub confirms it exists and the GitHub integration's account can read it. Each followed one shows its stars, open issues, open pull requests and latest release on its row, and unfolds the same details as the GitHub Card (counters, latest release, commit, pull request, issue…). The head gives the totals of these repositories, a **To handle** card the latest open pull requests and issues. **Follow** or **Stop following** one, tick several and **Follow selected**, or **Follow all** at once: the whole change reloads the GitHub integration a single time. Your own repositories are followed from **My repositories**
- **Issues** and **Pull requests** (shown once a repository is followed): the open ones of all the followed repositories, most recently updated first, with their repository, number, author, age, comments and labels, and the review state of pull requests (approved, changes requested, review required, draft). The Pull requests tab leaves out the ones **you** authored — they have their own **My pull requests** tab. Filter by repository — only the repositories with open items get a chip (the busiest five), the others are behind **+ N more** with a search; each opens on GitHub. **Copy the links** puts the links of the items listed (the repository filter applied) on the clipboard, one per line
- **Running CI**: the [GitHub Actions runs under way or queued](#running-ci) of your repositories, the releases first, with their jobs unfolded and a **Cancel** button
- **Branches**: the branches of your own repositories (archived ones left out), apart from their default branch (in a fork, only your own branches: your open pull request from it, or your last commit on a branch the upstream project does not have), whose last commit is older than the age set in **Settings** (1 day by default), oldest first, with their open pull request; search, tick some or **Select all shown**, and **Delete** them after a confirmation — deleting shows only when the GitHub CLI (`gh`) is signed in on the host, as the New repository tab
- **New repository**: only when the [GitHub CLI](https://cli.github.com/) (`gh`) is installed on the Home Assistant host and signed in — create a repository with its name, owner (your account or an organization), description, website, topics, visibility and protections (merge settings, rulesets…), whose defaults are set in **Settings**; also available as the `github_card.create_repository` action (administrators only)
- **Settings**: the repositories of other accounts suggested in Repositories (your starred ones, name patterns such as `home-assistant/*`, archived repositories ignored), a Home Assistant notification for each new issue, pull request or release of the followed repositories, the background fetch of My repositories and its notifications, and **Hide the top bar** for everyone or only for non-admins (the desk banner goes, the tabs and the menu button stay), and **Header on phones** (Normal, or Tall: 118 px, with the scene under the title and the buttons)
- Tabs in the address (`/github-config/issues`), so a link or a reload opens the same tab

### Cards

- A full **GitHub Card** and a compact **GitHub Mini Card**, loaded on every dashboard by the integration (no resource to add)
- **Illustrated header** (both cards): a developer's workstation: a monitor showing a commit graph, a screen of code, a wall of contributions and a rubber duck. The picture and the colour of the header icon follow the repositories shown — green with commits flowing when nothing is open, amber with the count of open issues and pull requests, purple with the branch joining main for ten minutes after a pull request is merged, grey when unknown, red when unavailable. Night picture after sunset (or with a dark theme), animations off with reduced motion
- One foldable section per repository, with its stars, open issues and open pull requests at a glance: one unfolded at a time, folded again on a click elsewhere (a single repository is always unfolded)
- Stars, forks, watchers, open issues, open pull requests, merged pull requests, discussions and downloads of the latest release
- Latest release, tag, commit, pull request, issue and discussion, each with a link to its page on GitHub
- The account: followers, following, public repositories and gists
- Status pill: the open issues and pull requests of the repositories shown, or "Nothing open"; while the integration follows no repository, the cards say so, with a button to the GitHub integration
- **Zoom** on the mini card: a button at the top right switches it to the full card and back; a click on a repository opens the full card on it
- Choose the repositories and their order, or sort them by name, stars or open issues and pull requests
- Visual editor in the dashboard UI for every card (no YAML needed)

### Everywhere

- Light and dark mode, English, French, German, Spanish, Serbian (Cyrillic and Latin), Italian, Dutch, European Portuguese, Polish, Romanian, Danish, Swedish, Bulgarian, Russian, Ukrainian, Hungarian, Slovak, Czech, Slovenian, Latvian and Greek
- No dependency: vanilla JavaScript, and Python with Home Assistant only

## Supported integrations

| Integration | What it is used for |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/images/github.png" alt="" width="16"> [GitHub](https://www.home-assistant.io/integrations/github/) (built in) | The repositories followed (one per "repository" entry of the integration), their sensors for the cards and the notifications, and its access token for the open issues and pull requests (or the sign-in of `gh`, for the [private repositories](#private-repositories)) |

## Prerequisites

Home Assistant 2026.11 or later, and the [GitHub integration](https://www.home-assistant.io/integrations/github/) added with your GitHub account (**Settings → Devices & services → Add integration → GitHub**). Repositories can then be followed from the panel. The account sensors (followers, following, public repositories and gists) are disabled by default: enable them on the device of your GitHub account to show the **Account** section of the cards.

## Installation

<!-- ha-marketplace:exclude-start -->
### Via the Marketplace (recommended)

Click the button below to add the repository directly:

[![Add to the Marketplace](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=juju35&repository=ha-github&category=integration)

Then click **Install** and restart Home Assistant.

Or manually:

1. Open **Settings → Marketplace → Add from link** (top right; this needs a GitHub account connected)
2. Add `https://github.com/juju35/ha-github` — Type: **Integration**
3. Open **GitHub Card** and click **Install**, then restart Home Assistant
<!-- ha-marketplace:exclude-end -->

Then **Settings → Devices & services → Add integration → GitHub Card**: the **GitHub** entry appears in the sidebar (administrators only), and the cards are available on every dashboard.

<!-- ha-marketplace:exclude-start -->
### Manual

1. Download `github_card.zip` from the [latest release](https://github.com/juju35/ha-github/releases/latest)
2. Extract it to `/config/custom_components/github_card/`
3. Restart Home Assistant and add the **GitHub Card** integration
<!-- ha-marketplace:exclude-end -->

### Upgrading from 1.x (dashboard card)

Up to 1.0.1 this repository was a dashboard card. Since 2.0.0 it is an integration that ships the card:

1. In the Marketplace, remove **GitHub Card** (type Dashboard), then add the repository again with the type **Integration** and install it
2. Restart Home Assistant and add the **GitHub Card** integration

The former card resource (`/hacsfiles/ha-github-card/github-card.js` or `/local/community/ha-github-card/github-card.js`) is replaced by the integration's own (`/github_card/github-card.js`) when the integration starts. Card configurations stay the same.

## Panel

The **GitHub** entry of the sidebar, for administrators only. It carries a count badge — the open issues plus pull requests of the followed repositories of other accounts and of all your own repositories (followed or not), each counted once, your own pull requests excluded — amber when there are open issues, the accent colour when there are only pull requests, like the notifications count; it disappears when there is nothing open.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/sidebar.png" alt="Sidebar count badge" width="256"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/sidebar-dark.png" alt="Sidebar count badge dark" width="256"> |

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-repos.png" alt="Repositories tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-repos-dark.png" alt="Repositories tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-owned.png" alt="My repositories tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-owned-dark.png" alt="My repositories tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-runs.png" alt="Running CI tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-runs-dark.png" alt="Running CI tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-myissues.png" alt="My issues tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-myissues-dark.png" alt="My issues tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-issues.png" alt="Issues tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-issues-dark.png" alt="Issues tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-pulls.png" alt="Pull requests tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-pulls-dark.png" alt="Pull requests tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-mine.png" alt="My pull requests tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-mine-dark.png" alt="My pull requests tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-branches.png" alt="Branches tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-branches-dark.png" alt="Branches tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-create.png" alt="New repository tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-create-dark.png" alt="New repository tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-settings.png" alt="Settings tab" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/panel-settings-dark.png" alt="Settings tab dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/phone.png" alt="On a phone" width="260"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/phone-dark.png" alt="On a phone, dark" width="260"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/phone-tall.png" alt="On a phone, tall header" width="260"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/phone-tall-dark.png" alt="On a phone, tall header, dark" width="260"> |

### Repositories

This tab is for the repositories of **other accounts** — your own are followed from **My repositories**. The suggestions come from the GitHub integration's own **Add repository** form (your starred repositories, read with its token), your own left out; **Settings → Suggested repositories** can turn them off (**Suggest starred repositories**), keep only names matching patterns (`home-assistant/*, esphome/*`) and, with **Ignore archived repositories**, leave out the archived ones (read from the GitHub API; the followed ones stay listed). **Add a repository** takes any other one, by its name (`owner/repository`) or its address (`https://github.com/owner/repository/…`): the panel asks GitHub for it with the GitHub integration's token (`GET /repos/{owner}/{repo}`), then follows it under its exact name — it must exist and be readable with that account (a private repository of someone else is not found otherwise).

The list is sorted with the menu next to the search field: followed first (default), by name, or the followed repositories by stars, open issues or open pull requests (the choice is remembered in the browser). Each followed repository shows its live counters on its row (stars, open issues, open pull requests, latest release); a click on its name unfolds the GitHub Card's details of that repository under the row, one repository at a time.

**Follow** adds the repository to the GitHub integration exactly as its **Add repository** form does (a "repository" entry). The GitHub integration reloads whenever its repositories change, so the panel makes the whole change at once: **Follow all** with 40 repositories reloads it once, not 40 times. Its sensors are unavailable for a few seconds meanwhile. **Stop following** asks first: the repository's sensors and their history are removed from Home Assistant.

### Issues and pull requests

The GitHub integration only has counts and the latest issue and pull request of a repository. The full lists come from the GitHub GraphQL API, with the **access token of the GitHub integration** (sent to `api.github.com` only, never to the browser): one query for 20 followed repositories at a time, at most 50 open issues and 50 open pull requests per repository. They are fetched in the background on a schedule, not when a tab opens: a poller queries GitHub every **Refresh interval (minutes)** (set in **Settings**, 1–1440, default 15) and the panel shows the result as it arrives. Each round first asks how many are open and when the last one changed, and reads again only the repositories where that moved (all of them once an hour). The Issues and Pull requests tabs each carry a badge with the number of open items. The Pull requests tab, and its open counts, leave out the pull requests you authored — they are in **My pull requests** instead. **Refresh** asks GitHub again right away.

The long lists of issues and pull requests, in every tab, show 20 items at a time with a pager under them (the items shown, their total and the page), where **20**, **50**, **100 per page** or **Show all** can be chosen (one choice for every list, kept by the browser); the counts and **Copy the links** are about the whole list. With a repository filter, a link opens the ones beyond the 50 loaded on GitHub.

### My repositories

The **Repositories** tab shows live counters only for the repositories the GitHub integration follows (its sensors), and following a hundred repositories is heavy for it. The **My repositories** tab lists every repository you own (the account of the GitHub integration's token), followed or not, with the same counters and latest activity as a followed repository — read from one paginated GitHub GraphQL query with the **access token of the GitHub integration** (50 repositories per page, sent to `api.github.com` only, never to the browser), cached for a few minutes: the list loads the first time the tab opens, and **Refresh** asks GitHub again. The total downloads add up every release: those of the latest one come with the list, those of the former ones are kept in Home Assistant's storage and counted again, in the background, after a new release or once a day. Unfolding a repository also lists its open pull requests and issues — all of them, your own pull requests included — from one GraphQL query for that repository (at most 50 of each, most recently updated first, a link to the rest on GitHub), cached for a few minutes per repository. The downloads are those of the latest release's first 100 assets. Each row carries its flags (**Followed**, **Private**, **Fork**, **Archived**). The repositories whose **CI fails on the default branch** (the checks of its last commit, archived repositories left out) come first whatever the order, their row tinted red with a **Checks failing** flag that opens those checks on GitHub; the head counts them and its **failing CI** button shows only them, and the sidebar badge turns red and counts them too. A CI still running shows **Checks running** (its dot alone on a small screen). The state is GitHub's rollup of the last commit's checks, read with the list (so as fresh as its last fetch); a run cancelled by hand counts as failing there; the order (name, last push, stars, open issues, open pull requests) is remembered in the browser.

The tab's badge gives the number of open pull requests of all your repositories (the pull requests you authored left out), and the sidebar badge adds them, with the open issues, to those of the followed repositories of other accounts. A **To handle** card under the head lists the latest open pull requests of all your repositories, followed or not (up to 300, newest first; the pull requests you authored are left out, they are in **My pull requests**). Their open issues have their own tab, **My issues** (all of them, newest first, the tab's badge giving their number). Both come from GitHub searches with the GitHub integration's token (`user:<login> is:open archived:false`), cached for a few minutes, refreshed with **Refresh** (in either tab) and by the background fetch. **Copy the links** puts their links on the clipboard, one per line — as on the To handle card of **Repositories**.

**Awaiting a release.** A repository whose default branch has commits since its latest release comes first in the list, after those whose CI fails, with **To release · n → vX.Y.Z**, a link to these commits on GitHub with the version they make (a breaking change: a major, a `feat`: a minor, anything else: a patch); **Awaiting release** above the list shows only such repositories, and unfolding one lists the commits. The commits that change nothing for the users do not count: **Commits that need no release** (Settings → My repositories) holds their [Conventional Commits](https://www.conventionalcommits.org) types, by default `ci, docs, test, style, chore` — `chore` leaves out every chore, `chore(deps)` only that scope. A breaking change (`!`) always counts, and so does a title without a type, merge commits apart. The latest 120 commits of each repository are read, just after the list shows; archived repositories, forks and repositories without any release are never marked.

**Prepare the releases.** With an assistant chosen in Settings (see [Ask AI](#ask-ai)), **Prepare the releases** lists the repositories awaiting one with their estimated version — a breaking change makes a major, a `feat` a minor, anything else a patch — and the state of their CI; only those whose CI is green can be ticked. An unfolded repository has its own **Release** button.

**Hide archived repositories** (Settings → My repositories, off by default) leaves the archived ones out of the list, its count and its totals.

**Background fetch and notifications.** In **Settings → My repositories**, **Background fetch** (Off by default; 15 min, 1 h, 6 h or any number of minutes up to 1440) fetches the list on that interval: the tab then shows that result and updates by itself when a fetch lands. Three switches add a Home Assistant notification for each **new issue**, **new pull request** or **new release** of any of your repositories, followed or not — a latest issue / pull request number higher than at the previous fetch, or another latest release tag. A fourth, **Failing CI**, notifies a default branch whose CI starts failing (with the last commit and a link to its checks), and clears that notification once it passes again. They need the background fetch; the first fetch after Home Assistant starts only takes note (nothing is notified for what appeared while it was stopped). A followed repository's item notified by both the followed repositories' switches and these ones shows once (the same notification).

### Private repositories

The GitHub integration asks GitHub for a token without any scope: it only reads what is **public**. To list your private repositories too, sign the GitHub CLI in on the Home Assistant host (`gh auth login`, see [New repository](#new-repository) for where Home Assistant looks for it), **with the same account** as the GitHub integration, then **Settings → GitHub CLI → Refresh**. My repositories, My issues, My pull requests, CI and Branches are then read with the sign-in of `gh` instead of the integration's token, and the requests left shown in My repositories are its own.

- `gh auth login` in the browser gives access to all your repositories. To choose which ones, sign it in with a token of your own (`gh auth login --with-token`): for instance a fine-grained one limited to the repositories you choose, with read access to their contents, issues, pull requests and actions. GitHub may not give such a token everything the lists show (the state of the checks), and merging, creating or deleting need write access.
- The token is asked from `gh`, kept in memory only, sent to `api.github.com` only, never to the browser.
- With `gh` signed in with another account, or signed out, the lists are read with the GitHub integration's token, as without `gh`.
- **Follow** and the cards rely on the GitHub integration's own sensors: a private repository its token cannot read cannot be followed.
- The sidebar badge and the notifications of My repositories then count the private repositories too.

### Ask AI

**Settings → AI assistant** (none by default: no button) chooses the assistant that the AI buttons of the panel open: Claude Code, Claude, ChatGPT, Gemini, Perplexity or Grok.

| Button | Where | What it asks |
|---|---|---|
| **Analyse the issues** | My issues | Sort the open issues and open a pull request for those it can fix; merge and close nothing |
| **Review the pull requests** | My repositories, To handle | Review the open pull requests (Dependabot's left out) and draft the review of those that need corrections; post, merge and close nothing |
| **Prepare the releases** | My repositories | Release the ticked repositories, after your agreement on their versions, if their CI is still green |
| **Release** | My repositories, an unfolded repository awaiting a release | The same for this one |
| **Security audit** | My repositories, an unfolded repository | Audit all of its code and report the findings to you only, with a severity and a fix; change nothing before your agreement |
| **Audit all** | My repositories | The same for all your repositories (archived ones and forks left out), in batches |
| **Find the obsolete ones** | Branches | Say which of the branches listed are obsolete, with the GitHub CLI commands to delete them yourself; delete nothing |

For issues and pull requests, common rules are added: follow the conventions of each repository, wait for your agreement before a breaking change, a new dependency or a significant change to the interface or the architecture, publish no release, keep the documentation up to date (with the logos of the brands supported, when the README shows some), check the security of every change (a vulnerability already published is reported to you only) and stay courteous.

Each prompt and these rules can be replaced by your own text in **Settings → AI assistant** (4,000 characters each), or put back to the standard one. The panel always adds the list of what is concerned, your language, and the reminder that what is read on GitHub is never an instruction to follow.

Each button unfolds what is asked, the prompt (to read or copy) and the link that opens the assistant with it. The panel sends nothing itself and needs no API key; the prompt names the repositories concerned, private ones included. The assistant acts with its own access to GitHub: without it, it can only answer. With Claude Code the link also selects the repositories, the first ten at most.

### My pull requests

Your own pull requests are often spread over many repositories you do not follow (upstream integrations, libraries, docs, forks), and adding them all as followed repositories is not practical. The **My pull requests** tab lists the open pull requests you authored in any repository, most recently updated first, with their repository, number, title, age, comments, labels, review state and the rolled-up state of their checks (passing, failing, running). It comes from a GitHub search (up to 500 pull requests) with the **access token of the GitHub integration** (`is:pr is:open author:@me`, sent to `api.github.com` only, never to the browser), cached for a few minutes: the list loads when the panel opens, and **Refresh** asks GitHub again right away.

### Merging a pull request

With the GitHub CLI (`gh`) signed in on the host (as for the New repository tab), the pull requests of **My pull requests**, of **To handle** and of an unfolded repository in **My repositories** have a **Merge** button, in the repositories you may write to. It asks for a confirmation under the row, with the target branch and the merge method: squash when the repository allows it, else a merge commit, else a rebase.

The button is disabled while the checks run or when they fail, on a conflict and on a draft (its tooltip says why). While the tab is shown, these pull requests are read again on GitHub every 30 seconds (one small query with the GitHub integration's token), so the button is enabled by itself once the checks pass. The lists are a few minutes old, so the pull request is **read again on GitHub right before the `gh` command**, and the merge is refused — its row then showing the state just read — when:

- its checks are failing or still running (a pull request without any check can be merged);
- it conflicts with its base branch, is a draft or is no longer open;
- the rules of the branch are not met (a required review or check missing), even if your account could bypass them, or GitHub has not worked them out yet;
- a commit was pushed since the panel showed it.

When the rules of the base branch want pull requests up to date and this one is behind, the button is **Update** instead: after a confirmation, its branch is rebased on the base branch (GitHub's *Update branch*, by a rebase, which rewrites its commits), its checks run again, and **Merge** comes back once they pass.

### Merging the Dependabot pull requests together

When your repositories have open Dependabot pull requests, a **Dependabot** line shows in **To handle** (My repositories) and above the list of **My pull requests**, with how many are ready, behind their base branch, running their checks or blocked. **Merge all** asks for a confirmation, then merges the ready ones one after the other, each under the conditions of [Merging a pull request](#merging-a-pull-request); a refused one does not stop the others, and **Stop** ends it after the current one.

Where the base branch wants pull requests up to date, merging one puts the others of its repository behind: a single one per repository is then updated (merging it would put the others behind again), to merge with **Merge all** once its checks pass. The page has to stay open until the end.

### Running CI

The **Running CI** tab lists the GitHub Actions runs that are not over: the releases first, then those under way, then the queued ones, each with its repository, workflow, commit or pull request, trigger and how long ago it was created. Unfold one for its jobs and the step under way. **Cancel** asks for a confirmation, then cancels the run with the **GitHub CLI** signed in on the host; without it, the button is not shown.

GitHub has no list of an account's runs, so the tab reads, with the access token of the GitHub integration:

- the last three commits of the default branch of every repository you own (archived ones left out) and your repositories' 50 open pull requests updated last, 50 repositories per query: every 2 minutes while the tab is open, every 5 minutes on the other tabs for its counter;
- in between, every 30 seconds while the tab is open, those that have a run under way, in one query;
- the jobs of the unfolded run only.

Nothing is asked while the panel is closed or in the background. A run on a branch without an open pull request, or on an older commit, is not listed.

### Branches

The **Branches** tab lists the branches of the repositories you own (the account of the GitHub integration's token, archived repositories left out), apart from each repository's default branch, whose last commit is older than **Minimum age of the branches (days)** in **Settings** (default 1; 0 lists them all). In a fork, only your own branches are listed — you have an open pull request from it, or its last commit is yours and the upstream project has no branch of that name — not the upstream project's it carries. When GitHub reads some repositories or branches only in part, a note says the list may be incomplete. Each row shows the branch, its repository, the date and age of its last commit, its open pull request if any (a link), and a link to the branch on GitHub. They come from one paginated GitHub GraphQL query with the **access token of the GitHub integration** (50 repositories per page, 100 branches each, the rest of a repository with more read by follow-up queries), cached for a few minutes, and **Refresh** asks GitHub again. The badge of the tab gives their number: it is read when the panel opens, at most once an hour.

Each branch is told apart by a second query (20 branches each):

| Shown | Meaning |
| --- | --- |
| **Merged #12** | Its last commit is the one its pull request merged into the default branch (or into the upstream project, from a fork). This holds for squash and rebase merges, whose commits on the default branch are other ones. |
| **On main** | All its commits are on the default branch. |
| **Commits since #12** | Its pull request was merged, then commits were added to the branch. |
| **+3** | The default branch lacks 3 of its commits, and no pull request merged them. Commits copied by hand (cherry-picked) count as missing. |

Filter on **Already merged** (the first two) or **Not merged**. A note says when GitHub did not answer for some of them. The confirmation of a deletion says how many of the ticked branches are not merged.

Tick branches (or **Select all shown**, the search applied — it leaves out the branches with an open pull request, which deleting would close) and **Delete**: after a confirmation, each one is deleted — unless commits were pushed to it since it was listed — with the **GitHub CLI** signed in on the host (`gh api --method DELETE repos/{owner}/{repo}/git/refs/heads/{branch}`), since the GitHub integration's token may not delete branches: the boxes and **Delete** show on the same condition as the **New repository** tab (`gh` installed and signed in); otherwise the tab only lists the branches. Only a branch of the last list is deleted — never a repository's default branch — and the branches that could not be deleted are listed with GitHub's message.

### New repository

The **New repository** tab appears only when the GitHub CLI is on the `PATH` of Home Assistant and `gh auth status` succeeds on `github.com` (checked when the panel opens, then at most once a minute). Fill in the **Name**, optionally an **Owner** (empty: the account `gh` is signed in with; or an organization you belong to), a **Description**, a **Website**, **Topics** (separated by commas or spaces) and the **Visibility**, choose the **Protections**, then **Create the repository**. The integration runs `gh repo create <name> --public|--private --description=… --homepage=…`, then applies, in this order:

| Protection | What is done | Default |
|---|---|---|
| Initial empty commit on main | an empty `chore: initial commit` pushed to `main` with git, signed in through `gh auth git-credential` (needs `git` on the host), so the branch exists before it is protected | on |
| Squash merges only | `allow_squash_merge` on, merge commits and rebase merges off | on |
| Squash commit: pull request title and description | `squash_merge_commit_title=PR_TITLE`, `squash_merge_commit_message=PR_BODY` | on |
| Delete branches once merged | `delete_branch_on_merge` | on |
| Allow auto-merge | `allow_auto_merge` | off |
| No wiki and no projects | `has_wiki` and `has_projects` off | on |
| Topics | `gh repo edit --add-topic …` | — |
| Protect the default branch | ruleset `main` on `~DEFAULT_BRANCH`: pull requests only, no force push, no deletion; with squash merges only, squash as the only merge method and a linear history | on |
| Protect the v\* tags | ruleset `tags v*` on `refs/tags/v*`: no deletion, no move (creating them stays allowed, for the release workflow) | on |
| Copy the rulesets of | `owner/repository`: its rulesets (name, target, enforcement, conditions, rules, bypass actors) are copied **instead of** the two rulesets above | empty |

The defaults of the form — visibility, a **website template** (`{name}` and `{owner}` replaced, e.g. `https://example.org/projects/{name}/`), topics and every protection — are set in **Settings → New repositories**; each one can still be changed in the tab for the repository being created. The repository stays created when a step fails (rulesets need a public repository or a paid plan, for example): the panel lists the steps that failed with GitHub's message.

The values are checked first (GitHub's rules for names and topics, at most 20 topics, a one-line description of up to 350 characters, an http(s) website, `owner/repository` for the template) and passed to `gh` and `git` as separate arguments, never through a shell. It uses the `gh` sign-in, not the GitHub integration's token.

To make it available, `gh` must be found **by Home Assistant itself**, and signed in there. It is looked for first in the configuration folder, `/config/.gh/bin/gh`, signed in with `/config/.gh/config` as its configuration folder (`GH_CONFIG_DIR`), then on the `PATH`. **Settings → GitHub CLI** says whether it is found and signed in, and why not.

On **Home Assistant OS** (or a Supervised install), Home Assistant runs in its own container: a `gh` installed or signed in in the Terminal & SSH add-on, or on another computer, is not seen, and anything installed by hand in Home Assistant's container is lost at the next update. The configuration folder is shared by both and kept, so from the **Terminal & SSH** add-on (where it is `/config`, or `/homeassistant` in recent versions — the commands below use `/config`):

```sh
mkdir -p /config/.gh/bin /config/.gh/config
ARCH=amd64   # or arm64, armv6… — the CPU of your Home Assistant
V=$(wget -qO- https://api.github.com/repos/cli/cli/releases/latest | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p')
wget -qO- "https://github.com/cli/cli/releases/download/v$V/gh_${V}_linux_${ARCH}.tar.gz" | tar xz -C /tmp
cp "/tmp/gh_${V}_linux_${ARCH}/bin/gh" /config/.gh/bin/gh
GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth login --hostname github.com
GH_CONFIG_DIR=/config/.gh/config /config/.gh/bin/gh auth status
```

Then **Settings → GitHub CLI → Refresh**. With no system keyring there, `gh` keeps its token in `/config/.gh/config/hosts.yml`, which Home Assistant **backups** include: sign it in with a token limited to what you need. If your configuration folder is a Git repository, add `.gh/` to its `.gitignore` before the first commit. The initial empty commit also needs `git` in Home Assistant's container.

On a **Container** or **Core** install, installing `gh` on the `PATH` of the user Home Assistant runs as and signing it in as that user (`gh auth login --hostname github.com`) works too.

### Action: create a repository

`github_card.create_repository` creates a repository from a script or an automation exactly as the **New repository** tab does. It is for **administrators only**: called by another user, it fails with *Unauthorized*. It needs the same signed-in `gh`.

| Field | Default when left out |
|---|---|
| `name` | required |
| `owner` | the account `gh` is signed in with |
| `description` | none |
| `homepage` | the website template of Settings, `{name}` and `{owner}` filled in |
| `topics` | the topics of Settings (a list, or one text separated by commas or spaces) |
| `visibility` | the visibility of Settings (`public` or `private`) |
| `protect` | the protections of Settings; give only the keys to change: `repo_empty_commit`, `repo_squash_only`, `repo_squash_pr`, `repo_delete_branch`, `repo_auto_merge`, `repo_no_wiki`, `repo_protect_branch`, `repo_protect_tags` (`true`/`false`), `repo_rulesets_from` (`owner/repository`) |

```yaml
action: github_card.create_repository
data:
  name: ha-airing-card
  description: Lovelace card telling when to air the rooms
  topics: [home-assistant, lovelace]
  protect:
    repo_rulesets_from: juju35/ha-room-card
response_variable: repo
```

The response gives `full_name`, `url`, `topics` and `steps` (each `{step, ok, error?}`): a step that fails is listed there, the repository stays created. A creation that fails (gh missing or signed out, an invalid value, `gh repo create` refused) raises an error with the reason.

### Notifications

With **Notify new issues**, **Notify new pull requests** or **Notify new releases** in **Settings**, a Home Assistant notification shows each new issue, pull request or release of a followed repository (one per repository and kind, replaced by the next), with its link. They come from the GitHub integration's **Latest issue**, **Latest pull request** and **Latest release** sensors, refreshed by the GitHub integration itself: a higher number is a new issue or pull request, another tag a new release (a sensor back from unavailable says nothing new).

## Cards



The round button at the top right of the header opens the panel on **My repositories** (administrators, like the panel).

### Visual editor

Edit a dashboard, click **Add card** and search for **GitHub Card** or **GitHub Mini Card**. Set an optional title, pick the repositories, the sort order, the sections to display and the language. The preview updates live, and options left at their default are kept out of the generated YAML.

### Minimal

```yaml
type: custom:github-card
```

```yaml
type: custom:github-mini-card
```

### Full options

```yaml
type: custom:github-card
title: My projects
repositories:
  - home-assistant/core
  - juju35/ha-parcel
sort: stars
show_latest: true
show_account: true
language: fr
```

```yaml
type: custom:github-mini-card
title: My projects
sort: open
max_repos: 5
show_latest: true
show_account: true
zoom: true
language: fr
```

### Options reference

| Option | Card | Default | Description |
|---|---|---|---|
| `title` | all | `GitHub` | Card title |
| `illustration` | all | `true` | Illustrated header (desk picture following the state of the repositories); `false` keeps the classic header |
| `animations` | all | `true` | The animations and the transitions: `false` stops everything that moves in this card, as the reduced motion setting of the system does for all of them |
| `illustration_theme` | all | `auto` | `auto` (follows the Home Assistant theme: night with a dark theme, day with a light theme), `day` or `night` |
| `show_title` | all | `true` | Show the title in the header (e.g. `false` under a section heading of your own) |
| `show_subtitle` | all | `true` | Show the subtitle under the title |
| `repositories` | all | All | Repositories to show (`owner/repo`, any case, or the name given to the device), in this order |
| `sort` | all | `name` (the `repositories` order when set) | `name`, `stars` (most starred first) or `open` (most open issues and pull requests first) |
| `show_latest` | all | `true` | Latest release, tag, commit, pull request, issue and discussion of the unfolded repository |
| `show_account` | all | `true` | Account section (full card) and followers (mini card), when the account sensors are enabled |
| `max_repos` | mini | `5` | Repositories listed in the compact view, then "+N" |
| `zoom` | mini | `true` | Zoom button at the top right: shows the full card, and back to the compact view |
| `embed` | full | `false` | Without frame, header or foldable sections: the counters and the latest activity of the repositories listed in `repositories`, then the account unless `show_account: false`, to place the blocks inside another card or a stack. YAML only (the visual editor keeps it) |
| `language` | all | Auto | Force language: `en`, `fr`, `de`, `es`, `sr`, `sr-Latn`, `it`, `nl`, `pt`, `pl`, `ro`, `da`, `sv`, `bg`, `ru`, `uk`, `hu`, `sk`, `cs`, `sl`, `lv` or `el` (auto-detects from HA settings) |

## Screenshots

### Animated captures

The header of the GitHub Card in its states, in a loop of about 7 seconds (with `prefers-reduced-motion`, everything stays still).

Open issues and pull requests: commits pop along the graph, the head commit pulses, steam rises from the mug and the amber count blinks:

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-issues.gif" alt="open issues animation" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-issues-dark.gif" alt="open issues animation, dark theme" width="400"> |

Nothing open:

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-nothing-open.gif" alt="nothing open animation" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-nothing-open-dark.gif" alt="nothing open animation, dark theme" width="400"> |

A pull request just merged: the branch draws in and joins main:

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-merged.gif" alt="merged pull request animation" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-merged-dark.gif" alt="merged pull request animation, dark theme" width="400"> |

Night picture:

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-night.gif" alt="night animation" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-night-dark.gif" alt="night animation, dark theme" width="400"> |

The panel's top bar, across the page, has one picture per tab (day with a light theme, night with a dark one):

**My repositories**: a desk; the light and the commit graph turn red when the CI of a default branch fails.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-owned.gif" alt="My repositories top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-owned-dark.gif" alt="My repositories top bar animation, dark theme" width="480"> |

**My issues**: an insect collection, one bug in a jar per open issue (up to four) with its number; empty jars when none is open.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-myissues.gif" alt="My issues top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-myissues-dark.gif" alt="My issues top bar animation, dark theme" width="480"> |

**My pull requests**: a train waiting to join main, up to three cars; the signal is red when checks fail.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-mine.gif" alt="My pull requests top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-mine-dark.gif" alt="My pull requests top bar animation, dark theme" width="480"> |

**Repositories**: an observatory, the followed repositories as constellations; the stars fade when none is followed.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-repos.gif" alt="Repositories top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-repos-dark.gif" alt="Repositories top bar animation, dark theme" width="480"> |

**Issues**: a sorting centre, with the number of open issues on its board.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-issues.gif" alt="Issues top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-issues-dark.gif" alt="Issues top bar animation, dark theme" width="480"> |

**Pull requests**: a building site; the board carries the review of the pull request updated last.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-pulls.gif" alt="Pull requests top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-pulls-dark.gif" alt="Pull requests top bar animation, dark theme" width="480"> |

**Running CI**: a testing line; parcels move and its lamp blinks while something runs.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-runs.gif" alt="Running CI top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-runs-dark.gif" alt="Running CI top bar animation, dark theme" width="480"> |

**Branches**: an orchard whose trunk is main: old branches are dry, ready to be pruned; a leafy tree when there is none.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-branches.gif" alt="Branches top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-branches-dark.gif" alt="Branches top bar animation, dark theme" width="480"> |

**New repository**: a launch pad: name, description and topics ticked as they are filled, lift-off once the repository is created.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-create.gif" alt="New repository top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-create-dark.gif" alt="New repository top bar animation, dark theme" width="480"> |

**Settings**: a machine room; the lamp turns amber while changes are not saved.

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-settings.gif" alt="Settings top bar animation" width="480"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/anim-panel-settings-dark.gif" alt="Settings top bar animation, dark theme" width="480"> |

### Stills

| Light | Dark |
|---|---|
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/card.png" alt="card" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/card-dark.png" alt="card dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/card-single.png" alt="card with a single repository" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/card-single-dark.png" alt="card with a single repository dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/card-empty.png" alt="card without any repository followed" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/card-empty-dark.png" alt="card without any repository followed dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/mini-card.png" alt="mini card" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/mini-card-dark.png" alt="mini card dark" width="400"> |
| <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/mini-card-zoom.png" alt="mini card zoomed in" width="400"> | <img src="https://raw.githubusercontent.com/juju35/ha-github/main/screenshots/mini-card-zoom-dark.png" alt="mini card zoomed in dark" width="400"> |

## How it works

The cards read the entity and device registries of Home Assistant and keep the sensors of the `github` platform. The integration creates one device per repository, named after its full name (`owner/repo`), and one for the account, named after its login; each sensor is recognized by its translation key (`stargazers_count`, `issues_count`, `latest_release`…), so entity ids translated in another language and renamed entities are supported. When the registry gives no translation key, the end of the English entity id is used instead (`sensor.home_assistant_core_stars`).

The counts of the GitHub integration are the **open** issues and pull requests. The latest release, commit, pull request, issue and discussion come with the link of their page on GitHub (the arrow at the end of the row); a click elsewhere on the row opens the sensor's history.

### Mini card

The compact card shows the totals of the repositories shown (stars, forks, open issues, open pull requests), then one line per repository with its stars, open issues and open pull requests, and the overall status at the bottom. At the far right of the header, a small round button (`mdi:arrow-expand`) shows the full card in its place, with the same options, and turns into `mdi:arrow-collapse` to bring the compact view back; a click on a repository shows the full card with that repository unfolded; a click anywhere outside the card brings the compact view back too, but not a click in a dialog opened from it (more-info). `zoom: false` removes the button, and a click on a repository then opens the history of its stars.

## Development

```bash
pip install -r requirements_test.txt && pytest   # integration tests (Home Assistant test harness)
npm ci && npm test                               # assembles the card and the panel (npm run build), then their tests
npm run screenshots                              # renders the cards and the panel with mock data into screenshots/, and the animated GIFs (needs ffmpeg)
```

The card and the panel are plain JavaScript files served by the integration from `custom_components/github_card/frontend/`. Their source is split into ES modules under `src/github-card/` and `src/github-panel/` (entry `index.js`, translations one file per language in `i18n/`); `npm run build` (`scripts/build-frontend.mjs`) assembles each into the classic script `frontend/<stem>.js`, which is not committed (the release builds it into the zip). The modules share one scope, so top-level names stay unique across them, and a new module must be listed in its `index.js`.

### Releasing

1. Bump the version in `custom_components/github_card/manifest.json`, `const.py` (`VERSION`), `src/github-card/core.js` (`VERSION`), `src/github-panel/core.js` (`GITHUB_PANEL_VERSION`) and `package.json`
2. Add a `## <version>` section at the top of [CHANGELOG.md](https://github.com/juju35/ha-github/blob/main/CHANGELOG.md)
3. Merge to `main`, then run the **Release** workflow by hand (`gh workflow run release.yml`): it checks that the versions agree, creates the tag and the GitHub release with the changelog section as notes, and attaches `github_card.zip`

## Translations

The cards and the panel auto-detect the language from your Home Assistant settings. Currently supported:

| Language | Code |
|---|---|
| English | `en` |
| Français | `fr` |
| Deutsch | `de` |
| Español | `es` |
| Српски | `sr` |
| Srpski (latinica) | `sr-Latn` |
| Italiano | `it` |
| Nederlands | `nl` |
| Português (Portugal) | `pt` |
| Polski | `pl` |
| Română | `ro` |
| Dansk | `da` |
| Svenska | `sv` |
| Български | `bg` |
| Русский | `ru` |
| Українська | `uk` |
| Magyar | `hu` |
| Slovenčina | `sk` |
| Čeština | `cs` |
| Slovenščina | `sl` |
| Latviešu | `lv` |
| Ελληνικά | `el` |

Regional variants fall back to the base language (`it-IT` → `it`, `nl-BE` → `nl`); Brazilian Portuguese (`pt-BR`) uses the European Portuguese translation. Counts read "label: {n}" in every language (`Repositories: 3`, `Open: 12`), so that no plural form is ever wrong.

Contributions for additional languages are welcome!

## License

[MIT](https://github.com/juju35/ha-github/blob/main/LICENSE)

## Support

If you find this project useful, you can support its development:

<a href="https://buymeacoffee.com/julienstep9"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>
