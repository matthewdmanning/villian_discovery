# Test suite review, December 2026

A review of every test in the repository against [docs/testing.md](../testing.md), for issue #48. Each test has a verdict: **keep**, **rewrite**, or **delete**. Nothing was changed in this review; fixes go in follow-up PRs, as issue #48 says.

On `main` at `05b97ca` the suite passes: 100 test files pass and 3 opt-in live files are skipped (892 tests passed, 5 skipped).

## Method

- The tests were split into eight slices by feature folder, each under about 2,500 lines, so each reviewer read the tests and the code they cover together.
- Every reviewer used the same rubric ([docs/testing.md](../testing.md), the [AGENTS.md](../../AGENTS.md) rules, and the issue #48 verdicts) and the same output: one row per test with verdict, smell, and reason. An `it.each` table counts as one row.
- A final pass checked that every test file has a verdict and collected duplicates across slices and behavior that would lose its only test.
- Verdicts come from reading the code. The reviewers did not use mutation checks as evidence.

## Totals

| Slice                                                                                                                                                                              | Files   | Keep    | Rewrite | Delete |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------- | ------- | ------ |
| [awards-books](awards-books.md): `test/awards`, `test/books`                                                                                                                       | 12      | 76      | 31      | 0      |
| [borrow-discovery](borrow-discovery.md): `test/borrow`, `test/discovery`                                                                                                           | 10      | 74      | 28      | 1      |
| [libby](libby.md): `test/libby`                                                                                                                                                    | 19      | 81      | 30      | 8      |
| [sync](sync.md): `test/sync`                                                                                                                                                       | 13      | 66      | 31      | 0      |
| [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md): `test/shared`, `test/reviews`, `test/tooling`, `test/extension`, `test/fixtures.ts`, `scripts/*smoke.mjs` | 18      | 115     | 25      | 3      |
| [ui-lists-search](ui-lists-search.md): lists, search, awards, preview, config and demo UI tests                                                                                    | 18      | 91      | 22      | 2      |
| [ui-sync](ui-sync.md): `ui-sync-*`, `ui-use-sync`                                                                                                                                  | 10      | 45      | 27      | 4      |
| [ui-player-api-review](ui-player-api-review.md): player, behavior, refresh, hooks, API and review UI tests                                                                         | 8       | 61      | 22      | 5      |
| **Total**                                                                                                                                                                          | **108** | **609** | **216** | **23** |

## Main findings

1. **Fakes of undocumented services (issue #78).** The worst cases are `test/borrow/runner.test.ts` and `test/libby/libby-regressions.test.ts`, which drive the borrow runner through faked Sentry and Thunder HTTP, and `auth-pairing`, `libby-tags`, and parts of `lists-failure-modes` and `sync-shelf-controls`. Issue #78 does not yet list `scripts/libby-smoke.mjs` (runs in `npm run ci`), the `fillReview` tests' hand-written Fable markup, the `server-bridge` timeline export test, or the `demoApi.run` tests in `test/ui/ui-api.test.mjs`. `Runner` already takes `libby` and `thunder` clients, so most of these can be rewritten with stubs that return our own types (`card()`, `media()`, `HttpError`).
2. **Eager tests.** Many tests check several unrelated behaviors in one body, especially in `book-metadata`, `recombee`, `award-source`, `wikidata-awards`, `sync-orchestrator`, `sync-editions`, `ui-awards-tab` and `ui-behavior`.
3. **Weak oracles.** Bare `toThrow()` or `rejects.toThrow()`, `toBeDefined()`, `toBeTruthy()`, boolean `some(...)`/`every(...)` checks, `not.toBe(20)`, and tests that only count mock calls (`ui-refresh-buttons`).
4. **UI tests that query by CSS or DOM shape** instead of role and accessible name (`summary > span > span:first-child`, `.font-semibold`, `.font-display`, `button.link`, `input.toggle`), and tests that assert on styling classes.
5. **Logic in tests.** Loops, `if`, and ternaries decide which assertions run (`demo-boundary`, `sync-plan` `it.each`, `lists-failure-modes`, `libby-smoke`, quarter-star review test).
6. **Names that promise more than the test checks.** For example "reports quota and rate limit errors without exposing the key", "…without conflating another format", "disables the shelf's Refresh…", and "refetches availability after a refresh".
7. **Concurrency and timing tests that do not match real devices.** Local concurrent reads are allowed, but the `sync-matching-regressions` cap tests and the `TAG_CONCURRENCY` test use real sleeps. The `useSync` busy tests and the Fable "two handoffs" test start two user actions at the same instant, which no person can do.
8. **Leaky state and sleeps.** `ui-sync-shelf-controls` waits on real `setTimeout` loops; `copyAndOpen` tests restore spies at the end of the test, not in `afterEach`; `background-bridge` tests share mock state across tests; `review-flow`'s `until()` helper times out silently.
9. **Inputs no provider sends.** Thunder `null` narrator entries and available counts above owned copies. The Big Book, Open Library and Recombee range cases were removed on this branch.
10. **Duplicates across files.** Big Book HTTP error mapping (three files), list sorting (three files), the review flow (`test/reviews/review-flow` and `test/ui/ui-review-flow`), and several Libby list cases.

## Owner decisions

Settled on 2026-12-10:

- **Local concurrent reads are allowed.** `mapLimit` with `LOOKUP_CONCURRENCY`, `TAG_CONCURRENCY` and the shelf enrichment batch stay, and so do tests of their caps and ordering, rewritten without real sleeps. The six concurrency deletes were re-rated to rewrite or keep.
- **Race, stale and concurrency tests must match real device behavior.** User actions are separated by a realistic delay; no test starts two clicks at the same instant. The tab-switch stale-response shelf test stays, with a delay between the clicks.
- **Progress never moves between formats.** `sync.test.ts` now sets formats explicitly: one test takes the furthest progress across two ebook editions, and one checks that audiobook progress never reaches the ebook of the same work.
- **Provider behavior is out of scope.** Changes in provider value ranges are covered by the providers' documentation. The range checks in `src/books/big-book.ts`, `book-ratings.ts` and `recombee.ts` and their impossible-value tests were removed on this branch; type parsing stays.

## Behavior that would lose its only test

| Behavior                                                                                                                              | Only test today                                              | Plan                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Borrow runner safety: lost-response reconciliation without replaying a POST, ambiguous-outcome abort, `failFast`, suspension failures | `test/libby/libby-regressions.test.ts` (faked HTTP)          | Rewrite against stub clients in `test/borrow/` before deleting the fakes.                           |
| Libby loan, hold and suspend request payloads                                                                                         | `test/borrow/runner.test.ts`                                 | Opt-in live test against a test card, or verify by hand.                                            |
| Device-code and setup-code pairing                                                                                                    | `test/libby/auth-pairing.test.ts`, `scripts/libby-smoke.mjs` | Pure test of code validation and identity replacement with method stubs; opt-in live pairing check. |
| Thunder `title` and `creator` search parameters                                                                                       | `test/borrow/runner.test.ts`                                 | Add to `test/discovery/catalog-search.live.test.mjs`.                                               |
| `loanProgress` percent parsing                                                                                                        | `test/libby/libby-regressions.test.ts`                       | Pure-function test plus opt-in live check.                                                          |
| `readPastCheckouts` Borrowed-tag mapping                                                                                              | `test/sync/` Vandal fake                                     | Test the mapping from our tag types; opt-in live test.                                              |
| `editionIsbn` ISBN-10 to ISBN-13                                                                                                      | `test/ui/ui-sync-matcher.test.mjs`                           | Move to `test/sync/sync-editions.test.ts`.                                                          |
| Duplicate books with different media overrides stay independent                                                                       | `test/ui/ui-api.test.mjs` `demoApi.run`                      | Runner or planner test with our own `BookRequest` and card types.                                   |
| Filling Fable's review box                                                                                                            | `fillReview` tests with guessed markup                       | Opt-in live check in the extension, or markup recorded from a real Fable page.                      |
| `syncTimeline` wiring                                                                                                                 | mocked `server-bridge` test                                  | Test through the real timeline store with Chrome API fakes.                                         |
| Search tag picker phone layout                                                                                                        | `scripts/lists-ui-smoke.mjs`, which nothing runs             | Wire it into `npm run test:ui`.                                                                     |
| Navigation order                                                                                                                      | `ui-sync` "shows the enabled screens in the navigation"      | Confirm `test/tooling/wireframe.test.ts` checks order, or assert the rendered nav.                  |
| Big Book responses                                                                                                                    | hand-written JSON only                                       | Record one `search-books` and one `similar` response; opt-in live test gated on the API key.        |

## Suggested follow-up PRs

1. Runner and Libby client stubs: rewrite `runner.test.ts` and `libby-regressions.test.ts` together, then delete the HTTP fakes (closes most of #78).
2. Add the files above that #78 does not list, and move misplaced tests (`libby-regressions` to `test/borrow/`, the `openSite` test to `test/discovery/`, `ui-behavior` tests to their modules' files).
3. Rewrite the concurrency and timing tests: deferred promises or fake timers instead of sleeps, and realistic delays between user actions.
4. Strengthen weak oracles and split eager tests, one feature folder per PR.
5. UI query cleanup: role and accessible-name queries, no styling-class assertions, no sleeps, `afterEach` cleanup.
6. Merge the duplicates listed in each slice report.

## File verdicts

| File                                             | Verdict | Tests                               | Slice report                                                            |
| ------------------------------------------------ | ------- | ----------------------------------- | ----------------------------------------------------------------------- |
| `scripts/libby-smoke.mjs`                        | rewrite | 5 checks, runs in `npm run ci`      | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `scripts/lists-ui-smoke.mjs`                     | rewrite | 1 check                             | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `scripts/ui-smoke.mjs`                           | rewrite | 18 checks, run by `npm run test:ui` | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/awards/award-report.test.ts`               | keep    | 1 test                              | [awards-books](awards-books.md)                                         |
| `test/awards/award-source.test.ts`               | rewrite | 8 tests                             | [awards-books](awards-books.md)                                         |
| `test/awards/librarything-awards.test.ts`        | keep    | 7 tests                             | [awards-books](awards-books.md)                                         |
| `test/awards/wikidata-awards.live.test.mjs`      | keep    | 1 test                              | [awards-books](awards-books.md)                                         |
| `test/awards/wikidata-awards.test.ts`            | rewrite | 21 tests                            | [awards-books](awards-books.md)                                         |
| `test/awards/xml-feed.test.ts`                   | keep    | 1 test                              | [awards-books](awards-books.md)                                         |
| `test/books/big-book.test.ts`                    | keep    | 4 tests                             | [awards-books](awards-books.md)                                         |
| `test/books/book-metadata.test.ts`               | rewrite | 25 tests                            | [awards-books](awards-books.md)                                         |
| `test/books/book-ratings.test.ts`                | rewrite | 16 tests                            | [awards-books](awards-books.md)                                         |
| `test/books/book-recommendations.test.ts`        | rewrite | 8 tests                             | [awards-books](awards-books.md)                                         |
| `test/books/book-routes.test.ts`                 | rewrite | 7 tests                             | [awards-books](awards-books.md)                                         |
| `test/books/recombee.test.ts`                    | rewrite | 9 tests                             | [awards-books](awards-books.md)                                         |
| `test/borrow/input.test.ts`                      | keep    | 10 tests                            | [borrow-discovery](borrow-discovery.md)                                 |
| `test/borrow/matcher.test.ts`                    | rewrite | 15 tests                            | [borrow-discovery](borrow-discovery.md)                                 |
| `test/borrow/planner.test.ts`                    | keep    | 13 tests                            | [borrow-discovery](borrow-discovery.md)                                 |
| `test/borrow/runner.test.ts`                     | rewrite | 22 tests                            | [borrow-discovery](borrow-discovery.md)                                 |
| `test/discovery/capture.test.ts`                 | keep    | 3 tests                             | [borrow-discovery](borrow-discovery.md)                                 |
| `test/discovery/catalog-search.live.test.mjs`    | keep    | 2 tests, opt-in                     | [borrow-discovery](borrow-discovery.md)                                 |
| `test/discovery/export-lists.test.ts`            | keep    | 8 tests                             | [borrow-discovery](borrow-discovery.md)                                 |
| `test/discovery/har.test.ts`                     | keep    | 8 tests                             | [borrow-discovery](borrow-discovery.md)                                 |
| `test/discovery/schema.test.ts`                  | keep    | 10 tests                            | [borrow-discovery](borrow-discovery.md)                                 |
| `test/discovery/site-check.test.ts`              | keep    | 12 tests                            | [borrow-discovery](borrow-discovery.md)                                 |
| `test/extension/background-bridge.test.mjs`      | rewrite | 6 tests                             | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/extension/extension-fable-review.test.mjs` | rewrite | 15 tests                            | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/extension/extension-tags.test.ts`          | rewrite | 3 tests                             | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/extension/extension-timeline.test.mjs`     | keep    | 12 tests                            | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/extension/local-ui-bridge.test.mjs`        | keep    | 2 tests                             | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/extension/server-bridge.test.mjs`          | keep    | 12 tests                            | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/fixtures.ts`                               | rewrite | 4 helpers                           | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/libby/auth-pairing.test.ts`                | rewrite | 4 tests                             | [libby](libby.md)                                                       |
| `test/libby/auth.test.ts`                        | keep    | 2 tests                             | [libby](libby.md)                                                       |
| `test/libby/config.test.ts`                      | keep    | 6 tests                             | [libby](libby.md)                                                       |
| `test/libby/libby-account.test.ts`               | keep    | 3 tests                             | [libby](libby.md)                                                       |
| `test/libby/libby-audiobooks.test.ts`            | keep    |                                     | [libby](libby.md)                                                       |
| `test/libby/libby-list-availability.test.ts`     | keep    |                                     | [libby](libby.md)                                                       |
| `test/libby/libby-lists-edge.test.ts`            | rewrite | 19 tests                            | [libby](libby.md)                                                       |
| `test/libby/libby-lists-fixtures.ts`             | rewrite | fixture, 0 tests                    | [libby](libby.md)                                                       |
| `test/libby/libby-lists.test.ts`                 | rewrite | 7 tests                             | [libby](libby.md)                                                       |
| `test/libby/libby-regressions.test.ts`           | rewrite | 15 tests                            | [libby](libby.md)                                                       |
| `test/libby/libby-shelf.test.ts`                 | keep    |                                     | [libby](libby.md)                                                       |
| `test/libby/libby-tags.test.ts`                  | delete  | 2 tests                             | [libby](libby.md)                                                       |
| `test/libby/libby-timeline.test.ts`              | keep    |                                     | [libby](libby.md)                                                       |
| `test/libby/lists-failure-modes.test.ts`         | rewrite | 5 tests                             | [libby](libby.md)                                                       |
| `test/libby/query-cooldown.test.ts`              | keep    |                                     | [libby](libby.md)                                                       |
| `test/libby/shelf-returned.test.ts`              | keep    | 4 tests                             | [libby](libby.md)                                                       |
| `test/libby/timeline-export.live.test.mjs`       | keep    | 2 tests                             | [libby](libby.md)                                                       |
| `test/libby/timeline-import.test.ts`             | keep    | 3 tests                             | [libby](libby.md)                                                       |
| `test/libby/timeline-store.test.ts`              | keep    | 1 test                              | [libby](libby.md)                                                       |
| `test/reviews/review-file-store.test.ts`         | rewrite | 16 tests                            | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/reviews/review-flow.test.mjs`              | keep    |                                     | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/reviews/review-routes.test.ts`             | rewrite | 3 tests                             | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/shared/gateway.test.ts`                    | keep    | 16 tests                            | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/shared/node-stores.test.ts`                | keep    | 1 test                              | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/shared/work-identity.test.ts`              | keep    | 8 tests                             | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/sync/server-history-wiring.test.mjs`       | rewrite | 2 tests                             | [sync](sync.md)                                                         |
| `test/sync/server-origin.test.mjs`               | keep    | 3 tests                             | [sync](sync.md)                                                         |
| `test/sync/sync-config.test.ts`                  | rewrite | 3 tests                             | [sync](sync.md)                                                         |
| `test/sync/sync-editions.test.ts`                | rewrite | 9 tests                             | [sync](sync.md)                                                         |
| `test/sync/sync-matching-regressions.test.ts`    | rewrite | 13 tests                            | [sync](sync.md)                                                         |
| `test/sync/sync-orchestrator.test.ts`            | rewrite | 1 test                              | [sync](sync.md)                                                         |
| `test/sync/sync-plan.test.ts`                    | rewrite | 28 tests                            | [sync](sync.md)                                                         |
| `test/sync/sync-search.test.ts`                  | keep    | 3 tests                             | [sync](sync.md)                                                         |
| `test/sync/sync-settings-import.test.ts`         | keep    | 3 tests                             | [sync](sync.md)                                                         |
| `test/sync/sync-shelf-controls.test.ts`          | rewrite | 7 tests                             | [sync](sync.md)                                                         |
| `test/sync/sync-shelf-history.test.ts`           | rewrite | 9 tests                             | [sync](sync.md)                                                         |
| `test/sync/sync-works.test.ts`                   | keep    | 3 tests                             | [sync](sync.md)                                                         |
| `test/sync/sync.test.ts`                         | rewrite | 13 tests                            | [sync](sync.md)                                                         |
| `test/tooling/branch-name.test.ts`               | keep    | 5 tests, 23 cases                   | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/tooling/wireframe.test.ts`                 | keep    | 4 tests                             | [shared-reviews-extension-tooling](shared-reviews-extension-tooling.md) |
| `test/ui/demo-boundary.test.mjs`                 | rewrite | 1 test                              | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/demo-build.test.mjs`                    | keep    | 4 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/lists-spec.test.mjs`                    | rewrite | 9 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/live-dev-proxy.test.mjs`                | keep    | 1 test                              | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-api-contract.test.mjs`               | rewrite | 6 tests × 3 implementations         | [ui-player-api-review](ui-player-api-review.md)                         |
| `test/ui/ui-api.test.mjs`                        | rewrite | 10 tests                            | [ui-player-api-review](ui-player-api-review.md)                         |
| `test/ui/ui-award-filters.test.mjs`              | rewrite | 5 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-awards-tab.test.mjs`                 | rewrite | 1 test                              | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-behavior.test.mjs`                   | rewrite | 12 tests                            | [ui-player-api-review](ui-player-api-review.md)                         |
| `test/ui/ui-books.test.mjs`                      | keep    | 3 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-config.test.mjs`                     | rewrite | 1 test                              | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-lists-lib.test.mjs`                  | keep    | 9 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-lists-screen.test.mjs`               | rewrite | 30 tests                            | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-lists.test.mjs`                      | rewrite | 4 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-player.test.mjs`                     | keep    | 28 tests                            | [ui-player-api-review](ui-player-api-review.md)                         |
| `test/ui/ui-preview.test.mjs`                    | keep    | 4 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-refresh-buttons.test.mjs`            | rewrite | 8 tests                             | [ui-player-api-review](ui-player-api-review.md)                         |
| `test/ui/ui-results-model.test.mjs`              | keep    | 6 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-review-flow.test.mjs`                | keep    | 6 tests                             | [ui-player-api-review](ui-player-api-review.md)                         |
| `test/ui/ui-review-io.test.mjs`                  | rewrite | 3 tests                             | [ui-player-api-review](ui-player-api-review.md)                         |
| `test/ui/ui-search-model.test.mjs`               | keep    | 4 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-search-query.test.mjs`               | keep    | 13 tests                            | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-shared-hooks.test.mjs`               | keep    | 15 tests                            | [ui-player-api-review](ui-player-api-review.md)                         |
| `test/ui/ui-sync-book.test.mjs`                  | keep    | 1 test                              | [ui-sync](ui-sync.md)                                                   |
| `test/ui/ui-sync-failure-modes.test.mjs`         | rewrite | 3 tests                             | [ui-sync](ui-sync.md)                                                   |
| `test/ui/ui-sync-format.test.mjs`                | keep    | 2 tests                             | [ui-sync](ui-sync.md)                                                   |
| `test/ui/ui-sync-matcher.test.mjs`               | rewrite | 6 tests                             | [ui-sync](ui-sync.md)                                                   |
| `test/ui/ui-sync-settings.test.mjs`              | rewrite | 2 tests                             | [ui-sync](ui-sync.md)                                                   |
| `test/ui/ui-sync-shelf-controls.test.mjs`        | rewrite | 21 tests                            | [ui-sync](ui-sync.md)                                                   |
| `test/ui/ui-sync-shelf-model.test.mjs`           | keep    | 15 tests                            | [ui-sync](ui-sync.md)                                                   |
| `test/ui/ui-sync-state.test.mjs`                 | keep    | 4 tests                             | [ui-sync](ui-sync.md)                                                   |
| `test/ui/ui-sync-summary.test.mjs`               | keep    | 5 tests                             | [ui-sync](ui-sync.md)                                                   |
| `test/ui/ui-tag-groups.test.mjs`                 | keep    | 6 tests                             | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-tokens.test.ts`                      | keep    | 1 test                              | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-use-lists.test.mjs`                  | keep    | 13 tests                            | [ui-lists-search](ui-lists-search.md)                                   |
| `test/ui/ui-use-sync.test.mjs`                   | rewrite | 17 tests                            | [ui-sync](ui-sync.md)                                                   |
