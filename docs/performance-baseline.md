# App and Extension Performance Baseline

Date: `2026-11-28`
Base commit: `295dde44366fc04768b66099ea248f19e8fdfc2f`

This records the current production build and a local browser baseline before any screen-level code splitting.

## Project shape

The project already separates the targets by folder:

- Root `src/`: shared library and CLI code.
- `ui/`: the web app, including the shared screen shell.
- `extension/`: Chrome-specific entries, APIs, and background worker.

The extension full app reuses `ui/src/app/App.tsx`; the side panel has its own entry and renders Sync directly. No additional `apps/` or `packages/` folder is needed for the current size and sharing pattern.

## Build results

Built on 2026-11-28 from the base commit above:

- Core package: `npm.cmd run build` passed.
- Web app: `npm.cmd run build --prefix ui` passed.
- Chrome extension: `npm.cmd run build --prefix extension` passed.

Vite warned about JavaScript chunks over its 500 kB uncompressed threshold. The warning is advisory; the builds succeeded.

| Target / asset                                          |  Raw size | Gzip reported by Vite |
| ------------------------------------------------------- | --------: | --------------------: |
| Web app JavaScript                                      | 554.93 kB |             166.18 kB |
| Web app CSS                                             | 138.10 kB |              22.10 kB |
| Extension shared JavaScript chunk (`fable-review-*.js`) | 510.88 kB |             155.94 kB |
| Extension full-app entry JavaScript                     |  72.32 kB |              21.19 kB |
| Extension side-panel entry JavaScript                   |   6.10 kB |               2.82 kB |
| Extension shared CSS                                    | 138.44 kB |              22.16 kB |

Both extension HTML entrypoints include a module preload for the 510.88 kB shared JavaScript chunk and the shared stylesheet. The small panel entry size therefore does not represent the panel's full startup payload.

## Web app runtime baseline

Measured the built app with Vite Preview at `http://127.0.0.1:4173/` in headless Chrome through Playwright:

- Viewport: 1280 x 900.
- Five page loads in fresh browser contexts, in one browser process.
- No CPU or network throttling.
- Four warm-run medians: DOMContentLoaded/load 65 ms, First Contentful Paint 106 ms, Largest Contentful Paint 364 ms.
- The first, cold-renderer run was slower: load 501 ms, FCP 568 ms, LCP 832 ms.
- Initial app JavaScript: one request, 165,027 transferred bytes and 554,934 decoded bytes.
- CDP JavaScript execution duration was about 50 ms in the measured runs.
- No page exceptions occurred on initial loads.

The benchmark also navigated Shelf, Search, Audiobook player, Sync, and back to Shelf. No additional JavaScript requests occurred; the current web build ships the screens in the initial app chunk.

These are local lab measurements, not field data. They are useful for before/after comparison under the same browser, viewport, and server conditions.

## Code-splitting guidance

The existing screen boundaries are the least-complex place to defer code:

1. Keep the app shell and Shelf eager. The wireframe config sets Shelf as the web/full-app default.
2. Load secondary screens on demand from `ui/src/app/App.tsx`, with a small `Suspense` fallback around the active screen.
3. Keep Search and Results in one feature load; Search imports Results and the Results screen is hidden from navigation.
4. The side panel already has a separate entry that directly loads Sync. Keep Sync eager there; making Sync lazy in `App.tsx` would apply only to the full app.
5. Check disabled/deprecated Books and Settings imports in `App.tsx`; avoid shipping them if no compatibility path needs them.
6. Rebuild and compare the initial web chunk, loaded chunks after navigation, and both extension entry graphs. If the extension's shared chunk remains large, inspect its actual import graph and defer code at a user-action boundary. Do not add manual chunk rules or raise the warning limit before measuring a real improvement.

React recommends declaring lazy components at module scope and using Suspense for their loading state. Vite handles the resulting dynamic chunks and preloads their dependent chunks.

## Measurement limits

The signed-in Chrome profile was not used for runtime measurements: the running Chrome process did not expose a remote-debugging port, so Playwright could not attach without changing the browser session. Extension numbers above are build and import-graph measurements, not signed-in extension runtime timings.
