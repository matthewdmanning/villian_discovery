## `mediaAuthors` â€” src/borrow/matcher.ts

Use this function to obtain author names from a media record before matching or grouping editions.
Inputs: `media` â€” a Thunder media record whose creator roles and fallback creator name are inspected.
Dependencies: `normalizeName`.

## `mediaNarrators` â€” src/borrow/matcher.ts

Use this function to read explicitly credited narrator names from catalog or shelf creator records.
Inputs: `media` â€” a record with optional creator names and roles.
Dependencies: the catalog and shelf `creators` shape.

## `narratorsForItem` â€” src/libby/libby-audiobooks.ts

Use this function to resolve explicit narrator credits for a Libby shelf item, using a public catalog lookup only for audiobooks without shelf credits.
Inputs: `item` â€” the Libby loan or hold; `card` â€” its Libby card and public library key; `catalog` â€” optional public catalog reader.
Dependencies: `mediaNarrators`, `CatalogReader.getLibraryMedia`.

## `itemsOf` â€” test/libby/libby-shelf.test.ts

Use this function to read available shelf rows in assertions without weakening the unavailable-state contract.
Inputs: `tab` â€” a shelf tab under test.
Dependencies: `ShelfTab`.

## `catalogEditionKey` â€” src/borrow/matcher.ts

Use this function to check whether catalog metadata confirms an alternate ISBN edition.
Inputs: `media` â€” a Thunder record with its full title, optional subtitle, and role-tagged creator IDs.
Dependencies: `ThunderMedia` title and creator metadata.

## `searchFableBooks` â€” src/sync/sync-adapters.ts

Use this function to offer Fable editions for a Libby book and separate exact matches from suggestions that need review.
Inputs: `get` â€” authenticated Fable GET transport; `book` â€” Libby title, author, and optional ISBN.
Dependencies: `FableGet`, `toIsbn13`, `normalizeTitle`, `normalizeName`.

## `shelfHistory` â€” extension/src/sync-shelf-history.ts

Use this function to retain observed pending Libby loans for the side panel and remove loans whose pending changes were verified.
Inputs: `stored` â€” untrusted account-scoped Chrome storage value; `plan` â€” sync preview over a complete Shelf read; `report` â€” optional verified apply outcomes.
Dependencies: `historySchema`, `SyncPlan`, `SyncApplyReport`.


## `completed_turns` — .codex/hooks/alignment.py

Use this function to extract completed exchanges from a transcript in repo.
Inputs: `path` — saved transcript; `repo` — resolved project root.
Dependencies: Codex rollout session metadata and turn events.

## `analyze` — .codex/hooks/alignment.py

Use this function to summarize completed turns with an isolated Codex run.
Inputs: `turns` — completed exchanges with turn IDs, requests, and replies.
Dependencies: `PROMPT`, authenticated Codex CLI.

## `update_reports` — .codex/hooks/alignment.py

Use this function to analyze pending sessions and save reports atomically.
Inputs: `repo` — resolved project root; `sessions` — Codex transcript directory; `reports` — existing local report directory.
Dependencies: `completed_turns`, `analyze`.

## `project_path` — .codex/hooks/alignment.py

Use this function to identify a recorded path relative to the issue's repository.
Inputs: `value` — recorded path; `cwd` — transcript working directory; `repo` — resolved project root.
Dependencies: None.

## `shell_result` — .codex/hooks/alignment.py

Use this function to get the outcome of a single recorded shell call.
Inputs: `output` — recorded tool output envelopes.
Dependencies: None.

## `libbyIdOf` — src/reviews/review-io.ts

Use this function to turn a synced Libby book ID (`libby:<id>`) into the Libby title ID that keys a review.
Inputs: `bookId` — the sync book ID.
Dependencies: None.

## `parseReviewDraft` — src/reviews/review-io.ts

Use this function when accepting stored or incoming review data.
Inputs: `value` — an untrusted draft.
Dependencies: `ReviewDraft`.

## `parseReviewDrafts` — src/reviews/review-io.ts

Use this function to validate a complete saved review collection.
Inputs: `value` — the decoded collection.
Dependencies: `parseReviewDraft`.

## `createReviewRoutes` — src/reviews/review-routes.ts

Use this function to build the review endpoints for the local server.
Inputs: `store` — the draft store.
Dependencies: `parseReviewDraft`.

## `createReviewFileStore` — src/reviews/review-file-store.ts

Use this function when the local Node host needs durable review drafts.
Inputs: `path` — the private JSON file.
Dependencies: `ReviewIO`, filesystem promises, review validators.

## `readDisk` — src/reviews/review-file-store.ts

Use this function to load the current file after queued writes.
Inputs: None.
Dependencies: `readFile`, `parseReviewDrafts`, `path`.

## `filePath` — test/reviews/review-file-store.test.ts

Use this function to isolate each file-store test.
Inputs: None.
Dependencies: `mkdtemp`, `tmpdir`, `dirs`.

## `ReviewControls` — test/ui/ui-review-io.test.mjs

Use this component to exercise review I/O through StoreProvider.
Inputs: None.
Dependencies: `useStore`.

## `listShelfSection` - src/libby/libby-shelf.ts

Use this function to load one Shelf section independently.
Inputs: `client` - Libby source; `section` - selected tab; `catalog` - metadata source; `logger` - warning sink.
Dependencies: `returnedTab`, `shelfTab`, `METADATA_DEADLINE_MS`.

## `timelineAccountScope` - src/libby/timeline-store.ts

Use this function to derive an account scope without storing the token.
Inputs: `identityToken` - the Libby identity.
Dependencies: SHA-256.

## `createTimelineFileCache` - src/libby/timeline-store.ts

Use this function to create a durable account-scoped local cache.
Inputs: `path` - cache file; `accountScope` - account identifier.
Dependencies: filesystem operations, `mergeTimeline`, `readSavedTimeline`.

## `createTimelineStore` - src/libby/timeline-store.ts

Use this function to combine a local cache with a browser capture source.
Inputs: `cache` - persistent cache; `source` - browser source.
Dependencies: `TimelineCache`, `TimelineBrowserSource`.

## `timelineForShelf` - src/libby/timeline-store.ts

Use this function to preload cached timeline data and refresh stale data.
Inputs: `store` - timeline cache and source; `now` - current time.
Dependencies: `TimelineStore`, `TIMELINE_STALE_MS`.

## `shelfClient` - src/sync-server.ts

Use this function to provide Shelf reads with a browser-backed timeline cache for the signed-in account.
Inputs: None.
Dependencies: `savedToken`, `LibbyClient`, `session`, `createTimelineStore`, `timelineForShelf`.

## `createTimelineBrowserSource` - src/libby/timeline-browser.ts

Use this function to export the timeline through the shared Libby browser session.
Inputs: `open` - obtains the existing browser session.
Dependencies: `timelineFromResponse`, `TimelineBrowserSource`.

## `isLibbyPage` - src/libby/timeline-browser.ts

Use this function to identify a Libby tab.
Inputs: `candidate` - browser page.
Dependencies: `URL`.

## `isShareTimelineUrl` - src/libby/timeline-browser.ts

Use this function to validate an export URL.
Inputs: `raw` - URL text.
Dependencies: `URL`.

## `isShareJsonResponse` - src/libby/timeline-browser.ts

Use this function to recognize a shared JSON response.
Inputs: `response` - browser network response.
Dependencies: `isShareTimelineUrl`.

## `fetchShareJson` - src/libby/timeline-browser.ts

Use this function to fetch a validated share URL.
Inputs: `shareUrl` - export URL; `fetchImpl` - HTTP fetcher.
Dependencies: None.

## `timelineStoreFor` - src/sync-server.ts

Use this function to find the timeline store for a Libby identity.
Inputs: `identityToken` - signed-in Libby identity.
Dependencies: `timelineStores`, `timelineAccountScope`, `createTimelineStore`.

## `readTimelineFromShareUrl` - src/libby/timeline-import.ts

Use this function to fetch an exported Libby timeline.
Inputs: `rawUrl` - shared export URL; `fetchImpl` - HTTP fetcher.
Dependencies: `timelineFromResponse`.

## `parseTimelineImportInput` - src/libby/timeline-import.ts

Use this function to parse a timeline import request.
Inputs: `input` - request body; `fetchImpl` - HTTP fetcher.
Dependencies: `isRecord`, `readTimelineFromShareUrl`, `timelineFromResponse`.

## `uploadTimeline` — extension/src/server-bridge.ts

Use this function when the extension has browser-only timeline data to upload to the local server.
Inputs: `entries` — validated Libby timeline entries; `upload` — optional constrained page uploader, used by focused tests.
Dependencies: `uploadTimelineOnLocalPage`.

## `migrateLegacyData` — extension/src/server-bridge.ts

Use this function to preserve valid extension review drafts, settings, and pending shelf history by sending them through the local UI tab; the source storage is never deleted, and server-skipped conflicts are returned for user notification.
Inputs: None.
Dependencies: `chrome.storage.local`, `chrome.scripting.executeScript`, `migrateLegacyOnLocalPage`, and the local server import routes.

## `postTimelineOnLocalPage` — extension/src/server-bridge.ts

Use this function in the local UI tab to post validated timeline data through its same-origin server connection after rechecking the page origin.
Inputs: `origin` — the local server origin to recheck; `entries` — validated Libby timeline entries.
Dependencies: page `fetch`.

## `migrateLegacyOnLocalPage` — extension/src/server-bridge.ts

Use this function in the local UI tab to merge valid legacy drafts and import settings only through the server's guarded migration routes.
Inputs: `origin` — the local server origin to recheck; `legacy` — validated review drafts, sync settings and pending shelf history from extension storage.
Dependencies: page `fetch`, `/api/reviews/import`, `/api/sync/settings/import`, `/api/sync/history/import`.

## `waitForLocalPage` — extension/src/server-bridge.ts

Use this function to wait until the selected local UI tab is ready to execute a same-origin upload.
Inputs: `tabId` — the local UI tab to observe.
Dependencies: `chrome.tabs.onUpdated`, `isLocalUiUrl`.

## `isLocalUiUrl` — extension/src/server-bridge.ts

Use this function to recognize only the local server's UI page, never an API path or another loopback service.
Inputs: `raw` — the candidate tab URL.
Dependencies: `URL`, `LOCAL_SERVER_URL`.

## `legacyBridgeData` — extension/src/server-bridge.ts

Use this function to validate legacy extension storage for migration without deleting malformed or conflicting local records; a successful migration marker prevents repeat uploads.
Inputs: None.
Dependencies: `chrome.storage.local`, `parseReviewDrafts`, `SyncSettingsSchema`.

## `uploadTimelineOnLocalPage` — extension/src/server-bridge.ts

Use this function to upload through the exact local UI tab, preserving the server's same-origin origin guard.
Inputs: `origin` — the local server origin to recheck; `entries` — validated Libby timeline entries.
Dependencies: `chrome.tabs`, `chrome.scripting.executeScript`, `postTimelineOnLocalPage`, `waitForLocalPage`.

## `syncTimeline` — extension/src/server-bridge.ts

Use this function when the extension action should capture the signed-in browser timeline and share it with the server.
Inputs: `upload` — optional constrained page uploader, used by focused tests.
Dependencies: `libbyClient`, `timelineAccount`, `timelineForShelf`, `uploadTimeline`.

## `reportBridgeFailure` — extension/src/background.ts

Use this function when a browser-only timeline upload fails so the extension action shows a failure badge and actionable title without exposing account data.
Inputs: `error` — the failure to summarize in the service worker log.
Dependencies: `chrome.action.setBadgeText`, `chrome.action.setTitle`, `console.warn`.

## `clearBridgeBadge` — extension/src/background.ts

Use this function after a successful upload to clear the extension action’s failure badge and show any preserved migration conflicts in its title.
Inputs: `migration` — optional migration counts used to report server-skipped records.
Dependencies: `chrome.action.setBadgeText`, `chrome.action.setTitle`.

## `transferTimeline` — extension/src/background.ts

Use this function to run the retained-data migration before sending the current browser timeline through the server bridge.
Inputs: None.
Dependencies: `migrateLegacyData`, `syncTimeline`.

## `isFableReviewMessage` — extension/src/background.ts

Use this function to validate a bounded review handoff envelope before any browser tab is opened or changed.
Inputs: `value` — untrusted runtime message data.
Dependencies: request field and length checks.

## `isFableBookPage` — extension/src/background.ts

Use this function to restrict review handoff navigation to the exact secure Fable book origin and path.
Inputs: `raw` — untrusted page URL.
Dependencies: `URL`.

## `handleFableReview` — extension/src/background.ts

Use this function to run a validated Fable review handoff only for a message originating in the exact local UI tab.
Inputs: `message` — validated review request; `sender` — Chrome message sender.
Dependencies: `isLocalUiUrl`, `isFableBookPage`, `postToFable`.

## `isLocalUiPage` — extension/src/local-ui-bridge.ts

Use this function to restrict the page-world message bridge to the exact local UI origin and exclude API paths.
Inputs: None.
Dependencies: page `location`.

## `isFableReviewRequest` — extension/src/local-ui-bridge.ts

Use this function to validate the bounded review handoff envelope before forwarding it to the extension service worker.
Inputs: `value` — untrusted page message data.
Dependencies: message field and length checks.

## `postResult` — extension/src/local-ui-bridge.ts

Use this function to return one Fable handoff result to the matching local UI request.
Inputs: `response` — validated bridge result with request ID.
Dependencies: page `window.postMessage`.

## `forwardFableReview` — extension/src/local-ui-bridge.ts

Use this function to forward one validated review request to the service worker while preserving the UI fallback on failure.
Inputs: `request` — validated local UI review request.
Dependencies: `chrome.runtime.sendMessage`, `postResult`.

## `importSyncSettings` — src/sync/sync-settings-import.ts

Use this function to import legacy sync settings only when the server has no settings file yet.
Inputs: `path` — the server settings file; `input` — an untrusted partial settings object.
Dependencies: `resolveSyncSettings`, `mkdir`, and exclusive `writeFile`.

## `shelfHistory` — src/sync/sync-shelf-history.ts

Use this function to update account-scoped pending and returned loan history after a complete sync preview or apply.
Inputs: `stored` — untrusted saved history; `plan` — the complete sync plan; `report` — optional verified apply outcomes; `now` — current epoch time.
Dependencies: `ShelfHistorySchema`, `SyncPlan`, `SyncApplyReport`.

## `pendingReturned` — src/sync/sync-shelf-history.ts

Use this function to expose only returned reminders in a sync plan's Shelf response.
Inputs: `entries` — validated account history; `plan` — the current Libby snapshot.
Dependencies: `SyncPlan`.

## `shelfHistoryAccountKey` — src/sync/sync-shelf-history.ts

Use this function to derive a stable account key from the server's trusted Libby card identities.
Inputs: `cards` — a non-empty complete card list read from Libby.
Dependencies: `libbyAccountKey`.

## `validAccountKey` — src/sync/sync-shelf-history.ts

Use this function internally to reject account keys that were not canonically derived from a non-empty Libby card list.
Inputs: `accountKey` — an untrusted account-key string.
Dependencies: `JSON.parse`, `libbyAccountKey`.

## `legacyShelfHistoryKey` — src/sync/sync-shelf-history.ts

Use this function to address a legacy extension pending-Shelf record without accepting an arbitrary account key.
Inputs: `accountKey` — a canonical key derived from Libby cards.
Dependencies: `validAccountKey`, `LEGACY_SHELF_HISTORY_PREFIX`.

## `createShelfHistoryFileStore` — src/sync/sync-shelf-history.ts

Use this function to create an atomic account-isolated store for pending and returned Shelf history.
Inputs: `path` — the private JSON file.
Dependencies: filesystem promises, `ShelfHistorySchema`, `validAccountKey`, and `legacyShelfHistoryKey`.

## `readDisk` — src/sync/sync-shelf-history.ts

Use this function internally when loading the raw history map so unknown account records remain intact.
Inputs: None.
Dependencies: `readFile`, `path`.

## `persist` — src/sync/sync-shelf-history.ts

Use this function internally to atomically replace the complete history map after validation.
Inputs: `next` — the raw map with the requested account update.
Dependencies: `mkdir`, `writeFile`, `chmod`, `rename`, and `unlink`.
