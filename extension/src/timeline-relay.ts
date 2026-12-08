import { findTimelineEntries, type TimelineEntry } from "../../src/libby/libby-timeline.ts";
import { readTimelineStorage, timelineFromTexts } from "../../src/libby/timeline-page.ts";
import { TIMELINE_MESSAGE_TYPE, TIMELINE_POST_SOURCE } from "./timeline-messages.ts";

// Runs in the extension's isolated world on libbyapp.com. Libby's timeline has no API, so it is read from the
// signed-in page two ways: entries the page-world capture script (`public/timeline-capture.js`) sees in the page's
// responses, and entries in the page's own storage, which a content script shares with the page.

/** Delay after load before storage is read, so Libby has written what it loaded. */
const STORAGE_READ_DELAY_MS = 3_000;

/** Use this function to hand checked `entries` to the service worker, which merges and saves them. */
function forward(entries: TimelineEntry[]) {
  if (entries.length) chrome.runtime.sendMessage({ type: TIMELINE_MESSAGE_TYPE, entries }).catch(() => undefined);
}

// The page can post these messages too, so the text is parsed and checked here and only timeline entries are sent.
window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const data: unknown = event.data;
  if (typeof data !== "object" || data === null || (data as { source?: unknown }).source !== TIMELINE_POST_SOURCE)
    return;
  const text = (data as { text?: unknown }).text;
  if (typeof text !== "string") return;
  try {
    forward(findTimelineEntries(JSON.parse(text)));
  } catch {
    // Not JSON.
  }
});

window.addEventListener("load", () => {
  setTimeout(() => {
    readTimelineStorage()
      .then((texts) => forward(timelineFromTexts(texts)))
      .catch(() => undefined);
  }, STORAGE_READ_DELAY_MS);
});
