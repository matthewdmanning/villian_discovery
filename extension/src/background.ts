import { findTimelineEntries, mergeTimeline } from "../../src/libby/libby-timeline.ts";
import { TIMELINE_KEY, TIMELINE_MESSAGE_TYPE } from "./timeline-messages.ts";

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

// Merge timeline captures one at a time so two captures never overwrite each other.
let merging: Promise<unknown> = Promise.resolve();

chrome.runtime.onMessage.addListener((message: unknown, sender) => {
  if (typeof message !== "object" || message === null) return;
  if ((message as { type?: unknown }).type !== TIMELINE_MESSAGE_TYPE) return;
  if (sender.id !== chrome.runtime.id || !sender.tab?.url?.startsWith("https://libbyapp.com/")) return;
  const entries = findTimelineEntries((message as { entries?: unknown }).entries);
  if (!entries.length) return;
  merging = merging.then(async () => {
    const stored = (await chrome.storage.local.get(TIMELINE_KEY))[TIMELINE_KEY];
    await chrome.storage.local.set({ [TIMELINE_KEY]: mergeTimeline(stored, entries) });
  });
});
