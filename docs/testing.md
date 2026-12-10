# Writing and reviewing tests

Read this before you write, change, or review a test in this repository. It applies to people and to every agent (Claude Code, Codex profiles, subagents). [AGENTS.md](../AGENTS.md) holds the project rules; this page explains how to meet them and lists the smells that reviewers reject.

## Project rules

These come from [AGENTS.md](../AGENTS.md) and [CONTRIBUTING.md](../CONTRIBUTING.md). They override anything below.

- Tests fake HTTP and never need a live Libby account. Opt-in live tests (`*.live.test.mjs`) are skipped by default.
- Never mock a third-party API or endpoint that has no authoritative source documentation. Libby (Sentry, Thunder, Vandal, `share.libbyapp.com`, the Timeline page), OverDrive's catalog and Fable's site have none. Test our own parsing, merging, and matching with our own types instead, and cover the real service with an opt-in live test. Fakes of documented APIs (Chrome extension APIs, Playwright, Open Library, Google Books, Wikidata) are allowed. Issue #78 tracks the remaining fakes.
- Two accounts of one type are never open at once, and a provider never sends two messages at once. Do not write tests for either case.
- Our own code may run concurrent local reads (for example `mapLimit` lookups), so tests of caps and out-of-order completion are allowed. Control completion with deferred promises or fake timers, never sleeps.
- Race, stale-response and concurrency tests must follow realistic, physical device behavior. A person cannot click twice at the same instant: separate user actions by a realistic delay, advanced with `vi.advanceTimersByTimeAsync()` in Vitest or [`page.clock`](https://playwright.dev/docs/clock) in Playwright.
- Reading progress never moves between formats. Set `format` explicitly in sync test data; awards and other work-level data apply to every format.
- Never commit real tokens, setup codes, card numbers, or shelf exports. Use fake credentials.

## What a good test is

A test earns its place when all of these hold:

1. **Its input can really happen.** It comes from documented API behavior, real user input, a recorded real response, or a real failure mode. A shape no provider sends is not a test case. Checking that a provider itself works (its value ranges, uptime, or behavior beyond its documentation) is out of scope: do not test it, and do not add range checks for it.
2. **It checks behavior a user or caller relies on.** It asserts on outputs, rendered text, requests sent, or saved state, not on how the code got there.
3. **It would fail if that behavior broke, and only then.** A refactor that keeps behavior should not break it.
4. **A reader can see why it fails.** The name states the behavior; the setup that matters is visible in the test body.

Breaking the code on purpose and watching a test fail (a mutation check) is a sanity check at most. It does not prove that the test is useful or that its scenario can occur.

## Practices

### Test behavior through the public surface

- Call the module's exported functions or render the screen; do not reach into internal state, private helpers, hook internals, or component instance fields. Tests tied to internals break on safe refactors and pass when behavior is wrong ([Testing Library guiding principles](https://testing-library.com/docs/guiding-principles/); _Software Engineering at Google_, ch. 12).
- For UI tests, find elements the way a user does. Prefer, in order: role with accessible name, label text, placeholder, visible text, then `data-testid` as a last resort ([query priority](https://testing-library.com/docs/queries/about/#priority)). Querying by role also checks the accessible names that [AGENTS.md](../AGENTS.md#ui-presentation) requires for format icons.
- Do not assert on CSS class names, DOM structure depth, or source text, unless that is the contract (for example `test/ui/ui-tokens.test.ts` enforces the theme token rule).
- Drive interactions through events a user causes (click, type, submit), then assert on what the user sees.

### Use strong oracles

- Compare exact values: `toEqual(expected)` over `toBeDefined()`, `toBeTruthy()`, `not.toBeNull()`, or `length > 0`. Existence checks pass for almost any output.
- Write the expected value as a literal that a person worked out from the requirement. Do not compute it with the same logic as the code under test, and do not paste whatever the code returned today without checking it is right; both turn bugs into passing tests.
- Assert on errors by type and message: `await expect(p).rejects.toThrow(/expired setup code/)`. A bare `toThrow()` passes on any crash.
- A test that only checks a mock was called is weak. Check what the call carried (URL, method, body) and what the code did with the reply.
- Snapshots are a last resort. If you use one, keep it small and inline, and review its content as if it were a literal.

### One behavior per test

- Each test proves one behavior and its name says which: `"skips holds when the card is at its hold limit"`, not `"works"` or `"test 3"`.
- Several assertions are fine when they describe one outcome. Many unrelated assertions in one test ("assertion roulette", "eager test") hide which behavior broke.
- Arrange, act, assert. Keep logic out of tests: no loops, conditionals, or `try/catch` that decide whether assertions run. Use `it.each` for tables of cases.
- Do not duplicate a test that already covers the same behavior with an equivalent input; extend the table instead.

### Keep fakes at the boundary

- Fake only what the code under test does not own: the network (`fakeFetch` in `test/fixtures.ts`), the clock, the file system, browser APIs. Never mock the module under test or its own collaborators inside the same feature.
- A fake must follow the real contract, taken from documentation or a recorded real response. If the contract is undocumented, do not fake it (see the project rules).
- Prefer real objects when they are fast and deterministic, then a small working fake (an in-memory store), then a mock with scripted return values. Test state, not interactions: check the result, not the sequence of calls (_Software Engineering at Google_, ch. 12).
- Restore everything a test replaces: `vi.restoreAllMocks()`, `vi.unstubAllGlobals()`, `vi.useRealTimers()` in `afterEach`, and unmount rendered roots.

### Make tests deterministic and independent

- No sleeps or fixed waits (`setTimeout(r, 50)`). Await the promise, use `vi.useFakeTimers()` with `vi.advanceTimersByTimeAsync()`, or wait for a visible condition. In Playwright, use web-first assertions such as `await expect(locator).toBeVisible()` ([Playwright best practices](https://playwright.dev/docs/best-practices)).
- Fix the clock with `vi.setSystemTime()` when output depends on dates.
- Await every promise and every `act()`. A missing `await` lets the test finish before its assertions run.
- Every test sets up its own state and passes alone and in any order. No test reads state another test left behind.
- `.only` must never be committed. A skipped test needs a reason and an issue; delete it if nobody will run it. Live tests are skipped by default by design.

### Keep test data honest and readable

- Build data with the builders in `test/fixtures.ts` (`card()`, `media()`) and override only the fields the test is about, so the reader sees what matters.
- Name values for what they mean (`const holdLimit = 2`), not bare magic numbers.
- Prefer real recorded payloads (with personal data removed) for documented APIs over hand-written guesses.

### Pick the right level

Most tests should be fast unit tests of pure logic: parsers, matchers, planners, view models. Put fewer tests at the screen level (jsdom), and keep the browser smoke checks (`npm run test:ui`, `scripts/*-smoke.mjs`) for a few critical user journeys ([Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html)). Do not test the same behavior at every level.

## Smells in agent-written tests

Studies of agent-authored tests find the same problems again and again. In 86,156 test-file patches from five coding agents, 80% had weak or no oracle ([Banik et al., 2026](https://arxiv.org/html/2606.18168v1)). Coding agents add mocks in 36% of their test commits, against 26% for other authors ([Hora and Robbes, 2026](https://arxiv.org/abs/2602.00409)), and the authors recommend putting mocking guidance in agent configuration files; this page is that guidance. LLM-written suites show Assertion Roulette, Magic Number Test, Lazy Test, Eager Test, and Unknown Test (no assertion) far more often than tool- or human-written ones ([Ouédraogo et al.](https://arxiv.org/html/2410.10628v2)).

Reviewers reject tests that show these smells. Agents must check their own tests against this list before handing work over.

| Smell                             | How to spot it                                                                                                    | Fix                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| No oracle                         | The test runs code but asserts nothing, or only that nothing threw.                                               | Assert the outcome, or delete the test.                                                |
| Existence-only check              | `toBeDefined`, `toBeTruthy`, `not.toBeNull`, `length > 0` as the only check.                                      | Compare the exact expected value.                                                      |
| Mock-only verification            | The only assertion is `toHaveBeenCalled` on a mock the test set up.                                               | Assert on the call's arguments and the resulting behavior.                             |
| Testing the fake                  | The assertion checks a value that came straight from the fake's scripted reply, with no logic of ours in between. | Delete it, or test the logic that transforms the reply.                                |
| Mocking the unit under test       | `vi.mock` of the module being tested, or of its own feature's helpers.                                            | Test the real module; fake only external boundaries.                                   |
| Invented contract                 | A fake of an undocumented service, or a response shape no provider sends.                                         | Remove it; test our own logic with our types; add an opt-in live test.                 |
| Copied implementation             | The expected value is computed by the same algorithm as the code, or copied from today's output without checking. | Write the expected value by hand from the requirement.                                 |
| Over-specified internals          | Asserts on internal state, private helpers, call order, CSS classes, or DOM shape.                                | Assert on public output or what the user sees.                                         |
| Assertion roulette / eager test   | Many unrelated assertions or several actions in one test.                                                         | Split by behavior and name each test.                                                  |
| Duplicate test                    | Same behavior and equivalent input as another test, often in another file.                                        | Keep the clearest one; merge inputs into an `it.each` table.                           |
| Conditional or looping assertions | `if`, `for`, or `try/catch` decide whether `expect` runs.                                                         | Make the path explicit; use `rejects`, `it.each`, or `expect.assertions(n)`.           |
| Sleep and hope                    | Fixed `setTimeout` waits or retries until green.                                                                  | Await the work, or use fake timers or a waited-for condition.                          |
| Weakened to pass                  | An assertion loosened, a case deleted, or a test skipped to make a change pass.                                   | Fix the code, or state the behavior change and update the test to the new requirement. |
| Name doesn't match the test       | Title promises a behavior the body never checks.                                                                  | Rename, or add the missing assertion.                                                  |
| Mystery guest / general fixture   | The data that drives the result is hidden in a large shared fixture.                                              | Override the relevant fields in the test body.                                         |
| Leaky state                       | Globals, timers, mocks, or rendered roots not restored; tests pass only in file order.                            | Restore in `afterEach`; set up per test.                                               |
| Impossible concurrency            | Two accounts of one type at once, simultaneous provider messages, or two user actions at the same instant.        | Delete the first two; separate user actions by a realistic delay.                      |

## Reviewing tests

The latest full review of the suite is in [docs/test-review/](test-review/README.md).

Rate each test **keep**, **rewrite**, or **delete**, as issue #48 defines:

- **Keep**: realistic input, strong oracle, tests behavior, no smell from the table.
- **Rewrite**: the behavior is worth testing but the test has a fixable smell. Say which smell and what the fix is.
- **Delete**: the test adds no value (tests a fake, duplicates another, asserts nothing useful, or covers an impossible case). If it is the only test of a behavior, list that behavior with a plan to cover it, such as an opt-in live test.

Check, for each test: Can this input occur? What behavior does it protect? Would it fail if that broke? Would it survive a refactor that keeps behavior? Does it follow every project rule?

### Splitting a large review

- Slice by feature folder (`test/<feature>/`), so each reviewer reads the tests and the code they cover together.
- Keep each slice small enough to read with care. Defect detection falls off sharply past a few hundred lines per sitting ([SmartBear and Cisco study](https://smartbear.com/learn/code-review/best-practices-for-peer-code-review/)), so split folders larger than about 2,000 test lines.
- Give every reviewer the same rubric (this page) and the same output format: one row per test with verdict, smell, and reason.
- Finish with one pass across all slices for duplicates between files and for behavior that would lose its only test.

## Sources

- Banik, Chowdhury, Shamim. [All Smoke, No Alarm: Oracle Signals in Agent-Authored Test Code](https://arxiv.org/html/2606.18168v1). arXiv, 2026.
- Hora, Robbes. [Are Coding Agents Generating Over-Mocked Tests? An Empirical Study](https://arxiv.org/abs/2602.00409). MSR 2026.
- Ouédraogo et al. [On the Diffusion of Test Smells in LLM-Generated Unit Tests](https://arxiv.org/html/2410.10628v2). arXiv, 2025.
- Testing Library. [Guiding principles](https://testing-library.com/docs/guiding-principles/) and [query priority](https://testing-library.com/docs/queries/about/#priority).
- Playwright. [Best practices](https://playwright.dev/docs/best-practices).
- Winters, Manshreck, Wright. [Software Engineering at Google, ch. 12: Unit Testing](https://abseil.io/resources/swe-book/html/ch12.html).
- Vocke. [The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html).
- Vitest. [Mocking guide](https://vitest.dev/guide/mocking) and [`vi` API](https://vitest.dev/api/vi).
- SmartBear. [Best practices for peer code review](https://smartbear.com/learn/code-review/best-practices-for-peer-code-review/).
