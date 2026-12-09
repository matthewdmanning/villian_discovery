# Libby Shelf Chrome extension

Build with `npm install` and `npm run build` in this directory. In `chrome://extensions`, enable Developer mode and load `extension/dist` as an unpacked extension. After rebuilding, reload it on that page.

Keep a signed-in Libby tab open. Open Libby Shelf from Chrome's Extensions menu and choose **Open app** to use the full interface with the extension's connections. Search and run use the signed-in Libby account; run follows the app's dry-run setting and can borrow or place holds when dry run is disabled.

The full app's **Awards** tab searches the unified award connector by name and filters books by award and stage. The extension currently has Wikidata available; the file-backed LibraryThing source requires a downloaded feed in the local server. Wikidata receives the award text entered in the search field.

The **Search** tab shows tagged titles from Libby. Add tags under Includes and Exclude to filter the list, and use Refresh to reload it. Text searches the library catalog, or narrows the tagged list when tags are selected. An ISBN resolves to its title and author through Open Library or Google Books (keyless), and sync checks whether a loan and a Fable book are editions of the same work. That is why the extension can reach `openlibrary.org` and `books.googleapis.com`; these services receive only the ISBN being checked.

The side panel opens on the Sync **Shelf** tab. It lists current checkouts with their Libby and Fable links and highlights books that need sync. Past checkouts from Libby's Borrowed tag follow the checkouts; previously observed loans with pending sync come last. The full app also shows holds.

The **Returned** history comes from Libby's timeline export. Libby keeps the timeline per device, so on the first Shelf read the extension opens the Timeline page in a background tab with your signed-in session and selects **Actions → Sync timeline** (skipped if Libby shows no such control). It then exports two filtered pages, loans (`libbyapp.com/shelf/timeline/all,loans,all`) and returns (`all,returns,all`), one at a time, by selecting **Actions → Export Timeline → Data (json)** and reading the JSON export from `share.libbyapp.com`. It closes each tab it opened. It finds the controls by visible text or ARIA label, because Libby's class names change between releases. The route's fields are year, activity and library, so a later refresh, after an hour, exports only the years since the previous update, such as `2026,returns,all`. The timeline is saved on this device (`chrome.storage.local`): title text and ID, author, ISBN, time and activity; new entries merge by title, time and activity. The export link is never stored. If no export can be read, Returned is shown as unavailable.

The export automation is unverified against a live Libby session.

**Post to Fable** reuses a fable.co tab (or opens one), waits for the book page, and pastes the review into its review box through `chrome.scripting`; it never submits. The review is copied first, so you can paste it yourself if the page has no box the extension recognizes.
Audiobook narrator credits appear on the Shelf and in expanded Search results when available from Libby or the OverDrive catalog.
