# Repository Guidelines

## Project Structure

- `src/` contains the TypeScript CLI, library, Libby integration, and sync logic.
- `test/` contains Vitest tests; shared fixtures live in `test/fixtures.ts`.
- `ui/` is the web interface, and `extension/` is the browser extension. Each has its own package scripts and lockfile.
- `scripts/` holds smoke checks and repository tooling. `docs/`, `examples/`, and `fable-lists/` contain documentation, sample inputs, and list data.
- Generated output goes to `dist/` or each app's build directory; do not hand-edit generated files.

## Setup and Development

Use Node.js 26 (`.nvmrc`) and install the locked dependencies with `npm ci`.

```sh
npm run ci                         # format/lint, typecheck, tests, build, CLI smoke check
npm run build                      # compile the CLI and library into dist/
npm run test:ui                    # run the UI browser smoke check
npm run build --prefix ui          # typecheck and build the web UI
npm run build --prefix extension   # typecheck and build the browser extension
```

Run a focused test with `npx vitest run test/<name>.test.ts`. Tests should fake HTTP and must not require a live Libby account. The optional catalog live test is documented in `CONTRIBUTING.md`.

## Code Style and Tests

Follow the existing TypeScript patterns: two spaces, double quotes, semicolons, and Biome-organized imports. Run `npm run check` to format and lint changed files, then `npm run ci` before opening a PR. Add or update focused tests in `test/` for behavior changes; use descriptive names such as `test/sync-config.test.ts`.

## Project Skills

- Before acting, check `.agents/skills/` and read the `SKILL.md` for any skill whose description matches the request. Follow its workflow and required references.
- `modern-web-guidance` is mandatory before HTML, CSS, or client-side JavaScript work; `chrome-extensions` applies to browser extension work; `agent-workflow` applies whenever a Maestro command is invoked.

## Agent Profiles

- Shared skills live in `.agents/skills/`; `.claude/skills/<name>` is a repository-relative link to the same skill. Keep `.agents/skills/` canonical and do not duplicate skill contents.
- Codex agent definitions live in `.codex/agents/*.toml`. Their roles are adapted from Feral Spotter's agent types for this CLI, web UI, and Chrome extension.
- Use kebab-case filenames and snake_case profile names. Write `developer_instructions` with the role, ownership, project constraints, verification expected, and a concise handoff format.
- Keep project policies in this file and `docs/CONTEXT.md`; agent definitions should point here rather than copy large rule sets. Never store credentials or machine-specific absolute paths in tracked configuration.

## Commits and Pull Requests

Use Conventional Commit subjects such as `fix(sync): retain selected matches`. Branches follow `<type>/[<issue>-]<description>`, for example `feat/42-list-filters`; validate with `npm run lint:branch`. Open a PR against `main`, include a clear summary and relevant screenshots for UI changes, and use the repository PR template. See `CONTRIBUTING.md` for full workflow and title rules.

## Security and Configuration

Never commit Libby tokens, setup codes, card numbers, shelf exports, or local `.env` files. Keep secrets in local configuration and use fake credentials in tests.
