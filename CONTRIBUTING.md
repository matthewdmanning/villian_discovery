# Contributing

## Setup

```sh
nvm use                                  # Node from .nvmrc
npm ci                                   # installs the Husky hooks and builds the CLI
git config commit.template .gitmessage   # commit message template
```

The pre-commit hook formats staged files with Biome and blocks partially staged files until their unstaged edits are resolved. It also checks the branch name and scans staged changes for secrets.

Install [gitleaks](https://github.com/gitleaks/gitleaks#installing). The pre-commit hook runs it on staged changes.

## Workflow

### Align and file issues

Before implementation, the task owner checks the current behavior and related issues, then confirms the intended outcome and scope with the user. Use the current conversation when it already settles those points. Ask only about open choices that would change what gets built or how it is accepted.

Create one or more GitHub issues through the connected integration. Keep a cohesive change in one issue, and split work only when slices can be implemented and verified independently. Update a matching issue instead of filing a duplicate. Link dependencies and record the order when one issue blocks another.

Each issue records the problem or reproduction steps, the agreed behavior and scope, and observable acceptance criteria with the checks that prove them. For UI work, include the entry point, expected flow, and any agreed screenshot or design reference. Keep the issue short for small changes.

Use the issue as the shared reference through implementation, test drive, and review. Record any agreed scope or acceptance changes in the issue before implementing them.

### Develop locally

Start from the issue's agreed scope and acceptance criteria. One implementer owns the task through verification. Use Luna High for a bounded coding slice or Terra UI/UX for interaction work when a specialist helps. Keep the existing checkout and user changes intact. Publish from a [topic branch](#branch-names) based on `main`. Never push directly to `main`. Keep dependency updates separate unless the task needs them.

| Change                      | Fast feedback while iterating                                                                                                                                                                                                                                                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI, library, or sync logic | Run `npm test -- test/<name>.test.ts` against the affected behavior. For a bug, reproduce it and add a focused regression test. Fake HTTP in automated tests.                                                                                                                                                                                   |
| Web UI                      | Start `npm run dev --prefix ui -- --mode demo` and use the URL Vite prints. The dev server needs an explicit mode. For real data, run `npm run live`, then use `--mode live`. Exercise the changed flow and run `npm run test:ui` against the running app when the existing smoke check covers it. Set `UI_URL` when using a different address. |
| Chrome extension            | Run `npm run build --prefix extension`, then load or reload `extension/dist` from `chrome://extensions`. Exercise the affected flow in the reloaded extension.                                                                                                                                                                                  |
| Docs or agent configs       | Check the changed text, links, or configuration. Run app checks when app behavior also changes.                                                                                                                                                                                                                                                 |

### Hand over for a test drive

For user-facing behavior, prepare the local app or extension before handing it over. Share the issue, the URL or loaded build, the shortest path through the agreed flow, and any checks still pending. Use the Terra test driver when a separate browser pass helps. The user judges the experience, and the test driver reports what it observed. The user handles any required real-account sign-in.

### Review and merge

1. Before publishing the PR candidate, run `npm run ci` and build each affected frontend with `npm run build --prefix ui` or `npm run build --prefix extension`.
2. When asked to open a PR, target `main` and use the [PR template](.github/pull_request_template.md). Link the issues it addresses and reuse the test results and relevant screenshots from the local handoff. Use the connected GitHub integration for PR operations.
3. Have a different model review the PR diff against the linked issues' acceptance criteria. Use the GPT-6-sol reviewer when it did not implement the change. Address findings on the same branch and rerun checks affected by the fixes.
4. Test-drive the affected flow again if review changes a user journey, permissions, or saved data behavior. For smaller fixes, repeat the relevant check and record the result in the PR. Squash-merge once review is resolved, required GitHub checks pass, and the merge is authorized.

### Alignment reports

The [Codex hook](.codex/hooks.json) checks saved project transcripts in the background on startup and resume. It requires Python 3.10 or later, a signed-in `codex` CLI, and one-time hook trust in Codex. It works through up to three pending transcripts per start and refreshes a report only when its transcript gains a completed turn.

Reports are stored in the Git-ignored `reports/agent-alignment/` directory. An ephemeral Codex run analyzes completed turns and counts self-caught mistakes separately from requirements the user had to restate. It uses the agreed scope, agent correction notes, recorded patches, and direct single-file shell reads when the outcome can be attributed. Tool evidence includes project-relative paths and outcomes. Reports identify self-reported corrections that lack corroboration. If Codex closes during analysis, the next startup can retry the unsaved report.

## Branch names

`<type>/[<issue>-]<description>` — e.g. `feat/hold-suspend-days`, `fix/42-csv-bom-header`.

- `type`: a Conventional Commit type (`feat fix docs style refactor perf test build ci chore revert`), matching the planned PR title.
- `issue` (optional): issue number.
- `description`: lowercase kebab-case; ≥ 2 meaningful words (3+ letters, not filler like `wip`, `update`, `misc`). Says _what_ changes, not who or when.
- ≤ 60 characters. No uppercase, `_`, `--`, extra `/`, or random IDs.
- Exempt: `dependabot/*`, `gh-readonly-queue/*` (bot-generated).
- Check the current branch with `node scripts/branch-name.ts` or pass `<name>` to validate another name. CI enforces this on PRs. Rename with `git branch -m <new-name>`.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/): `type(scope)!: summary`.

- Types: `feat fix docs style refactor perf test build ci chore revert`.
- `!` or a `BREAKING CHANGE:` footer marks breaking changes.
- CI enforces the **PR title** (it becomes the squash commit). Check local commits with `npm exec -- commitlint --from origin/main --to HEAD --verbose`.

## Tooling

| Task                                    | Command                    | Tool         |
| --------------------------------------- | -------------------------- | ------------ |
| format + lint + organize imports, write | `npm run check`            | Biome        |
| types                                   | `npm exec -- tsc --noEmit` | TypeScript 7 |
| tests                                   | `npm test`                 | Vitest       |
| tests in watch mode                     | `npm exec -- vitest watch` | Vitest       |

Biome, not ESLint: typescript-eslint supports TypeScript `<6.1`; this repo uses TypeScript 7.
`noNonNullAssertion` is off: `noUncheckedIndexedAccess` makes `!` the explicit, checked-by-review escape hatch.

Set `LIBBY_LIVE_CATALOG_TEST=1` and run `npm test -- test/discovery/catalog-search.live.test.mjs` to check ISBN edition grouping and narrator credits against OverDrive's public catalog. The test needs internet access and uses no Libby account.

Set `AWARDS_LIVE_WIKIDATA_TEST=1` and run `npm test -- test/awards/wikidata-awards.live.test.mjs` to check the Wikidata award queries against the live Wikidata Query Service. The test needs internet access and no account.

Libby's Timeline page and its `share.libbyapp.com` export have no authoritative documentation, so tests do not fake them; `test/libby/timeline-export.live.test.mjs` checks them against the real site instead. Set `LIBBY_LIVE_TIMELINE_TEST=1` to export the timeline with the web app's saved browser profile (sign in to Libby there first, and stop the web app, which locks the profile), and to run the extension's export script in Libby's Timeline page. Set `LIBBY_LIVE_TIMELINE_RETURNED_TITLE_ID` to the title ID of a book the account has returned; the browser test requires it and checks that the export and the Shelf's Returned rows include it, and that a refresh exports only this year. Set `LIBBY_LIVE_TIMELINE_SHARE_URL` to an export link to check that it parses (and holds that title, when set). The link grants access to your history, so keep it out of shell history and logs. The tests check shape only and print no titles, dates or links.

## CI

| Workflow      | Runs                         | Jobs                                                                                                    |
| ------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| `ci.yml`      | PR, push `main`, merge queue | Biome + typecheck · tests Node 26 + build + CLI smoke · PR title lint · branch name · dependency review |
| `codeql.yml`  | PR, push `main`, weekly      | CodeQL JS/TS + Actions                                                                                  |
| `secrets.yml` | PR, push `main`, weekly      | TruffleHog                                                                                              |

Recommended branch protection for `main`: require PR, require status checks (`Format & lint`, `Test (Node 26)`, `PR title (Conventional Commits)`, `Branch name`, `Dependency review`, `Analyze (javascript-typescript)`, `Analyze (actions)`, `TruffleHog`), squash merge only.

## Secrets

Never commit tokens, setup codes, card numbers, or shelf exports. If one leaks: revoke it (sign out the device in Libby), then rotate — removing it from history is not enough.
