---

name: award-sources
description: "Single source of truth for the literary award sources in src/awards/ (LibraryThing Awards feed, Wikidata): how to find a book's awards by ISBN, title and author, or a LibraryThing, Wikidata, Open Library or Goodreads work ID; search by award, stage (winner, shortlist, longlist, nominee) and year; pick the right source; and add a new one. Use this skill whenever a task touches literary awards, prizes, winners, nominees, shortlists or longlists; the `libby-shelf awards` command; createAwardSocket, AwardLookup or AwardSource; LibraryThing feeds such as awards.xml or works_to_isbn.xml; Wikidata SPARQL queries for awards; or adding, testing or debugging any award data source, even if the user doesn't say award source."
---

# Award sources

Literary award data lives in `src/awards/`. Every source answers the same two questions, "which awards did this
book get?" (`forBook`) and "which books reached this stage of this award?" (`search`), with the same `AwardEntry`
shape, so callers never branch on the source.

## Source preference

When you choose how to get award data, for an existing source or a new one, prefer the cheapest and most
reliable access first:

1. **Downloaded or cached files.** Feeds or dumps the user downloads once. No network at lookup time, no rate
   limits, repeatable results. Example: LibraryThing's `awards.xml`.
2. **Open APIs** without tight limits, queried on demand with small, targeted requests.
3. **Rate-limited APIs.** Still queries, but every request costs part of a shared budget: keep requests few and
   small, cache what you can, and fail with clear advice instead of retrying in a loop. Example: the Wikidata
   Query Service.
4. **Scraping HTML.** Last resort, and usually unusable here: pages have no authoritative documentation, so the
   project's test rule forbids faking them (see AGENTS.md).

Whatever the tier, **query, don't harvest.** An online source answers each lookup with a few targeted queries. It
never bulk-downloads a dataset to build a local copy; that is what tier 1 files are for. The first Wikidata
version harvested every literary award, about 31,000 books, and the service throttled it.

## Sources

| Source                   | Tier                | Access                                                                  | Stages                                                                                | Matches a book by                                                                                                | Reference                                                |
| ------------------------ | ------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| LibraryThing Awards feed | 1, file             | Approved users only: LibraryThing emails the feed location and password | Per-award labels: Winner, Shortlist, Finalist, Nominee, and others                    | LibraryThing work ID; ISBN with the Works and Editions feed. No titles                                           | [references/librarything.md](references/librarything.md) |
| Wikidata                 | 3, rate-limited API | Open, no key                                                            | Winner and nominee everywhere; shortlist and longlist only where a prize records them | ISBN, title and author, Wikidata, LibraryThing, Open Library or Goodreads work ID; Open Library as ISBN fallback | [references/wikidata.md](references/wikidata.md)         |

Read the reference for a source before changing or debugging it. Each one records the documentation it is built
on, its data model, the quirks found in real data, and how it fails.

## Common model

All sources return `AwardEntry` (`src/awards/award-source.ts`):

- `source`, `workId`: the source's own IDs (a LibraryThing work code, a Wikidata item ID). IDs from different
  sources never match each other; join on ISBN.
- `award`: `id`, `name`, `aliases`, `type`, `url`.
- `stages`: `{ stage, label }[]`. `stage` is one of `winner`, `shortlist`, `longlist`, `nominee` or `other`;
  `label` keeps the source's wording, such as "Finalist" or "Booker Prize shortlist". **An empty list means
  "listed"**, as for a work on a notable list, not an unknown result.
- `year`, `category`, `rank`, `title`: present only when the source has them.
- `isbns`: canonical ISBN-13s; may be empty.
- `workIds`: the work's IDs in this and other catalogs (`librarything`, `wikidata`, `openlibrary`, `goodreads`),
  when the source knows them. This is what lets one source find a book through another.

Not every award has every stage. Search by the stages the user asked for and report the ones the source has;
don't infer a missing stage. In particular, `nominee` means "nominated, stage unknown" when a source can't say
whether the book reached the shortlist or longlist.

**An award belongs to the work, so it applies to every edition**: hardcover, paperback, ebook, translations, and
audiobooks too. A Booker shortlisting annotates the audiobook as much as the first edition. That is why sources
match an edition (by ISBN or edition item) and then report the awards of its work. When annotating a library
item, don't filter award entries by format, and don't skip a book because the ISBN in hand is an audiobook's.

## Matching a book

A `BookRef` holds whatever is known about the book: `isbn`, `title`, `author`, and `ids` keyed by catalog. Each
source matches on what it supports and ignores the rest, so pass everything you have.

| Match by         | Best for                                        | Notes                                                                                                              |
| ---------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Work ID (`ids`)  | A book already linked to a catalog              | Exact. Fastest, and never ambiguous                                                                                |
| ISBN             | A specific edition in hand                      | Exact. Wikidata has ISBNs for under half its award works                                                           |
| Title and author | Books without a usable ISBN, the commonest case | Wikidata has an author for nearly all award works. A title without an author can match other works with that title |

`createAwardSocket().forBook` asks every source, then **offers the distinct work IDs that sources reported to other sources
once more**. That is how a title found on Wikidata reaches LibraryThing's feed: Wikidata reports the matched work's
LibraryThing ID even when it has no Wikidata award statements, and the feed matches it without the ISBN feed. Measured on the works of five major prizes in
Wikidata: 43% have an ISBN, 42% a LibraryThing ID, 61% an Open Library ID, 34% a Goodreads ID, and 99% an author.

## Using the sources

### CLI

```sh
libby-shelf awards --wikidata --isbn 9780802148049
libby-shelf awards --wikidata --title "never let me go" --author "Ishiguro, Kazuo"
libby-shelf awards --wikidata --feed awards.xml.gz --work librarything:115
libby-shelf awards --wikidata -a "booker prize" -s shortlist,longlist -y 2005
libby-shelf awards --feed awards.xml.gz -a quill --category fiction -y 2005
libby-shelf awards --wikidata --feed awards.xml.gz --isbn-map works_to_isbn.xml.gz --isbn 9780143036692 --json
```

Choose `--wikidata`, `--feed`, or both. Any of `--isbn`, `--title` (with optional `--author`) and `--work
<scheme:id>` lists one book's awards; `-a`, `-s`, `-y` and `--category` then filter them. Without a book, those
options search. `-s` takes a comma-separated list of stages. `--no-open-library` turns off the Open Library
fallback. A source that fails while another answers prints a warning on stderr; the command fails only when every
source fails.

### Library

```ts
import {
  createAwardSocket,
  createIndexedAwardLookup,
  createLibraryThingAwardSource,
  createOpenLibraryClient,
  createWikidataAwardLookup,
} from "libby-shelf";

const awards = createAwardSocket([
  createIndexedAwardLookup(createLibraryThingAwardSource({ awardsPath, worksToIsbnPath })),
  createWikidataAwardLookup({
    fetch: createNodeGatewayFetch(), // in this repo: src/shared/gateway/node-gateway.ts; see docs/gateway.md
    openLibrary: createOpenLibraryClient(), // optional ISBN fallback
  }),
]);
const { entries, failures } = await awards.forBook({ title: "Shuggie Bain", author: "Douglas Stuart" });
const byIsbn = await awards.byIsbn("9780802148049"); // shorthand for forBook({ isbn })
const shortlisted = await awards.search({ award: "Booker", stages: ["shortlist"], year: 2005 });
```

- A file source is an `AwardSource` (it streams entries). Wrap it in `createIndexedAwardLookup`, which reads the
  file once, on first use, and answers later lookups from memory.
- An online source is an `AwardLookup` (`forBook`, `search`) and is used directly.
- `createAwardSocket` asks every source in parallel. Show `failures` to the user; silently dropping a source
  hides why results are missing.

## Adding a source

Follow [references/adding-a-source.md](references/adding-a-source.md). In short: pick the highest tier the
provider offers, find authoritative documentation before writing any code or test fake, map its outcomes onto
the five stages while keeping its labels, and record what you learn in a new `references/<source>.md` and the
table above. That keeps this skill the single place where award sources are explained.

## Where things are

| Path                                                          | What                                                                                |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `src/awards/award-source.ts`                                  | Entry model, stage mapping, query matching, index, socket                           |
| `src/awards/librarything-awards.ts`, `src/awards/xml-feed.ts` | LibraryThing feed readers; streaming XML, plain or gzipped                          |
| `src/awards/wikidata-awards.ts`                               | Wikidata SPARQL queries, book matching and result grouping                          |
| `src/shared/gateway/`                                         | Request gateway for Wikidata: contact, queue, cache, timeout; see `docs/gateway.md` |
| `src/books/open-library.ts`                                   | Open Library client, shared with book ratings; used for the ISBN fallback           |
| `src/shared/text.ts`                                          | Title and name normalization, shared with the borrow matcher                        |
| `src/awards/award-report.ts`                                  | One-line text format used by the CLI                                                |
| `test/awards/`                                                | Unit tests; `fixtures/` holds excerpts of real provider data                        |
| `test/awards/wikidata-awards.live.test.mjs`                   | Opt-in live check: `AWARDS_LIVE_WIKIDATA_TEST=1`                                    |
| GitHub issues #86, #87                                        | Agreed scope and acceptance criteria                                                |
