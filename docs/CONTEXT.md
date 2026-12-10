# Project context

## Where context lives

- Store project specs, configs, preferences and rules in `docs/`. Do not store them in a tool-specific folder (for example, a Claude memory folder).
- Store agent information and directions in this file.
- Keep `README.md` files for users only. Never store agent information or directions in them.

## Git

- Never create git worktrees. To work on another branch, stash or commit the current changes, then switch branches in the one checkout.

## fable.co API discovery

- fable.co API calls require login. There is no workaround. This is not a blocker.
- Use only the user's own logged-in browser session. The user logs in. The tool never logs in for the user. Four commands are allowed:
  - `site-check discover` (`src/discovery/har.ts`): infers the API from a HAR file that the user records.
  - `site-check capture` (`src/discovery/capture.ts`): opens the saved browser profile, waits for a login, and follows links. It sends GET requests only. It never clicks buttons or sends forms.
  - `site-check record` (`src/discovery/capture.ts`): records the account-changing requests that the user makes by hand. It sends nothing itself.
  - `site-check export-lists` (`src/discovery/export-lists.ts`): reads the user's lists through the cookie-authenticated `fable.co/api` endpoints that the Library page uses.
- `src/discovery/browser.ts` owns the saved profile, browser launch and window-close tracking. `capture`, `record`, `export-lists`, `libby-shelf login` and the local server's Fable sign-in use it.
- Do not build crawlers or probes that run without login. Do not look for login workarounds.
- Usage and output format: [fable-discovery.md](fable-discovery.md).
- Each external endpoint the code calls is described in [source-endpoints/](source-endpoints/README.md).

## Literary awards (`src/awards/`)

- The `award-sources` skill (`.agents/skills/award-sources/`) is the single source of truth for award sources: access, data models, matching, quirks and how to add a source. Update it with any change to a source.
- Prefer, in order: downloaded or cached files, open APIs, rate-limited APIs, scraping. Online sources answer each lookup with a few targeted queries; never harvest a dataset through an API.
- Online sources call their host through the request gateway (`src/shared/gateway/`, documented in [docs/gateway.md](gateway.md)). Add a host policy there before a new connector calls a new host.

## Web UI (`ui/`)

- Stack: Vite + React + Tailwind 4 + daisyUI 5. Own `package.json`; imports library code from `../src`.
- Theme `shelfie` / `shelfie-night`: tokens in `ui/src/app/index.css`. Components use only semantic tokens (daisyUI color names, `pop`, `font-display`/`font-sans`). No raw colors or palette classes; `test/ui/ui-tokens.test.ts` enforces.
- Screens, labels and nav come from `docs/wireframes/libby-ui.wireframe.json`. Field choices, defaults and ranges come from `ConfigSchema`.
- Data goes through the `LibraryApi` interface and its shared types in `ui/src/shared/api.ts`.
  - The demo implementation and its fixtures live in `ui/src/demo/`. They never call Libby or Fable, and only the Vite `demo` mode uses them.
  - The dev server needs an explicit `demo` or `live` mode; an unknown mode fails at startup. In `live` mode it forwards `/api` to the local server (`LIBBY_SHELF_PORT`, default 8787).
  - The `live` and default production builds use the local server. The extension (`extension/`) has no UI; it sends the browser's Libby session and timeline to that server.
- Layout: safe-area padding (`pt-safe`, `px-safe`, `pb-safe`, `pb-dock`); tables collapse to cards below `md`.
- The Sync screen runs preview/review/apply against the demo's simulated accounts, or against live Libby and Fable reads through the local server. Live sync only reads. `src/sync/sync.ts` owns matching and precedence, `src/sync/sync-plan.ts` owns guarded application, and shipped `src/sync/sync.fallbacks.json` supplies settings defaults. User overrides are separate; there is no project config fallback. There is no `sync` CLI command. See [sync.md](sync.md) and [sync-contracts.md](sync-contracts.md).
- The Player screen is a browser-only audiobook control panel against a demo title (`DEMO_AUDIOBOOK` in `ui/src/demo/demo-audiobook.ts`; the one demo fixture that every build may include, per #81). No Libby audio is streamed. `ui/src/features/player/player.ts` owns state as a pure reducer: play/pause, rewind/forward 30 s, speed ±0.05× (0.5–3×), bookmarks, chapter start/end. Chapter start within 3 s of the start goes to the previous chapter. Each bookmark has a note (≤2000 chars) and tags. Bookmark tags are a separate library (`tagLibrary`); never reuse Libby/Fable book tags. The tag dropdown lists library tags (scrollable; click toggles). Its last item, always visible, is "New Tag": the only way to create a tag. Tags: ≤32 chars, trimmed, unique ignoring case; a repeated name reuses the existing spelling. Tags filter the bookmark list. Layout: desktop (`lg`+) shows player and bookmark panels; side by side at a ≥48rem container, each twice the player's natural height (`min-h-[33rem]`); stacked otherwise. Phone (below `lg`, `useIsPhone`): bookmarks hidden; the player's bookmark icon opens a full-screen sheet. Sheet edits are a draft; Save commits (`setBookmarks`). Back (header arrow or system back gesture, via one history entry) confirms before discarding unsaved edits. Save and Discard return to the player. `restoreBookmarks` and `restoreTagLibrary` validate saved data. Position, speed and bookmarks persist in `localStorage` (`libby-shelf.player`).
