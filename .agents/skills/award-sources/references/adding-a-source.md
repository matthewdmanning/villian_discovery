# Adding an award source

Work through these steps in order. Each step exists because skipping it caused rework on an earlier source.

## 1. Pick the access tier

List every way the provider offers its data, then take the highest tier available (see "Source preference" in
SKILL.md):

1. Downloadable files or dumps the user can fetch once.
2. An open API with small, targeted queries.
3. A rate-limited API. Budget the requests per lookup and plan a cache.
4. HTML scraping. Ask the user before choosing it: it has no documentation to test against.

A huge dump (Wikidata's JSON dump is far too large to read per lookup) doesn't count as tier 1 for lookups.
Neither does harvesting an API into a local copy: an online source answers each lookup with a few targeted
queries.

## 2. Find authoritative documentation

Before writing code or a test fake, find the provider's own documentation of the endpoint or file format. Record
the links at the top of the module and in the source's reference. If there is none, the project rule in AGENTS.md
forbids faking it: test only your own logic, and add an opt-in live test instead.

Then look at real data: a public sample, or a few live queries with a descriptive User-Agent. Real data shows
what the documentation leaves out, such as notable lists marking every work "Won", or stage items with wrong
types.

## 3. Choose the interface

- File, read whole: implement `AwardSource` (`entries(): AsyncIterable<AwardEntry>`). Stream large files; never
  read them into memory whole. Callers wrap it in `createIndexedAwardLookup`, which matches a `BookRef` on ISBN,
  the source's own work ID and, for entries that carry one, title.
- Online, queried per lookup: implement `AwardLookup` (`forBook`, `search`). `forBook` gets a `BookRef`: match on
  every field the provider supports (ISBN, title and author, catalog IDs) and ignore the rest.
- Give it a unique, lowercase `id`. Every entry's `source` must equal it; the socket rejects others.

## 4. Map outcomes to stages

- Map each outcome to `winner`, `shortlist`, `longlist`, `nominee` or `other`, and keep the provider's wording in
  `label`. Reuse `awardStage` for plain stage words.
- Use `nominee` only for "nominated, stage unknown". Leave `stages` empty for works that are merely listed.
- Don't invent stages a source doesn't record. Document its coverage gaps in its reference.
- Canonicalize ISBNs with `canonicalIsbn`. Skip ISBNs the provider marks unreliable.
- Fill `workIds` with every catalog ID the provider gives for the work, including its own. If the provider uses a
  catalog not yet in `WORK_ID_SCHEMES`, add it there. The socket offers these IDs to the other sources, so one
  good link lets every source match the book.
- Compare titles and names with `normalizeTitle` and `normalizeName` from `src/shared/text.ts`.

## 5. Fail clearly

- Wrap network and provider failures in `ProviderError` with a message a user can act on (wait, narrow the
  search, check the file).
- Throw a plain `Error` for the caller's mistakes, such as an invalid ISBN or a search with no award text.
- Refuse an answer too large to return whole; never return part of it silently.
- Send no user data beyond the query itself.

## 6. Test

- Unit-test your mapping with fixtures made from real data: excerpts of public samples, or recorded responses.
  Note in each fixture or test where the data came from.
- Test only inputs that can happen: documented shapes and quirks seen in real data.
- For an online source, add an opt-in live test (`<SOURCE>_LIVE_..._TEST=1`) and document it in CONTRIBUTING.md.
- Run `npm run check` and `npm run ci`.

## 7. Wire it up and document it

- Export it from `src/index.ts`, and add a CLI flag to `libby-shelf awards`.
- Write `references/<source>.md` with the same sections as the existing ones: documentation, access, data model,
  quirks, queries or reading, failure modes, testing.
- Add a row to the Sources table in SKILL.md, and a short user-facing line to the README.
- File or update the GitHub issue with scope and acceptance criteria before you start (CONTRIBUTING.md).
