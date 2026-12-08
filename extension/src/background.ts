import { findTimelineEntries, mergeTimeline } from "../../src/libby/libby-timeline.ts";
import { isTimelineMessage, TIMELINE_KEY } from "./timeline-messages.ts";

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

const CAPTURE_SCRIPT_ID = "libby-timeline-capture";

/** Use this function to register the page-world capture script; `replace` refreshes it after an update. */
async function registerCapture(replace: boolean) {
  const [existing] = await chrome.scripting.getRegisteredContentScripts({ ids: [CAPTURE_SCRIPT_ID] });
  if (existing && !replace) return;
  if (existing) await chrome.scripting.unregisterContentScripts({ ids: [CAPTURE_SCRIPT_ID] });
  await chrome.scripting.registerContentScripts([
    {
      id: CAPTURE_SCRIPT_ID,
      matches: ["https://libbyapp.com/*"],
      js: ["timeline-capture.js"],
      runAt: "document_start",
      world: "MAIN",
      persistAcrossSessions: true,
    },
  ]);
}

chrome.runtime.onInstalled.addListener(() => registerCapture(true).catch(console.error));
registerCapture(false).catch(console.error);

// Merge timeline captures one at a time so two captures never overwrite each other. A failed merge is logged and
// the queue continues; otherwise one rejection would skip every later capture until the worker restarts.
let merging = Promise.resolve();

chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  if (!isTimelineMessage(message)) return;
  if (sender.id !== chrome.runtime.id || !sender.tab?.url?.startsWith("https://libbyapp.com/")) return;
  const entries = findTimelineEntries(message.entries);
  if (!entries.length) return;
  merging = merging
    .then(async () => {
      const stored = (await chrome.storage.local.get(TIMELINE_KEY))[TIMELINE_KEY];
      await chrome.storage.local.set({ [TIMELINE_KEY]: mergeTimeline(stored, entries) });
    })
    .catch(console.error);
});
