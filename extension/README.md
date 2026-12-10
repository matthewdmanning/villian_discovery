# Libby Shelf Chrome extension

Build with `npm install` and `npm run build` in this directory. In `chrome://extensions`, enable Developer mode and load `extension/dist` as an unpacked extension. After rebuilding, reload it on that page.

The extension has no user interface. The local server and its web UI are the only interface. Keep a signed-in Libby tab open and start the local server; when its UI loads, the bridge makes one bounded attempt to export the browser timeline and upload its validated entries to `http://127.0.0.1:8787/api/timeline/import`. The extension action remains an explicit retry.

The extension reads the Libby session from the open Libby tab and uses Libby’s own timeline export. Its local timeline cache remains scoped to that signed-in account; only timeline entries cross the loopback bridge. The identity token and share URL never leave the extension. The server owns provider credentials, data routes, and the request gateway.

When the local UI tab loads, the bridge makes one guarded attempt to merge valid legacy review drafts and sync settings into the server. Existing server records win, the original Chrome storage is retained, and a migration failure is shown on the extension action.

The timeline export automation is unverified against a live Libby session. Browser-only session and timeline modules remain in `src/` for the service-worker bridge; they are not bundled as a screen.
Fable session and review handoff helpers remain source-only until the local UI has a safe, exact-origin message boundary for invoking them.
