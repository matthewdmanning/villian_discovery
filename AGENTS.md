# Repository Guidelines

## Project Structure

- The code is organized by feature, not by layer. Put new code in the feature it serves; code used by two or more features goes in `shared/`.
- `src/` holds the entry points (`cli.ts`, `index.ts`, `sync-server.ts`) and one folder per feature: `libby/` (client, auth, shelf, lists, tags), `borrow/` (CLI planner, runner, matcher, input), `books/` (metadata, ratings, recommendations, Recombee), `awards/` (literary award sources, stages, search), `sync/`, `reviews/`, `discovery/`, and `shared/` (errors, HTTP, logger, types, utilities).
- `test/` mirrors those folders (`test/<feature>/`), plus `test/ui/`, `test/extension/` and `test/tooling/`; shared fixtures live in `test/fixtures.ts`.
- `ui/` is the web interface, and `extension/` is the browser extension. Each has its own package scripts and lockfile. `ui/src/` has `app/` (shell, store, theme), `features/<feature>/` (screens, components and hooks for one feature), `shared/` and `shims/`.
- `scripts/` holds smoke checks and repository tooling. `docs/` holds documentation and `examples/` holds sample inputs. Read [docs/diagrams/architecture.md](docs/diagrams/architecture.md) for data flow and external endpoints.
- Generated output goes to `dist/` or each app's build directory; do not hand-edit generated files.

## Setup and Development

Use Node.js 26 (`.nvmrc`) and install the locked dependencies with `npm ci`.

```sh
npm run ci                         # format/lint, typecheck, tests, build, CLI smoke check
npm run build                      # build the library (dist/), the web UI, and the extension
npm run test:ui                    # run the UI browser smoke check
npm run build --prefix ui          # build only the web UI (faster)
npm run build --prefix extension   # build only the extension (faster)
```

Any agent that writes, changes, or reviews tests must first read [docs/testing.md](docs/testing.md), the test-quality guide and its list of smells in agent-written tests. Run a focused test with `npm test -- test/<name>.test.ts`. Tests fake HTTP and never need a live Libby account. Never mock a third-party API or endpoint that has no authoritative source documentation. The optional live tests are documented in `CONTRIBUTING.md`.

Two accounts of the same type cannot be open at the same time, and providers cannot send two messages at once; do not write code or tests for those cases. Our own code may run concurrent local reads (for example `mapLimit` lookups). Race, stale-response and concurrency tests must follow realistic, physical device behavior: separate user actions such as clicks by a realistic delay, and never start two at the same instant. Reading progress never moves between formats; work-level data such as awards applies to every format.

## UI Presentation

- Represent ebook, audiobook, and magazine formats with icons throughout the UI; provide accessible names for each icon. Native select options must include readable format names because they cannot reliably render SVG icons. Use borders or shading tied directly to visible status labels, and show one complete preview row in expanded data lists with an accessible option to reveal the rest.

## Code Style and Tests

Follow the existing TypeScript patterns: two spaces, double quotes, semicolons, and Biome-organized imports. Run `npm run check` to format and lint changed files, then `npm run ci` before opening a PR. Add or update focused tests in `test/` for behavior changes; use descriptive names such as `test/sync/sync-config.test.ts`.

## Project Skills

- Before acting, check `.agents/skills/` and read the `SKILL.md` for any skill whose description matches the request. Follow its workflow and required references.
- `modern-web-guidance` is mandatory before HTML, CSS, or client-side JavaScript work; `chrome-extensions` applies to browser extension work; `agent-workflow` applies whenever a Maestro command is invoked.

## Agent Profiles

- Shared skills live in `.agents/skills/`; `.claude/skills` is a local relative symlink to `../.agents/skills`; it is not committed (see `.claude/README.md`). Keep `.agents/skills/` canonical and do not duplicate skill contents.
- Keep four profiles in `.codex/agents/`: Luna High for bounded coding work, Terra for UI/UX implementation and review, GPT-6-sol for code review, and Terra for test-driving user flows.
- Use kebab-case filenames and snake_case profile names. Keep each profile's `developer_instructions` focused on its role, project constraints, verification, and concise handoff.
- Keep project policies in this file and `docs/CONTEXT.md`; agent definitions should point here rather than copy large rule sets. Never store credentials or machine-specific absolute paths in tracked configuration.

## Commits and Pull Requests

Use Conventional Commit subjects such as `fix(sync): retain selected matches`, and name branches as [CONTRIBUTING.md](CONTRIBUTING.md#branch-names) describes. Follow the [development workflow](CONTRIBUTING.md#workflow), starting with [alignment and GitHub issues](CONTRIBUTING.md#align-and-file-issues) before implementation.

## Alignment Notes

- When a GitHub issue governs the work, include an `Issue scope:` line in the initial progress update with the issue number and the relevant acceptance criteria.
- When you discover you acted on the wrong file or otherwise missed settled intent, include a `Self-correction:` line in the next progress update or final reply. Give the action and path, the intended target or behavior, and what you did to correct it. Keep the note to observable facts.

## Security and Configuration

Never commit Libby tokens, setup codes, card numbers, shelf exports, or local `.env` files. Keep secrets in local configuration and use fake credentials in tests.
