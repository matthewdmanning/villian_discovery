# Libby Shelf Chrome extension

Build with `npm install` and `npm run build` in this directory. In `chrome://extensions`, enable Developer mode and load `extension/dist` as an unpacked extension. After rebuilding, reload it on that page.

The extension has no user interface. The local server and its web UI are the only interface. Keep a signed-in Libby tab open and start the local server; when its UI loads, the bridge makes one bounded attempt to export the browser timeline and upload its validated entries to `http://127.0.0.1:8787/api/timeline/import`. The extension action remains an explicit retry.

The extension reads the Libby session from the open Libby tab and uses Libby’s own timeline export. Its local timeline cache remains scoped to that signed-in account; only timeline entries cross the loopback bridge. The identity token and share URL never leave the extension. The server owns provider credentials, data routes, and the request gateway.

Before it sends anything private, the extension asks the process on port 8787 for `/api/status` and proceeds only when it answers `app: "libby-shelf"`. A page load without a signed-in Libby tab does nothing; only the action click reports that a Libby tab is missing.

On each transfer the bridge also merges retained legacy data into the server: review drafts, sync settings, and pending shelf history. Existing server records win, the original Chrome storage is retained, and notices appear on the extension action. A migration failure never holds back the timeline upload; the next transfer retries. Shelf history is matched to the server's own Libby account, so history from a different account stays in the browser until a matching server account exists.

The local UI can hand a review to the extension to paste into a Fable book page. The content script accepts only exact-origin messages from the local UI page, acknowledges them at once, and answers with the delivery result once Fable has loaded (up to about 30 seconds). Nothing is submitted on Fable.

The timeline export automation is unverified against a live Libby session.
