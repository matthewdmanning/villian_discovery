# Slice E review: shared, reviews, tooling, extension, fixtures, smoke scripts

Rubric: docs/testing.md, AGENTS.md, issue #48 verdicts.

## test/shared/gateway.test.ts — file verdict: keep (16 tests)

| Test                                                                     | Verdict | Smell                                | Reason / fix                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------ | ------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| refuses a host with no policy                                            | keep    | —                                    | —                                                                                                                                                                                                                                     |
| sends the contact details in the User-Agent                              | keep    | —                                    | —                                                                                                                                                                                                                                     |
| serves a repeat query from the cache until it expires                    | keep    | —                                    | —                                                                                                                                                                                                                                     |
| does not store failed answers                                            | keep    | —                                    | —                                                                                                                                                                                                                                     |
| runs requests one at a time with a gap, and waits out Retry-After        | rewrite | Concurrency test; name doesn't match | Fires two requests with `Promise.all` (AGENTS.md bans concurrent cases), and never asserts the `minGapMs` gap the name promises. Send the two requests one after another and assert the wait.                                         |
| waits until the date in an HTTP-date Retry-After                         | rewrite | Concurrency test                     | Same `Promise.all` setup. Use sequential calls (or `retryOnRateLimit: true`) and keep the `[45_000]` oracle.                                                                                                                          |
| sends a rate limited request again only when the caller asks             | keep    | —                                    | —                                                                                                                                                                                                                                     |
| does not wait out a Retry-After longer than a minute                     | keep    | —                                    | —                                                                                                                                                                                                                                     |
| starts the timeout after the queue, so a queued request is not cut short | rewrite | Name doesn't match; weak oracle      | Sends one request with no queue and only checks `signal.aborted === false`, which holds whether or not the timeout starts after the queue. Queue a request behind a long wait with fake time and assert it is not aborted, or delete. |
| drops a stale answer from the cache                                      | keep    | —                                    | Could assert the deleted key, not just the count.                                                                                                                                                                                     |
| returns the answer when the cache cannot write                           | keep    | —                                    | —                                                                                                                                                                                                                                     |
| keys the cache on a Request's own method and body                        | keep    | —                                    | —                                                                                                                                                                                                                                     |
| contact source: asks once, saves the answer, and does not ask again      | keep    | —                                    | —                                                                                                                                                                                                                                     |
| contact source: names the file when the user gives no answer             | keep    | —                                    | —                                                                                                                                                                                                                                     |
| contact source: rejects a malformed file without asking                  | keep    | —                                    | —                                                                                                                                                                                                                                     |
| contact source: names the file when the answer is not a usable contact   | keep    | Name doesn't match (minor)           | Asserts "must be", not the file name the title promises; match `contact.json` too.                                                                                                                                                    |

## test/shared/node-stores.test.ts — file verdict: keep (1 test)

| Test                                                 | Verdict | Smell | Reason / fix               |
| ---------------------------------------------------- | ------- | ----- | -------------------------- |
| keeps one file per request and removes a dropped one | keep    | —     | Real temp dir, cleaned up. |

## test/shared/work-identity.test.ts — file verdict: keep (8 tests)

| Test                                                                | Verdict | Smell | Reason / fix                                                      |
| ------------------------------------------------------------------- | ------- | ----- | ----------------------------------------------------------------- |
| sameAuthor accepts initials and the catalog's surname-first form    | keep    | —     | Table of cases; `it.each` would name the failing pair (optional). |
| sameAuthor rejects misspellings, other people and dropped names     | keep    | —     | Same note.                                                        |
| sameTitle expands abbreviations … leading article                   | keep    | —     | —                                                                 |
| sameTitle lets one side drop a subtitle                             | keep    | —     | —                                                                 |
| sameTitle rejects misspellings and two different subtitles          | keep    | —     | —                                                                 |
| sameWork needs both the title and an author to match                | keep    | —     | —                                                                 |
| sameWork matches a first-author snapshot against a full author list | keep    | —     | —                                                                 |
| always gives two records of one work the same bucket                | keep    | —     | —                                                                 |

## test/tooling/branch-name.test.ts — file verdict: keep (5 tests, 23 cases)

| Test                                 | Verdict | Smell | Reason / fix                                                                            |
| ------------------------------------ | ------- | ----- | --------------------------------------------------------------------------------------- |
| accepts %s (6 cases)                 | keep    | —     | —                                                                                       |
| exempts bot branch %s (2 cases)      | keep    | —     | —                                                                                       |
| rejects %s: %s (9 cases)             | keep    | —     | Only checks one error exists; matching the reason per row would be stronger (optional). |
| rejects non-descriptive %s (5 cases) | keep    | —     | —                                                                                       |
| rejects names over the length limit  | keep    | —     | —                                                                                       |

## test/tooling/wireframe.test.ts — file verdict: keep (4 tests)

| Test                                                         | Verdict | Smell | Reason / fix                               |
| ------------------------------------------------------------ | ------- | ----- | ------------------------------------------ |
| has unique screen ids and an enabled default screen          | keep    | —     | Contract between docs/wireframes and code. |
| keeps deprecated screens disabled and hides the retired ones | keep    | —     | —                                          |
| binds only to real config paths                              | keep    | —     | —                                          |
| results columns are BookResult fields                        | keep    | —     | —                                          |

## test/reviews/review-file-store.test.ts — file verdict: rewrite (16 tests)

| Test                                                                                       | Verdict | Smell                                            | Reason / fix                                                                                                            |
| ------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| returns an empty collection before the file exists and restores every answer after restart | keep    | —                                                | —                                                                                                                       |
| rejects an invalid rating or URL before changing the saved file                            | keep    | —                                                | —                                                                                                                       |
| reads valid drafts past an invalid entry and keeps that entry on the next save             | keep    | —                                                | —                                                                                                                       |
| merges legacy drafts without replacing valid or unreadable server entries                  | keep    | —                                                | —                                                                                                                       |
| skips drafts a repeated legacy merge already imported                                      | keep    | —                                                | —                                                                                                                       |
| rejects an invalid legacy collection before changing the file                              | keep    | —                                                | —                                                                                                                       |
| reports a corrupt file rather than replacing it                                            | rewrite | Bare `toThrow()`                                 | Passes on any crash. Assert the error message for the corrupt-JSON read and write.                                      |
| review draft parsing: rejects a rating of 0                                                | delete  | Duplicate test                                   | 0 and 0.25 are both covered by "accepts exactly the quarter-star ratings".                                              |
| review draft parsing: keeps the saved book title                                           | keep    | —                                                | —                                                                                                                       |
| review keys: requires a Libby id and accepts a book without a Fable page                   | keep    | —                                                | —                                                                                                                       |
| review keys: derives the Libby id from a synced book id                                    | keep    | —                                                | —                                                                                                                       |
| accepts exactly the quarter-star ratings the screen allows                                 | rewrite | Conditional/looping assertions; bare `toThrow()` | `for` + `if` decides which `expect` runs. Use `it.each` over the allowed and rejected ratings and match "quarter-star". |
| returns an equal draft when a valid draft is parsed again                                  | keep    | —                                                | —                                                                                                                       |
| rejects each malformed field with a clear error                                            | rewrite | Assertion roulette                               | Ten unrelated inputs in one test. Use `it.each([field, value, message])`.                                               |
| leaves out a draft stored under a different Libby id                                       | keep    | —                                                | —                                                                                                                       |
| reports a stored file that is not a collection                                             | keep    | —                                                | —                                                                                                                       |

Note: the parsing tests import `review-io.js` dynamically inside each test for no reason; a top-level import is clearer.

## test/reviews/review-flow.test.mjs — file verdict: keep, rewrite the wait helper (12 tests)

File-level smell: `tick()` waits a real 50 ms and `until()` polls 40 times then silently gives up, so a timeout surfaces as an unrelated assertion failure. Make `until()` throw when its condition never holds. Several inputs are found by `name`/`value` attributes (`input[name="rating"]`, `input[value="Writing"]`) rather than role and label.
| Test                                                                        | Verdict | Smell                                | Reason / fix                                         |
| --------------------------------------------------------------------------- | ------- | ------------------------------------ | ---------------------------------------------------- |
| lists a saved draft by its stored title and opens it                        | keep    | —                                    | —                                                    |
| saves a Libby-only book's review and says there is no Fable page            | keep    | —                                    | —                                                    |
| offers Open review in Fable once the draft has a page                       | keep    | —                                    | —                                                    |
| offers a Review button for a book that has no Fable page                    | keep    | —                                    | —                                                    |
| does not open Fable when the draft could not be saved                       | keep    | —                                    | Overlaps test/ui/ui-review-io "shows a failed save". |
| unticks a choice that is clicked twice                                      | keep    | Duplicate candidate; attribute query | See duplicates. Query the checkbox by its label.     |
| returns to the book list                                                    | keep    | —                                    | —                                                    |
| sends the reader back to Rating when a later step is chosen without one     | keep    | Duplicate candidate                  | See duplicates.                                      |
| asks for text before opening Fable                                          | keep    | Duplicate candidate                  | See duplicates.                                      |
| shows the reason when Fable cannot be opened                                | keep    | —                                    | —                                                    |
| shows why saved reviews could not be loaded and still lets the reader start | keep    | —                                    | —                                                    |
| jumps to a chosen step once a rating exists                                 | keep    | —                                    | —                                                    |


## test/reviews/review-routes.test.ts — file verdict: rewrite (3 tests)

| Test                                           | Verdict | Smell            | Reason / fix                                                                          |
| ---------------------------------------------- | ------- | ---------------- | ------------------------------------------------------------------------------------- |
| reads the whole collection                     | delete  | Testing the fake | The route returns what the mocked `store.read` returned; no logic of ours in between. |
| validates and writes one draft                 | keep    | —                | —                                                                                     |
| rejects a bad or missing draft without writing | keep    | —                | —                                                                                     |

## test/extension/background-bridge.test.mjs — file verdict: rewrite (6 tests)

File-level smells: `vi.mock` replaces the extension's own `server-bridge.ts` and `fable-review.ts` (mocking collaborators inside the same feature); listener and tab state carry across tests, so tests depend on file order; `settle()` spins 30 microtasks instead of awaiting the work. Fake only the documented Chrome APIs and `fetch` to our local server (as `server-bridge.test.mjs` does), and reset state per test.
| Test                                                                                  | Verdict | Smell                      | Reason / fix                                                                                                                |
| ------------------------------------------------------------------------------------- | ------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| still uploads the timeline when the legacy migration fails, and says so on the action | rewrite | Mocked own collaborator    | Drive migration failure through a failing local-server `fetch` instead of a mocked `migrateLegacyData`.                     |
| notes shelf history that waits for a matching server account                          | rewrite | Mocked own collaborator    | Same: produce `historyPending` from a real server-bridge run against a faked local server.                                  |
| stays quiet on a page load without a Libby tab, but reports it on a click             | rewrite | Leaky state; two behaviors | `mockRejectedValue` is only undone on the last line, so a failure leaks into later tests. Split, and reset in `beforeEach`. |
| attempts one timeline transfer per local UI load and retries after navigation         | rewrite | Order-dependent            | Relies on tab 7 state and on the default mock result from module setup.                                                     |
| forwards an authorized local UI Fable review request                                  | keep    | —                          | Message routing with a documented `chrome.runtime.onMessage` sender shape.                                                  |
| rejects a Fable URL that is not a book page                                           | keep    | Duplicate candidate        | Overlaps extension-fable-review "refuses a non-book path".                                                                  |

## test/extension/extension-fable-review.test.mjs — file verdict: rewrite (15 tests)

Fable's pages are undocumented (AGENTS.md, issue #78). The `fillReview` tests hand-write guessed Fable markup ("Write your review" placeholder, "Rate & review" button that opens a dialog), which mirrors the selectors in the code. `navigator.clipboard` is set with `Object.defineProperty` and never restored (`vi.unstubAllGlobals` does not undo it).
| Test                                                                                      | Verdict | Smell                                     | Reason / fix                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------- | ------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| fillReview: types into a visible review box the way a paste would                         | rewrite | Invented contract / copied implementation | Markup is a guess at Fable's page. Use markup recorded from a real Fable page (personal data removed) or cover with an opt-in live check.                                                      |
| fillReview: opens the review box with the page's Rate & review button                     | rewrite | Invented contract                         | Same; the dialog flow is a guess.                                                                                                                                                              |
| fillReview: inserts text into an editable review area                                     | rewrite | Mock-only verification / testing the fake | The `execCommand` fake writes the text itself, then the test checks only that `execCommand` was called. Assert on the resulting box content with a fake that does not echo the expected value. |
| fillReview: reports failure when the editor did not take the text                         | keep    | —                                         | Our own failure handling; `execCommand` is a documented DOM API.                                                                                                                               |
| fillReview: skips a review-named element that cannot be edited                            | keep    | —                                         | Guard logic.                                                                                                                                                                                   |
| fillReview: leaves a draft in an unrelated dialog alone                                   | keep    | —                                         | Guard logic.                                                                                                                                                                                   |
| fillReview: does nothing once the tab shows another page                                  | keep    | —                                         | —                                                                                                                                                                                              |
| fillReview: gives up when the page has no review box, leaving other fields alone          | keep    | —                                         | —                                                                                                                                                                                              |
| postToFable: copies the review, reuses the Fable tab and pastes into its page             | keep    | —                                         | Chrome APIs are documented.                                                                                                                                                                    |
| postToFable: runs two handoffs one after the other, each on its own book's page           | delete  | Concurrency test                          | `Promise.all` of two handoffs; AGENTS.md bans concurrency tests.                                                                                                                               |
| postToFable: asks for a manual copy when the clipboard refuses and no box took the text   | keep    | —                                         | —                                                                                                                                                                                              |
| postToFable: opens a tab when none is open, and says the text was only copied …           | keep    | —                                         | —                                                                                                                                                                                              |
| postToFable: still hands off through the tab when the service worker has no clipboard API | keep    | —                                         | —                                                                                                                                                                                              |
| postToFable: refuses any page outside fable.co                                            | keep    | —                                         | —                                                                                                                                                                                              |
| postToFable: refuses a non-book path on the Fable origin                                  | keep    | Duplicate candidate                       | See background-bridge.                                                                                                                                                                         |

## test/extension/extension-tags.test.ts — file verdict: rewrite (3 tests)

Tests `src/libby/libby-tags-cache.ts`, so it belongs in `test/libby/`.
| Test                                                 | Verdict | Smell      | Reason / fix                                                                                             |
| ---------------------------------------------------- | ------- | ---------- | -------------------------------------------------------------------------------------------------------- |
| keeps known and unknown tag fields                   | keep    | —          | Our parser, our types.                                                                                   |
| rejects malformed untrusted tag data                 | keep    | —          | —                                                                                                        |
| keeps tag storage isolated by stable card identities | rewrite | Eager test | Checks isolation, key stability, and legacy-array replacement in one test. Split into three named tests. |

## test/extension/extension-timeline.test.mjs — file verdict: keep (12 tests)

Fakes only Chrome APIs; Libby page behavior is left to the live test, as the header says.
| Test                                                                                 | Verdict | Smell | Reason / fix |
| ------------------------------------------------------------------------------------ | ------- | ----- | ------------ |
| uses a fresh saved timeline without opening Libby                                    | keep    | —     | —            |
| opens loans then returns on the first read, syncing only on the first page           | keep    | —     | —            |
| opens only the years since the last complete capture and keeps the stale timeline …  | keep    | —     | —            |
| returns nothing when the tab cannot open and no timeline was saved                   | keep    | —     | —            |
| keeps each identity's timeline apart and discards the unscoped one                   | keep    | —     | —            |
| finishCapture: advances the capture time only when every page succeeded              | keep    | —     | —            |
| finishCapture: saves a partial capture's entries but keeps the previous capture time | keep    | —     | —            |
| finishCapture: writes nothing when a failed capture read nothing                     | keep    | —     | —            |
| exportTabUrl: accepts the timeline tab or a tab it opened                            | keep    | —     | —            |
| exportTabUrl: leaves a share link the user opened elsewhere alone                    | keep    | —     | —            |
| exportTabUrl: ignores links outside share.libbyapp.com and tabs without an id        | keep    | —     | —            |
| exportTimelineFromPage: rejects when the page has no Actions control                 | keep    | —     | —            |

## test/extension/local-ui-bridge.test.mjs — file verdict: keep (2 tests)

| Test                                                             | Verdict | Smell | Reason / fix                                                  |
| ---------------------------------------------------------------- | ------- | ----- | ------------------------------------------------------------- |
| forwards an exact-origin request and returns the matching result | keep    | —     | —                                                             |
| ignores other origins, other windows, and malformed requests     | keep    | —     | Three cases; `it.each` would name the failing one (optional). |

## test/extension/server-bridge.test.mjs — file verdict: keep (12 tests)

| Test                                                                      | Verdict | Smell                                       | Reason / fix                                                                                                                                                                                                |
| ------------------------------------------------------------------------- | ------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| uploads through the exact local UI tab and its same-origin endpoint       | keep    | —                                           | —                                                                                                                                                                                                           |
| merges valid legacy drafts and settings without requiring Libby sign-in   | rewrite | Weak oracle; over-specified internals       | `body: stringContaining('"drafts"')` passes for any body with that word; assert the exact JSON. `executeScript` call count pins an internal detail.                                                         |
| preserves existing server settings when the import route declines them    | keep    | —                                           | —                                                                                                                                                                                                           |
| migrates pending shelf history without deleting the browser copy          | keep    | —                                           | —                                                                                                                                                                                                           |
| keeps history for a later try when no server Libby account matches it     | keep    | —                                           | —                                                                                                                                                                                                           |
| reuses a local UI tab that is still loading instead of opening another    | keep    | —                                           | —                                                                                                                                                                                                           |
| sends nothing to a process on the port that is not libby-shelf            | keep    | —                                           | —                                                                                                                                                                                                           |
| sends private data once the server identifies as libby-shelf              | keep    | —                                           | —                                                                                                                                                                                                           |
| reports a sync-history migration failure without marking it complete      | keep    | —                                           | —                                                                                                                                                                                                           |
| exports the signed-in browser timeline and uploads its entries            | rewrite | Mocked own collaborators; invented contract | Mocks `libby-session.ts` and `timeline-store.ts` and a guessed Libby `sync` shape, then checks the mocks were wired together. Test the wiring through the real timeline-store with Chrome fakes, or delete. |
| does not resend imported drafts when the settings import fails after them | keep    | —                                           | —                                                                                                                                                                                                           |
| drops a log report instead of opening a tab when the local UI is closed   | keep    | —                                           | —                                                                                                                                                                                                           |

## test/fixtures.ts — file verdict: rewrite (4 helpers)

| Helper             | Verdict | Smell             | Reason / fix                                                                                                                                                                                                 |
| ------------------ | ------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `card()`           | keep    | —                 | Builder of our own `LibbyCard` type with overrides.                                                                                                                                                          |
| `media()`          | keep    | —                 | Builder of our `ThunderMedia` type; fine as input to our logic, not as a served Thunder response (#78).                                                                                                      |
| `fakeFetch()`      | keep    | —                 | Generic fetch fake; allowed for documented APIs only. Its users that fake Libby/Thunder hosts are listed in #78. Minor: `headers` are recorded only when passed as a plain object, not a `Headers` instance. |
| `returnedClient()` | rewrite | Invented contract | Fakes Libby's timeline export (`timelineLoans`), which is undocumented. Covered by #78; replace with tests on our own types.                                                                                 |

## scripts/libby-smoke.mjs — file verdict: rewrite (5 checks, runs in `npm run ci`)

The local server simulates Libby's Sentry (`/chip`, `/chip/clone/code`, `/chip/clone`, `/chip/sync`) and Thunder hold endpoints. They are undocumented, so this is an invented contract that #78 does not list yet.
| Check                                                       | Verdict | Smell                                       | Reason / fix                                                                                                                                                     |
| ----------------------------------------------------------- | ------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| login pairs with a setup code and saves the linked token    | rewrite | Invented contract                           | Sentry pairing responses are guesses. Keep the CLI build smoke, but drive it through a fake of our own client seam, and cover pairing with an opt-in live check. |
| token file is written with mode 0600                        | keep    | —                                           | Our behavior; keep once the simulator is replaced.                                                                                                               |
| request sequence equals six exact Sentry calls              | delete  | Over-specified internals; invented contract | Pins the guessed protocol order.                                                                                                                                 |
| `run` exits 2 and reports "held" in json, ndjson, and table | rewrite | Conditional assertions                      | `if (format === …)` decides the assertion inside a loop; write one explicit check per format. Hold endpoints are guessed.                                        |
| report file lists the partial result                        | keep    | —                                           | Our behavior.                                                                                                                                                    |

## scripts/ui-smoke.mjs — file verdict: rewrite (18 checks, run by `npm run test:ui`)

File-level smells: one 270-line script (eager test; first failure hides the rest); many assertions read `textContent()`/`count()`/`isDisabled()` once right after a click instead of waiting (Playwright web-first waits are not used, so checks can race); several locators use CSS classes and structure (`span.font-display`, `svg.lucide-triangle-alert`, `table tbody tr`, `text-status-progress` class). Split into named journeys, wait on the expected state (`locator.waitFor`, or `@playwright/test` `expect` if adopted), and locate by role/label.
| Check                                                            | Verdict | Smell                                 | Reason / fix                                                                                                     |
| ---------------------------------------------------------------- | ------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| demo badge shown; retired screens absent from navigation         | keep    | —                                     | —                                                                                                                |
| card priority column, reorder by button, disable last card       | rewrite | Racing assertions                     | `assert.match(textContent)` right after clicks; wait for the new order.                                          |
| drag reorder and persist priority across reload                  | rewrite | Racing assertions                     | Same.                                                                                                            |
| phone-width card list reorder and disable                        | rewrite | Racing assertions; structural locator | `ul > li`.                                                                                                       |
| refresh cards: error, retry, then success                        | keep    | —                                     | Waits on visible text.                                                                                           |
| empty card list message                                          | keep    | —                                     | —                                                                                                                |
| Sync compares on open; Gather data enabled                       | keep    | —                                     | —                                                                                                                |
| Library tab layout and Piranesi line                             | rewrite | Over-specified internals              | Asserts a CSS class (`text-status-progress`) and absence of `table`/icon class. Assert the visible status label. |
| Shelf tab Dune line and Review button opens Reviews              | keep    | —                                     | —                                                                                                                |
| Past checkouts region                                            | keep    | —                                     | —                                                                                                                |
| non-conflicting changes setting reveals Dune notes               | keep    | —                                     | —                                                                                                                |
| Apply demo changes then disabled                                 | rewrite | Racing assertions                     | `isDisabled()` read once after Gather data.                                                                      |
| removal needs confirmation before Apply                          | keep    | —                                     | Role-based, immediate but after explicit checks.                                                                 |
| final Piranesi details closed, More details reveals shelves      | keep    | —                                     | —                                                                                                                |
| removed settings absent; Reset to defaults                       | keep    | —                                     | —                                                                                                                |
| comparison status survives navigation                            | keep    | —                                     | —                                                                                                                |
| injected sync failure keeps the last comparison                  | keep    | —                                     | Mutates `demoApi` in-page; acceptable for demo mode.                                                             |
| phone nav has no side scroll; bookmarks sheet draft/discard/save | keep    | —                                     | —                                                                                                                |

## scripts/lists-ui-smoke.mjs — file verdict: rewrite (1 check)

| Check                                                                | Verdict | Smell     | Reason / fix                                                                                                                                                       |
| -------------------------------------------------------------------- | ------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| phone-width tag picker, saved searches, duplicate detection, details | rewrite | Never run | No npm script or CI job runs it. Add it to `test:ui` (or merge into ui-smoke) or delete it. Default URL `127.0.0.1:5173` differs from ui-smoke's `localhost:5173`. |

## Behavior that would lose its only test

- Filling Fable's real review box (`fillReview` happy paths): once the guessed markup goes, nothing checks the real Fable page. Plan: opt-in live check in the extension, or markup recorded from a real Fable page.
- CLI device-code pairing (`login --device-code`) and `run` against holds: only libby-smoke covers them end to end. Plan: smoke the built CLI through a fake of our own client interface, plus an opt-in live pairing check.
- `syncTimeline` wiring (sync cards → timeline account → upload): only the mocked server-bridge test covers it. Plan: test through real timeline-store with Chrome fakes.
- Search tag picker phone layout: only lists-ui-smoke, which never runs. Plan: wire it into `test:ui`.
- Returned-title Shelf behavior that uses `returnedClient()` (in slice C files): tracked by #78.

## Candidate cross-file duplicates (name both tests)

- test/reviews/review-flow.test.mjs "unticks a choice that is clicked twice" ↔ test/ui/ui-review-flow.test.mjs "toggles a choice on and off".
- test/reviews/review-flow.test.mjs "sends the reader back to Rating when a later step is chosen without one" ↔ test/ui/ui-review-flow.test.mjs "sends the reader back to the rating when jumping ahead without one".
- test/reviews/review-flow.test.mjs "asks for text before opening Fable" ↔ test/ui/ui-review-flow.test.mjs "walks the steps, then asks for text before sending".
- test/reviews/review-flow.test.mjs "does not open Fable when the draft could not be saved" ↔ test/ui/ui-review-io.test.mjs "shows a failed save instead of claiming the review is stored" (partial).
- test/extension/background-bridge.test.mjs "rejects a Fable URL that is not a book page" ↔ test/extension/extension-fable-review.test.mjs "refuses a non-book path on the Fable origin" (same validator at two layers; keep only if the layers check different things).
- test/reviews/review-routes.test.ts "rejects a bad or missing draft without writing" ↔ test/reviews/review-file-store.test.ts parsing tests (same messages; the route test's value is "without writing").
- test/extension/extension-tags.test.ts ↔ test/libby/libby-tags.test.ts (check in slice C; same module family).
