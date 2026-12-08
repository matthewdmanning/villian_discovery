# Libby Shelf Chrome extension

Build with `npm install` and `npm run build` in this directory. In `chrome://extensions`, enable Developer mode and load `extension/dist` as an unpacked extension. After rebuilding, reload it on that page.

Keep a signed-in Libby tab open. Open Libby Shelf from Chrome's Extensions menu and choose **Open app** to use the full interface with the extension's connections. Search and run use the signed-in Libby account; run follows the app's dry-run setting and can borrow or place holds when dry run is disabled.

The **Search** tab shows tagged titles from Libby. Add tags under Includes and Exclude to filter the list, and use Refresh to reload it. Text searches the library catalog, or narrows the tagged list when tags are selected. An ISBN resolves to its title and author through Open Library or Google Books (keyless), and sync checks whether a loan and a Fable book are editions of the same work. That is why the extension can reach `openlibrary.org` and `books.googleapis.com`; these services receive only the ISBN being checked.

The side panel opens on the Sync **Shelf** tab. It lists current checkouts with their Libby and Fable links and highlights books that need sync. Past checkouts from Libby's Borrowed tag follow the checkouts; previously observed loans with pending sync come last. The full app also shows holds.

The **Returned** history comes from Libby's timeline. Libby's page delivers that data when it loads `libbyapp.com/timeline/all,loans,all`, and the timeline is stored per device rather than synced. On the first Shelf read the extension opens that page in a background tab with your signed-in session, saves the timeline entries it receives on this device (`chrome.storage.local`), and closes the tab. Later Shelf reads refresh it after an hour and merge new entries by title, time and activity. A capture that saves nothing is not retried for an hour. Only text and JSON responses are read, and only timeline-shaped ones from libbyapp.com are kept: title text and ID, author, ISBN, time and activity. Nothing is sent anywhere else. Libby has no timeline API, so without a captured timeline the Returned tab is unavailable. The local server's web app has no capture and always shows it as unavailable.

The capture is unverified against a live Libby session. It matches the data by shape, not by URL, and it does not use the timeline's date filter; each load delivers whatever the page delivers.

**Post to Fable** reuses a fable.co tab (or opens one), waits for the book page, and pastes the review into its review box through `chrome.scripting`; it never submits. The review is copied first, so you can paste it yourself if the page has no box the extension recognizes.
Audiobook narrator credits appear on the Shelf and in expanded Search results when available from Libby or the OverDrive catalog.
