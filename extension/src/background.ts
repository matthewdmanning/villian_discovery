import { postToFable, type ReviewDelivery } from "./fable-review.ts";
import {
  isLocalUiUrl,
  type LegacyMigrationResult,
  migrateLegacyData,
  reportToLocalServer,
  sendLibbySession,
  syncTimeline,
} from "./server-bridge.ts";

const ACTION_TITLE = "Send Libby timeline to local server";
const FABLE_REVIEW_MAX_TEXT = 20_000;

interface FableReviewMessage {
  type: "fable-review";
  requestId: string;
  pageUrl: string;
  text: string;
}

interface FableReviewResult {
  ok: boolean;
  result?: ReviewDelivery;
  error?: string;
}

/** Use this function to report a bridge failure without exposing browser or account details. */
async function reportBridgeFailure(error: unknown) {
  const message = error instanceof Error ? error.message : "Sync failed";
  try {
    await chrome.action.setBadgeText({ text: "!" });
  } catch {
    // Keep reporting the transport failure when the action badge is unavailable.
  }
  try {
    await chrome.action.setTitle({ title: `Libby Shelf: ${message}` });
  } catch {
    // Keep the badge when the action title is unavailable.
  }
  console.warn("Could not send Libby timeline to the local server.", message);
  await reportToLocalServer(`[${RUNNING_BUNDLE}] failed: ${message}`);
}

const LOADER_URL = chrome.runtime.getURL("service-worker-loader.js");
// The bundle this worker runs; each build gives it a new hashed name, which the loader file on disk names.
const RUNNING_BUNDLE = import.meta.url.split("/").at(-1) ?? "";

/** Use this function to reload the extension when a rebuild replaced its files on disk; Chrome keeps running the old bundle until then. */
async function reloadIfRebuilt(): Promise<boolean> {
  const loader = await fetch(LOADER_URL, { cache: "no-store" })
    .then((response) => response.text())
    .catch(() => "");
  if (!loader || !RUNNING_BUNDLE || loader.includes(RUNNING_BUNDLE)) return false;
  chrome.runtime.reload();
  return true;
}

/** Use this function after a successful upload to clear the action's failure badge. */
async function clearBridgeBadge(migration?: LegacyMigrationResult) {
  try {
    await chrome.action.setBadgeText({ text: "" });
  } catch {
    // A missing badge API does not change the successful upload result.
  }
  try {
    const notices = [
      migration?.skippedReviews ? `${migration.skippedReviews} legacy review drafts kept on server` : "",
      migration?.settingsSkipped ? "existing server sync settings kept" : "",
      migration?.historySkipped ? "existing server shelf history kept" : "",
    ].filter(Boolean);
    await chrome.action.setTitle({ title: notices.length ? `Libby Shelf: ${notices.join("; ")}` : ACTION_TITLE });
  } catch {
    // A missing title API does not change the successful upload result.
  }
}

/** Use this function to give the local server the browser's Libby session, migrate retained extension data, and send the current browser timeline. */
async function transferTimeline() {
  await sendLibbySession();
  const migration = await migrateLegacyData();
  const result = await syncTimeline();
  return { migration, result };
}

let activeTransfer: ReturnType<typeof transferTimeline> | undefined;

/** Use this function to share one running transfer between triggers, so a tab load and a click never send twice. */
function transferTimelineOnce() {
  activeTransfer ??= transferTimeline().finally(() => {
    activeTransfer = undefined;
  });
  return activeTransfer;
}

/** Use this function to validate the bounded review message before it reaches a Fable tab. */
function isFableReviewMessage(value: unknown): value is FableReviewMessage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const message = value as Partial<FableReviewMessage>;
  return (
    message.type === "fable-review" &&
    typeof message.requestId === "string" &&
    message.requestId.length > 0 &&
    message.requestId.length <= 128 &&
    typeof message.pageUrl === "string" &&
    message.pageUrl.length > 0 &&
    message.pageUrl.length <= 2_048 &&
    typeof message.text === "string" &&
    message.text.trim().length > 0 &&
    message.text.length <= FABLE_REVIEW_MAX_TEXT
  );
}

/** Use this function to recognize only an exact Fable book URL for the browser handoff. */
function isFableBookPage(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.origin === "https://fable.co" && url.pathname.startsWith("/book/") && url.pathname.length > 6;
  } catch {
    return false;
  }
}

/** Use this function to handle one review request from the authorized localhost content script. */
async function handleFableReview(
  message: FableReviewMessage,
  sender: chrome.runtime.MessageSender,
): Promise<FableReviewResult> {
  if (!isLocalUiUrl(sender.tab?.url)) return { ok: false, error: "The local UI page is not authorized." };
  if (!isFableBookPage(message.pageUrl)) return { ok: false, error: "Not a Fable book page" };
  try {
    return { ok: true, result: await postToFable(message.pageUrl, message.text) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not open Fable." };
  }
}

/** Use this function for every trigger: run one transfer, then show and log its outcome. Returns the upload result, or undefined on failure. */
async function runTransfer() {
  try {
    const { migration, result } = await transferTimelineOnce();
    await clearBridgeBadge(migration);
    await reportToLocalServer(`[${RUNNING_BUNDLE}] sent ${result.count} timeline entries`);
    return result;
  } catch (error) {
    await reportBridgeFailure(error);
    return undefined;
  }
}

chrome.action.onClicked.addListener(() => {
  void runTransfer();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.type === "fable-review") {
    if (!isFableReviewMessage(message)) return;
    void handleFableReview(message, sender).then((result) => sendResponse({ ...result, requestId: message.requestId }));
    return true;
  }
  if (message?.type !== "sync-timeline") return;
  void runTransfer().then((result) =>
    sendResponse(result ? { ok: true, result } : { ok: false, error: "Sync failed" }),
  );
  return true;
});

const autoSyncedTabs = new Set<number>();

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "loading") {
    autoSyncedTabs.delete(tabId);
    return;
  }
  if (changeInfo.status !== "complete" || !isLocalUiUrl(tab.url) || autoSyncedTabs.has(tabId)) return;
  autoSyncedTabs.add(tabId);
  // A rebuilt extension reloads first; the reload then runs the transfer from `onInstalled`.
  void reloadIfRebuilt().then((reloaded) => (reloaded ? undefined : runTransfer()));
});

chrome.tabs.onRemoved.addListener((tabId) => autoSyncedTabs.delete(tabId));

// Earlier versions registered a page-world network capture script; the timeline now comes from Libby's export.
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  try {
    await chrome.scripting.unregisterContentScripts({ ids: ["libby-timeline-capture"] });
  } catch {
    // Older installations may not have registered this script.
  }
  if (reason === "update") await runTransfer();
});
