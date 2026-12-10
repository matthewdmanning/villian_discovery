# Slice F — test/ui lists, search, awards, preview, tokens, config, demo, dev proxy

Rubric: docs/testing.md, AGENTS.md (incl. UI Presentation), issue #48 verdicts. Tests were read, not run (dependencies are not installed in this checkout). The fakes here replace our own `LibraryApi` (the app's boundary), not a third-party service, so the undocumented-API rule does not apply.

Common slice issue: UI tests locate elements with CSS/DOM selectors (`summary > span > span:first-child`, `.font-semibold`, `button.link`, `:scope > div`, `input.toggle`, `tbody td`) instead of role and accessible name. They do unmount roots and use no sleeps.

## test/ui/ui-lists-screen.test.mjs — file verdict: rewrite (30 tests)

| Test                                                                                | Verdict | Smell                       | Reason / fix                                                                                                                                                                  |
| ----------------------------------------------------------------------------------- | ------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shows every tagged title sorted by title, and by author on request                  | rewrite | Over-specified internals    | `titles()` reads `summary > span > span:first-child`; any markup change breaks every test. Find titles by role (list items / summary text) and the sort control by its label. |
| filters to titles with every included tag and drops excluded ones                   | keep    | —                           | Shared `titles()` selector fix applies.                                                                                                                                       |
| excludes titles with any of the selected exclude tags                               | keep    | —                           | —                                                                                                                                                                             |
| removes selected tags and keeps picker choices disjoint across Include/Exclude      | keep    | —                           | Long, but one behavior (disjoint pickers).                                                                                                                                    |
| keeps keyboard focus in the picker after each pick                                  | keep    | —                           | —                                                                                                                                                                             |
| shows the load error, then recovers when Refresh succeeds                           | rewrite | Name doesn't match the test | Clicks "Retry", not Refresh. Rename; replace `toHaveLength(4)` with the exact titles.                                                                                         |
| disables Refresh and shows progress while loading                                   | keep    | —                           | —                                                                                                                                                                             |
| lets Refresh ask again as soon as a load finishes                                   | keep    | —                           | Call count is the behavior (no throttle).                                                                                                                                     |
| ignores a response that arrives after the screen is closed                          | delete  | No oracle                   | Asserts `console.error` is not called; React 19 no longer warns on setState after unmount, so this cannot fail. No observable behavior left to test.                          |
| loads library availability once, on first open                                      | keep    | —                           | —                                                                                                                                                                             |
| shows an availability failure and retries only on request                           | rewrite | Over-specified internals    | Finds Retry by `button.link` class; use the button named "Retry".                                                                                                             |
| refetches availability after a refresh                                              | rewrite | Name doesn't match the test | Never opens the row before Refresh, so it only proves first-open loads once (duplicate of "loads … once"). Open, Refresh, reopen, expect two calls.                           |
| unions saved searches and ignores an empty unsaved one                              | keep    | —                           | —                                                                                                                                                                             |
| rejects an identical saved search, in any tag order, until it changes               | keep    | —                           | —                                                                                                                                                                             |
| edits a saved search, refuses to make it a duplicate, and cancels cleanly           | keep    | —                           | Fieldset filtering is DOM-heavy; acceptable.                                                                                                                                  |
| removes a saved search and updates the results                                      | keep    | —                           | —                                                                                                                                                                             |
| accepts an empty search, which matches every title                                  | keep    | —                           | Assert exact titles instead of length 4.                                                                                                                                      |
| matches titles in any OR group and requires every tag within a group                | rewrite | Over-specified internals    | Second group found with `:scope > div`; locate the group by an accessible name.                                                                                               |
| keeps the last group in place, so a query always has somewhere to add tags          | keep    | —                           | Absence check is anchored by the Includes group existing.                                                                                                                     |
| survives storage that throws                                                        | rewrite | Leaky state                 | `mockRestore` runs only if assertions pass; restore in `afterEach` (`vi.restoreAllMocks`). Assert exact titles.                                                               |
| keeps the tag load error and its retry beside the controls during a catalog search  | keep    | —                           | "beside the controls" is not checked; rename to "keeps the tag load error and retry during a catalog search".                                                                 |
| passes plain text and author fields through catalog search                          | keep    | —                           | Checks request contents and results. Final `api.search` count repeats the `search` mock check; drop it.                                                                       |
| narrows tagged results by text and searches the catalog when the filter is removed  | keep    | —                           | —                                                                                                                                                                             |
| uses independent ISBN metadata to match title and author within the tagged list     | keep    | —                           | —                                                                                                                                                                             |
| distinguishes an ISBN without metadata from a lookup failure                        | keep    | —                           | —                                                                                                                                                                             |
| shows capped fallback results as suggestions and never matches them to tagged books | keep    | —                           | "capped" is not checked; rename or assert the cap.                                                                                                                            |
| previews a work's long ISBN list and reveals the rest on request                    | keep    | —                           | Matches the AGENTS.md one-row preview rule.                                                                                                                                   |
| runs ISBN fallback alongside catalog search for an ordinary untagged ISBN query     | keep    | —                           | —                                                                                                                                                                             |
| keeps catalog results when ISBN metadata lookup fails                               | keep    | —                           | —                                                                                                                                                                             |
| keeps ISBN metadata suggestions when catalog search fails                           | keep    | —                           | —                                                                                                                                                                             |

## test/ui/ui-lists-lib.test.mjs — file verdict: keep (9 tests)

| Test                                                                              | Verdict | Smell                                  | Reason / fix                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------- | ------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| toggles a tag in and out without changing the original selection                  | keep    | —                                      | —                                                                                                                                                                                                                                                             |
| lists each tag once across groups                                                 | keep    | —                                      | —                                                                                                                                                                                                                                                             |
| reduces a Boolean query to one AND group and one exclusion per tag                | keep    | —                                      | —                                                                                                                                                                                                                                                             |
| needs Boolean mode only for several include groups or an AND exclusion            | keep    | —                                      | —                                                                                                                                                                                                                                                             |
| describes groups with tag names, bracketing AND groups only beside an OR          | keep    | —                                      | —                                                                                                                                                                                                                                                             |
| sorts by author with untitled authors last, then title, then ID; case-insensitive | keep    | —                                      | —                                                                                                                                                                                                                                                             |
| derives checked-out copies and the Libby action from catalog data                 | rewrite | Invented contract / assertion roulette | The "impossible or missing counts" cases (available > owned, counts absent, `media` undefined) need evidence that the catalog sends them; drop the ones nobody has seen. Split the action cases from the count cases. Overlaps lists-spec "Available column". |
| offers no action for a library that failed or does not carry the title            | rewrite | Looping assertions                     | Use `it.each(["error", "not-offered"])`.                                                                                                                                                                                                                      |
| builds the Libby link with each part encoded                                      | keep    | —                                      | —                                                                                                                                                                                                                                                             |

## test/ui/ui-lists.test.mjs — file verdict: rewrite (4 tests)

| Test                                                           | Verdict | Smell                    | Reason / fix                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------- | ------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| displays the Libby names and the selected state                | keep    | —                        | Checks visible names and accessible labels.                                                                                                                                                                                                                                                |
| shows saved query groups with Libby names                      | keep    | —                        | `toContain("Exclude")` is weak; assert the exclude group text.                                                                                                                                                                                                                             |
| sorts titles and authors without changing the original results | delete  | Duplicate test           | Same behavior as ui-lists-lib "sorts by author …" and lists-spec "title sort"; move the "does not mutate input" check there if wanted.                                                                                                                                                     |
| shows library counts, wait and the right Libby actions         | rewrite | Eager test / leaky state | Mixes SSR checks and an interactive expand in one test; sets `IS_REACT_ACT_ENVIRONMENT` mid-test; root unmounted only on success; clicks the first `button`. Split into "shows counts and wait" and "reveals other libraries on request", find the button by name, unmount in `afterEach`. |

## test/ui/lists-spec.test.mjs — file verdict: rewrite (9 tests)

| Test                                                                                     | Verdict | Smell                                    | Reason / fix                                                                                                                                                     |
| ---------------------------------------------------------------------------------------- | ------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| title sort does not distinguish case                                                     | keep    | —                                        | —                                                                                                                                                                |
| title sort does not distinguish leading articles                                         | keep    | —                                        | —                                                                                                                                                                |
| Available column is two integers separated by a slash when the catalog gives both counts | rewrite | Existence-only check                     | Regex `^\d+ \/ \d+$` accepts wrong numbers; assert "3 / 5" and "0 / 0". Find the cell by column header, not `tbody td`.                                          |
| Available column is two integers even when the catalog omits a count                     | rewrite | Existence-only check / invented contract | Same regex weakness; duplicates ui-lists-lib missing-count cases. Keep only cases seen from the catalog, with exact values.                                      |
| shows the counts, not grayed, when every copy is checked out                             | keep    | —                                        | —                                                                                                                                                                |
| grays the row with no action when the library owns zero copies                           | rewrite | Looping assertions / over-specified      | `for` over two rows → `it.each`; `opacity-50` class check is styling detail (the visible "Library owns no copies" label and `aria-disabled` carry the behavior). |
| Boolean and multiquery are not shown as controls in the UI                               | rewrite | Weak oracle                              | Absence-only; passes if the screen fails to render. Assert a positive anchor (e.g. the Includes group is shown) first; drop the `input.toggle` class selector.   |
| a flag turns its behavior on without any visible control                                 | keep    | —                                        | Find "Add query" by role/name.                                                                                                                                   |
| behavior stays off when its flag is not set                                              | keep    | —                                        | Same positive-anchor note.                                                                                                                                       |


## test/ui/ui-use-lists.test.mjs — file verdict: keep (13 tests)

| Test                                                                         | Verdict | Smell                    | Reason / fix                                                                                                                    |
| ---------------------------------------------------------------------------- | ------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| starts with both features off and reads each from its own flag               | keep    | —                        | —                                                                                                                               |
| remembers a changed flag for the next visit                                  | keep    | —                        | —                                                                                                                               |
| ignores any value other than the word true                                   | keep    | —                        | —                                                                                                                               |
| turning Boolean off folds OR groups into one AND group and splits exclusions | keep    | —                        | —                                                                                                                               |
| editing a saved search that needs Boolean turns Boolean back on              | keep    | —                        | —                                                                                                                               |
| editing a plain saved search leaves Boolean off                              | keep    | —                        | —                                                                                                                               |
| saving an edit with no change is not a duplicate of itself                   | keep    | —                        | —                                                                                                                               |
| saves an edit that changes the results                                       | keep    | —                        | —                                                                                                                               |
| does nothing when saving without an edit in progress                         | keep    | —                        | —                                                                                                                               |
| gives each saved search its own id, even after one is removed                | rewrite | Over-specified internals | Removes via raw `setSaved` filter, not the hook's remove action; use the public remove path the screen uses.                    |
| uses only the current search when the saved-search feature is off            | keep    | —                        | —                                                                                                                               |
| clears a stale duplicate warning and any edit when the feature is switched   | keep    | —                        | —                                                                                                                               |
| sorts the filtered items and reuses them until an input changes              | rewrite | Over-specified internals | `toBe(before)` asserts memoization identity, an implementation detail. Keep the sort-order assertions, drop the identity check. |

## test/ui/ui-search-model.test.mjs — file verdict: keep (4 tests)

| Test                                                                                   | Verdict | Smell             | Reason / fix                                                                                                                            |
| -------------------------------------------------------------------------------------- | ------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| says nothing without an ISBN search or while the lookup is pending                     | keep    | —                 | —                                                                                                                                       |
| names the book and the metadata service that found it                                  | keep    | —                 | —                                                                                                                                       |
| explains an unknown ISBN and a book with no author to match tagged books against       | keep    | —                 | Four messages in one test; acceptable as one table, could be `it.each`.                                                                 |
| lists each library and media type once, merging libraries that differ only in key case | rewrite | Invented contract | Mixed-case advantage keys (`Lib1`/`lib1`) and type ids (`AudioBook`) need evidence the catalog sends them; otherwise drop those inputs. |

## test/ui/ui-search-query.test.mjs — file verdict: keep (13 tests)

| Test                                                                | Verdict | Smell | Reason / fix      |
| ------------------------------------------------------------------- | ------- | ----- | ----------------- |
| preserves ordinary text and legacy book-line forms                  | keep    | —     | —                 |
| parses title and author fields, individually or together            | keep    | —     | —                 |
| preserves literal field names within quoted values and plain titles | keep    | —     | —                 |
| reports incomplete explicit fields                                  | keep    | —     | Messages checked. |
| matches partial title or author keywords for plain text             | keep    | —     | —                 |
| combines explicit title and author filters                          | keep    | —     | —                 |
| finds a literal title that also reads as title by author            | keep    | —     | —                 |
| tolerates small typos in plain text and in explicit fields          | keep    | —     | —                 |
| uses IDs when present and does not invent ISBN metadata             | keep    | —     | —                 |
| matches title and author, in either name order                      | keep    | —     | —                 |
| lets either side drop a subtitle the other has, but not change it   | keep    | —     | —                 |
| accepts an abbreviated given name but not a misspelling             | keep    | —     | —                 |
| never matches without an author to compare                          | keep    | —     | —                 |

## test/ui/ui-results-model.test.mjs — file verdict: keep (6 tests)

| Test                                                                                        | Verdict | Smell | Reason / fix                        |
| ------------------------------------------------------------------------------------------- | ------- | ----- | ----------------------------------- |
| counts rows per status for the summary                                                      | keep    | —     | —                                   |
| shows every row for the all chip                                                            | keep    | —     | Prefer `toEqual(rows)` over length. |
| includes a preview run's would-borrow and would-hold rows under the borrowed and held chips | keep    | —     | —                                   |
| keys the same book in two libraries apart                                                   | keep    | —     | —                                   |
| names the exported report after the configured file, or libby-report.json                   | keep    | —     | —                                   |
| exports the rows as indented JSON                                                           | keep    | —     | —                                   |

## test/ui/ui-tag-groups.test.mjs — file verdict: keep (6 tests)

| Test                                                                               | Verdict | Smell | Reason / fix |
| ---------------------------------------------------------------------------------- | ------- | ----- | ------------ |
| adds a picked tag to the chosen OR group in boolean mode                           | keep    | —     | —            |
| starts the first group when the query has no groups yet                            | keep    | —     | —            |
| keeps simple-mode includes in one group and puts each new exclude in its own group | keep    | —     | —            |
| removes a tag from only its own group                                              | keep    | —     | —            |
| removes a group and adds an empty OR group, including to an empty query            | keep    | —     | —            |
| removes a simple-mode tag and leaves an empty group when the last exclude goes     | keep    | —     | —            |

## test/ui/ui-books.test.mjs — file verdict: keep (3 tests)

| Test                                                                   | Verdict | Smell | Reason / fix |
| ---------------------------------------------------------------------- | ------- | ----- | ------------ |
| applies a row's chosen format, action and library over the parsed book | keep    | —     | —            |
| removes a value when the reader clears its choice                      | keep    | —     | —            |
| keeps earlier choices on a row and other rows when one choice changes  | keep    | —     | —            |

## test/ui/ui-award-filters.test.mjs — file verdict: rewrite (5 tests)

| Test                                                                                      | Verdict | Smell                    | Reason / fix                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------- | ------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| has unique IDs and no list beyond winners where only winners are known                    | rewrite | Eager test / copied data | Unique IDs is a useful invariant; the Newbery `lists === []` check only restates catalog data. Keep the ID check alone. Also `const [booker, , , , hugo] = AWARD_CATALOG` depends on catalog order; find by id. |
| toggles a stage and drops an award with no stage left                                     | keep    | —                        | —                                                                                                                                                                                                               |
| shows only selected stages of selected awards, and ignores other awards a source returned | keep    | —                        | —                                                                                                                                                                                                               |
| matches titles with the Search tab syntax and shows everything for no query               | keep    | —                        | —                                                                                                                                                                                                               |
| matches an ISBN exactly                                                                   | keep    | —                        | —                                                                                                                                                                                                               |

## test/ui/ui-awards-tab.test.mjs — file verdict: rewrite (1 test)

| Test                                                                                            | Verdict | Smell                                                  | Reason / fix                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lists catalog awards, loads one ticked award at a time, and shows arrows only where lists exist | rewrite | Eager test / over-specified internals / existence-only | Four behaviors in one test; `compareDocumentPosition(...) & FOLLOWING` with `toBeTruthy`; results via `.font-semibold`; buttons checked with `toBeTruthy`. Split into: no fetch until ticked; ticking loads that award once; stage lists only where they exist; extra stage filters without refetch. Query checkboxes and buttons by role and name. |

## test/ui/ui-preview.test.mjs — file verdict: keep (4 tests)

| Test                                                                           | Verdict | Smell              | Reason / fix                                                                                          |
| ------------------------------------------------------------------------------ | ------- | ------------------ | ----------------------------------------------------------------------------------------------------- |
| renders format icons with readable names and handles case and print            | rewrite | Looping assertions | Valuable (AGENTS.md icon rule). Replace the `for` with `it.each`; give the "print" case its own test. |
| shows one book detail and toggles the remainder through its associated control | keep    | —                  | Covers the one-row preview rule.                                                                      |
| previews an available library ahead of one that owns no copies                 | keep    | —                  | —                                                                                                     |
| shows one catalog option until its associated control expands                  | keep    | —                  | —                                                                                                     |

## test/ui/ui-tokens.test.ts — file verdict: keep (1 test)

| Test                         | Verdict | Smell | Reason / fix                                   |
| ---------------------------- | ------- | ----- | ---------------------------------------------- |
| components use no raw colors | keep    | —     | Source scan is the contract (docs/CONTEXT.md). |

## test/ui/ui-config.test.mjs — file verdict: rewrite (1 test)

| Test                                                    | Verdict | Smell      | Reason / fix                                                                                      |
| ------------------------------------------------------- | ------- | ---------- | ------------------------------------------------------------------------------------------------- |
| keeps the last valid config when an override is invalid | rewrite | Eager test | `SAFE_DEFAULTS.dryRun` is a separate behavior; move it to its own test ("defaults to a dry run"). |

## test/ui/demo-boundary.test.mjs — file verdict: rewrite (1 test)

| Test                                                 | Verdict | Smell                  | Reason / fix                                                                                                                                                          |
| ---------------------------------------------------- | ------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| keeps demo library imports inside the demo directory | rewrite | Conditional assertions | `expect` inside nested loops/ifs stops at the first violation. Collect violations into an array and compare with the allowed list `[Player.tsx → demo-audiobook.ts]`. |

## test/ui/demo-build.test.mjs — file verdict: keep (4 tests)

| Test                                                    | Verdict | Smell                    | Reason / fix                                                                                       |
| ------------------------------------------------------- | ------- | ------------------------ | -------------------------------------------------------------------------------------------------- |
| keeps demo data out of the %s %s build (2 cases)        | keep    | —                        | —                                                                                                  |
| keeps demo modules out of the extension build           | keep    | —                        | —                                                                                                  |
| puts the demo data source in the demo build             | keep    | —                        | —                                                                                                  |
| starts the dev server only with an explicit data source | rewrite | Existence-only / looping | `resolves.toBeTruthy()` in a `for`; use `it.each(["demo","live"])` and assert the resolved `mode`. |

## test/ui/live-dev-proxy.test.mjs — file verdict: keep (1 test)

| Test                                                                       | Verdict | Smell | Reason / fix                                  |
| -------------------------------------------------------------------------- | ------- | ----- | --------------------------------------------- |
| sends /api to the local server and keeps the origin that the server checks | keep    | —     | Real Vite proxy against our own local server. |

## Behavior that would lose its only test

- None from deletions. "ignores a response that arrives after the screen is closed" protects no observable behavior under React 19; if a stale response must not overwrite a newer one, write that test instead (mount, unmount, remount, resolve the old promise, assert the new screen's titles).
- Availability refetch after Refresh currently has no real test (the existing one is misnamed); the rewrite covers it.

## Candidate cross-file duplicates

- ui-lists.test.mjs "sorts titles and authors without changing the original results" ≈ ui-lists-lib.test.mjs "sorts by author with untitled authors last…" ≈ lists-spec.test.mjs "title sort …".
- lists-spec.test.mjs "Available column … omits a count" ≈ ui-lists-lib.test.mjs "derives checked-out copies…" (missing/impossible count cases).
- ui-lists.test.mjs "shows library counts…" ("3 / 5", More libraries) ≈ ui-lists-screen.test.mjs "loads library availability once" ("3 / 5") and ui-preview.test.mjs "previews an available library ahead…".
- ui-lists-screen.test.mjs "refetches availability after a refresh" ≈ "loads library availability once, on first open" (as written).
- ui-use-lists.test.mjs Boolean/saved-search tests overlap ui-lists-screen.test.mjs saved-search and Boolean-group tests (hook vs screen level); acceptable, but prefer the screen tests and keep only hook cases the screen cannot reach.
