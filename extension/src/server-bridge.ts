import type { TimelineEntry } from "../../src/libby/libby-timeline.ts";
import { parseReviewDrafts, type ReviewDrafts } from "../../src/reviews/review-io.ts";
import { SyncSettingsSchema } from "../../src/sync/sync-config.ts";
import { libbyClient } from "./libby-session.ts";
import { LOCAL_SERVER_APP, LOCAL_SERVER_URL } from "./local-protocol.ts";
import { timelineAccount, timelineForShelf, timelineProblem } from "./timeline-store.ts";

export { LOCAL_SERVER_URL };

/** Set once every legacy part has been settled; installations that finished migrating before parts were tracked have it. */
const LEGACY_MIGRATION_KEY = "serverBridgeMigrationV1";
/** One marker per legacy part, so a part the server could not take yet is retried without repeating the others. */
const LEGACY_PART_KEYS = {
  reviews: "serverBridgeMigrationV1:reviews",
  settings: "serverBridgeMigrationV1:settings",
  history: "serverBridgeMigrationV1:history",
} as const;

/** Thrown when the browser has no signed-in Libby session to hand over, which a page-load trigger treats as nothing to do. */
export class NoLibbySessionError extends Error {
  constructor() {
    super("Open a signed-in Libby tab first.");
    this.name = "NoLibbySessionError";
  }
}

interface TimelineImportResult {
  count: number;
  updatedAt: number;
}

type TimelineUploader = (entries: readonly TimelineEntry[]) => Promise<TimelineImportResult>;

interface PageUploadResult {
  ok: boolean;
  result?: TimelineImportResult;
  error?: string;
}

interface LegacyBridgeData {
  reviews: ReviewDrafts;
  settings?: Record<string, unknown>;
  histories: Record<string, unknown>;
}

export interface LegacyMigrationResult {
  importedReviews: number;
  skippedReviews: number;
  migratedSettings: boolean;
  settingsSkipped: boolean;
  migratedHistory: boolean;
  historySkipped: boolean;
  /** The server holds no Libby account that matches the retained history, so it stays in the browser for a later try. */
  historyPending: boolean;
}

interface PageMigrationResult {
  ok: boolean;
  result?: LegacyMigrationResult;
  error?: string;
}

/** Use this function in the local UI tab to post validated timeline data through its same-origin server connection. */
async function postTimelineOnLocalPage(origin: string, entries: readonly TimelineEntry[]): Promise<PageUploadResult> {
  if (location.origin !== origin) {
    return { ok: false, error: "The local server tab changed before upload." };
  }
  const response = await fetch("/api/timeline/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ timeline: entries }),
  });
  const result = (await response.json()) as TimelineImportResult & { error?: string };
  return response.ok
    ? { ok: true, result }
    : { ok: false, error: result.error ?? "Could not upload the Libby timeline." };
}

/** Use this function in the local UI tab to write one extension message to the local backend's log. */
async function postReportOnLocalPage(origin: string, message: string): Promise<{ ok: boolean }> {
  if (location.origin !== origin) return { ok: false };
  const response = await fetch("/api/extension/report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message }),
  });
  return { ok: response.ok };
}

/** Use this function to record an extension result in the local backend's log; a failed report is ignored. */
export async function reportToLocalServer(message: string): Promise<void> {
  await runOnLocalPage(postReportOnLocalPage, [message], "No local libby-shelf tab for the report.").catch(
    () => undefined,
  );
}

/** Use this function in the local UI tab to give the local backend the browser's Libby session through its same-origin connection. */
async function postSessionOnLocalPage(origin: string, identityToken: string): Promise<{ ok: boolean; error?: string }> {
  if (location.origin !== origin) {
    return { ok: false, error: "The local server tab changed before the Libby session was sent." };
  }
  const response = await fetch("/api/libby/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identityToken }),
  });
  if (response.ok) return { ok: true };
  const result = (await response.json().catch(() => ({}))) as { error?: string };
  return { ok: false, error: result.error ?? "Could not send the Libby session." };
}

/** Use this function in the local UI tab to merge legacy extension data without replacing server-owned records. */
async function migrateLegacyOnLocalPage(origin: string, legacy: LegacyBridgeData): Promise<PageMigrationResult> {
  if (location.origin !== origin) {
    return { ok: false, error: "The local server tab changed before migration." };
  }
  let importedReviews = 0;
  let skippedReviews = 0;
  if (Object.keys(legacy.reviews).length) {
    const response = await fetch("/api/reviews/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ drafts: legacy.reviews }),
    });
    const result = (await response.json()) as { imported?: unknown; skipped?: unknown; error?: string };
    if (!response.ok) return { ok: false, error: result.error ?? "Could not migrate review drafts." };
    if (!Array.isArray(result.imported) || !Array.isArray(result.skipped))
      return { ok: false, error: "The local server returned an invalid review result." };
    importedReviews = result.imported.length;
    skippedReviews = result.skipped.length;
  }
  let migratedSettings = false;
  let settingsSkipped = false;
  if (legacy.settings) {
    const saved = await fetch("/api/sync/settings/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(legacy.settings),
    });
    const result = (await saved.json()) as { imported?: unknown; error?: string };
    if (!saved.ok) return { ok: false, error: result.error ?? "Could not migrate sync settings." };
    if (typeof result.imported !== "boolean")
      return { ok: false, error: "The local server returned an invalid settings result." };
    migratedSettings = result.imported;
    settingsSkipped = !result.imported;
  }
  let migratedHistory = false;
  let historySkipped = false;
  let historyPending = false;
  if (Object.keys(legacy.histories).length) {
    const response = await fetch("/api/sync/history/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ histories: legacy.histories }),
    });
    const result = (await response.json()) as { imported?: unknown; skipped?: unknown; error?: string };
    if (!response.ok) return { ok: false, error: result.error ?? "Could not migrate sync history." };
    if (typeof result.imported !== "boolean" || typeof result.skipped !== "boolean")
      return { ok: false, error: "The local server returned an invalid history result." };
    migratedHistory = result.imported;
    historySkipped = result.skipped;
    // Neither imported nor skipped: no retained history belongs to the server's Libby account, so keep it for later.
    historyPending = !result.imported && !result.skipped;
  }
  return {
    ok: true,
    result: {
      importedReviews,
      skippedReviews,
      migratedSettings,
      settingsSkipped,
      migratedHistory,
      historySkipped,
      historyPending,
    },
  };
}

/** Use this function to wait until the selected local UI tab is ready to execute a same-origin upload. */
async function waitForLocalPage(tabId: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      if (error) reject(error);
      else resolve();
    };
    const onUpdated = (id: number, change: { status?: string }, tab: chrome.tabs.Tab) => {
      if (id === tabId && change.status === "complete" && isLocalUiUrl(tab.url)) finish();
    };
    const timer = setTimeout(() => finish(new Error("The local libby-shelf tab did not finish loading.")), 15_000);
    chrome.tabs.onUpdated.addListener(onUpdated);
    // The tab can finish loading before the listener is added.
    chrome.tabs.get(tabId).then(
      (tab) => tab.status === "complete" && isLocalUiUrl(tab.url) && finish(),
      () => finish(new Error("The local libby-shelf tab was closed.")),
    );
  });
}

/** Use this function in the local UI tab to confirm the process on the port is libby-shelf before anything private is sent to it. */
async function checkLocalServer(origin: string, app: string): Promise<{ ok: boolean }> {
  if (location.origin !== origin) return { ok: false };
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    const status = (await response.json()) as { app?: unknown };
    return { ok: response.ok && status.app === app };
  } catch {
    return { ok: false };
  }
}

/** Use this function to run one self-contained function in the local UI tab, so its requests carry that page's origin. The tab must first prove it is libby-shelf; `func` receives the origin as its first argument. */
async function runOnLocalPage<Args extends unknown[], Result>(
  func: (origin: string, ...args: Args) => Promise<Result>,
  args: Args,
  missingTabMessage: string,
): Promise<Result | undefined> {
  const tabs = await chrome.tabs.query({ url: `${LOCAL_SERVER_URL}/*` });
  // A tab opened a moment ago has no committed URL yet; reuse it instead of opening another.
  const loading = (await chrome.tabs.query({ status: "loading" })).find(
    (candidate) => candidate.id !== undefined && isLocalUiUrl(candidate.pendingUrl),
  );
  // Open the app in the background when no tab shows it, so the user never has to.
  const tab =
    tabs.find((candidate) => candidate.id !== undefined && isLocalUiUrl(candidate.url)) ??
    loading ??
    (await chrome.tabs.create({ url: `${LOCAL_SERVER_URL}/`, active: false }));
  if (tab?.id === undefined) throw new Error(missingTabMessage);
  if (tab.status !== "complete") await waitForLocalPage(tab.id);
  const [check] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "MAIN",
    func: checkLocalServer,
    args: [LOCAL_SERVER_URL, LOCAL_SERVER_APP],
  });
  if (!check?.result?.ok) throw new Error("The process on port 8787 is not libby-shelf, so nothing was sent to it.");
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "MAIN",
    func,
    args: [LOCAL_SERVER_URL, ...args] as [string, ...Args],
  });
  return injection?.result as Result | undefined;
}

/** Use this function to give the local backend the signed-in Libby session; Libby works only through this browser's session. */
export async function sendLibbySession(): Promise<void> {
  const client = await libbyClient();
  if (!client?.identityToken) throw new NoLibbySessionError();
  const result = await runOnLocalPage(
    postSessionOnLocalPage,
    [client.identityToken],
    "Open the local libby-shelf tab before sending the Libby session.",
  );
  if (!result?.ok) throw new Error(result?.error ?? "Could not send the Libby session.");
}

/** Use this function to recognize only the local server's UI page, never an API path or another loopback service. */
export function isLocalUiUrl(raw: string | undefined): boolean {
  try {
    const url = new URL(raw ?? "");
    return url.origin === LOCAL_SERVER_URL && !url.pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

/** Use this function to read the legacy drafts, settings and history not yet settled, without removing or rewriting the extension's storage. */
async function legacyBridgeData(): Promise<LegacyBridgeData | undefined> {
  const stored = await chrome.storage.local.get(null);
  if (stored[LEGACY_MIGRATION_KEY] === true) return undefined;
  let reviews: ReviewDrafts = {};
  if (stored[LEGACY_PART_KEYS.reviews] !== true) {
    try {
      reviews = parseReviewDrafts(stored.reviewDrafts ?? {});
    } catch {
      // Malformed legacy storage stays untouched; none of its drafts migrate.
    }
  }
  let settings: Record<string, unknown> | undefined;
  if (stored[LEGACY_PART_KEYS.settings] !== true) {
    try {
      if (
        stored.syncSettings &&
        typeof stored.syncSettings === "object" &&
        !Array.isArray(stored.syncSettings) &&
        Object.keys(stored.syncSettings).length
      ) {
        settings = SyncSettingsSchema.partial().strict().parse(stored.syncSettings);
      }
    } catch {
      // Keep malformed legacy storage untouched rather than replacing it with defaults.
    }
  }
  const histories =
    stored[LEGACY_PART_KEYS.history] === true
      ? {}
      : Object.fromEntries(Object.entries(stored).filter(([key]) => key.startsWith("pendingShelf:")));
  if (!Object.keys(reviews).length && !settings && !Object.keys(histories).length) return undefined;
  return { reviews, ...(settings ? { settings } : {}), histories };
}

const NO_MIGRATION: LegacyMigrationResult = {
  importedReviews: 0,
  skippedReviews: 0,
  migratedSettings: false,
  settingsSkipped: false,
  migratedHistory: false,
  historySkipped: false,
  historyPending: false,
};

/** Use this function to migrate valid extension drafts, settings and history through the local UI without requiring Libby sign-in in the page. History that matches no server account is retried on a later transfer. */
export async function migrateLegacyData(): Promise<LegacyMigrationResult> {
  const legacy = await legacyBridgeData();
  if (!legacy) return NO_MIGRATION;
  const result = await runOnLocalPage(
    migrateLegacyOnLocalPage,
    [legacy],
    "Open the local libby-shelf tab before migrating extension data.",
  );
  if (!result?.ok) throw new Error(result?.error ?? "Could not migrate extension data.");
  if (!result.result) throw new Error("The local server returned no migration result.");
  const settled: Record<string, boolean> = {
    [LEGACY_PART_KEYS.reviews]: true,
    [LEGACY_PART_KEYS.settings]: true,
  };
  if (!result.result.historyPending) {
    settled[LEGACY_PART_KEYS.history] = true;
    settled[LEGACY_MIGRATION_KEY] = true;
  }
  await chrome.storage.local.set(settled);
  return result.result;
}

/** Use this function when the extension has browser-only timeline data to upload to the local server. */
export async function uploadTimeline(
  entries: readonly TimelineEntry[],
  upload: TimelineUploader = uploadTimelineOnLocalPage,
): Promise<TimelineImportResult> {
  const result = await upload(entries);
  if (!Number.isInteger(result.count) || !Number.isFinite(result.updatedAt))
    throw new Error("The local server returned an invalid timeline response.");
  return result;
}

/** Use this function to upload through the exact local UI tab, preserving the server's same-origin origin guard. */
async function uploadTimelineOnLocalPage(entries: readonly TimelineEntry[]): Promise<TimelineImportResult> {
  const result = await runOnLocalPage(
    postTimelineOnLocalPage,
    [entries],
    "Open the local libby-shelf tab before sending its timeline.",
  );
  if (!result?.ok) throw new Error(result?.error ?? "Could not upload the Libby timeline.");
  if (!result.result) throw new Error("The local server returned no timeline result.");
  return result.result;
}

/** Use this function when the extension action should capture the signed-in browser timeline and share it with the server. */
export async function syncTimeline(upload: TimelineUploader = uploadTimeline): Promise<TimelineImportResult> {
  const client = await libbyClient();
  if (!client?.identityToken) throw new NoLibbySessionError();
  const state = await client.sync();
  const account = await timelineAccount(client.identityToken, state);
  const saved = await timelineForShelf(account);
  if (!saved) throw new Error(`Could not export the Libby timeline: ${timelineProblem() || "unknown step"}`);
  return uploadTimeline(saved.entries, upload);
}
