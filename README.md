# libby-shelf

TypeScript CLI + library. Input: book list. Output: Libby loans or holds, per configurable policy.

> **Unofficial.** Libby has no public API. This tool calls the same private endpoints as libbyapp.com. They may change without notice. Use on your own account, at a polite pace, per your library's terms.

## Requirements

Node ^26.6 (see `.nvmrc`).

## Install

```sh
npm ci          # installs dependencies and builds the CLI
npm link        # optional: puts `libby-shelf` on PATH
```

## Authenticate (once)

Option A — browser sign-in (recommended): run `libby-shelf login`. A Chrome or Edge window opens libbyapp.com. Follow Libby's own steps there ([Setting up Libby on another device](https://help.libbyapp.com/en-us/6070.htm)). The command ends when Libby shows your cards.

Option B — setup code, no browser:

1. Run `libby-shelf login --device-code`. This tool displays an 8-digit setup code.
2. On your existing Libby device, open Menu → _Copy To Another Device_ → _Enter Setup Code_, then enter the displayed code.
3. Leave the command running until approval completes. It refreshes the linked identity before saving the token. Codes refresh automatically; login times out after five minutes, and Ctrl+C cancels it.

For an original device that explicitly offers a displayed code, `login --code <code>` remains an optional input-code flow. It also completes approval before saving.

Token saved to `$XDG_CONFIG_HOME/libby-shelf/identity.json` (default `~/.config/...`), mode `600`. Override: `--token-file`, `auth.tokenFile`, or `LIBBY_TOKEN_FILE`.

Option C — existing token: `export LIBBY_IDENTITY_TOKEN=...` (libbyapp.com → DevTools → Local Storage → `dewey:sentry.identity`).

Never commit tokens. `.gitignore` excludes `.libby/`, `*.identity.json`, root `libby.config.json`.

## Usage

```sh
libby-shelf cards                                   # cards, library keys, usage vs limits
libby-shelf search Project Hail Mary by Andy Weir   # show matches per library; changes nothing
libby-shelf run books.txt --dry-run                 # plan only
libby-shelf run books.txt books.csv -c libby.config.json
libby-shelf run -b "Dune by Frank Herbert" -a hold --placement all
cat list.txt | libby-shelf run - -o ndjson
libby-shelf config                                  # effective merged config
libby-shelf schema > libby.config.schema.json       # JSON Schema for editor completion
libby-shelf awards --wikidata -a booker -s winner,shortlist   # search literary awards
```

Exit codes: `0` ok · `1` some books errored · `2` fatal (config, auth, input).

## Input formats

Detected by extension; force with `--input-format`.

| Format               | Shape                                                                                                     |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| text (`.txt`, other) | one per line; `#` comments                                                                                |
| CSV/TSV              | header row; columns `title, author, isbn, titleId, format, action, libraries`; lists split on `;` or `\|` |
| JSON                 | `[...]` or `{ "books": [...] }`; items are text lines or objects with the CSV fields                      |

Text line forms: `Title by Author` · `Title - Author` · `Title — Author` · `Title \| Author` · `Title<TAB>Author` · `Title` · `isbn:978…` · bare ISBN-10/13 · `id:<titleId>` · Libby/OverDrive title URL.

Per-book fields `format`, `action`, `libraries` override config for that book. See `examples/`; title ids there are placeholders.

## Decision logic

Per book:

1. Search each selected library (Thunder catalog). Order: `titleId` lookup → ISBN identifier search → `title author` text search.
2. Match: ISBN match wins; else title similarity ≥ `minTitleScore` and author ≥ `minAuthorScore` (Dice bigrams; case, accents, articles, subtitles, name order ignored). Media type must be in `mediaTypes`; earlier type preferred among equally suitable editions. Matching editions remain available to the planner so an available accepted format can be borrowed.
3. Skip if already on loan/hold (`skipExisting`).
4. `action`:
   - `auto` — borrow first available library (priority order), else hold. Confirmed `TitleNoLongerAvailable` rejection → try a hold. Uncertain writes are checked against the shelf; unresolved outcomes abort.
   - `borrow` — borrow or skip.
   - `hold` — hold only.
5. Hold placement: `best` shortest estimated wait · `first` first owning library · `all` one per owning library.
6. Guards: card loan/hold limits (`respectCardLimits`), per-run caps (`borrow.maxPerRun`, `hold.maxPerRun`), `hold.maxEstimatedWaitDays`, `hold.maxHoldsCount`.

Per-book failures are reported and the run continues (`failFast` to stop). Auth failures (401/403) abort, including failed hold suspension. Completed actions are retained in streamed and file reports if a later action aborts. A placed hold whose suspension fails is preserved as `held` and the failure is reported separately.

Dry runs simulate counters, card slots, and existing-title checks across the entire list. They send no account writes. Catalog results refresh between searches and runs.

Network/5xx retries apply to GET requests only. Account writes are never blindly replayed: a lost response triggers shelf reconciliation for borrows and holds, and the run stops if the outcome remains uncertain.

## Configuration

Layers, later wins: defaults < config file (`-c`, else `./libby.config.json`) < env < CLI flags. Unknown keys rejected. Full example: `examples/libby.config.json`.

| Key                                          | Default                 | Meaning                                                                  |
| -------------------------------------------- | ----------------------- | ------------------------------------------------------------------------ |
| `action`                                     | `auto`                  | `auto` \| `borrow` \| `hold`                                             |
| `libraries`                                  | all cards               | library keys (`cards` shows them), priority order; also filters          |
| `cards`                                      | all                     | card ids or names to use                                                 |
| `mediaTypes`                                 | `["ebook","audiobook"]` | accepted types, preference order; also `magazine`                        |
| `borrow.lendingPeriod`                       | `preference`            | `preference` (card setting) \| `max` \| days (snapped to offered option) |
| `borrow.luckyDay`                            | `true`                  | allow Lucky Day copies                                                   |
| `borrow.maxPerRun`                           | —                       | loan cap per run; then `auto` holds instead                              |
| `hold.placement`                             | `best`                  | `best` \| `first` \| `all`                                               |
| `hold.maxEstimatedWaitDays`                  | —                       | skip longer waits                                                        |
| `hold.maxHoldsCount`                         | —                       | skip longer queues                                                       |
| `hold.suspendDays`                           | `0`                     | deliver later after placing: 0–30, 60, 90                                |
| `hold.emailAddress`                          | —                       | email stored on hold                                                     |
| `hold.maxPerRun`                             | —                       | hold cap per run                                                         |
| `matching.minTitleScore`                     | `0.85`                  | 0–1                                                                      |
| `matching.minAuthorScore`                    | `0.6`                   | 0–1, when author given                                                   |
| `matching.ignoreSubtitle`                    | `true`                  | compare main title only                                                  |
| `matching.allowPreRelease`                   | `true`                  | allow pre-release titles                                                 |
| `matching.perPage`                           | `24`                    | results examined per library                                             |
| `skipExisting`                               | `true`                  | skip titles already on shelf                                             |
| `respectCardLimits`                          | `true`                  | skip cards at limit                                                      |
| `dryRun`                                     | `false`                 | plan only                                                                |
| `delayMs`                                    | `750`                   | pause between books                                                      |
| `failFast`                                   | `false`                 | stop on first error                                                      |
| `http.timeoutMs` / `retries` / `retryBaseMs` | `30000` / `2` / `500`   | GET retries on network, 429, 5xx; honours `Retry-After`                  |
| `http.userAgent`                             | Safari UA               | request UA                                                               |
| `http.sentryBaseUrl` / `thunderBaseUrl`      | see below               | endpoint overrides                                                       |
| `output.format`                              | `table`                 | `table` \| `json` \| `ndjson`                                            |
| `output.reportFile`                          | —                       | also write JSON report                                                   |
| `logLevel`                                   | `info`                  | logs go to stderr                                                        |
| `auth.identityToken` / `auth.tokenFile`      | — / XDG path            | see Authenticate                                                         |

Env: `LIBBY_IDENTITY_TOKEN`, `LIBBY_TOKEN_FILE`, `LIBBY_DRY_RUN`.

## Library API

```ts
import { processBooks, parseBooks } from "libby-shelf";

const books = parseBooks("Piranesi by Susanna Clarke\nisbn:9780593135204", "text");
const results = await processBooks(books, { action: "hold", hold: { placement: "all" }, dryRun: true });
```

Lower level: `LibbyClient`, `ThunderClient`, `Runner`, `planBook` (pure), `bestMatch`. `fetch` is injectable.

### Book rating API socket

`createBookRatingSocket` accepts any number of `BookRatingSource` providers and returns separate, source-attributed results for an ISBN. The local server exposes `POST /api/ratings` with a JSON body such as `{"isbn":"9780593135204"}`. It uses Open Library by default. Set `BIG_BOOK_API_KEY` in the server environment to add Big Book. The key stays on the server and is sent to Big Book in the `x-api-key` header.

```ts
import { createBigBookRatingSource, createBookRatingSocket, createOpenLibraryRatingSource } from "libby-shelf";

const ratings = createBookRatingSocket([
  createOpenLibraryRatingSource(),
  ...(process.env.BIG_BOOK_API_KEY ? [createBigBookRatingSource({ apiKey: process.env.BIG_BOOK_API_KEY })] : []),
  // Add another BookRatingSource here.
]);
const results = await ratings.byIsbn("9780593135204");
```

Open Library returns work level ratings, normalized from its 1–5 scale to 0–1, with a rating count. Its adapter spaces requests to respect the default one request per second limit. A request that would wait more than 10 seconds for its turn (`maxWaitMs`) fails at once with a "busy" error. You can provide a contact-bearing `userAgent` for regular use. Big Book supplies an average rating on a 0–1 scale without a count. Neither documented endpoint supplies written review text, so both omit `reviews`. A book with no rating produces no result. The socket accepts ISBN-10 or ISBN-13, returns `[]` when no provider has data, and continues with working providers if another fails or answers for the wrong book. When every provider fails, the error lists each reason. The local server answers provider failures with HTTP 502 and invalid input with HTTP 400. See the [Open Library API guidelines](https://openlibrary.org/developers/api) and [Big Book API docs](https://bigbookapi.com/docs/) for usage limits.

### Recombee catalog ratings and related books

Recombee reads **your own catalog and recorded interactions**. It does not supply public ratings or book records. Set these variables in the local server environment to add its ratings to `POST /api/ratings` and enable `POST /api/recommendations`:

| Variable                  | Purpose                                                          |
| ------------------------- | ---------------------------------------------------------------- |
| `RECOMBEE_ENABLED`        | Set to `true` to turn Recombee on; it is off by default          |
| `RECOMBEE_DATABASE_ID`    | Your Recombee database ID                                        |
| `RECOMBEE_PRIVATE_TOKEN`  | Server-side token; never put it in the UI or extension           |
| `RECOMBEE_REGION`         | Optional database region, such as `us-west`                      |
| `RECOMBEE_ITEM_ID_PREFIX` | Optional item ID prefix; default is the canonical ISBN-13 itself |
| `RECOMBEE_SCENARIO`       | Scenario ID for related-book recommendations                     |

The catalog must already contain books whose item IDs match the ISBN mapping, with rating interactions if you want rating results. The library adapter also accepts `itemIdForIsbn` for catalogs with another ID scheme. Recombee ratings use a −1–1 scale; the adapter maps their average to 0–1 and returns a count without exposing user IDs. It does not create written reviews.

Recombee is behind the `RECOMBEE_ENABLED` flag because its rating endpoint has no paging: each lookup downloads every rating recorded for that book. With popular books this can overload the local server and use up your Recombee plan. When the flag is on, the server logs this risk at startup, and logs any book that returns more than 1,000 ratings.

Create a **Ranked List, Items to Item** scenario in the Recombee Admin UI and set its ID as `RECOMBEE_SCENARIO`. The [product detail recipe](https://docs.recombee.com/recipes/e-commerce/product-detail/alternative-products-and-upsell) shows the related-item setup; choose logic and rules appropriate to your book catalog. The server makes read requests only and does not create the catalog, interactions, or scenario.

### Book recommendation API socket

`createBookRecommendationSocket` connects Big Book's Similar Books and Recombee's Items to Item recommendations behind one ISBN-based interface. `POST /api/recommendations` accepts `{"isbn":"9780593135204","count":10}` and an optional real `userId` for Recombee personalization. It returns an array of source-attributed results, one per available provider. `BIG_BOOK_API_KEY` enables Big Book recommendations. The server passes one `createBigBookClient` to both Big Book sources, so a book's ratings and recommendations share a single ISBN search, reused for an hour; failed searches are not reused. The Recombee settings above enable its recommendations. At least one provider must be configured. If Recombee settings are present without `RECOMBEE_ENABLED=true`, only one Recombee credential is set, or `RECOMBEE_SCENARIO` is missing, the server logs a warning and starts without that part of Recombee.

Each result has the input `isbn`, a provider-specific source `itemId`, and related `items`. Big Book returns titles and cover URLs, but its similar-book response does not include ISBNs. Recombee returns catalog item IDs and any available `title` and `isbn` properties. Only Recombee results have a `recommId`; keep it if you later record an interaction from a recommendation. Without `userId`, Recombee receives `null` for a non-personalized request. See the [Big Book Similar Books docs](https://bigbookapi.com/docs/) and [Recombee recommendations docs](https://docs.recombee.com/api/recommendations).

### Literary awards

`createAwardSocket` asks one or more award sources about a book's ISBN, or searches by award name, stage, year and category. Stages are normalized to `winner`, `shortlist`, `longlist`, `nominee` and `other`; each entry also keeps the source's own label, such as "Finalist". Not every award has every stage, and list entries have no stage. A failed source is reported in `failures` without hiding the others.

**Wikidata** (`createWikidataAwardLookup`) queries the [Wikidata Query Service](https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual) on demand: one or two small SPARQL queries per lookup, no download. It follows [WikiProject Award](https://www.wikidata.org/wiki/Wikidata:WikiProject_Awards): wins are "award received" (P166), nominations are "nominated for" (P1411), with "point in time" (P585) and "for work" (P1686) qualifiers, among awards that are literary awards (Q378427). Coverage of longlists and shortlists varies by prize. Some prizes, such as the Booker, qualify nominations with a shortlist or longlist item; many record only "nominated", shown as `nominee`. A search needs award text, and asks for a narrower search rather than returning part of a large answer. Wikidata categories are separate awards, so `category` matches nothing there.

**LibraryThing** reads its [Awards feed](https://www.librarything.com/services/feeds/awards). LibraryThing emails the feed's location and password to approved users (see its [feed guide](https://www.librarything.com/services/feeds/guide)), so `createLibraryThingAwardSource` reads files you have downloaded, plain or gzipped; wrap it in `createIndexedAwardLookup` to query it. To look books up by ISBN, also pass the [Works and Editions feed](https://www.librarything.com/services/feeds/works_editions) (`works_to_isbn.xml`). ISBNs the feed marks uncertain are skipped, as its documentation advises. The feed marks every work on a notable list "Won"; such works count as listed, not as winners.

```sh
libby-shelf awards --wikidata --isbn 9780802148049
libby-shelf awards --wikidata -a "booker prize" -s shortlist,longlist -y 2005
libby-shelf awards --feed awards.xml.gz -a quill --category fiction -y 2005
libby-shelf awards --wikidata --feed awards.xml.gz --isbn-map works_to_isbn.xml.gz --isbn 9780143036692 --json
```

## Web UI (preview)

`ui/` = browser shell over the library, one screen per CLI command. Layout and screens follow [`docs/wireframes`](docs/wireframes/README.md).

```sh
cd ui && npm install && npm run dev -- --mode demo
```

Runs on built-in demo data (`demo` badge): nothing reaches Libby. Screenshots of every screen and key state: [docs/screenshots](docs/screenshots/README.md).

Visible screens: **Sync**, **Shelf**, **Search**, **Audiobook player**. **Library cards** sit in Sync's **Settings** tab. The Connect Libby screen is gone; sign in with `libby-shelf login`. The Book list screen is hidden and the Rules screen is deprecated; set run rules in `libby.config.json`. Audiobook player bookmark tags accept emoji.

Search shows your tagged books when you open it. Use the Include and Exclude tag buttons to filter the list. Enter text to search the library catalog, or narrow the tagged list when tag filters are selected. You can search by title, author, or ISBN, and use optional fields such as `title:Hail Mary author:Weir`. Fields filter the catalog by title and creator before it limits results. Plain text matches the phrase as typed and, for a line such as `Dune by Frank Herbert`, as title by author. Title and author matching tolerates small typos; ISBNs and title IDs must match exactly.

Public book metadata (Open Library, falling back to Google Books) resolves and checks ISBNs of books that Libby or Fable return; it is not a search engine. With tag filters active, Search resolves an ISBN to its title and author, shows what it resolved to, and matches that title and author against your tagged books. Sync uses it to match a loan to the Fable copy of the same book in another edition (see [docs/sync.md](docs/sync.md)). Lookups send only the ISBN being checked, with no cookies or referrer. The local server can use an optional `GOOGLE_BOOKS_API_KEY` environment variable for Google Books; without a key, Google's shared keyless quota applies and can run out, and Open Library's answer is used alone. The extension uses the keyless API.

Catalog results group editions with the same title and author so you can compare their formats and libraries. **Best match** ranks titles by their strongest visible edition, with exact ISBN hits first. In live Search, an ISBN lookup includes other editions when the full catalog title and all credited author IDs agree. Exact ISBN results stay visible if a library's alternate-edition lookup fails or the catalog cannot confirm the credits.
Audiobook options in Search and audiobook entries on the Shelf show narrator credits when available. The Shelf screen's **Returned** tab lists titles from Libby's Borrowed tag that are not checked out now; see [contract verification](docs/sync-contracts.md) for what is untested.

To use your real accounts on Windows, double-click `Start libby-shelf.cmd`. It installs what is missing, starts a local server on <http://127.0.0.1:8787>, and opens it. On other systems, run `npm ci && npm ci --prefix ui && npm run live`. Sign in to Libby first with `libby-shelf login`. Sync compares on its own when it opens; the first comparison opens a browser window for your Fable login. Settings save as you change them. Live sync only reads: every write stays blocked until its contract is verified ([docs/sync-contracts.md](docs/sync-contracts.md)). Token-file changes and completed runs refresh card data. Identical Libby, Fable, and catalog reads within 10 s reuse the last result (in the local server, or in the extension), so Refresh, Retry, and Sync never make you wait; any write clears the kept results. At least one card must stay selected because an empty CLI card filter means all cards.

Library cards (Sync › Settings) orders cards by priority, highest first. Unchecked cards stay at the bottom and cannot be reordered. At least one card must remain selected; cards from the same library share its priority.

Build the UI with `npm run build --prefix ui`; CI checks both the library and UI. On Windows, tests skip the POSIX-only token permission assertion while still checking token file round-trips.

With the UI dev server running and Chrome installed, `npm run test:ui` checks the simplified navigation, card priority and card errors in Sync Settings, sync review, mobile navigation, and the phone bookmark sheet. Set `UI_URL` for another server address, `BROWSER_CHANNEL=msedge` to use Edge, or `BROWSER_EXECUTABLE_PATH` for an installed Chromium executable.

The **Sync** screen (first in the navigation) uses Preview → Review → Apply; its **Sync** button previews. The Shelf tab shows each loan's author, narrators and days left, links to Libby and Fable, a link to the separate **Reviews** screen, and past checkouts from Libby's Borrowed tag. The review flow saves rating, Did Not Finish, emoji, choices, and text locally; see [review storage and handoff](docs/sync.md#review-drafts). Libby controls reading state; Finished wins, otherwise Currently Reading requires a checked-out book with positive progress. Other shared metadata uses actual edit recency, with conflicts shown for review. Per-user settings override a shipped fallback file; removals default to off and always require explicit review. The demo only changes simulated accounts. Live writes remain unavailable until provider contracts are verified. See [sync behavior and settings](docs/sync.md) and [contract verification](docs/sync-contracts.md).

## Endpoints used

| Purpose                 | Request                                                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| new identity            | `POST sentry.libbyapp.com/chip?client=dewey`                                                                                                   |
| setup-code display/poll | `GET /chip/clone/code` (`role=pointer`, optional `code`)                                                                                       |
| optional input code     | `POST /chip/clone/code` (form `code`, `role=pointer`)                                                                                          |
| complete pairing        | `POST /chip/clone` (form `blessing`), then authenticated `POST /chip` to refresh identity                                                      |
| account state           | `GET /chip/sync`                                                                                                                               |
| borrow                  | `POST /card/{cardId}/loan/{titleId}` `{period, units:"days", lucky_day, title_format}`                                                         |
| hold                    | `POST /card/{cardId}/hold/{titleId}` `{days_to_suspend:0, email_address}`                                                                      |
| suspend hold            | `PUT /card/{cardId}/hold/{titleId}` `{days_to_suspend}`                                                                                        |
| search                  | `GET thunder.api.overdrive.com/v2/libraries/{key}/media?query                                                                                  | identifier&mediaTypes&x-client-id=dewey` |
| title lookup            | `GET .../v2/libraries/{key}/media/{titleId}`                                                                                                   |
| ISBN metadata           | `GET openlibrary.org/api/books?bibkeys=ISBN:{isbn}&jscmd=data`, then `GET books.googleapis.com/books/v1/volumes?q=isbn:{isbn}`                 |
| ISBN editions (sync)    | `GET openlibrary.org/isbn/{isbn}.json`, then `GET openlibrary.org/works/{work}/editions.json`; Google Books volume ISBNs if Open Library fails |

Sources: [ping/libby-calibre-plugin](https://github.com/ping/libby-calibre-plugin) (based on [lullius/pylibby](https://github.com/lullius/pylibby)), [mknabe/book-club](https://github.com/mknabe/book-club).

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md). Quick: `npm ci && npm run ci`.

Layout: `src/` `http` (fetch, retries) · `libby-client` · `thunder-client` · `config` (zod) · `input` · `matcher` · `planner` (pure decisions) · `runner` (orchestration) · `report` · `auth` · `cli`.

Security: [SECURITY.md](SECURITY.md).

Export your fable.co book lists, or discover the fable.co API: [docs/fable-discovery.md](docs/fable-discovery.md).
