# Libby Shelf Chrome extension

Build with `npm install` and `npm run build` in this directory. In `chrome://extensions`, enable Developer mode and load `extension/dist` as an unpacked extension. After a rebuild, the extension reloads itself the next time the local app loads.

The extension has no user interface. The local server and its web UI are the only interface. Keep a signed-in Libby tab open and start the local server; when its UI loads, the bridge makes one bounded attempt to export the browser timeline and upload its validated entries to `http://127.0.0.1:8787/api/timeline/import`. The extension action remains an explicit retry.

The extension reads the Libby session from the open Libby tab and uses Libby’s own timeline export. Its local timeline cache remains scoped to that signed-in account. The bridge sends the local server the Libby identity token, so the server can read Libby as that account, and the timeline entries. The share URL never leaves the extension, and nothing goes beyond the local server. The server owns provider credentials, data routes, and the request gateway.

Before it sends anything private, the extension asks the process on port 8787 for `/api/status` and proceeds only when it answers `app: "libby-shelf"`. This stops data going to another program that happens to use the port; it cannot stop a program built to imitate libby-shelf. The requests run in the extension's isolated world, so the page's own scripts cannot read them. A page load without a signed-in Libby tab does nothing; only the action click reports that a Libby tab is missing. When no local app tab is open, a transfer opens one in the background; a failure report never does. Failures also go to the server's log.

The extension works only with the server at `http://127.0.0.1:8787`. Open the app at that address, not `localhost`, and leave `LIBBY_SHELF_PORT` unset; a server on any other address or port gets no timeline and no Fable handoff.

On each transfer the bridge also merges retained legacy data into the server: review drafts, sync settings, and pending shelf history. Existing server records win, the original Chrome storage is retained, and notices appear on the extension action. A migration failure never holds back the timeline upload; the next transfer retries. Shelf history is matched to the server's own Libby account, so history from a different account stays in the browser until a matching server account exists.

The local UI can hand a review to the extension to paste into a Fable book page. The content script accepts only exact-origin messages from the local UI page, acknowledges them at once, and answers with the delivery result once Fable has loaded (up to about 30 seconds). Nothing is submitted on Fable.

The timeline export automation is unverified against a live Libby session.
