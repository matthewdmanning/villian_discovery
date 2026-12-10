# Libby timeline export evidence

This note records public source evidence for developers investigating timeline
retrieval. Libby offers the timeline only through the **Export Timeline** action
in a signed-in page; the browser extension automates it
(`extension/src/timeline-store.ts`).

- [LibbyToNotion's instructions](https://github.com/nanbhas/LibbyToNotion/blob/main/README.md#L46-L54)
  direct the user to select **Export Timeline** and **Data (json)** in Libby,
  then copy the resulting URL. They instruct the user to repeat the export as
  borrowing activity changes. This is a user-generated export, not evidence of
  a live timeline request.
- [Its retrieval code](https://github.com/nanbhas/LibbyToNotion/blob/main/lib/port_utils.py#L82-L96)
  opens that supplied URL with `urllib.request.urlopen` and parses the response
  as JSON. The code also accepts a local JSON file.
- [Its parser](https://github.com/nanbhas/LibbyToNotion/blob/main/lib/port_utils.py#L97-L114)
  reads the top-level `timeline` array and accesses each item's `activity`,
  `title.text`, `author`, `cover.format`, `cover.url`, and `timestamp`. It treats
  `isbn` as optional. These are fields the parser expects, not a complete or
  authoritative schema.
- [Personal Timeline's instructions](https://github.com/srynot4sale/fbresearch-personal-timeline)
  identify `https://libbyapp.com/timeline/activities` as a page for starting an
  export. This is a browser UI route, not evidence of a timeline API endpoint.
- [LibbyBookBackup's Selenium script](https://github.com/msmolkin/LibbyBookBackup/blob/master/using_code_interpreter/export_timeline.py)
  automates the page: it opens Timeline, uses the Actions control, selects
  Export Timeline and the Data option, then uses `requests.get` on the resulting
  URL. It also navigates to `/shelf/timeline/all,loans,all`. Its selectors and
  behavior have not been checked against the current Libby site.
- [Booklife's importer](https://github.com/andylbrummer/booklife-mcp/blob/e8d8c87252e68b6cb05282b66ebacb3115f0aff3/booklife-mcp/internal/history/import.go)
  independently uses HTTP GET on an existing share URL and parses `version`,
  `timeline`, `title.titleId`, `activity`, `timestamp`, and other fields.
- [A public export probe](https://github.com/shamrock84/shamrock84.github.io/blob/58620ab34f90d16ce368d9ec2d1757eb3533ecd9/scripts/probe-books.mjs)
  reports a successful JSON export GET without a session. It treats the share
  URL as a secret because possession grants access to the history. Its single
  observed export does not establish that a link refreshes automatically.

The sources do not establish the browser's internal request for generating an
export, a live timeline API, the current UI route, or a catalog response format.
No live browser traffic was captured for this note.

## Timeline filters and sync

- [Libby's help on filtering the Timeline](https://help.libbyapp.com/en-us/6194.htm)
  lists three filters: a year, an activity (loans, holds, returns or
  renewals) and a library. The Timeline route carries the same three fields in
  that order: `/shelf/timeline/all,loans,all` is every year, loans, every
  library. The probe above names its export
  `libbytimeline-all-loans.json`, which suggests the export follows the filter.
- The help page offers months only through "Jump to another month" below the
  year's graph, not as a filter, and no source shows a month or format field in
  the route. Format filters (books, audiobooks, magazines) are documented for
  tags, browsing and search, not the Timeline
  ([filtering by format](https://help.libbyapp.com/en-us/6064.htm)).
- LibbyBookBackup selects a "sync timeline" item in the Actions menu before it
  exports, and then retries several Actions control IDs, which suggests the
  control is re-rendered after a sync.
- Export entries, per the probe and Booklife: `version` and `timeline` at the
  top level; per entry `title {text, url, titleId}`, `author`, `publisher`,
  `isbn`, `timestamp` (epoch ms), `activity` (for example "Borrowed"),
  `details`, `library {text, url, key}` and `cover {format, url}`.
- The year and `returns` route values and the sync label come from these
  sources and the help page; they have not been checked against a live session.
