#!/usr/bin/env node
/**
 * Local server for the live UI: serves the built UI (`ui/dist`), Libby cards, and a read-only
 * sync preview of Libby and Fable. `npm run live` builds everything, starts it, and opens the browser.
 *
 * Binds to 127.0.0.1 only. The Libby token stays in the token file and Fable's login stays in the
 * saved browser profile; neither ever reaches the browser page. Every sync write stays blocked
 * because no provider write contract is verified.
 */
import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, extname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { type AwardQuery, createAwardSocket, createIndexedAwardLookup } from "./awards/award-source.js";
import { createLibraryThingAwardSource } from "./awards/librarything-awards.js";
import { createWikidataAwardLookup } from "./awards/wikidata-awards.js";
import { createBookMetadata } from "./books/book-metadata.js";
import { bookSourcesFromEnv, createBookRoutes } from "./books/book-routes.js";
import type { BookRequest } from "./borrow/input.js";
import { Runner, selectCards } from "./borrow/runner.js";
import { type BrowserSession, openBrowserSession, openSite } from "./discovery/browser.js";
import { browserGet, type FableGet, LIBRARY_URL, waitForLogin } from "./discovery/export-lists.js";
import { createClients } from "./index.js";
import { readTokenFile, writeTokenFile } from "./libby/auth.js";
import { type ConfigInput, configFromEnv, mergeConfig, parseConfig } from "./libby/config.js";
import { LibbyClient } from "./libby/libby-client.js";
import { createCardCache, listLibraryAvailability } from "./libby/libby-list-availability.js";
import { readLists, readPastCheckouts } from "./libby/libby-lists.js";
import { listShelf, listShelfSection, lookUpTitles } from "./libby/libby-shelf.js";
import { createQueryCooldown, withCooldown } from "./libby/query-cooldown.js";
import { createTitleCache } from "./libby/shelf-metadata.js";
import { ThunderClient } from "./libby/thunder-client.js";
import { parseTimelineImportInput } from "./libby/timeline-import.js";
import { createTimelineFileCache, type TimelineCache, timelineAccountScope } from "./libby/timeline-store.js";
import { createReviewFileStore } from "./reviews/review-file-store.js";
import { createReviewRoutes } from "./reviews/review-routes.js";
import { ProviderError } from "./shared/errors.js";
import { createNodeGatewayFetch } from "./shared/gateway/node-gateway.js";
import { createJsonObjectFile } from "./shared/json-file.js";
import { createLogger } from "./shared/logger.js";
import { disconnectedAdapter, fableAdapter, libbyAdapter } from "./sync/sync-adapters.js";
import { resolveSyncSettings } from "./sync/sync-config.js";
import { createSyncOrchestrator, type SyncOrchestrator } from "./sync/sync-orchestrator.js";
import { importSyncSettings } from "./sync/sync-settings-import.js";
import {
  createShelfHistoryFileStore,
  legacyShelfHistoryKey,
  pendingReturned,
  shelfHistory,
  shelfHistoryAccountKey,
} from "./sync/sync-shelf-history.js";

const PORT = Number(process.env.LIBBY_SHELF_PORT ?? 8787);
// A rebuild rewrites this file, so its time stamp tells a running copy from a newer build.
const BUILD = String(statSync(fileURLToPath(import.meta.url)).mtimeMs);
const UI_DIR = fileURLToPath(new URL("../ui/dist/", import.meta.url));
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
const config = parseConfig(mergeConfig(configFromEnv()));
const logger = createLogger(config.logLevel);
const http = { ...config.http, logger };
const googleApiKey = process.env.GOOGLE_BOOKS_API_KEY?.trim();
const metadataSearchLimit = process.env.BOOK_METADATA_SEARCH_LIMIT?.trim();
const bookMetadata = createBookMetadata([], {
  ...(googleApiKey ? { googleApiKey } : {}),
  ...(metadataSearchLimit ? { searchLimit: Number(metadataSearchLimit) } : {}),
});
const bookRoutes = createBookRoutes(bookSourcesFromEnv(process.env, (message) => logger.warn(message)));
const awards = createAwardSocket([
  ...(process.env.LIBRARYTHING_AWARDS_PATH
    ? [
        createIndexedAwardLookup(
          createLibraryThingAwardSource({
            awardsPath: process.env.LIBRARYTHING_AWARDS_PATH,
            ...(process.env.LIBRARYTHING_ISBN_PATH ? { worksToIsbnPath: process.env.LIBRARYTHING_ISBN_PATH } : {}),
          }),
        ),
      ]
    : []),
  createWikidataAwardLookup({ fetch: createNodeGatewayFetch() }),
]);
const publicCatalog = new ThunderClient({
  ...http,
  timeoutMs: Math.min(http.timeoutMs, 8_000),
  retries: 0,
  ...(config.http.thunderBaseUrl ? { baseUrl: config.http.thunderBaseUrl } : {}),
});
const shelfCatalog = createTitleCache(
  publicCatalog,
  createJsonObjectFile(join(dirname(config.auth.tokenFile), "shelf-titles.json"), "Invalid Shelf title cache"),
  logger,
);
const SETTINGS_FILE = join(dirname(config.auth.tokenFile), "sync-settings.json");
const reviews = createReviewFileStore(join(dirname(config.auth.tokenFile), "reviews.json"));
const history = createShelfHistoryFileStore(join(dirname(config.auth.tokenFile), "pending-shelf-history.json"));
const historyAccounts = new WeakMap<object, string>();
const cooldown = createQueryCooldown();
const context = { userId: "local", connectionId: "libby-and-fable" };
let fable: Promise<FableGet> | undefined;
let browser: Promise<BrowserSession> | undefined;

/** Use this function to get a Libby client for the saved login; it throws when no one has signed in. */
async function savedToken(): Promise<string> {
  const identityToken = config.auth.identityToken ?? (await readTokenFile(config.auth.tokenFile));
  if (!identityToken) throw new Error("Connect Libby first: run libby-shelf login");
  return identityToken;
}

async function libby(): Promise<LibbyClient> {
  return new LibbyClient({ ...http, identityToken: await savedToken() });
}

/** Use this function to save the identity token from the extension's signed-in Libby tab, the only Libby session that works; it keeps a token only when its account has cards, and rewrites nothing when the token is already saved. */
async function saveBrowserSession(input: unknown): Promise<{ saved: boolean }> {
  const identityToken = (input as { identityToken?: unknown } | null)?.identityToken;
  if (typeof identityToken !== "string" || !identityToken.trim() || identityToken.length > 4_096)
    throw new Error("Invalid Libby session");
  const current = await readTokenFile(config.auth.tokenFile).catch(() => undefined);
  if (current === identityToken) return { saved: false };
  const state = await new LibbyClient({ ...http, identityToken }).sync();
  if (!state.cards?.length) throw new Error("The Libby session has no library cards");
  await writeTokenFile(config.auth.tokenFile, identityToken);
  if (current) logger.warn("The saved Libby login was replaced by the browser extension's Libby session.");
  // A new account makes every kept read stale.
  cooldown.clear();
  return { saved: true };
}

/** Cards change rarely; opening titles in Lists reuses one card list for a minute. */
const listCards = createCardCache(60_000);
async function listAvailability(titleId: string) {
  const identityToken = await savedToken();
  const client = new LibbyClient({ ...http, identityToken });
  return listLibraryAvailability(titleId, { sync: () => listCards(identityToken, () => client.sync()) }, publicCatalog);
}

/** Use this function to build the CLI's runner from the UI's settings; the server's login and HTTP settings always replace the page's, so a page never picks where the token goes. */
async function liveRunner(settings: unknown) {
  const cfg = parseConfig(mergeConfig(settings as ConfigInput, { auth: config.auth, http: config.http }));
  const clients = await createClients(cfg, { logger });
  return { cfg, libby: clients.libby, runner: new Runner(cfg, clients) };
}

/** Use this function to open the saved browser profile once; the profile allows one window, which Fable's login uses. */
function session(): Promise<BrowserSession> {
  browser ??= openBrowserSession()
    .then((opened) => {
      opened.closed.then(() => {
        browser = undefined;
        fable = undefined;
      });
      return opened;
    })
    .catch((error: unknown) => {
      browser = undefined;
      throw error;
    });
  return browser;
}

const timelineStores = new Map<string, TimelineCache>();

/** Use this function to find the timeline store for `identityToken`; depends on `timelineStores` and the store factories. */
function timelineStoreFor(identityToken: string): TimelineCache {
  const scope = timelineAccountScope(identityToken);
  let store = timelineStores.get(scope);
  if (!store) {
    store = createTimelineFileCache(join(dirname(config.auth.tokenFile), `timeline-${scope}.json`), scope);
    timelineStores.set(scope, store);
  }
  return store;
}

/** Use this function to create a Shelf client for the signed-in Libby account, with `savedToken` supplying its timeline cache. */
async function shelfClient() {
  const identityToken = await savedToken();
  const client = new LibbyClient({ ...http, identityToken });
  const timeline = timelineStoreFor(identityToken);
  return {
    sync: () => client.sync(),
    // Only the extension's Chrome session can export the timeline; this process never opens its own browser for it.
    timelineLoans: async () => {
      const saved = await timeline.read();
      if (!saved) throw new Error("No timeline yet. Click the Libby Shelf extension icon in Chrome to send it.");
      return { timeline: saved.entries };
    },
  };
}

/** Use this function to open Fable in the shared browser once and wait for the user's login. */
function fableGet(): Promise<FableGet> {
  fable ??= (async () => {
    const opened = await session();
    const get = browserGet(opened.context, opened.isClosed);
    await openSite(opened, LIBRARY_URL);
    await waitForLogin(get, { isClosed: opened.isClosed, log: (message) => logger.info(message) });
    return get;
  })().catch((error: unknown) => {
    fable = undefined;
    throw error;
  });
  return fable;
}

/** Use this function to build live adapters for every connected app; an app without a login reads as not connected. Fable reads go through the signed-in browser profile, and closing its window without logging in leaves Fable not connected. */
async function adapters() {
  const [client, get] = await Promise.all([libby().catch(() => undefined), fableGet().catch(() => undefined)]);
  if (!client && !get) throw new Error("Connect Libby or log in to Fable first");
  const libbySide = client
    ? libbyAdapter(
        client,
        (state) => {
          if (state.cards?.length && Array.isArray(state.loans))
            historyAccounts.set(libbySide, shelfHistoryAccountKey(state.cards));
          else historyAccounts.delete(libbySide);
        },
        publicCatalog,
      )
    : disconnectedAdapter();
  return {
    libby: libbySide,
    fable: get ? fableAdapter(get) : disconnectedAdapter(),
  };
}

/** Use this function to load the saved sync overrides over the shipped fallbacks. */
async function loadSettings() {
  const text = await readFile(SETTINGS_FILE, "utf8").catch(() => "{}");
  return resolveSyncSettings(JSON.parse(text));
}

/** Use this function to read and parse a JSON request body. */
async function body(request: IncomingMessage): Promise<unknown> {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text ? JSON.parse(text) : {};
}

const sync: SyncOrchestrator = createSyncOrchestrator({
  context,
  adapters,
  metadata: bookMetadata,
  readSettings: loadSettings,
  writeSettings: async (settings) => writeFile(SETTINGS_FILE, `${JSON.stringify(settings, null, 2)}\n`),
  async onPreview(plan, { libby }) {
    const key = historyAccounts.get(libby);
    if (!key) return;
    try {
      const entries = shelfHistory(await history.read(key), plan);
      plan.pendingReturned = pendingReturned(entries, plan);
      await history.write(key, entries);
    } catch (error) {
      logger.warn(`Could not update pending Shelf history: ${String(error)}`);
    }
  },
  async onApply(plan, report, { libby }) {
    const key = historyAccounts.get(libby);
    if (!key) return;
    try {
      await history.write(key, shelfHistory(await history.read(key), plan, report));
    } catch (error) {
      logger.warn(`Could not update pending Shelf history: ${String(error)}`);
    }
  },
});

type Handler = (input: unknown) => Promise<unknown>;
export const apiRoutes: Record<string, Handler> = {
  "GET /api/status": async () => ({
    // The browser extension checks `app` before sending private data to whatever answers on this port.
    app: "libby-shelf",
    connected: !!(config.auth.identityToken ?? (await readTokenFile(config.auth.tokenFile))),
    build: BUILD,
    pid: process.pid,
  }),
  "POST /api/libby/session": saveBrowserSession,
  // The extension has no screen; it sends its failures here so they show in this process's log.
  "POST /api/extension/report": async (input) => {
    const message = (input as { message?: unknown } | null)?.message;
    if (typeof message === "string" && message.trim()) logger.warn(`Extension: ${message.slice(0, 1_000)}`);
    return { ok: true };
  },
  "GET /api/cards": async () => (await (await libby()).sync()).cards ?? [],
  "GET /api/shelf": async () => listShelf(await shelfClient(), shelfCatalog, logger),
  "GET /api/shelf/checkedOut": async () => listShelfSection(await shelfClient(), "checkedOut", shelfCatalog, logger),
  "GET /api/shelf/holds": async () => listShelfSection(await shelfClient(), "holds", shelfCatalog, logger),
  "GET /api/shelf/returned": async () => listShelfSection(await shelfClient(), "returned", shelfCatalog, logger),
  "POST /api/shelf/titles": async (input) => {
    const ids = (input as { ids?: unknown } | null)?.ids;
    if (!Array.isArray(ids) || ids.length > 40 || !ids.every((id) => typeof id === "string" && id))
      throw new Error("Send up to 40 title IDs.");
    return lookUpTitles(ids, shelfCatalog);
  },
  // Direct import path for a Libby share URL ({ url }) or exported JSON ({ timeline }),
  // matching LibbyToNotion/Booklife/probe-books.mjs when browser UI automation is unavailable.
  "POST /api/timeline/import": async (input) => {
    const entries = await parseTimelineImportInput(input);
    const store = timelineStoreFor(await savedToken());
    const saved = await store.merge(entries);
    return { count: saved.entries.length, updatedAt: saved.updatedAt };
  },
  "GET /api/lists": async () => readLists(await libby()),
  "GET /api/past-checkouts": async () => readPastCheckouts(await libby()),
  "POST /api/lists/availability": async (input) => listAvailability((input as { titleId: string })?.titleId),
  "GET /api/tags": async () => (await libby()).tags(),
  "POST /api/isbn": async (input) => {
    const isbn = (input as { isbn?: unknown } | null)?.isbn;
    if (typeof isbn !== "string") throw new Error("Enter a valid ISBN-10 or ISBN-13.");
    return bookMetadata.byIsbn(isbn);
  },
  "POST /api/isbn/resolve": async (input) => {
    const isbn = (input as { isbn?: unknown } | null)?.isbn;
    if (typeof isbn !== "string") throw new Error("Enter a valid ISBN-10 or ISBN-13.");
    return bookMetadata.resolveIsbn(isbn);
  },
  ...bookRoutes,
  "POST /api/search": async (input) => {
    const { book, config: settings } = input as { book: BookRequest; config?: unknown };
    const { runner, cfg, libby } = await liveRunner(settings);
    return runner.searchMatches(book, selectCards((await libby.sync()).cards ?? [], cfg));
  },
  "POST /api/awards/search": async (input) => {
    const query = (input as { query?: AwardQuery } | null)?.query;
    if (typeof query?.award !== "string" || !query.award.trim() || query.award.length > 160)
      throw new Error("Enter an award name (up to 160 characters).");
    return awards.search({ award: query.award.trim() });
  },
  "POST /api/run": async (input) => {
    const { books, config: settings } = input as { books: BookRequest[]; config?: unknown };
    return (await liveRunner(settings)).runner.run(books);
  },
  "GET /api/sync/settings": sync.getSettings,
  ...createReviewRoutes(reviews),
  "POST /api/reviews/import": async (input) => reviews.mergeLegacy((input as { drafts?: unknown } | null)?.drafts),
  "PUT /api/sync/settings": sync.saveSettings,
  "POST /api/sync/settings/import": async (input) => ({ imported: await importSyncSettings(SETTINGS_FILE, input) }),
  "POST /api/sync/history/import": async (input) => {
    const histories = (input as { histories?: unknown } | null)?.histories;
    if (!histories || typeof histories !== "object" || Array.isArray(histories))
      throw new Error("Invalid Shelf history");
    const key = shelfHistoryAccountKey((await (await libby()).sync()).cards ?? []);
    const legacy = (histories as Record<string, unknown>)[legacyShelfHistoryKey(key)];
    return legacy === undefined ? { imported: false, skipped: false } : history.mergeLegacy(key, legacy);
  },
  "POST /api/sync/preview": async (input) => {
    return sync.previewSync((input ?? {}) as Parameters<typeof sync.previewSync>[0]);
  },
  "POST /api/sync/apply": async (input) => {
    const { planId, approvals } = input as { planId?: string; approvals?: unknown };
    return sync.applySync(planId ?? "", approvals);
  },
};

// External reads share results for a short cooldown so repeated clicks do not hammer Libby, Fable or catalogs.
const routes = withCooldown(
  apiRoutes,
  {
    reads: [
      "GET /api/cards",
      "GET /api/shelf",
      "GET /api/shelf/checkedOut",
      "GET /api/shelf/holds",
      "GET /api/shelf/returned",
      "POST /api/shelf/titles",
      "GET /api/lists",
      "GET /api/past-checkouts",
      "POST /api/lists/availability",
      "GET /api/tags",
      "POST /api/isbn",
      "POST /api/isbn/resolve",
      "POST /api/ratings",
      "POST /api/recommendations",
      "POST /api/search",
      "POST /api/awards/search",
      "POST /api/sync/preview",
    ],
    // Anything that changes an account or settings makes kept reads stale.
    writes: [
      "POST /api/run",
      "PUT /api/sync/settings",
      "POST /api/sync/settings/import",
      "POST /api/sync/history/import",
      "POST /api/reviews/import",
      "POST /api/sync/apply",
      "POST /api/timeline/import",
    ],
  },
  cooldown,
);

/** Use this function to serve one built UI file; unknown paths get the app page. */
async function serveUi(pathname: string, response: ServerResponse) {
  const file = join(UI_DIR, decodeURIComponent(pathname));
  const path = extname(file) && file.startsWith(UI_DIR) ? file : join(UI_DIR, "index.html");
  const content = await readFile(path).catch(() => undefined);
  if (!content) return response.writeHead(404).end("Build the UI first: npm run live");
  response.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(content);
}

/** Use this function to accept only a loopback Host header, such as `127.0.0.1:8787` or `localhost:5173`. */
function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  try {
    const { hostname } = new URL(`http://${host}`);
    return hostname === "127.0.0.1" || hostname === "localhost";
  } catch {
    return false;
  }
}

/** Use this function to answer one API request as JSON, or serve the UI; errors carry only their message. */
async function handle(request: IncomingMessage, response: ServerResponse) {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  if (!pathname.startsWith("/api/")) return serveUi(pathname, response);
  const route = routes[`${request.method} ${pathname}`];
  const send = (status: number, value: unknown) =>
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
  if (!route) return send(404, { error: "Not found" });
  // A DNS-rebinding page sends its own name as Host and Origin alike; only loopback names reach the API.
  if (!isLoopbackHost(request.headers.host)) return send(403, { error: "Forbidden" });
  // Another website can post to 127.0.0.1 too; only the app's own page may borrow books or change settings.
  const origin = request.headers.origin;
  if (origin && origin !== `http://${request.headers.host}`) return send(403, { error: "Forbidden" });
  try {
    send(200, await route(await body(request)));
  } catch (error) {
    send(error instanceof ProviderError ? error.status : 400, {
      error: error instanceof Error ? error.message : "Request failed",
    });
  }
}

/** Use this function to open the app in the user's default browser. */
function openInBrowser(url: string) {
  const [command, ...args] =
    process.platform === "win32"
      ? ["cmd", "/c", "start", "", url]
      : [process.platform === "darwin" ? "open" : "xdg-open", url];
  execFile(command!, args, () => {});
}

/** Use this function to read the status of a libby-shelf that already answers on a port; another program gives undefined. */
async function runningStatus(url: string): Promise<{ build?: unknown; pid?: unknown } | undefined> {
  const status = await fetch(`${url}/api/status`, { signal: AbortSignal.timeout(2_000) })
    .then((response) => response.json() as Promise<{ connected?: unknown; build?: unknown; pid?: unknown }>)
    .catch(() => undefined);
  return typeof status?.connected === "boolean" ? status : undefined;
}

const server = createServer(handle);
server.on("listening", () => {
  const address = server.address();
  const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : PORT}`;
  logger.info(`libby-shelf live app on ${url}`);
  // A launcher restart keeps the open page, which reconnects on its own.
  if (!process.env.LIBBY_SHELF_RESTART) openInBrowser(url);
});
// A second launch opens the copy that is already running, or replaces that copy when it runs an older build.
// Another program on the port moves the app to a free port.
let replacedOlderCopy = false;
server.on("error", async (error: NodeJS.ErrnoException) => {
  if (error.code !== "EADDRINUSE") throw error;
  const url = `http://127.0.0.1:${PORT}`;
  const status = await runningStatus(url);
  if (status?.build === BUILD || (status && replacedOlderCopy)) {
    logger.info(`libby-shelf is already running on ${url}`);
    openInBrowser(url);
    process.exit(0);
  }
  if (status && typeof status.pid === "number") {
    logger.info(`Replacing an older libby-shelf on ${url}`);
    replacedOlderCopy = true;
    process.kill(status.pid);
    await sleep(1_000);
    return server.listen(PORT, "127.0.0.1");
  }
  server.listen(0, "127.0.0.1");
});
server.listen(PORT, "127.0.0.1");
