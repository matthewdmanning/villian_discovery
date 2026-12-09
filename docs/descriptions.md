## `createDemoRunner` — ui/src/shared/api.ts

Use this function to build the production runner backed by deterministic demo HTTP responses for one UI run.
Inputs: `config` — the resolved UI configuration; `books` — requests used to seed fake responses.
Dependencies: `LibbyClient`, `ThunderClient`, `Runner`, `demoFetch`, `silentLogger`.

## `demoFetch` — ui/src/shared/api.ts

Use this function to provide deterministic in-memory Libby and Thunder responses when the browser demo runs.
Inputs: `config` — the resolved UI configuration; `books` — requests used to identify search and title lookups.
Dependencies: `CARDS`, `fakeMedia`.

## `Cards.move`, `Cards.dragProps`, `Cards.priority` — ui/src/screens/Cards.tsx

Use these functions to move enabled libraries and render the inline drag and arrow controls shared by desktop and mobile card rows.
Inputs: `from` and `to` — library keys defining a move; `c` — the card whose controls are rendered.
Dependencies: `enabled`, `order`, `using`, `move`, and the configuration setter from `useStore`.

## `parseSnapshots` — src/sync/sync.ts

Use this function to validate one provider's snapshots and reject duplicate canonical book IDs.
Inputs: `input` — untrusted provider snapshot data; `provider` — provider name used in duplicate-ID errors.
Dependencies: `BookSnapshotSchema`, `z.array`.

## `BookSnapshotSchema` refinement — src/sync/sync.ts

Use this validation to reject out-of-range reading progress and non-boolean authoritative status values at the snapshot trust boundary.
Inputs: `book` — a structurally valid snapshot; `ctx` — Zod validation context for reporting field errors.
Dependencies: `SnapshotFieldSchema`, Zod refinement context.

## `reconcileSnapshots` — src/sync/sync.ts

Use this function to reconcile validated Libby and Fable snapshots into deterministic per-book, per-field rows.
Inputs: `libby` — untrusted Libby snapshot array; `fable` — untrusted Fable snapshot array.
Dependencies: `parseSnapshots`, `BookSnapshotSchema`.

## `displayValue`, `SourceValue` — ui/src/features/sync/Sync.tsx

Use these functions to display a normalized field and its source's edit timestamp without confusing unknown and cleared values.
Inputs: `value` — a normalized value or source field; `field` — its canonical field name.
Dependencies: `SyncField`, `displayValue` for source rendering.

## `SyncScreen`, `SyncScreen.sync` — ui/src/features/sync/Sync.tsx

Use these functions to compare library snapshots and retain the last successful comparison while displaying fetch errors.
Inputs: None; state and the API come from `useStore`.
Dependencies: `useStore`, `api.sync`, `setSyncResult`, `Screen`, `Panel`, `SourceValue`.

## `demoApi.sync` — ui/src/shared/api.ts

Use this method to preview reconciliation with deterministic example snapshots.
Inputs: None.
Dependencies: `reconcileSnapshots`, `wait`.


## `isbn13For` — src/sync/sync.ts

Use this function to normalize an optional ISBN into the shared ISBN-13 identity used for matching.
Inputs: `book` — a normalized provider snapshot; `book.isbn` or a legacy `isbn:` book ID is inspected.
Dependencies: `toIsbn13` from the matcher module.

## `sharedIdentityKeys` — src/sync/sync.ts

Use this function to list only identities that adapters may verify across providers.
Inputs: `book` — a provider snapshot carrying shared work or ISBN identity.
Dependencies: `isbn13For`.

## `sameWork`, `sameTitle`, `sameAuthor`, `workBucket` — src/shared/work-identity.ts

The single source of truth for whether two records name the same work. Matching is tight: the title must agree after normalization, and authors must match. One side may drop a subtitle the other has; two different subtitles never match. Abbreviations are allowed: a given name may be its initial (`S. Clarke`, `Susanna Clarke`), names may be written surname first, and `Dr`, `Mr`, `St`, `Vol` and `Pt` expand in titles. Misspellings never match. A side listing fewer authors must have each on the other side. `workBucket` is an index key that two records of one work always share. Sync's title fallback, `exactWorkEdition`, `linkWorks` and Search's `matchesIsbnBook` all use it.
Inputs: `WorkRef` - title, optional separate subtitle, and authors.
Dependencies: `normalizeTitle`, `normalizeName`, `fold` from `src/shared/text.ts`.

## `snapshotWork` — src/sync/sync.ts

Use this function to describe a snapshot as a `WorkRef` for `sameWork`.

## `findRoot` — src/sync/sync.ts

Use this function to find a union-find root for one snapshot node.
Inputs: `parents` — node parent map; `node` — provider/index node key.
Dependencies: none.

## `joinRoots` — src/sync/sync.ts

Use this function to join verified snapshot identities into one cross-provider group.
Inputs: `parents` — union-find parent map; `left` and `right` — provider/index node keys.
Dependencies: `findRoot`.

## `hasBothProviders` — src/sync/sync.ts

Use this function to return whether a union-find root has members from both providers.
Inputs: `parents` — union-find parent map; `libby` and `fable` — parsed snapshots; `root` — candidate root.
Dependencies: `findRoot`.

## `matchSnapshotGroups` — src/sync/sync.ts

Use this function to group snapshots using canonical IDs, verified shared identities, and optional exact work fallback.
Inputs: `libbyInput` and `fableInput` — provider snapshot arrays; `matching` — identifier-only or work policy.
Dependencies: `parseSnapshots`, `sharedIdentityKeys`, `workBucket`, `sameWork`, and union-find helpers.

## `valuesEqual` — src/sync/sync.ts

Use this function to compare two normalized values without treating array membership order as a conflict.
Inputs: `left` and `right` — ordinary snapshot values.
Dependencies: none.

## `chooseEditionField` — src/sync/sync.ts

Use this function to choose one provider field when a work has multiple editions.
Inputs: `fields` — candidate fields from one provider; `provider` — source label for diagnostics.
Dependencies: `valuesEqual` and timestamp comparison.

## `aggregateAuthoritative` — src/sync/sync.ts

Use this function to aggregate Libby authoritative status evidence across matched editions.
Inputs: `group` — a matched snapshot group; `field` — one Libby authoritative field; `settings` — progress policy.
Dependencies: `chooseEditionField`, `SyncSettings.progress`, and validated SnapshotField values.

## `deriveReadingStatus` — src/sync/sync.ts

Use this function to derive Fable's reading status from complete Libby evidence.
Inputs: `group` — matched Libby/Fable snapshots; `settings` — progress policy for derived status.
Dependencies: `aggregateAuthoritative`.

## `resolveOrdinaryField` — src/sync/sync.ts

Use this function to resolve a normal field from both providers using timestamps or configured preference.
Inputs: `libby` and `fable` — source fields; `settings` — resolved conflict policy.
Dependencies: `valuesEqual` and `SyncSettings.conflicts`.

## `isMetadataFieldInScope` — src/sync/sync.ts

Use this function to decide whether a metadata field belongs to the configured sync scope.
Inputs: `field` — provider field name; `scope` — metadata scope from settings.
Dependencies: membership-field classification.

## `reconcileSnapshotsDetailed` — src/sync/sync.ts

Use this function to reconcile validated snapshots into rows and matching groups while preserving unknowns.
Inputs: `libbyInput` and `fableInput` — untrusted provider arrays; `settingsInput` — optional sync settings.
Dependencies: `matchSnapshotGroups`, status aggregation, and timestamp resolution.

## `resolveSyncSettings` — src/sync/sync-config.ts

Use this function to resolve optional per-user sync settings against complete validated fallbacks.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-config.ts.

## `stable` — src/sync/sync-plan.ts

Use this function to compare normalized JSON deterministically across object-key order.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `sameValue` — src/sync/sync-plan.ts

Use this function to compare provider field values without making membership ordering meaningful.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `capabilities` — src/sync/sync-plan.ts

Use this function to capture trusted writable capabilities as part of a preview's validity.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `readBoth` — src/sync/sync-plan.ts

Use this function to read both providers without returning a partial preview when either source fails.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `isRemoval` — src/sync/sync-plan.ts

Use this function to classify explicit clears and reductions in string-array membership for mandatory removal review.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `syncDecisionKey` — src/sync/sync-plan.ts

Use this function to create a deterministic field decision key shared by preview requests and the UI.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `buildPlan` — src/sync/sync-plan.ts

Use this function to build reviewed operations from validated snapshots and trusted adapter capabilities.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `previewSync` — src/sync/sync-plan.ts

Use this function to preview both providers using validated user settings; callers must retain the resulting plan in trusted user-scoped storage.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `snapshotKey` — src/sync/sync-plan.ts

Use this function to normalize snapshot record ordering before checking a preview for stale data.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `appliedValue` — src/sync/sync-plan.ts

Use this function to verify a proposed value against a fresh destination read.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `applySync` — src/sync/sync-plan.ts

Use this function to apply a trusted preview with user-scoped locking, fresh reads, mandatory approvals, and verified per-operation outcomes.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in src/sync/sync-plan.ts.

## `SyncChange` — ui/src/features/sync/SyncChange.tsx

Use this component to review one proposed write and explicitly acknowledge any removal before applying.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/features/sync/SyncChange.tsx.

## `SyncSettingsPanel` — ui/src/features/sync/SyncSettings.tsx

Use this component to edit one user's validated sync settings; choices come from SyncSettingsSchema and saving is delegated to the owning screen.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/features/sync/SyncSettings.tsx.

## `settingsKey` — ui/src/shared/sync-settings.ts

Use this function to address demo settings by their owning account; production storage remains a runtime decision.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-settings.ts.

## `loadUserSyncSettings` — ui/src/shared/sync-settings.ts

Use this function to load a demo user's overrides over shipped fallbacks; corrupt saved settings are reported rather than silently ignored.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-settings.ts.

## `saveUserSyncSettings` — ui/src/shared/sync-settings.ts

Use this function to validate and save one demo user's overrides; invalid data never replaces the previous saved settings.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-settings.ts.

## `journalKey` — ui/src/shared/sync-demo.ts

Use this function to address only the current demo account's plan outcomes.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-demo.ts.

## `sync-demo.withLock` — ui/src/shared/sync-demo.ts

Use this method to exclude concurrent demo writes and settings changes for the same user.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-demo.ts.

## `sync-demo.read` — ui/src/shared/sync-demo.ts

Use this method to read only this user's retained outcomes for a particular plan.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-demo.ts.

## `sync-demo.write` — ui/src/shared/sync-demo.ts

Use this method to record demo outcomes before a write and after verification.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-demo.ts.

## `demoAdapter` — ui/src/shared/sync-demo.ts

Use this function to build a simulated provider; its writes replace guarded in-memory fields and never call a network service.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-demo.ts.

## `sync-demo.getSyncSettings` — ui/src/shared/sync-demo.ts

Use this method to load the current demo user's settings over the shipped fallback file.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-demo.ts.

## `sync-demo.saveSyncSettings` — ui/src/shared/sync-demo.ts

Use this method to save validated user overrides and invalidate prior plans whose settings changed.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-demo.ts.

## `sync-demo.previewSync` — ui/src/shared/sync-demo.ts

Use this method to retain a trusted preview server-side in the simulated account boundary; the UI receives a separate copy.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-demo.ts.

## `sync-demo.applySync` — ui/src/shared/sync-demo.ts

Use this method to apply only a retained demo plan by ID; arbitrary client plan payloads are never accepted.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/shared/sync-demo.ts.

## `displaySyncValue` — ui/src/features/sync/sync-format.ts

Use this function to display normalized sync values without confusing empty, cleared, zero, or false values.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/features/sync/sync-format.ts.

## `saveSettings` — ui/src/features/sync/Sync.tsx

Use this function to save validated user overrides before generating a new preview; an empty object restores the shipped fallback values.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/features/sync/Sync.tsx.

## `sync` — ui/src/features/sync/Sync.tsx

Use this function to update the local comparison only after the API completes successfully; errors preserve the previous result.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/features/sync/Sync.tsx.

## `toggleReview` — ui/src/features/sync/Sync.tsx

Use this function to record explicit selections and independent risk approvals for this exact preview.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/features/sync/Sync.tsx.

## `apply` — ui/src/features/sync/Sync.tsx

Use this function to apply only the trusted plan ID and selected approvals; operation outcomes remain visible across navigation.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/features/sync/Sync.tsx.

## `conflictControls` — ui/src/features/sync/Sync.tsx

Use this function to resolve ordinary metadata conflicts by generating a new preview; Libby-authoritative fields cannot be overridden.
Inputs: The typed parameters provide the source values, user context, or UI controls described above.
Dependencies: The project types and helpers referenced by this function in ui/src/features/sync/Sync.tsx.

## `extractIsbn` - ui/src/features/sync/Sync.tsx

Use this function to read ISBN evidence from a snapshot or an isbn-prefixed identifier.
Inputs: `book` - snapshot ISBN, book ID, and work ID.
Dependencies: None.

## `normalizeIsbn` - ui/src/features/sync/Sync.tsx

Use this function to normalize optional ISBN input for an exact edition indicator.
Inputs: `isbn` - raw ISBN text.
Dependencies: `isbn13`.

## `hasExactIsbnMatch` - ui/src/features/sync/Sync.tsx

Use this function to show when a source book has exact ISBN evidence among candidate editions.
Inputs: `book` - source identifiers; `candidates` - candidate edition identifiers.
Dependencies: `extractIsbn`, `normalizeIsbn`.

## `toStatusKey` - ui/src/shared/sync-books.ts

Use this function to translate provider reading statuses into Shelf display statuses.
Inputs: `value` - provider reading status.
Dependencies: None.

## `formatEdition` - ui/src/features/sync/Sync.tsx

Use this function to label a candidate edition in the match picker.
Inputs: `edition` - title, subtitle, author, format, and ISBN metadata.
Dependencies: `formatLabels`.

## `searchFableBooks` - src/sync/sync-adapters.ts

Use this function to offer authenticated Fable catalog editions for a Libby checkout.
Inputs: `get` - authenticated transport; `book` - source title, author, format, and ISBN; `minTitleScore` - suggestion threshold.
Dependencies: `editionIsbn`, `fableBookFormat`, `syncEditionScore`, `exactWorkEdition`.

## `exactWorkEdition` - src/sync/sync-adapters.ts

Use this function to decide whether a catalog edition is a loan's book without an ISBN: `sameWork` and the same format. A loan with an ISBN is confirmed only by that ISBN.
Dependencies: `editionIsbn`, `sameWork`, `sameTitle`.

## `syncEditionScore` - src/sync/sync.ts

Use this function to score a compatible Fable candidate against a Libby checkout.
Inputs: `book` - source title, format, and ISBN; `candidate` - candidate edition evidence and optional subtitle.
Dependencies: `isbn13`, `titleSimilarity`.

## `shelfHistory` - extension/src/sync-shelf-history.ts

Use this function to retain previously observed pending checkouts as display-only reminders after return, for `RETURNED_REMINDER_MS` and at most `MAX_RETURNED_REMINDERS`.
Inputs: `stored` - untrusted local history; `plan` - complete current comparison; `report` - optional verified apply outcomes; `now` - current time in ms.
Dependencies: `historySchema`, `SyncPlan`, `SyncApplyReport`.

## `BookMetadataSource` - src/books/book-metadata.ts

The common interface for public book metadata about books that Libby or Fable return. `byIsbn` resolves an ISBN-10 or ISBN-13 to an exact edition or null; `editions` lists every known edition of the same work. `searchByIsbn` returns fallback candidates only. `resolveIsbn` tries exact lookup first; after a miss, a Google Books volume listing the queried ISBN can establish an exact match, while a unique Open Library work listing the ISBN is work-level evidence, not an exact edition. Other results remain suggestions. Open Library search is work-level and Google Books search may return near matches, so the ISBN identifier on the returned record must be checked.
Implementations: `createOpenLibrarySource`, `createGoogleBooksSource`, and the combined `createBookMetadata`.

## `createOpenLibrarySource` - src/books/book-metadata.ts

Use this function to read Open Library: `byIsbn` through `/api/books` (`jscmd=data`); `editions` through `/isbn/{isbn}.json` (the edition's work) and `/works/{id}/editions.json`, with formats from `physical_format`; fallback suggestions through [`/search.json?isbn=...`](https://openlibrary.org/dev/docs/api/search) (work-level results that may list several editions).
Inputs: `options` - optional `fetch` and `timeoutMs`.
Dependencies: `getJson`, `canonicalIsbn`, `isbnList`, `editionFormat`, `zod` schemas.

## `createGoogleBooksSource` - src/books/book-metadata.ts

Use this function to read Google Books volumes: `byIsbn` through `q=isbn:`, keeping only volumes that carry that exact edition; fallback search returns possible volume results from the same ISBN query. Google has no work grouping, so `editions` lists only the volume's own ISBNs. See the [official Volumes list documentation](https://developers.google.com/books/docs/v1/reference/volumes/list).
Inputs: `options` - optional `fetch`, `timeoutMs` and `googleApiKey`.
Dependencies: `getJson`, `canonicalIsbn`, `isbnList`, `zod` schemas.

## `createBookMetadata` - src/books/book-metadata.ts

Use this function to combine sources in order (default: Open Library, then Google Books). `byIsbn` returns the first result that names an author, else an authorless one. `resolveIsbn` falls back to provider search only after exact lookup misses or fails. One Open Library work result listing the requested ISBN is work-level evidence; it can support title-and-author matching but does not assert edition identity. The default candidate cap is five; `BookMetadataOptions.searchLimit` or the local server's `BOOK_METADATA_SEARCH_LIMIT` environment variable configures a cap from 1 to 40. `editions` merges ISBN and format records from each source that answers until one lists other editions of the work, so Google Books is not asked once Open Library returns the work's editions. If sources disagree about an edition's format, its format is left unknown. Google Books only reports identifiers on one volume; it does not group editions by work. Answers are cached per ISBN (up to 500); failures are not.
Inputs: `sources` - sources to combine; `options` - used to build the default sources.
Dependencies: `createOpenLibrarySource`, `createGoogleBooksSource`, `boundedCache`.

## `editionFormat` - src/books/book-metadata.ts

Use this function to read an edition's format from a service label ("eAudiobook", "Audio CD", "Kindle", "Paperback").
Inputs: `label` - the service's format text.
Dependencies: none.

## `linkEditions` - src/sync/sync-editions.ts

Use this function to check Libby loans against Fable books by edition. For a loan whose ISBN matches no Fable ISBN, it asks `editions`; if exactly one format-compatible Fable book, claimed by no other loan, carries one of those ISBNs, both get the work ID `editions:{loan ISBN}`. Every format belongs to the same work, so work-level data such as awards applies to all of them; sync links only format-compatible editions because reading progress applies within one format. Ambiguous or failed checks change nothing.
Inputs: `snapshots` - both providers' books, mutated; `metadata` - a `BookMetadataSource`.
Dependencies: `isbn13`, `formatsCompatible`, `mapLimit`.

## `linkWorks` - src/sync/sync-works.ts

Use this function to set `crossFormatWorkId` on every snapshot, from either provider and in any format, that names one work by `sameWork`. The link is for work-level data such as awards, which apply to every edition. Sync never groups by it, so reading progress stays within one format. A cluster links only when every pair in it matches, so an initial that fits two authors links nothing. Preview stale-data checks ignore it.
Inputs: `snapshots` - both providers' books, mutated.
Dependencies: `sameWork`, `workBucket`, `snapshotWork`.

## `canonicalIsbn` - src/books/book-metadata.ts

Use this function to validate an ISBN-10 or ISBN-13 (check digits included) and return its ISBN-13 form.
Inputs: `value` - an ISBN in any spelling.
Dependencies: `normalizeIsbn`.

## `fuzzyKeywords` - src/borrow/matcher.ts

Use this function to match interactive search text: the folded phrase appears in `value` as whole words, or every query word matches a whole word of `value` exactly or within one typo from 4 letters and two from 8 (adjacent swaps count as one). Part of a word never matches, so a typo never stands in for a cut-off word. Short words and numbers stay exact. Never use it for ISBNs or title IDs.
Inputs: `value` - title or author text; `query` - what the user typed.
Dependencies: `containsKeywords`, `editDistance`, `fold`.

## `Runner.searchText` - src/borrow/runner.ts

Use this function for catalog text search. Explicit `title:`/`author:` fields use Thunder's `title` and `creator` filters, so the constraint applies before the catalog caps results. Plain text searches the phrase as typed and its title-by-author reading, merged by title ID.
Inputs: `libraryKey`, `book`, `mediaTypes`, `perPage`.
Dependencies: `ThunderClient.searchLibrary`.

## `parseSearchQuery`, `matchesListSearch`, `matchesIsbnBook` - ui/src/features/search/search-query.ts

Use these functions to read Search input and filter tagged items. Plain text keeps the literal phrase (`text`) and any title-by-author split; `title:`/`author:` fields become a keyword query. Titles and authors match with `fuzzyKeywords`; title IDs exactly; ISBNs never match a tagged item directly. `matchesIsbnBook` matches a tagged item to an ISBN's resolved book with `sameWork`: the title (either side may drop a subtitle) and an author, allowing abbreviations but not misspellings.
Inputs: `text` - the Search box; `item` - a tagged title; `query` - a parsed request; `book` - a resolved `BookRecord`.
Dependencies: `parseBookLine`, `fuzzyKeywords`, `sameWork`.

## `loanTimeLeft` - ui/src/features/sync/Sync.tsx

Use this function to label a loan's remaining time in whole days ("9 days left", "1 day left", "Due today").
Inputs: `expiresAt` - ISO end time; `now` - epoch ms.
Dependencies: None.

## `libbySnapshots` `expiresAt`, `fableSnapshots` `pageUrl` - src/sync/sync-adapters.ts

A loan's `expireDate` becomes `expiresAt` (latest across cards; unparseable dropped). A Fable book's `url` becomes `pageUrl` only for `https://fable.co`. Both are display data that `snapshotKey` ignores.
Dependencies: `loanExpiry`, `fablePageUrl`.

## `isBorrowedTag`, `readPastCheckouts` - src/libby/libby-lists.ts

Use these functions to read past checkouts from Libby's Borrowed tag (any case, with or without emoji). Reads the tag list and that tag only; without it, returns `unavailable` with how to turn tagging on.
Inputs: `client` - `tags()` and `taggings(tag)`.
Dependencies: `parseTagsResponse`, `readLists`.

## `PastCheckouts`, `fableBookFor` - ui/src/features/sync/PastCheckouts.tsx

Use this component below the checkouts: past loans not on the Shelf now, each with its Fable state and link, scrolling after three rows. `fableBookFor` matches by subtitle-free normalized title and, when both have one, order-insensitive author.
Inputs: `data`, `error`, `loading`, `reload`, `checkedOut` - current Libby title IDs; `fable` - Fable snapshots.
Dependencies: `normalizeTitle`, `normalizeName`, `toStatusKey`.

## `FableReview`, `copyAndOpen` - ui/src/shared/SyncReview.tsx

Use this component in a book's pulldown: a one-row, growing review box and **Post to Fable**, which calls `post(pageUrl, text)` and says whether the text was pasted, only copied, or must be copied by hand. The parent keeps the draft (store `reviewDrafts`, by page URL), so it survives the Shelf unmounting. `copyAndOpen` is the default outside the extension.
Inputs: `title`, `pageUrl`, `post`, `draft`, `onDraft`.
Dependencies: `navigator.clipboard`, `window.open`.

## `postToFable`, `fillReview` - extension/src/fable-review.ts

Use `postToFable` to copy a review, reuse or open a fable.co tab at the book page, wait until that tab reports the book page loaded, and run `fillReview` there. Handoffs run one at a time. `fillReview` acts only on `pathname`. It finds an editable review box (named for a review, or alone in a dialog titled for one), opening it with a "Rate & review" button when needed. It types the text as a paste would and succeeds only if the box then holds it. It never submits and refuses pages outside fable.co. Result: `pasted`, `copied`, or `manual` when the clipboard also failed.
Inputs: `pageUrl`, `text`; `fillReview` also `pathname`, `timeoutMs`.
Dependencies: `chrome.tabs`, `chrome.windows`, `chrome.scripting`.
