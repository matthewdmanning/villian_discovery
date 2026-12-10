# Changelog

## Unreleased

- Added a Chrome extension with no interface of its own. It sends the Libby session and timeline to the local server at `http://127.0.0.1:8787` and pastes reviews into Fable. It checks that the port answers as libby-shelf before it sends private data, and it moves drafts, settings and shelf history kept by earlier versions to the server.
- Added Shelf tabs for checked-out, held, and returned titles.
- Combined Search and Tags into one Search screen with a tag picker, `title:`/`author:` fields, and typo-tolerant title and author matching.
- Added public book metadata (Open Library, then Google Books) behind one interface to resolve and check ISBNs from Libby and Fable: Search shows what an ISBN resolves to, and sync matches a loan to the Fable copy of the same work in another edition.
- Made Sync the first screen and reworked its Shelf: author, narrators and days left under each title, Open in Fable, a review box with Post to Fable, past checkouts from Libby's Borrowed tag, yellow only for unsynced books, and a **Gather data** button in place of Preview changes. Phones wrap a book's fields under its title instead of scrolling sideways.
- Simplified navigation (#33): removed the Connect Libby screen and its `/api/login` routes (use `libby-shelf login`), hid Book list, deprecated Rules, and moved Library cards into Sync's Settings tab. Audiobook player tags accept emoji.
- Sync can add missing Libby loans to Fable's Currently Reading list and shows which changes succeeded or failed.
- `npm run build` builds the library, UI, and extension; `npm run live` builds only the library and UI.
- The local server answers API requests only for loopback host names, which blocks DNS rebinding.
