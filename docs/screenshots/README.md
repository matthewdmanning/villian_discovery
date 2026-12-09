# UI screenshots

Demo data (`npm run dev --prefix ui -- --mode demo`), 2× scale. Desktop 1280×900; phone 390×844. Shelf's populated states use sample data the script injects; the demo has no Libby shelf.

To regenerate, start the UI dev server, then run `node scripts/ui-screenshots.mjs` from the repository root. It accepts the same `BROWSER_EXECUTABLE_PATH` and `BROWSER_CHANNEL` options as `npm run test:ui` and replaces this folder's PNGs.

## Sync

**Sync › Shelf: loans with progress, days left, past checkouts**

![Sync › Shelf: loans with progress, days left, past checkouts](sync-shelf.png)

**Sync › Shelf: a loan opened, with its Fable review box**

![Sync › Shelf: a loan opened, with its Fable review box](sync-shelf-review.png)

**Sync › Library: every compared book, Libby and Fable side by side**

![Sync › Library: every compared book, Libby and Fable side by side](sync-library.png)

**Sync › Settings: sync settings and Library cards with priority**

![Sync › Settings: sync settings and Library cards with priority](sync-settings.png)

**Sync › Shelf: a removal selected and confirmed before Apply**

![Sync › Shelf: a removal selected and confirmed before Apply](sync-removal-review.png)

**Sync: result after Apply**

![Sync: result after Apply](sync-applied.png)

**Sync: a failed comparison keeps the previous result**

![Sync: a failed comparison keeps the previous result](sync-error.png)

**Sync › Settings: cards failed to load, with Retry**

![Sync › Settings: cards failed to load, with Retry](sync-cards-error.png)

**Sync › Settings: no library cards yet**

![Sync › Settings: no library cards yet](sync-cards-empty.png)

## Shelf

**Shelf: demo mode has no Libby shelf**

![Shelf: demo mode has no Libby shelf](shelf-demo.png)

**Shelf › Checked out (sample data)**

![Shelf › Checked out (sample data)](shelf-checked-out.png)

**Shelf › Holds (sample data)**

![Shelf › Holds (sample data)](shelf-holds.png)

## Search

**Search: tagged books when Search opens**

![Search: tagged books when Search opens](search-tagged.png)

**Search: tag picker**

![Search: tag picker](search-tag-picker.png)

**Search: filtered by the Want to read tag**

![Search: filtered by the Want to read tag](search-tag-filter.png)

**Search: catalog results, one title opened to its editions and libraries**

![Search: catalog results, one title opened to its editions and libraries](search-catalog.png)

## Audiobook player

**Audiobook player: bookmark with emoji tags and the tag menu**

![Audiobook player: bookmark with emoji tags and the tag menu](player.png)

## Dark theme

**Sync › Shelf in the dark theme**

![Sync › Shelf in the dark theme](sync-shelf-dark.png)

## Phone

**Phone: Sync with the bottom navigation**

![Phone: Sync with the bottom navigation](phone-sync.png)

**Phone: Library cards in Sync › Settings**

![Phone: Library cards in Sync › Settings](phone-sync-cards.png)

**Phone: Search**

![Phone: Search](phone-search.png)

**Phone: Audiobook player**

![Phone: Audiobook player](phone-player.png)

**Phone: full-screen bookmarks sheet**

![Phone: full-screen bookmarks sheet](phone-bookmarks.png)
