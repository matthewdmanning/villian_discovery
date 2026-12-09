# Wikidata

Tier 3: a rate-limited API, queried on demand. Code: `src/awards/wikidata-awards.ts`.

## Authoritative documentation

- Query service manual: <https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual>
- Query optimization and hints: <https://www.wikidata.org/wiki/Wikidata:SPARQL_query_service/query_optimization>
- Result format, W3C SPARQL 1.1 Query Results JSON: <https://www.w3.org/TR/sparql11-results-json/>
- Award modeling: <https://www.wikidata.org/wiki/Wikidata:WikiProject_Award>
- Client rules: <https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy> and
  <https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits>
- Open Library API, for the ISBN fallback: <https://openlibrary.org/developers/api>

## Access

- Endpoint: `POST https://query.wikidata.org/sparql`, form field `query`, `Accept: application/sparql-results+json`.
  POST keeps long `VALUES` lists out of the URL.
- No key. Wikimedia asks clients for a descriptive `User-Agent` with contact details. Pass the
  [request gateway](../../../../docs/gateway.md) `fetch` to `createWikidataAwardLookup`. The gateway sends the
  user's contact details, and the lookup sets no `User-Agent` of its own.
- The gateway runs queries one at a time, with a 1 second gap, and gives each query 65 seconds after it leaves the
  queue. The service stops any query after 60 seconds.
- The service throttles heavy clients with HTTP 429 and `Retry-After`. The lookup asks the gateway to send a
  limited query once more (`retryOnRateLimit`), because queries only read. If the wait is over 60 seconds, or the
  second try also gets a 429, the lookup reports a `ProviderError` that says how long to wait.
- Don't use the MediaWiki Action API (`www.wikidata.org/w/api.php`) for this; it is throttled separately and
  answered our test searches with "too many requests". Everything here goes through the query service.
- The gateway keeps each successful answer for 7 days, so a repeat query makes no request.

## Data model

WikiProject Award puts outcomes on statements:

| Wikidata                                                                                        | Meaning                                      | `AwardEntry`                                                    |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------- |
| `award received` (P166)                                                                         | Won                                          | stage `winner`, label `Winner`                                  |
| `nominated for` (P1411)                                                                         | Nominated                                    | stage `nominee`, label `Nominee`, unless a stage item says more |
| qualifier `point in time` (P585)                                                                | Year                                         | `year` (earliest if several)                                    |
| qualifier `for work` (P1686)                                                                    | The book, when the statement is on a person  | `workId`                                                        |
| qualifier `has characteristic` (P1552), `object has role` (P3831) or `subject has role` (P2868) | Stage item, such as "Booker Prize shortlist" | stage from the item's English label                             |
| instance of a subclass of `literary award` (Q378427)                                            | A literary award                             | only these awards count                                         |

- The book may hold the statement itself, or its author may hold it with `for work`. A person's statement without
  `for work` (a lifetime prize) names no book and is skipped.
- Deprecated statements are known to be wrong and are skipped.
- **Stages come from labels, not types.** Stage items are typed inconsistently: "German Book Prize longlist" is
  typed as a short list. `wikidataStage` reads the English label: `longlist` for "long list", `shortlist` for
  "short list" or "finalist", and anything else (Bokmål, a person) is ignored.
- **Coverage varies by prize.** The Booker records shortlists and longlists; many prizes record only P1411, so
  their finalists appear as `nominee`.
- **One fact, two statements.** A win is often stated on both the book and its author. Entries are deduplicated by
  award, work, year and stage labels.
- **Categories are separate awards** (for example, Hugo Award for Best Novel), so `category` is never set and a
  `category` filter matches nothing.
- ISBNs (P212 ISBN-13, P957 ISBN-10) usually sit on edition items, which link to their work through
  `edition or translation of` (P629).
- Works link to other catalogs: `LibraryThing work ID` (P1085), `Open Library ID` (P648) and `Goodreads work ID`
  (P8383). P648 on a work sometimes holds an edition ID (`OL…M`); only work IDs (`OL…W`) are reported.

## Matching a book

`forBook(book)` turns a `BookRef` into Wikidata items, then asks for their awards. Everything given goes into one
match query, as `UNION` branches:

| Given                                                  | Matched on                             | How                                                                                     |
| ------------------------------------------------------ | -------------------------------------- | --------------------------------------------------------------------------------------- |
| `isbn`                                                 | P212 or P957                           | Every hyphen spelling, exact match (see Queries)                                        |
| `ids.wikidata`                                         | The item itself                        | Exact item match; must look like `Q123`                                                 |
| `ids.librarything`, `ids.openlibrary`, `ids.goodreads` | P1085, P648, P8383                     | Exact match                                                                             |
| `title`                                                | English or multilingual label or alias | `titleSpellings`: as given, title case, sentence case                                   |
| `title` and `author`                                   | Also the item's author (P50)           | English or multilingual label or alias, case-insensitive; "Last, First" is turned round |

- Matching editions bring their works along (P629), and awards are asked for both.
- **Titles match exact labels, not a fuzzy search.** The query service can call Wikidata's search through
  `wikibase:mwapi`, but that is the rate-limited MediaWiki search behind it. Exact labels in a few spellings cover
  the usual case without it. A title in an unusual case or with different punctuation can miss; add the author
  or an ID rather than loosening the match.
- A title without an author can match other items with that label, such as a film; only items with literary
  award statements produce entries, which removes most of them.
- **Open Library fallback.** When matching items yield no award statements and the book has an ISBN, an optional `openLibrary`
  client (`createOpenLibraryClient`) looks up the ISBN's Open Library work and the lookup matches it on P648. This
  costs one Open Library request (Open Library asks unidentified clients for at most one a second) and runs only
  when Wikidata alone found no award statements. In tests it found Never Let Me Go from a Faber ISBN that no Wikidata item
  carries.
- Each entry's `workIds` holds the work's Wikidata, LibraryThing, Open Library and Goodreads IDs, so the socket
  can hand them to other sources.

## Queries

A lookup normally sends two small queries. The builders are exported so you can read or run them.

| Lookup                            | Queries                                                                                                                                                                                            | Typical time |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `forBook(book)`                   | `bookMatchQuery`: items matching the ISBN, IDs or title, and their works. `workAwardsQuery`: awards of those items, with their catalog IDs. Optionally one Open Library request and a second match | under 1 s    |
| `search({ award, stages, year })` | `awardNameQuery`: literary awards whose English name or alias contains the text. `awardStatementsQuery`: their statements                                                                          | 1–6 s        |

What makes them fast:

- **Exact ISBN match.** Wikidata stores ISBNs hyphenated, and the hyphen positions depend on registration ranges.
  `isbnSpellings` lists every possible hyphenation (about 50 strings), so the query matches exactly. Filtering
  on a hyphen-stripped value instead scans every ISBN statement and takes about 11 seconds.
- **`hint:Query hint:optimizer "None"`.** Queries that start from a `VALUES` list of items keep their written
  order with this hint. Without it, the optimizer evaluates the statement patterns first and the query times out
  after 60 seconds.
- **Narrow by property.** A search for winners only asks P166; a search without `winner` asks only P1411.
  Shortlist and longlist are labels, so they are filtered after the query.

Searches are bounded instead of truncated. If the award text matches more than `maxAwards` (default 50) awards,
or the statements exceed `maxStatements` (default 2000), the search fails and asks for more specific text, a
year or a stage. Search requires award text; there is no "all awards" search.

To try a query by hand:

```sh
curl -sS https://query.wikidata.org/sparql -H 'Accept: text/csv' \
  -H 'User-Agent: <your-app>/0.1 (<contact>)' --data-urlencode 'query=SELECT ...'
```

## Failure modes

| Symptom                                         | Cause                                          | What to do                                                       |
| ----------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------- |
| `rate limiting requests; retry after N seconds` | Too many or too heavy queries                  | Wait; reduce queries; add caching                                |
| `HTTP 500` with a `TimeoutException` body       | Query over 60 s                                | Check the optimizer hint and that the query starts from `VALUES` |
| `invalid results`                               | Response not in SPARQL JSON shape              | Check the `Accept` header and endpoint                           |
| `matches more than 50 Wikidata awards`          | Award text too broad, such as "prize"          | Use more of the award's name                                     |
| ISBN finds nothing                              | No Wikidata item carries that ISBN             | Pass an `openLibrary` client, or match by title and author       |
| Title finds nothing                             | Label spelled differently, or no English label | Add the author, try the original title, or match by ID           |

## Testing

- Unit tests replay responses recorded from the real services: `test/awards/fixtures/wikidata-<case>-<n>.json`,
  one numbered file per request of a lookup, and `openlibrary-edition-*.json`. Re-record them when a query
  changes, so fixtures always match what the service answers. The service and the response
  format are documented, so faking them is allowed under AGENTS.md.
- Live check, opt-in: `AWARDS_LIVE_WIKIDATA_TEST=1 npm test -- test/awards/wikidata-awards.live.test.mjs`. It
  checks long-settled facts only, since anyone can edit Wikidata.
- Known-good examples: ISBN 9780802148049 (Shuggie Bain, Booker Prize 2020 winner); ISBN 0593416120 (Oh William!,
  Booker Prize 2022 shortlist); title "shuggie bain" by "Stuart, Douglas"; LibraryThing work 115 (Harry Potter and
  the Order of the Phoenix); ISBN 9780571224142 (Never Let Me Go, found only through Open Library);
  `{ award: "Booker Prize", stages: ["shortlist"], year: 2005 }`.
