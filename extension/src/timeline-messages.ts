/** Tags the page-world capture script puts on its `window.postMessage` posts; `public/timeline-capture.js` repeats it. */
export const TIMELINE_POST_SOURCE = "libby-shelf-timeline";
/** Type of the message the relay sends to the service worker. */
export const TIMELINE_MESSAGE_TYPE = "libby-timeline-capture";
/** `chrome.storage.local` key of the saved timeline. */
export const TIMELINE_KEY = "libbyTimeline";
/** The timeline page; loading it is assumed to make Libby load and store its timeline. */
export const TIMELINE_URL = "https://libbyapp.com/shelf/timeline/all,loans,all";

/** Use this function to recognize the relay's message to the service worker; `entries` is still unchecked. */
export function isTimelineMessage(message: unknown): message is { type: string; entries: unknown } {
  return (
    typeof message === "object" && message !== null && (message as { type?: unknown }).type === TIMELINE_MESSAGE_TYPE
  );
}
