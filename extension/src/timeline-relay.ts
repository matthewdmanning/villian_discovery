import { findTimelineEntries } from "../../src/libby/libby-timeline.ts";
import { TIMELINE_MESSAGE_TYPE, TIMELINE_POST_SOURCE } from "./timeline-messages.ts";

// Runs in the extension's isolated world and forwards timeline entries from the page-world capture script
// (`public/timeline-capture.js`). The page can post these messages too, so the text is parsed and checked here
// and only timeline entries are forwarded.
window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const data: unknown = event.data;
  if (typeof data !== "object" || data === null || (data as { source?: unknown }).source !== TIMELINE_POST_SOURCE)
    return;
  const text = (data as { text?: unknown }).text;
  if (typeof text !== "string") return;
  let entries: ReturnType<typeof findTimelineEntries>;
  try {
    entries = findTimelineEntries(JSON.parse(text));
  } catch {
    return;
  }
  if (entries.length) chrome.runtime.sendMessage({ type: TIMELINE_MESSAGE_TYPE, entries }).catch(() => undefined);
});
