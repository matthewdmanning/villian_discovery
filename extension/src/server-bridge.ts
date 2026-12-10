import type { TimelineEntry } from "../../src/libby/libby-timeline.ts";
import { parseReviewDrafts, type ReviewDrafts } from "../../src/reviews/review-io.ts";
import type { ApiContract, ApiRoute } from "../../src/shared/api-routes.ts";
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

type TimelineImportResult = ApiContract["POST /api/timeline/import"]["output"];

/** The routes the legacy migration posts to. Injected functions cannot use imports, so routes reach them as arguments. */
const MIGRATION_ROUTES = {
  reviews: "POST /api/reviews/import",
  settings: "POST /api/sync/settings/import",
  history: "POST /api/sync/history/import",
} as const satisfies Record<string, ApiRoute>;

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

type LegacyPart = "reviews" | "settings";

interface PageMigrationResult {
  ok: boolean;
  result?: LegacyMigrationResult;
  error?: string;
  /** The parts the server took before a later part failed, so a retry does not send them again. */
  settled?: LegacyPart[];
}

/** Use this function in the local UI tab to post validated timeline data through its same-origin server connection. */
async function postTimelineOnLocalPage(
  origin: string,
  route: ApiRoute,
  entries: readonly TimelineEntry[],
): Promise<PageUploadResult> {
  if (location.origin !== origin) {
    return { ok: false, error: "The local server tab changed before upload." };
  }
  const response = await fetch(`${origin}${route.split(" ")[1]}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ timeline: entries }),
  });
  const result = (await response.json()) as TimelineImportResult & { error?: string };
  return response.ok
    ? { ok: true, result }
    : { ok: false, error: result.error ?? "Could not upload the Libby timeline." };
}

/** Use this function in the local UI tab to write each extension message to the local backend's log, oldest first. */
async function postReportsOnLocalPage(origin: string, route: ApiRoute, messages: string[]): Promise<{ sent: number }> {
  if (location.origin !== origin) return { sent: 0 };
  let sent = 0;
  for (const message of messages) {
    const response = await fetch(`${origin}${route.split(" ")[1]}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message }),
    });
    if (!response.ok) break;
    sent += 1;
  }
  return { sent };
}

/** Use this function to log one transfer step to the worker's console. Never pass tokens or shelf data. */
export const logStep = (step: string) => console.info(`[libby-shelf] ${new Date().toISOString()} ${step}`);

// Reports not yet in the server's log. Session storage keeps them when Chrome stops the idle worker.
const UNSENT_KEY = "unsentReports";
const UNSENT_LIMIT = 20;

/** Use this function to read the reports still waiting to reach the server's log. */
async function unsentReports(): Promise<string[]> {
  return ((await chrome.storage.session.get(UNSENT_KEY))[UNSENT_KEY] as string[] | undefined) ?? [];
}

/** Use this function to record an extension result in the local backend's log; a report that cannot be sent waits for the next one, and no tab is opened just for it. */
export async function reportToLocalServer(message: string): Promise<void> {
  const waiting = [...(await unsentReports()), message].slice(-UNSENT_LIMIT);
  await chrome.storage.session.set({ [UNSENT_KEY]: waiting });
  const result = await runOnLocalPage(
    postReportsOnLocalPage,
    ["POST /api/extension/report", waiting],
    "No local libby-shelf tab for the report.",
    { open: false },
  ).catch((error: unknown) => {
    logStep(`report not sent: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  });
  if (result?.sent) await chrome.storage.session.set({ [UNSENT_KEY]: waiting.slice(result.sent) });
}

/** Use this function in the local UI tab to give the local backend the browser's Libby session through its same-origin connection. */
async function postSessionOnLocalPage(
  origin: string,
  route: ApiRoute,
  identityToken: string,
): Promise<{ ok: boolean; error?: string }> {
  if (location.origin !== origin) {
    return { ok: false, error: "The local server tab changed before the Libby session was sent." };
  }
  const response = await fetch(`${origin}${route.split(" ")[1]}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identityToken }),
  });
  if (response.ok) return { ok: true };
  const result = (await response.json().catch(() => ({}))) as { error?: string };
  return { ok: false, error: result.error ?? "Could not send the Libby session." };
}

/** Use this function in the local UI tab to merge legacy extension data without replacing server-owned records. */
async function migrateLegacyOnLocalPage(
  origin: string,
  routes: typeof MIGRATION_ROUTES,
  legacy: LegacyBridgeData,
): Promise<PageMigrationResult> {
  if (location.origin !== origin) {
    return { ok: false, error: "The local server tab changed before migration." };
  }
  const settled: LegacyPart[] = [];
  let importedReviews = 0;
  let skippedReviews = 0;
  if (Object.keys(legacy.reviews).length) {
    const response = await fetch(`${origin}${routes.reviews.split(" ")[1]}`, {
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
    settled.push("reviews");
  }
  let migratedSettings = false;
  let settingsSkipped = false;
  if (legacy.settings) {
    const saved = await fetch(`${origin}${routes.settings.split(" ")[1]}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(legacy.settings),
    });
    const result = (await saved.json()) as { imported?: unknown; error?: string };
    if (!saved.ok) return { ok: false, error: result.error ?? "Could not migrate sync settings.", settled };
    if (typeof result.imported !== "boolean")
      return { ok: false, error: "The local server returned an invalid settings result.", settled };
    migratedSettings = result.imported;
    settingsSkipped = !result.imported;
    settled.push("settings");
  }
  let migratedHistory = false;
  let historySkipped = false;
  let historyPending = false;
  if (Object.keys(legacy.histories).length) {
    const response = await fetch(`${origin}${routes.history.split(" ")[1]}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ histories: legacy.histories }),
    });
    const result = (await response.json()) as { imported?: unknown; skipped?: unknown; error?: string };
    if (!response.ok) return { ok: false, error: result.error ?? "Could not migrate sync history.", settled };
    if (typeof result.imported !== "boolean" || typeof result.skipped !== "boolean")
      return { ok: false, error: "The local server returned an invalid history result.", settled };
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
    const timer = setTimeout(() => {
      chrome.tabs.get(tabId).then(
        (tab) => finish(new Error(`The local libby-shelf tab did not finish loading (tab ${tabId} is ${tab.status}).`)),
        () => finish(new Error("The local libby-shelf tab was closed.")),
      );
    }, 15_000);
    chrome.tabs.onUpdated.addListener(onUpdated);
    // The tab can finish loading before the listener is added.
    chrome.tabs.get(tabId).then(
      (tab) => tab.status === "complete" && isLocalUiUrl(tab.url) && finish(),
      () => finish(new Error("The local libby-shelf tab was closed.")),
    );
  });
}

/** Use this function in the local UI tab to confirm the process on the port is libby-shelf before anything private is sent to it. */
async function checkLocalServer(origin: string, route: ApiRoute, app: string): Promise<{ ok: boolean }> {
  if (location.origin !== origin) return { ok: false };
  try {
    const response = await fetch(`${origin}${route.split(" ")[1]}`, { cache: "no-store" });
    const status = (await response.json()) as { app?: unknown };
    return { ok: response.ok && status.app === app };
  } catch {
    return { ok: false };
  }
}

// Tabs this bridge woke from sleep; their reload must not start another automatic transfer.
const wokenTabs = new Set<number>();

/** Use this function to learn, once, whether tab `tabId` finished loading only because the bridge woke it. */
export const takeWokenTab = (tabId: number) => wokenTabs.delete(tabId);

/**
 * Use this function to run one self-contained function in the local UI tab, so its requests carry that page's origin.
 * It runs in the extension's isolated world, where the page's scripts can neither see its arguments nor replace `fetch`.
 * The tab must first prove it is libby-shelf; `func` receives the origin as its first argument.
 * With `open: false` it gives up when no local UI tab exists, instead of opening one.
 */
async function runOnLocalPage<Args extends unknown[], Result>(
  func: (origin: string, ...args: Args) => Promise<Result>,
  args: Args,
  missingTabMessage: string,
  { open = true }: { open?: boolean } = {},
): Promise<Result | undefined> {
  const tabs = await chrome.tabs.query({ url: `${LOCAL_SERVER_URL}/*` });
  // A tab opened a moment ago has no committed URL yet; reuse it instead of opening another.
  const loading = (await chrome.tabs.query({ status: "loading" })).find(
    (candidate) => candidate.id !== undefined && isLocalUiUrl(candidate.pendingUrl),
  );
  const appTabs = tabs.filter((candidate) => candidate.id !== undefined && isLocalUiUrl(candidate.url));
  // A loaded tab is used before a sleeping one.
  const found = appTabs.find((candidate) => !candidate.discarded) ?? loading ?? appTabs[0];
  logStep(
    `${func.name}: app tabs [${tabs.map((t) => `${t.id}:${t.status}${t.discarded ? ":discarded" : ""}`).join(", ")}], using ${found?.id ?? (open ? "a new tab" : "none")}`,
  );
  if (!found && !open) return undefined;
  // Open the app in the background when no tab shows it, so the user never has to.
  const tab = found ?? (await chrome.tabs.create({ url: `${LOCAL_SERVER_URL}/`, active: false }));
  if (tab?.id === undefined) throw new Error(missingTabMessage);
  // Chrome puts idle tabs to sleep, and a sleeping tab never finishes loading by itself.
  if (tab.discarded) {
    wokenTabs.add(tab.id);
    await chrome.tabs.reload(tab.id);
  }
  if (tab.status !== "complete") await waitForLocalPage(tab.id);
  const [check] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: checkLocalServer,
    args: [LOCAL_SERVER_URL, "GET /api/status", LOCAL_SERVER_APP],
  });
  if (!check?.result?.ok) throw new Error("The process on port 8787 is not libby-shelf, so nothing was sent to it.");
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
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
    ["POST /api/libby/session", client.identityToken],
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
    [MIGRATION_ROUTES, legacy],
    "Open the local libby-shelf tab before migrating extension data.",
  );
  if (!result?.ok) {
    // Parts the server already took stay settled, so the retry does not report them as kept on the server.
    if (result?.settled?.length)
      await chrome.storage.local.set(Object.fromEntries(result.settled.map((part) => [LEGACY_PART_KEYS[part], true])));
    throw new Error(result?.error ?? "Could not migrate extension data.");
  }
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
    ["POST /api/timeline/import", entries],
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
