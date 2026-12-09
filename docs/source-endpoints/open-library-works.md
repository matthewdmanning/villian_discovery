# Open Library Works

- **Endpoint:** `GET https://openlibrary.org/works/{work_id}.json` (for example, `OL45804W`).
- **Resource:** One work's JSON metadata, including `subjects` when recorded. Edition-specific details are separate.
- **Quota:** Not verified: the Open Library docs were unreachable when checked.
- **Documentation:** [Open Library Works API](https://openlibrary.org/dev/docs/api/books#works-api).
- **Status:** Reference only; no client in this repo calls this endpoint. The repo reads only `editions.json` and `ratings.json` of a work.
