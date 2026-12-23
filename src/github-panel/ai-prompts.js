// The standard prompts of the Ask AI buttons, written for any repository. Settings may replace each with the user's own
// (`ai_prompt_<key>`, empty: the standard one). What every request ends with is not one of them (_aiPrompt).
export const GITHUB_PANEL_AI_PROMPTS = {
  issues: `Analyse the open issues of my repositories, then propose pull requests.

1. Read each issue and its comments. Sort them: bug, feature, question, duplicate, already fixed on the default branch.
2. Give me a table: issue, kind, likely cause, proposed fix, effort.
3. For each one you can fix with confidence and that has no pull request open yet, open one pull request that links the issue ("Fixes #n"), with tests. Do not merge it.
4. For the others, say what is missing and draft the reply. Do not post a comment or close an issue without my agreement.`,
  pulls: `Review the open pull requests of my repositories.

1. Read the whole diff, the discussion and the CI result of each one. Look for bugs, security problems, missing tests and documentation, and gaps with the conventions of the repository.
2. No correction needed: tell me it can be merged. Do not merge it.
3. Corrections needed: draft the review for its author, with the file and the line of each point, why it matters, and a suggested change when it is short. Tell what must be fixed from what is only a suggestion.
4. End with a table: pull request, verdict, corrections. Do not post a review, push to a branch or close a pull request without my agreement.`,
  // Added to the two above
  rules: `Follow the conventions of each repository: contribution guide, templates, commit messages, code style, tests. One subject per pull request, as small as possible.
Ask for my agreement before a breaking change, a new dependency, or a significant change to the interface or the architecture: say what changes and why, and wait for my answer.
Do not publish a release, create a tag or run a release workflow.
Keep the documentation up to date in the same pull request: README, guides, examples, and the changelog when the repository keeps one. When the README shows the logos of the brands or services the project supports, add that of a new one, from its official source.
Check the security of every change: injections, access rights, secrets and personal data exposed, unsafe requests and links, new or changed dependencies, workflows and their tokens. Read the code of a contributor before you run it. Give me each finding with its severity, the file and the line, and the fix. A vulnerability already in the published code is for me only: follow the security policy of the repository and never describe it in public before my agreement.
When you write to someone, use the language of the issue or the pull request, and stay courteous and factual.`,
  branches: `Find the obsolete branches of my repositories.

1. For each branch, compare its changes with the default branch: already there in another form, replaced by later work, abandoned, or still useful.
2. Give me a table: branch, verdict (delete, keep, to decide), reason. For one to decide, say what would be lost.
3. Do not delete anything yourself. After the table, give me the GitHub CLI commands that delete the branches whose verdict is delete, in one code block, one per line, for me to run: gh api -X DELETE 'repos/OWNER/REPO/git/refs/heads/BRANCH'. Keep the single quotes. No command for a branch to keep or to decide, a default branch, or one with an open pull request.`,
  releases: `Release the repositories listed below.

1. Read how each repository releases (contribution guide, release workflow, earlier releases) and follow it. If the default branch already carries an unreleased version, use that one.
2. Check the version below against the commits since the latest release. Unless the repository numbers its versions otherwise: breaking change → major, feature → minor, else patch.
3. Show me a table: repository, current version, next version, reason, CI, with the release notes. Wait for my agreement: I may change a version or leave a repository out.
4. Then, right before each release, read the CI of the latest commit of the default branch. Release only if every check is green; otherwise do not release and tell me which one is not.
5. End with the link of each release.`,
  // One repository, or all of them (after what _aiRequest says about the batches)
  audit: `1. Read how it works first: what it exposes, who can call it, what comes from outside (users, network, files, other services).
2. Look for: injections (HTML, commands, templates, queries), missing access checks, secrets and personal data in the code, the logs or the history, unsafe requests, links and file paths, vulnerable or unmaintained dependencies, workflows with too many rights or that run the code of a pull request.
3. Check each finding in the code before you report it: how it is reached, by whom, with what effect. Leave out what cannot be reached, or say so.
4. Give me a table, the most serious first: severity, file and line, scenario, proposed fix. Say also what you did not check.
5. Change nothing yet. Wait for my agreement on what to fix, then open one pull request per subject, with tests.

The findings are for me only: never describe a vulnerability in an issue, a comment, a branch name, a commit or a pull request before my agreement. Neutral titles until the fix is released.
Do not test anything against a real service or an account.`,
};
// Their longest text (MAX_AI_PROMPT_LENGTH of const.py): the link that opens the assistant holds so much
export const GITHUB_PANEL_AI_PROMPT_MAX = 4000;
