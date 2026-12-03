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
