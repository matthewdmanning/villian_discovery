# Slice C — test/libby/

Rubric: docs/testing.md, AGENTS.md, issue #48 verdicts. Issue #78 reading applied here: a fake at the HTTP layer of an undocumented host (Sentry, Vandal, Thunder, share.libbyapp.com) is a violation, because its wire paths, bodies and status codes are guesses (`docs/source-endpoints/*` says "No public endpoint contract" for all of them; the Thunder URL is not in OverDrive's docs either). A stub at our own client-method boundary that returns values of our own types, then checks our parsing, merging, matching or URL building, is allowed (#78: "tests of our own logic ... that take our own types as input"). Those stubs should drop `as never` / `as unknown as` casts so the type checker proves the input is our type.

## test/libby/auth-pairing.test.ts — file verdict: rewrite (4 tests)

| Test                                                                               | Verdict | Smell                                       | Reason / fix                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------- | ------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| displays rotated codes, polls approval, completes the clone and refreshes identity | rewrite | Invented contract (#78); assertion roulette | `fakeFetch` scripts Sentry `chip/clone/code` replies and the test asserts the exact wire path sequence, query params and form body — all guesses. Keep the logic part (codes shown in order, identity replaced only after approval) by stubbing the client's pairing methods with our types; cover the wire flow with an opt-in live test. |
| times out without replacing the existing identity or completing the clone          | rewrite | Invented contract (#78)                     | Behavior (timeout keeps old identity) is ours and worth keeping; move to method-level stub. `timeoutMs: 20` against real timers — use fake timers.                                                                                                                                                                                         |
| cancels while waiting and restores the existing identity                           | rewrite | Invented contract (#78); weak error oracle  | Bare `rejects.toThrow()` passes on any crash: assert the cancel reason. `calls toHaveLength(2)` counts guessed requests.                                                                                                                                                                                                                   |
| rejects unapproved codes without pretending they linked an account                 | rewrite | Invented contract (#78)                     | The "approval" blessing reply is a guessed shape. Keep the behavior with a method-level stub.                                                                                                                                                                                                                                              |

## test/libby/auth.test.ts — file verdict: keep (2 tests)

| Test                                                     | Verdict | Smell | Reason / fix                                                                                           |
| -------------------------------------------------------- | ------- | ----- | ------------------------------------------------------------------------------------------------------ |
| reuses an open Libby tab, so Libby sees one device       | keep    | —     | Fake of Playwright (documented). Note: tests `src/discovery/browser.ts`; belongs in `test/discovery/`. |
| reads Libby's stored identity whether raw or JSON-quoted | keep    | —     | Pure parser, exact oracles.                                                                            |

## test/libby/config.test.ts — file verdict: keep (6 tests)

| Test                                         | Verdict | Smell | Reason / fix                                           |
| -------------------------------------------- | ------- | ----- | ------------------------------------------------------ |
| applies defaults                             | keep    | —     |                                                        |
| rejects unknown keys and bad values readably | keep    | —     |                                                        |
| merges layers deeply; later wins             | keep    | —     |                                                        |
| reads env                                    | keep    | —     |                                                        |
| mergeConfig ignores prototype-polluting keys | keep    | —     | Real input path (user JSON config); security behavior. |
| rejects typos inside %s (it.each)            | keep    | —     |                                                        |

## test/libby/libby-account.test.ts — file verdict: keep (3 tests)

| Test                                                      | Verdict | Smell | Reason / fix |
| --------------------------------------------------------- | ------- | ----- | ------------ |
| matches identities that hold the same cards, in any order | keep    | —     |              |
| rejects different or partly shared cards                  | keep    | —     |              |
| never matches an identity without cards                   | keep    | —     |              |

## test/libby/libby-audiobooks.test.ts — file verdict: keep, one rewrite (6 tests)

| Test                                                                             | Verdict | Smell      | Reason / fix                                                                                |
| -------------------------------------------------------------------------------- | ------- | ---------- | ------------------------------------------------------------------------------------------- |
| loanUrl builds the open-loan address                                             | keep    | —          | Our URL building.                                                                           |
| lists audiobooks with progress, status and address                               | keep    | —          | Method-level stub; exact oracle. Drop `as unknown as LibbyClient` and type the state.       |
| reads zero as not started and 100 as finished                                    | keep    | —          |                                                                                             |
| throws when the account read fails instead of returning no books                 | keep    | —          |                                                                                             |
| uses explicit credits before catalog fallback and keeps loans when catalog fails | rewrite | Eager test | Two scenarios (credit precedence; catalog failure) in one body. Split into two named tests. |
| retries empty catalog credits and reuses successful credits across refreshes     | keep    | —          | Call count is the behavior (no refetch). Cache is keyed per catalog object, so no leak.     |

## test/libby/libby-list-availability.test.ts — file verdict: keep, one rewrite (3 tests)

| Test                                                                          | Verdict | Smell                 | Reason / fix                                                                                                           |
| ----------------------------------------------------------------------------- | ------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| returns each card's catalog result and separates missing titles from failures | keep    | —                     | Canonical test for ok / not-offered / error.                                                                           |
| asks each library's catalog once when several cards share it                  | keep    | —                     |                                                                                                                        |
| rejects invalid title IDs and propagates account failures                     | rewrite | Eager test; duplicate | Invalid-ID half duplicates `libby-lists-edge` "rejects a title ID that is blank…". Keep only the account-failure half. |

## test/libby/libby-lists-edge.test.ts — file verdict: rewrite (19 tests)

| Test                                                                              | Verdict | Smell                                             | Reason / fix                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------- | ------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| merges a title that appears in several tags into one item                         | keep    | —                                                 | Stub at client-method level. The describe title claims "real Libby response shapes"; no recorded response backs that — rename the describe.                                                                                                                                           |
| accepts numeric title IDs and names a title that has no title                     | keep    | —                                                 | Defensive parsing of untrusted input.                                                                                                                                                                                                                                                 |
| returns no items for no tags and for tags nobody has used                         | keep    | —                                                 |                                                                                                                                                                                                                                                                                       |
| rejects a tag whose titles are malformed, naming the tag                          | keep    | —                                                 |                                                                                                                                                                                                                                                                                       |
| rejects an invalid tags response before asking for any titles                     | keep    | —                                                 |                                                                                                                                                                                                                                                                                       |
| propagates a failure reading the tag list                                         | keep    | —                                                 |                                                                                                                                                                                                                                                                                       |
| percent-encodes the tag ID and base64 characters that are unsafe in a path        | keep    | —                                                 | URL building is our logic (#78 allows). Better: test a pure path builder instead of capturing via `fakeFetch`.                                                                                                                                                                        |
| encodes the tag name as UTF-8, not Latin-1                                        | keep    | —                                                 | Same note.                                                                                                                                                                                                                                                                            |
| filterListGroups excludes without requiring an include, and keeps untagged titles | keep    | —                                                 |                                                                                                                                                                                                                                                                                       |
| rejects a title ID that is blank, not a string, or too long                       | rewrite | Looping assertions                                | `for` loop over inputs: use `it.each` so a failure names the input.                                                                                                                                                                                                                   |
| asks each card's own library for the requested title                              | delete  | Duplicate                                         | Covered by `libby-list-availability` "asks each library's catalog once…".                                                                                                                                                                                                             |
| keeps the catalog entry for a title the library lists but does not own            | keep    | —                                                 |                                                                                                                                                                                                                                                                                       |
| treats only a 404 as not offered; other HTTP errors are failures                  | rewrite | Looping assertions                                | `for` over statuses: use `it.each`.                                                                                                                                                                                                                                                   |
| treats a catalog entry without isOwned as offered                                 | keep    | —                                                 |                                                                                                                                                                                                                                                                                       |
| returns no rows when the account has no cards                                     | keep    | —                                                 | Add "and sends no catalog request" here when deleting the `lists-failure-modes` duplicate.                                                                                                                                                                                            |
| readLists keeps at most TAG_CONCURRENCY tag requests in flight, in tag order      | delete  | Concurrency test; over-specified internals; sleep | AGENTS.md forbids concurrency tests; peak == constant pins an internal tuning value; uses a real `setTimeout`. Tag-order behavior is covered by `lists-failure-modes` "keeps memberships … out of order". Owner decision: the rule may intend to cover our own parallel requests too. |
| mapLimit stops starting calls after the first failure                             | keep    | —                                                 | With limit 1 this is sequential; protects "no further requests after a failure".                                                                                                                                                                                                      |
| card cache reuses one card list per token until it expires                        | keep    | —                                                 | Injected clock.                                                                                                                                                                                                                                                                       |
| card cache does not remember a failed load                                        | keep    | —                                                 |                                                                                                                                                                                                                                                                                       |

## test/libby/libby-lists.test.ts — file verdict: rewrite (7 tests)

| Test                                                                                | Verdict | Smell                 | Reason / fix                                                                                                                                                                         |
| ----------------------------------------------------------------------------------- | ------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| reads tag memberships and intersects each condition                                 | keep    | —                     |                                                                                                                                                                                      |
| fails if a tag's titles cannot be read                                              | delete  | Duplicate             | Same as `libby-lists-edge` "rejects a tag whose titles are malformed" (third assertion).                                                                                             |
| uses Libby's encoded tag path                                                       | delete  | Duplicate             | Same behavior as the two edge path tests; move the emoji case into an `it.each` there.                                                                                               |
| selects every membership combination with AND, OR and both columns                  | keep    | Mystery guest (minor) | Strong oracle. The bitmask (a=1, b=2, c=4 → title ID) that explains every expected ID lives in `libby-lists-fixtures.ts`; say it in the test. Drop the needless dynamic `import()`s. |
| unions the matches of every query                                                   | keep    | Mystery guest (minor) | Same note.                                                                                                                                                                           |
| includes a populated draft but not the empty placeholder                            | keep    | —                     | Prefer exact `toEqual` over `toHaveLength(2)`.                                                                                                                                       |
| recognizes duplicate queries regardless of order, empty groups and redundant groups | keep    | —                     |                                                                                                                                                                                      |

## test/libby/libby-lists-fixtures.ts — file verdict: rewrite (fixture, 0 tests)

Logic in the fixture (bitmask filter) generates the data every Boolean test depends on. Add a comment stating titleId = bitmask of tags a=1, b=2, c=4, or write the eight rows literally. The comment "The API returns tag records…" asserts an undocumented contract; cite `docs/source-endpoints/libby-vandal-taggings.md` and its "no public contract" status instead.

## test/libby/libby-regressions.test.ts — file verdict: rewrite (15 tests)

All `Runner` tests drive `LibbyClient` and `ThunderClient` through `fakeFetch` routes on Sentry and Thunder hosts (#78). The behaviors are ours and several are the only guard against double borrowing. Fix for the whole file: build the `Runner` with stub `libby`/`thunder` objects whose methods return our types (`card()`, `media()`) or throw our errors (`HttpError`, `MutationUncertainError`, `TypeError`), and assert on run results and on the mutation methods called. The file tests `src/borrow/runner.ts` and belongs in `test/borrow/` (check overlap with `test/borrow/runner.test.ts`, slice B).
| Test                                                                         | Verdict | Smell                       | Reason / fix                                                                                                           |
| ---------------------------------------------------------------------------- | ------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| simulates the %s cap without writes (it.each)                                | rewrite | Invented contract (#78)     | Keep behavior; method-level stubs.                                                                                     |
| simulates existing titles and the last card slot                             | rewrite | #78; eager test             | Two scenarios; split.                                                                                                  |
| keeps available accepted formats and eligible editions for planning          | rewrite | #78; eager test             | Two scenarios; split.                                                                                                  |
| falls back to title search when ISBN results are all rejected                | rewrite | #78                         | Asserts number of Thunder calls; assert the search inputs instead.                                                     |
| refreshes availability on repeated searches and runs                         | rewrite | #78                         |                                                                                                                        |
| honors failFast before attempting another hold target                        | rewrite | #78                         |                                                                                                                        |
| emits the completed hold before a later authentication failure               | rewrite | #78                         |                                                                                                                        |
| stops after suspension HTTP %s while preserving the hold (it.each)           | rewrite | #78                         |                                                                                                                        |
| reports failed suspension and respects failFast=%s (it.each)                 | rewrite | #78; conditional assertions | `if (failFast) … else …` inside the test: write two tests.                                                             |
| reconciles a committed loan after a lost response without replaying the POST | rewrite | #78                         | High-value behavior; keep it with a stub that throws `TypeError` then reports the loan on the next sync.               |
| reconciles committed holds without replaying them                            | rewrite | #78                         | Same.                                                                                                                  |
| aborts ambiguous %s outcomes without fallback holds (it.each)                | rewrite | #78                         |                                                                                                                        |
| does not turn unrelated borrow errors into holds                             | rewrite | #78; invented contract      | `errorCode: "UnknownFailure"` body is a guess; throw our `HttpError` from the stub.                                    |
| LibbyClient.loanProgress returns percentageOfBook as a percent               | rewrite | #78                         | Extract the percent parsing to a pure function and test that with our type; cover the endpoint in an opt-in live test. |
| LibbyClient.loanProgress returns undefined when Libby has no usable position | rewrite | #78                         | Same.                                                                                                                  |

## test/libby/libby-shelf.test.ts — file verdict: keep, two rewrites (13 tests)

Stubs sit at our client-method boundary (`sync`, `getMedia`, `getLibraryMedia`, `timelineLoans`). Replace the `as never` casts with typed stubs.
| Test                                                                                          | Verdict | Smell                                       | Reason / fix                                                                                                                                                 |
| --------------------------------------------------------------------------------------------- | ------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| exposes current loans and holds and does not invent returned titles                           | keep    | —                                           |                                                                                                                                                              |
| lists returned titles, leaving out current loans                                              | keep    | —                                           |                                                                                                                                                              |
| keeps loans and holds when returned titles cannot be read                                     | rewrite | Existence-only check; conditional assertion | `toHaveLength(1)` and `status === "unavailable" && reason` — compare whole tabs with `toEqual`.                                                              |
| keeps one row per card and title, and warns about Libby's repeats                             | keep    | —                                           |                                                                                                                                                              |
| stays quiet when Libby sends no repeats                                                       | keep    | —                                           |                                                                                                                                                              |
| does not treat missing loan or hold arrays as empty shelves                                   | keep    | —                                           |                                                                                                                                                              |
| uses explicit narrator credits and public catalog fallback only for audiobook rows            | keep    | —                                           |                                                                                                                                                              |
| keeps shelf data when public narrator metadata fails                                          | keep    | —                                           |                                                                                                                                                              |
| resolves missing loan and hold formats and audiobook credits by verified title ID             | keep    | —                                           |                                                                                                                                                              |
| keeps the card catalog narrator fallback when global metadata fails                           | keep    | —                                           |                                                                                                                                                              |
| does not attach a narrator from conflicting ebook metadata                                    | rewrite | Boolean-only oracle                         | `every(!narrators)).toBe(true)` — assert the exact rows.                                                                                                     |
| resolves returned metadata by title ID and keeps tagged rows when metadata is absent or fails | keep    | —                                           |                                                                                                                                                              |
| stops slow metadata enrichment and still returns every returned title                         | keep    | Over-specified (minor)                      | `calls toHaveLength(4)` pins the internal batch size; it is needed only to sync the abort. Fakes `AbortSignal.timeout` (documented web API) and restores it. |

## test/libby/lists-failure-modes.test.ts — file verdict: rewrite (5 tests)

| Test                                                                              | Verdict | Smell                              | Reason / fix                                                                                                                                                             |
| --------------------------------------------------------------------------------- | ------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| does not return an incomplete list when one tag request fails                     | rewrite | Invented contract (#78)            | `fakeFetch` of Vandal with a 503. Same behavior with a stub `taggings` that rejects for tag b; drop the call count. Only test of "one failing tag fails the whole read". |
| keeps memberships associated with the right tag when requests finish out of order | keep    | —                                  | Guards index-to-tag mapping. Note the AGENTS.md concurrency rule; owner should confirm it does not cover our own parallel reads.                                         |
| does not treat a search that includes a tag as the same as one that excludes it   | keep    | —                                  | Could join the `listQueryKey` test in `libby-lists.test.ts`.                                                                                                             |
| keeps other libraries visible when a catalog says not owned or fails              | delete  | Invented contract (#78); duplicate | `fakeFetch` of Thunder URLs; same behavior as `libby-list-availability` test 1 at the stub level.                                                                        |
| returns no library rows without sending catalog requests when there are no cards  | delete  | #78; duplicate                     | Duplicates `libby-lists-edge` "returns no rows when the account has no cards"; move the "no catalog call" check there with a stub.                                       |

## test/libby/libby-tags.test.ts — file verdict: delete (2 tests)

| Test                                                                           | Verdict | Smell                 | Reason / fix                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------ | ------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| requests tags from Vandal with the current identity and preserves the response | delete  | #78; testing the fake | Asserts that `tags()` returns exactly what the fake returned, plus a guessed host/path. The one real behavior (uses the current identity token) belongs in a single generic `LibbyClient` request test, if one exists (see list below). |
| reports a failed read instead of treating it as an empty tag list              | delete  | #78                   | Behavior (errors propagate, not empty lists) is covered at stub level by `libby-lists-edge` "propagates a failure reading the tag list".                                                                                                |

## test/libby/libby-timeline.test.ts — file verdict: keep, two rewrites (10 tests)

| Test                                                                                  | Verdict | Smell                             | Reason / fix                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------- | ------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| finds export-shaped entries wherever the response nests them                          | rewrite | Invented contract; existence-only | The `{ data: { items: [...] } }` nesting has no recorded source; keep the `{ version, timeline }` case (matches the export sample in `docs/research/`) and drop or source the nested one. `toHaveLength(1)` → exact. |
| ignores responses that are not timelines                                              | keep    | —                                 |                                                                                                                                                                                                                      |
| merges captures newest first without duplicating entries                              | keep    | —                                 |                                                                                                                                                                                                                      |
| keeps a borrow and a return of one title as separate entries                          | rewrite | Existence-only check              | `toHaveLength(2)` → assert both entries' activities.                                                                                                                                                                 |
| reads a saved timeline from storage and rejects unusable data                         | keep    | —                                 |                                                                                                                                                                                                                      |
| reads every year of loans and returns without a previous update                       | keep    | —                                 |                                                                                                                                                                                                                      |
| reads only the years since the previous update, newest first                          | keep    | —                                 |                                                                                                                                                                                                                      |
| reads the current year when the previous update was this year or claims a future time | keep    | —                                 |                                                                                                                                                                                                                      |
| treats a missing update time as no previous update                                    | keep    | —                                 |                                                                                                                                                                                                                      |
| accepts only HTTPS links on share.libbyapp.com                                        | keep    | —                                 | Security check; good negative cases.                                                                                                                                                                                 |

## test/libby/query-cooldown.test.ts — file verdict: keep, two changes (14 tests)

| Test                                                                       | Verdict | Smell                    | Reason / fix                                                                                           |
| -------------------------------------------------------------------------- | ------- | ------------------------ | ------------------------------------------------------------------------------------------------------ |
| shares one in-flight request between identical callers                     | keep    | —                        |                                                                                                        |
| reuses a success until the cooldown has passed since it finished           | keep    | —                        | Injected clock.                                                                                        |
| keeps separate results per key                                             | keep    | —                        | `size` is public API.                                                                                  |
| never keeps a failure, so a retry reaches the service                      | keep    | —                        |                                                                                                        |
| turns a synchronous throw into a rejection                                 | keep    | —                        |                                                                                                        |
| forgets everything on clear and prunes expired results                     | keep    | —                        |                                                                                                        |
| does not let a cleared request's failure remove a newer one                | keep    | —                        |                                                                                                        |
| defaults to ten seconds                                                    | delete  | Change detector          | Asserts a constant equals itself; no behavior.                                                         |
| withCooldown shares reads per route and input                              | keep    | —                        |                                                                                                        |
| withCooldown forgets kept reads after a write, even a failed one           | keep    | —                        |                                                                                                        |
| withCooldown refuses a policy that names a missing route                   | keep    | —                        |                                                                                                        |
| withCooldown leaves other routes untouched                                 | keep    | —                        |                                                                                                        |
| cachedRead keys reads by name and every argument                           | keep    | —                        |                                                                                                        |
| cachedRead/clearsCache forgets kept reads after a write, even a failed one | rewrite | Over-specified internals | Checks `cooldown.size === 0` instead of the behavior: assert the next `read()` calls the loader again. |

## test/libby/shelf-returned.test.ts — file verdict: keep (4 tests)

| Test                                                                 | Verdict | Smell        | Reason / fix                                                                                                                                                   |
| -------------------------------------------------------------------- | ------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| reads titles and authors from timeline export entries                | keep    | —            | Input mirrors the recorded export sample.                                                                                                                      |
| keeps the newest return of each title and skips other activity       | keep    | Name (minor) | The code keeps borrow/return/renew rows; "Borrowed title" in the expected output reads as a contradiction. Rename to "…skips non-loan activity such as holds". |
| reports a response without a loan list instead of showing no returns | keep    | —            |                                                                                                                                                                |
| reports a timeline that cannot be read                               | keep    | —            |                                                                                                                                                                |

## test/libby/timeline-export.live.test.mjs — file verdict: keep (2 tests)

| Test                                                        | Verdict | Smell                            | Reason / fix                                                                         |
| ----------------------------------------------------------- | ------- | -------------------------------- | ------------------------------------------------------------------------------------ |
| runs the extension's export script in Libby's Timeline page | keep    | —                                | Opt-in live test; the replacement #78 asks for.                                      |
| reads entries from a real export link                       | keep    | Conditional assertion (accepted) | `if (returnedTitleId)` depends on optional env; acceptable for an opt-in live check. |

## test/libby/timeline-import.test.ts — file verdict: keep (3 tests)

| Test                                                           | Verdict | Smell | Reason / fix |
| -------------------------------------------------------------- | ------- | ----- | ------------ |
| rejects URLs outside share.libbyapp.com before requesting them | keep    | —     |              |
| accepts a local JSON export payload directly                   | keep    | —     |              |
| asks for a URL or an export when given neither                 | keep    | —     |              |

## test/libby/timeline-store.test.ts — file verdict: keep (1 test)

| Test                                                | Verdict | Smell         | Reason / fix                                                                                    |
| --------------------------------------------------- | ------- | ------------- | ----------------------------------------------------------------------------------------------- |
| survives recreating the store and isolates accounts | keep    | Eager (minor) | Real temp dir, cleaned up. Two behaviors; could split. File starts with a UTF-8 BOM; remove it. |

## Totals

119 tests: keep 81, rewrite 29, delete 9 (plus 1 fixture file to rewrite).

## Behavior that would lose its only test

- Device pairing flow (`loginWithDeviceCode`, `loginWithSetupCode`): codes shown in rotation order, identity replaced only after approval, timeout/cancel keep the old identity. Plan: rewrite with method-level stubs; add an opt-in live pairing check for the Sentry wire flow.
- Runner safety behaviors in `libby-regressions` (lost-response reconciliation without replaying a POST, ambiguous-outcome abort, failFast, suspension failure handling). Plan: rewrite against stub clients before deleting any `fakeFetch` version; check `test/borrow/runner.test.ts` first.
- `loanProgress` percent parsing and range check. Plan: pure-function test plus opt-in live check.
- `LibbyClient` sends the current (not the constructor) identity token on Vandal reads (`libby-tags` test 1). Plan: one generic `LibbyClient` request test if `test/libby` or `test/shared/gateway.test.ts` has none; otherwise rely on the live tests.
- One failing tag request fails the whole list read (`lists-failure-modes` test 1). Plan: stub rewrite.

## Candidate cross-file duplicates

- `libby-lists.test.ts` "fails if a tag's titles cannot be read" ↔ `libby-lists-edge.test.ts` "rejects a tag whose titles are malformed, naming the tag".
- `libby-lists.test.ts` "uses Libby's encoded tag path" ↔ `libby-lists-edge.test.ts` "percent-encodes the tag ID…" / "encodes the tag name as UTF-8…".
- `libby-list-availability.test.ts` "rejects invalid title IDs…" ↔ `libby-lists-edge.test.ts` "rejects a title ID that is blank, not a string, or too long".
- `libby-list-availability.test.ts` "asks each library's catalog once…" ↔ `libby-lists-edge.test.ts` "asks each card's own library…".
- `libby-list-availability.test.ts` "returns each card's catalog result…" ↔ `lists-failure-modes.test.ts` "keeps other libraries visible…" ↔ `libby-lists-edge.test.ts` "treats only a 404 as not offered…".
- `libby-lists-edge.test.ts` "returns no rows when the account has no cards" ↔ `lists-failure-modes.test.ts` "returns no library rows without sending catalog requests…".
- `libby-lists-edge.test.ts` "readLists keeps at most TAG_CONCURRENCY…" (tag order) ↔ `lists-failure-modes.test.ts` "keeps memberships … out of order".
- `libby-audiobooks.test.ts` catalog-failure half ↔ `libby-shelf.test.ts` "keeps shelf data when public narrator metadata fails" (different functions; both may stay).
- `libby-regressions.test.ts` Runner tests ↔ `test/borrow/runner.test.ts` (slice B): likely overlap; check before rewriting.
- `libby-lists-fixtures.ts` + `test/fixtures.ts` `returnedClient`: shared fakes listed in #78.

## Notes for the owner

- AGENTS.md's concurrency rule vs. `TAG_CONCURRENCY`/`mapLimit` and the shelf enrichment batch: the code issues parallel reads. Confirm whether the rule covers our own parallel requests; if so, the out-of-order and batch-size tests go with the code.
- `test/libby/auth.test.ts` openSite test and `libby-regressions.test.ts` belong to other feature folders.
