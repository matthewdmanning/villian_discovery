chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

// Earlier versions registered a page-world network capture script; the timeline now comes from Libby's export.
chrome.runtime.onInstalled.addListener(() =>
  chrome.scripting.unregisterContentScripts({ ids: ["libby-timeline-capture"] }).catch(() => undefined),
);
