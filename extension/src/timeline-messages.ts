/** Tags the page-world capture script puts on its `window.postMessage` posts. */
export const TIMELINE_POST_SOURCE = "libby-shelf-timeline";
/** Type of the message the relay sends to the service worker. */
export const TIMELINE_MESSAGE_TYPE = "libby-timeline-capture";
/** `chrome.storage.local` key of the saved timeline. */
export const TIMELINE_KEY = "libbyTimeline";
/** The timeline page; loading it makes Libby deliver the timeline data. */
export const TIMELINE_URL = "https://libbyapp.com/timeline/all,loans,all";
