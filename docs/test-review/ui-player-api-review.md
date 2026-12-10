# Slice G2: test/ui (player, behavior, refresh buttons, shared hooks, API, review flow and I/O)

Reviewed against docs/testing.md, AGENTS.md and issue #48. Note: the slice could not be run here (`ui/node_modules` is not installed in this container, so 3 files fail to import); verdicts rest on reading.

## test/ui/ui-player.test.mjs — file verdict: keep (28 tests)

Pure reducer and helper tests with exact literal oracles. Two tests bundle unrelated helpers.

| Test                                                                           | Verdict | Smell              | Reason / fix                                                                               |
| ------------------------------------------------------------------------------ | ------- | ------------------ | ------------------------------------------------------------------------------------------ |
| toggles play and advances only while playing, scaled by speed                  | keep    | —                  | —                                                                                          |
| stops at the end and restarts on play                                          | keep    | —                  | —                                                                                          |
| rewinds and fast-forwards by the skip step within the book                     | keep    | —                  | —                                                                                          |
| changes speed by 5% steps without drift and within bounds                      | keep    | —                  | Minor: `formatRate` check belongs with "formats times".                                    |
| adds sorted, de-duplicated bookmarks with their chapter                        | keep    | —                  | —                                                                                          |
| skips to chapter start, or the previous chapter near the start                 | keep    | —                  | —                                                                                          |
| skips to chapter end, which is the next chapter's start or the book's end      | keep    | —                  | —                                                                                          |
| formats times                                                                  | keep    | —                  | —                                                                                          |
| starts with an empty note and no tags                                          | keep    | —                  | —                                                                                          |
| sets notes, capped, and keeps state identity when unchanged                    | keep    | —                  | —                                                                                          |
| applies only library tags; bookmarkTag never creates one                       | keep    | —                  | —                                                                                          |
| creates tags only through createTag, applying them to the bookmark             | keep    | —                  | —                                                                                          |
| toggles library tags on a bookmark ignoring case                               | keep    | —                  | —                                                                                          |
| reuses an existing tag's spelling when New Tag repeats it                      | keep    | —                  | —                                                                                          |
| ignores edits to unknown bookmarks                                             | keep    | —                  | —                                                                                          |
| allows emoji tags, counting each emoji as one character                        | rewrite | Eager test         | Also checks `clipTag` and `findTag` skin-tone matching; split into named tests per helper. |
| merges tag lists into a sorted library                                         | rewrite | Name doesn't match | Also asserts `findTag` and `normalizeTag`; move those into their own named tests.          |
| restores the tag library, including tags found on bookmarks                    | keep    | —                  | —                                                                                          |
| restores saved bookmarks, filling fields that older saves lack                 | keep    | —                  | Corrupt or older localStorage data is a real input.                                        |
| compares bookmark data by value                                                | keep    | —                  | —                                                                                          |
| commits a draft with setBookmarks, keeping playback state                      | keep    | —                  | —                                                                                          |
| re-validates committed drafts                                                  | keep    | —                  | —                                                                                          |
| resumes a saved position, speed and bookmarks, paused                          | keep    | —                  | —                                                                                          |
| starts fresh when nothing usable was saved                                     | keep    | —                  | —                                                                                          |
| keeps the position inside the book and the speed within limits                 | keep    | —                  | —                                                                                          |
| opens downward when it fits, upward when the dock leaves too little room below | keep    | —                  | —                                                                                          |
| opens downward when there is even less room above                              | keep    | —                  | —                                                                                          |
| right-aligns when a left-aligned menu would cross the page gutter              | keep    | —                  | —                                                                                          |

## test/ui/ui-behavior.test.mjs — file verdict: rewrite (12 tests)

A grab-bag: tests for `books.ts`, `sync/cards.ts`, `search/search-results.ts` and `src/borrow/matcher.ts` in one file named after nothing. Move each test to the file of the module it covers (`test/ui/ui-sync-*.test.mjs`, `test/ui/ui-search-*.test.mjs`, `test/ui/ui-books.test.mjs`, `test/borrow/matcher.test.ts`). Several tests loop over assertions or bundle many behaviors.

| Test                                                                                  | Verdict | Smell                           | Reason / fix                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------- | ------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| keeps the last card selected instead of interpreting none as all                      | keep    | —                               | Move to a sync cards test file.                                                                                                                                                                                                                                |
| lists each library once while preserving priority                                     | keep    | —                               | Move with the card tests.                                                                                                                                                                                                                                      |
| detects both supported pasted JSON forms and preserves text parsing                   | rewrite | Looping assertions              | `for` loop around `expect`; use `it.each` for the two JSON forms. Move to `ui-books.test.mjs`.                                                                                                                                                                 |
| groups search editions by title and author and orders availability before preferences | keep    | —                               | Exact ordering oracle. Move to a search-results test file.                                                                                                                                                                                                     |
| uses normalized authors, ignores ISBN editions, and keeps distinct authors apart      | keep    | —                               | Move to a search-results test file.                                                                                                                                                                                                                            |
| uses typed authors before firstCreatorName and safely falls back around narrators     | keep    | —                               | Tests `src/borrow/matcher.ts`; move to `test/borrow/matcher.test.ts`.                                                                                                                                                                                          |
| keeps distinct explicit narrator credits in catalog order                             | rewrite | Invented contract               | `null` entries and an empty-named narrator are not shown to occur in Thunder data (undocumented, issue #78). Keep the case, de-duplication and role-trimming inputs that the live catalog test supports; drop the rest. Move to `test/borrow/matcher.test.ts`. |
| filters library options before sorting books and keeps their priority order           | rewrite | Eager test / assertion roulette | Six behaviors (availability, library, format, three sorts, no mutation) in one test; split or use `it.each` per filter.                                                                                                                                        |
| ranks Best match by the strongest visible option while preserving option priority     | rewrite | Eager test                      | Relevance ranking, per-library ranking, option order and ISBN-first ranking in one test; split into named tests.                                                                                                                                               |
| groups same-ID compatible author sets under the complete byline, but keeps boundaries | rewrite | Looping assertions              | `for` loop around `expect`; use `it.each` for the three orderings, separate tests for the boundary cases.                                                                                                                                                      |
| keeps missing card usage unknown and flags a known full limit                         | keep    | —                               | —                                                                                                                                                                                                                                                              |
| reports card usage when only the count or only the limit is known                     | keep    | —                               | —                                                                                                                                                                                                                                                              |

## test/ui/ui-refresh-buttons.test.mjs — file verdict: rewrite (8 tests)

Renders real screens with a fake `LibraryApi` (our own interface; allowed). Roots are cleaned up and no sleeps are used. Problems: several tests assert only mock call counts, one title promises a check it never makes, and two tests are about shelf content, not refresh buttons.

| Test                                                                                      | Verdict | Smell                                            | Reason / fix                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------- | ------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| shows verified format and narrator on every shelf tab while keeping rows without metadata | rewrite | Over-specified internals; misplaced              | Asserts a run-together `textContent` string ("LoanNarrated by Loan VoiceAudiobook") that depends on DOM layout. Find the row, then check "Narrated by Loan Voice" and the format icon by its accessible name (AGENTS.md UI rule). Move to a Shelf screen test file. |
| pages shelf rows without losing order and resets on tab or refresh                        | rewrite | Eager test; misplaced                            | Paging, reset on tab switch and reset on refresh in one test; split into three, and move to a Shelf test file.                                                                                                                                                      |
| loads optional shelf sections on demand and ignores stale responses                       | rewrite | Eager test                                       | On-demand loading, stale-response handling and error-plus-retry in one test; split. Settled 2026-12-10: the tab switch during a load is a real flow; keep it, with a realistic delay between the clicks.                                                            |
| lets Refresh cards ask again as soon as a load finishes                                   | rewrite | Mock-only verification                           | Only checks `cards` call count and absent tooltip attributes. Have the second load return a different card and assert the new card name is shown.                                                                                                                   |
| retries a failed card load right away                                                     | keep    | —                                                | Asserts visible error and its removal.                                                                                                                                                                                                                              |
| reloads cards after an observed account change                                            | rewrite | Over-specified internals; mock-only verification | Calls the store's `forceRefreshCards` through a probe and checks a call count. Trigger the real account-change path and assert the refreshed cards render, or delete if another test covers it.                                                                     |
| disables the shelf's Refresh only while the shelf loads                                   | rewrite | Name doesn't match the test                      | Never asserts the button is disabled while the load is pending; add `expect(button("Refresh").disabled).toBe(true)` before resolving.                                                                                                                               |
| lets Sync run again as soon as a preview finishes                                         | rewrite | Mock-only verification                           | Only checks `previewSync` call counts; assert the new preview's result is shown.                                                                                                                                                                                    |

## test/ui/ui-shared-hooks.test.mjs — file verdict: keep (15 tests)

Tests shared hooks through their returned API, which is their public surface. Deferred promises instead of sleeps; roots are unmounted.

| Test                                                                                   | Verdict | Smell | Reason / fix                                             |
| -------------------------------------------------------------------------------------- | ------- | ----- | -------------------------------------------------------- |
| moveItem: moves an entry and returns a copy                                            | keep    | —     | —                                                        |
| moveItem: rejects no-op and out-of-range moves                                         | keep    | —     | —                                                        |
| useReorder: moves a key to a new position                                              | keep    | —     | Minor: `moveTo` calls are outside `act()`.               |
| useReorder: drops a dragged key onto another key                                       | keep    | —     | —                                                        |
| useReorder: keeps keys outside the list from dragging or receiving drops               | keep    | —     | Fake events follow the documented DragEvent API.         |
| useResource: reports loading, then data                                                | keep    | —     | —                                                        |
| useResource: reports a failure message and clears data by default                      | keep    | —     | —                                                        |
| useResource: keeps stale data through reloads and failures when asked                  | keep    | —     | —                                                        |
| useResource: ignores a superseded response                                             | keep    | —     | A user-triggered reload during a load; single-user flow. |
| useResource: refetches when the loader changes                                         | keep    | —     | —                                                        |
| useResource: ignores reload while loading, but forceReload supersedes the running load | keep    | —     | —                                                        |
| useResource: reloads right away after a load finishes                                  | keep    | —     | —                                                        |
| useResource: never reports an empty error message                                      | keep    | —     | —                                                        |
| useRun: is busy while the request runs and clear afterwards                            | keep    | —     | —                                                        |
| useRun: reports a failed request, then clears the message when the next run starts     | keep    | —     | —                                                        |

## test/ui/ui-api-contract.test.mjs — file verdict: rewrite (6 tests × 3 implementations)

Runs one contract over `demoApi`, `liveApi` and `liveApi` without `shelfSection`. The live rows answer from a hand-written copy of `src/sync-server.ts` routes, so most live assertions check values the fake itself returned. Oracles are mostly `expect.any(...)`, `length > 0`, and loops with conditional `expect`. Issue #83 already plans to run this contract through the real sync-server routes.

| Test                                                         | Verdict | Smell                                                      | Reason / fix                                                                                                                                                                  |
| ------------------------------------------------------------ | ------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| declares whether its data is demo data                       | keep    | —                                                          | —                                                                                                                                                                             |
| saves and reads one review draft                             | rewrite | Testing the fake (live rows)                               | Live rows round-trip through the fake server's in-memory map. Keep for demo; run live rows against the real routes (#83).                                                     |
| reads cards, tags, lists and past checkouts                  | rewrite | Existence-only check; looping assertions; testing the fake | Shape checks (`any(String)`, `length > 0`) in loops. Compare exact expected cards, tags and items, against real routes (#83).                                                 |
| reads the whole shelf, and each section when it can          | rewrite | Conditional and looping assertions                         | `if (!ids)` decides which `expect` runs inside nested loops. Split demo and live expectations into explicit cases (`it.each`).                                                |
| looks up availability, ISBNs, search matches and a dry run   | rewrite | Eager test; existence-only check; testing the fake         | Four API calls in one test; live values echo the fake (`would-borrow`, `status: "ok"`). Split per call; assert exact results from real routes.                                |
| saves sync settings, previews, and applies only a known plan | rewrite | Existence-only check (partly)                              | Settings round-trip and the unknown-plan rejection are good; the plan check is `any(Array)` only. Assert the preview's actual content, and split settings from preview/apply. |

## test/ui/ui-api.test.mjs — file verdict: rewrite (10 tests)

`liveApi` tests fake the browser `fetch` (documented) and check the requests sent: good. `demoApi.run` drives the production `Runner` through demo HTTP responses that imitate Thunder and Libby, which have no documentation (issue #78). Those tests repeat runner and planner behavior already covered in `test/borrow/` and `test/libby/`.

| Test                                                                          | Verdict | Smell                             | Reason / fix                                                                                                         |
| ----------------------------------------------------------------------------- | ------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| liveApi call: waits for a restarted server and sends a repeatable call again  | keep    | —                                 | Fake timers, exact result and request count.                                                                         |
| liveApi call: never sends a borrow or apply call twice                        | keep    | —                                 | —                                                                                                                    |
| demoApi.run: keeps duplicate books with different media overrides independent | rewrite | Invented contract                 | Real runner behavior tested through fabricated Thunder responses. Move to runner tests built on our own types (#78). |
| demoApi.run: enforces hold limits across books in one run                     | delete  | Duplicate test; invented contract | `maxPerRun` is covered in `test/libby/libby-regressions.test.ts` and `test/borrow/planner.test.ts`.                  |
| demoApi.run: uses placement and card limits when placing holds                | delete  | Duplicate test; invented contract | Placement is covered in `test/borrow/planner.test.ts`; this only checks the demo card IDs.                           |
| demoApi.run: preserves exact title-id and ISBN lookup behavior                | delete  | Duplicate test; invented contract | Title-ID and ISBN matching are covered in `test/borrow/matcher.test.ts` and `test/borrow/runner.test.ts`.            |
| demoApi.run: preserves dry-run statuses and preferred media types             | delete  | Duplicate test; invented contract | Dry run is covered in `test/borrow/runner.test.ts` ("dry run never writes"); media preference in `matcher.test.ts`.  |
| demoApi.run: uses the selected card lending period for a borrow               | delete  | Duplicate test; invented contract | Lending periods are covered in `test/borrow/planner.test.ts`.                                                        |
| liveApi lists: reads lists with GET and asks about one title with POST        | keep    | —                                 | Checks URL, method and body sent.                                                                                    |
| liveApi lists: surfaces the server's message when a list call fails           | keep    | —                                 | —                                                                                                                    |

## test/ui/ui-review-flow.test.mjs — file verdict: keep (6 tests)

Pure review-flow model tests with exact literal oracles.

| Test                                                                                   | Verdict | Smell | Reason / fix |
| -------------------------------------------------------------------------------------- | ------- | ----- | ------------ |
| lists matched books with their Fable page and library rating                           | keep    | —     | —            |
| keeps books with a saved draft listed after a reload, without duplicating matched ones | keep    | —     | —            |
| ignores Fable pages that cannot hold a review                                          | keep    | —     | —            |
| toggles a choice on and off                                                            | keep    | —     | —            |
| sends the reader back to the rating when jumping ahead without one                     | keep    | —     | —            |
| walks the steps, then asks for text before sending                                     | keep    | —     | —            |

## test/ui/ui-review-io.test.mjs — file verdict: rewrite (3 tests)

Store-level review saving through a small control component and an in-memory fake of our own `reviews` API (allowed).

| Test                                                               | Verdict | Smell                            | Reason / fix                                                                                                                                                                  |
| ------------------------------------------------------------------ | ------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loads saved answers, writes an edit, and restores it after remount | rewrite | Eager test; leaky state          | Load, debounce and restore in one test. `vi.useRealTimers()` runs mid-test, so a failed assertion leaves fake timers on; move it to `afterEach`. Split debounce from restore. |
| shows a failed save instead of claiming the review is stored       | rewrite | Over-specified internals (minor) | Picks buttons by position (`querySelectorAll("button")[1]`); find them by their text ("Edit", "Flush").                                                                       |
| saves a pending edit when the store unmounts                       | keep    | —                                | —                                                                                                                                                                             |

## Behavior that would lose its only test

- **Duplicate books with different media overrides stay independent in one run** (`ui-api.test.mjs`, demoApi.run). No runner or planner test was found for it. Plan: a runner or planner test that takes our own `BookRequest` and card types, without a Thunder fake (#78).
- Deleting the other four `demoApi.run` tests leaves the demo screen's borrow results without a direct test. The demo is a feature (issue #60); if its output matters, add one demo smoke assertion in `npm run test:ui` instead.

## Candidate cross-file duplicates

- `test/ui/ui-review-flow.test.mjs` "toggles a choice on and off" and `test/reviews/review-flow.test.mjs` "unticks a choice that is clicked twice".
- `test/ui/ui-review-flow.test.mjs` "sends the reader back to the rating when jumping ahead without one" and `test/reviews/review-flow.test.mjs` "sends the reader back to Rating when a later step is chosen without one".
- `test/ui/ui-review-flow.test.mjs` "walks the steps, then asks for text before sending" and `test/reviews/review-flow.test.mjs` "asks for text before opening Fable". (Model test plus screen test of one rule; keep the model test, and keep the screen test only if it checks what the user sees.)
- `test/ui/ui-behavior.test.mjs` "uses typed authors before firstCreatorName…" and `test/borrow/matcher.test.ts` "compares authors rather than narrators or other contributors" (same rule, different function; merge when moving).
- `test/ui/ui-refresh-buttons.test.mjs` "retries a failed card load right away" and `test/ui/ui-shared-hooks.test.mjs` "reloads right away after a load finishes" (screen vs hook level; keep both only if the screen test checks visible text, which it does).
- `test/ui/ui-api.test.mjs` demoApi.run tests and `test/borrow/runner.test.ts`, `test/borrow/planner.test.ts`, `test/libby/libby-regressions.test.ts` (listed above).
