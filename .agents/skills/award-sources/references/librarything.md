# LibraryThing Awards feed

Tier 1: downloaded files. Code: `src/awards/librarything-awards.ts`, `src/awards/xml-feed.ts`.

## Authoritative documentation

- Awards feed: <https://www.librarything.com/services/feeds/awards>
- Works and Editions feed: <https://www.librarything.com/services/feeds/works_editions>
- Feed guide (access, format, refresh): <https://www.librarything.com/services/feeds/guide>
- Public samples: `https://feeds.librarything.com/feeds/samples/awards_small.xml` and
  `https://feeds.librarything.com/feeds/samples/works_to_isbn_small.xml`

## Access

The feeds are not public. LibraryThing offers them to select libraries, bookstores and qualified academic
researchers, and emails the download location and password. Data comes under LibraryThing's terms and conditions.
So this source never fetches anything: the user downloads the files, and the code reads local paths.

- Files are XML, delivered gzipped. The reader detects gzip by its magic bytes, so `.xml` and `.xml.gz` both
  work whatever the file name.
- LibraryThing aims to refresh the files every two weeks. Each download is a complete file, never a delta, so
  replace the old file.
- Never commit the full feeds. Test fixtures are short excerpts of the public samples.

## Reading the data

```ts
const source = createLibraryThingAwardSource({
  awardsPath: "awards.xml.gz",
  worksToIsbnPath: "works_to_isbn.xml.gz", // optional; needed to look books up by ISBN
});
const lookup = createIndexedAwardLookup(source); // reads the files once, on first use
```

`forBook` matches:

- `ids.librarything`: the LibraryThing work code. Always available.
- `isbn`: only with `worksToIsbnPath`. Without it, entries have no ISBNs.
- `title`: never. The awards feed carries work codes, not titles.

So without the ISBN feed, match through another source. Wikidata reports a work's LibraryThing ID (P1085) for
about 42% of award works, and `createAwardSocket` hands it to this source: a title or ISBN found on Wikidata then
matches here too.

## Data model

`awards.xml`: root `<awardslist>`, one `<award id>` per award.

| Feed element                        | `AwardEntry` field                           | Notes                                                             |
| ----------------------------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| `award@id`                          | `award.id`                                   |                                                                   |
| `award/name`                        | `award.name`                                 |                                                                   |
| `award/names/name/wording`          | `award.aliases`                              | Other names, minus the primary name                               |
| `award/awardtype`                   | `award.type`                                 | `Awards`, `Distinctions` or `Notable Lists`                       |
| `award/url`                         | `award.url`                                  |                                                                   |
| `award/works/work/workcode`         | `workId`                                     | The LibraryThing work ID. `work@id` is only the award-work record |
| `work/stages/stage/name`            | `stages[].label`                             | Free text; mapped by `awardStage`                                 |
| `work/result`                       | `stages[].label` when the work has no stages | `Won` or `Nominated`                                              |
| `work/category`                     | `category`                                   | Plain text                                                        |
| `work/year`, else `award/awarddate` | `year`                                       | `awarddate` is set only for awards given once                     |
| `work/orderstring`                  | `rank`                                       | Position in a ranked list                                         |
| `work/workcode`                     | `workIds.librarything`                       | Lets other sources match the same work                            |

`works_to_isbn.xml`: root `<works>`, `<work workcode>` with `<isbns><isbn count>`. ISBNs are in shortest form
(ISBN-10 for 978 ISBNs) and are converted to ISBN-13.

## Quirks in real data

- **Notable lists mark every work `Won`.** That means "on the list", not "winner", so works on a `Notable Lists`
  award get no stage. Their order is in `rank`.
- **Stage labels vary**: Winner, Shortlist, Finalist, Nominee, Honorable Mention, Runner-Up, Special Recognition,
  Distinguished Honors. Finalist maps to `shortlist`; the honors map to `other`. The public sample has no
  longlist entries.
- **A winner usually also carries `Shortlist`** in the same work, so it matches both stages.
- **`uncertain="true"` ISBNs** are split across two works, usually in error. The documentation advises skipping
  them, and the reader does.
- **Work codes can change** as LibraryThing merges works. Re-read both feeds together after a refresh.
- The ISBN feed covers every work LibraryThing knows. The reader keeps only works that appear in an award, so
  memory stays proportional to the awards file.

## Failure modes

- Malformed XML throws from the parser with the file name; nothing is returned for that file.
- An award without an id or name throws. The feed documents both as required.
- `createIndexedAwardLookup` retries the read on the next lookup if the first read failed.

## Testing

- Fixtures: `test/awards/fixtures/librarything-awards.xml` and `librarything-works-to-isbn.xml`, trimmed from the
  public samples. Each file's first comment names its source.
- To check a change against the whole sample, download it into a scratch directory and read it with
  `readLibraryThingAwards`; it holds 50 awards and 4,528 entries.
