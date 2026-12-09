import { createAwardSocket } from "../../src/awards/award-source.ts";
import { createWikidataAwardLookup } from "../../src/awards/wikidata-awards.ts";
import { createBookMetadata } from "../../src/books/book-metadata.ts";
import type { BookRequest } from "../../src/borrow/input.ts";
import { Runner, selectCards } from "../../src/borrow/runner.ts";
import type { Config } from "../../src/libby/config.ts";
import { listLibraryAvailability } from "../../src/libby/libby-list-availability.ts";
import { readLists, readPastCheckouts } from "../../src/libby/libby-lists.ts";
import { listShelf, listShelfSection, type ShelfData } from "../../src/libby/libby-shelf.ts";
import type { LibbyTag } from "../../src/libby/libby-tags-cache.ts";
import {
  cachedTagsForAccount,
  libbyAccountKey,
  parseTagsResponse,
  storeTagsForAccount,
} from "../../src/libby/libby-tags-cache.ts";
import { cachedRead, clearsCache, createQueryCooldown } from "../../src/libby/query-cooldown.ts";
import { ThunderClient } from "../../src/libby/thunder-client.ts";
import { parseReviewDraft, parseReviewDrafts } from "../../src/reviews/review-io.ts";
import { silentLogger } from "../../src/shared/logger.ts";
import { disconnectedAdapter, fableAdapter, libbyAdapter } from "../../src/sync/sync-adapters.ts";
import { resolveSyncSettings } from "../../src/sync/sync-config.ts";
import { createSyncOrchestrator } from "../../src/sync/sync-orchestrator.ts";
import type { SyncAdapter, SyncContext } from "../../src/sync/sync-plan.ts";
import type { LibraryApi } from "../../ui/src/shared/api.ts";
import { createFableGet, createFablePost, isFableSignedIn } from "./fable-get.ts";
import { libbyClient, libbyProblem } from "./libby-session.ts";
import { shelfHistory } from "./sync-shelf-history.ts";
import { timelineAccount, timelineForShelf } from "./timeline-store.ts";

const SETTINGS_KEY = "syncSettings";
const REVIEWS_KEY = "reviewDrafts";
export const LIBBY_TAGS_CACHE_KEY = "libbyTags";
const context: SyncContext = { userId: "local", connectionId: "libby-and-fable" };
const observedShelf = new WeakMap<SyncAdapter, string>();
// Public book metadata (Open Library, then Google Books) for ISBN lookups and catalog fallbacks.
const bookMetadata = createBookMetadata();
const awards = createAwardSocket([createWikidataAwardLookup()]);
const publicCatalog = new ThunderClient({
  timeoutMs: 8_000,
  retries: 0,
  retryBaseMs: 250,
  userAgent: "villian-discovery-extension",
  logger: silentLogger,
});

export type { LibbyTag } from "../../src/libby/libby-tags-cache.ts";
export {
  cachedTagsForAccount,
  libbyAccountKey,
  parseTagsResponse,
  storeTagsForAccount,
} from "../../src/libby/libby-tags-cache.ts";

/** Use this function to obtain the current authenticated Libby client and account key. Inputs are none; dependencies are `libbyClient`, `LibbyClient.sync`, and `libbyAccountKey`. */
async function activeLibbyAccount() {
  const client = await libbyClient();
  if (!client) return undefined;
  const state = await client.sync();
  return state.cards?.length ? { client, accountKey: libbyAccountKey(state.cards) } : undefined;
}

/** Use this function to check which apps this Chrome profile is signed in to. */
export async function connections() {
  const [libby, fable] = await Promise.all([libbyClient().then(Boolean), isFableSignedIn().catch(() => false)]);
  return { libby, fable, libbyProblem: libby ? "" : libbyProblem() };
}

/** Use this function to read, validate and cache Libby tags for the signed-in account. */
export async function tags(): Promise<LibbyTag[]> {
  const account = await activeLibbyAccount();
  if (!account) throw new Error(libbyProblem() || "Sign in to Libby first");
  const next = parseTagsResponse(await account.client.tags());
  const stored = (await chrome.storage.local.get(LIBBY_TAGS_CACHE_KEY))[LIBBY_TAGS_CACHE_KEY];
  await chrome.storage.local.set({
    [LIBBY_TAGS_CACHE_KEY]: storeTagsForAccount(stored, account.accountKey, next),
  });
  return next;
}

/** Use this function to restore validated tags for the signed-in account without reading or persisting its session token. */
export async function cachedTags(): Promise<LibbyTag[] | undefined> {
  const account = await activeLibbyAccount();
  if (!account) return undefined;
  const stored = (await chrome.storage.local.get(LIBBY_TAGS_CACHE_KEY))[LIBBY_TAGS_CACHE_KEY];
  return cachedTagsForAccount(stored, account.accountKey);
}

/** Use this function to open a loan in the existing Libby tab; it opens a new tab only when none exists, because a second tab breaks the setup-code copy. */
export async function openInLibby(url: string) {
  const [tab] = await chrome.tabs.query({ url: "https://libbyapp.com/*" });
  if (tab?.id === undefined) return void (await chrome.tabs.create({ url }));
  await chrome.tabs.update(tab.id, { url, active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

/** Use this function to build live adapters; an app that is signed out reads as not connected. */
async function adapters() {
  const [client, fable] = await Promise.all([libbyClient(), isFableSignedIn().catch(() => false)]);
  if (!client && !fable) throw new Error("Sign in to Libby or Fable first");
  const libby = client
    ? libbyAdapter(
        client,
        (state) => {
          if (state.cards?.length && Array.isArray(state.loans))
            observedShelf.set(libby, `pendingShelf:${libbyAccountKey(state.cards)}`);
          else observedShelf.delete(libby);
        },
        publicCatalog,
      )
    : disconnectedAdapter();
  return {
    libby,
    fable: fable ? fableAdapter(createFableGet(), createFablePost()) : disconnectedAdapter(),
  };
}

async function loadSettings() {
  return resolveSyncSettings((await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] ?? {});
}

const sync = createSyncOrchestrator({
  context,
  adapters,
  metadata: bookMetadata,
  readSettings: loadSettings,
  writeSettings: async (settings) => chrome.storage.local.set({ [SETTINGS_KEY]: settings }),
  async onPreview(plan, { libby }) {
    const key = observedShelf.get(libby);
    if (!key) return;
    await navigator.locks
      .request(key, async () => {
        const entries = shelfHistory((await chrome.storage.local.get(key))[key], plan);
        const current = new Set(plan.snapshots.libby.map((book) => book.bookId));
        plan.pendingReturned = entries
          .filter(({ loanIds }) => !loanIds.some((id) => current.has(id)))
          .map(({ bookId, title, progress }) => ({ bookId, title, ...(progress !== undefined ? { progress } : {}) }));
        await chrome.storage.local.set({ [key]: entries });
      })
      .catch(() => undefined);
  },
  async onApply(plan, report, { libby }) {
    const key = observedShelf.get(libby);
    if (!key) return;
    await navigator.locks
      .request(key, async () => {
        const entries = shelfHistory((await chrome.storage.local.get(key))[key], plan, report);
        await chrome.storage.local.set({ [key]: entries });
      })
      .catch(() => undefined);
  },
});

/** Use this function to build the production Runner over the authenticated Libby client and public Thunder catalog. Inputs are the client and validated UI config; dependencies are `Runner`, `ThunderClient`, and `silentLogger`. */
function createRunner(client: Awaited<ReturnType<typeof libbyClient>>, config: Config): Runner {
  if (!client) throw new Error("Connect Libby first");
  return new Runner(config, {
    libby: client,
    thunder: new ThunderClient({
      ...config.http,
      logger: silentLogger,
      ...(config.http.thunderBaseUrl ? { baseUrl: config.http.thunderBaseUrl } : {}),
    }),
    logger: silentLogger,
  });
}

/** The UI's API over the signed-in Chrome profile; sync reads both apps and never writes. */
// The extension has no local server, so its reads share results here, like the server's routes do.
const reads = createQueryCooldown();

/** Forget kept reads, so the next one reaches Libby or Fable; call when the signed-in account changes. */
export function forgetCachedReads() {
  reads.clear();
}

/**
 * Use this function to read the Shelf for the selected Libby identity. Its `chip/sync` state is read once, and the
 * timeline is exported only when the Returned section asks for it, scoped to that identity.
 */
async function shelfClient() {
  const client = await libbyClient();
  if (!client?.identityToken) throw new Error(libbyProblem() || "Connect Libby first");
  const { identityToken } = client;
  let state: ReturnType<typeof client.sync> | undefined;
  const sync = () => {
    state ??= client.sync();
    return state;
  };
  return {
    sync,
    timelineLoans: async () => {
      const saved = await timelineForShelf(await timelineAccount(identityToken, await sync()));
      // Timeline data comes from the open Libby browser session, not a timeline API.
      if (!saved) throw new Error("Could not export the Libby timeline.");
      return { timeline: saved.entries };
    },
  };
}

export const extensionApi: LibraryApi = {
  searchAwards: (query) => awards.search(query),
  reviews: {
    async read() {
      return parseReviewDrafts((await chrome.storage.local.get(REVIEWS_KEY))[REVIEWS_KEY] ?? {});
    },
    async write(draft) {
      const valid = parseReviewDraft(draft);
      await navigator.locks.request(REVIEWS_KEY, async () => {
        // Spread the stored entries as written so an entry that no longer validates is kept, not deleted.
        const stored: object = (await chrome.storage.local.get(REVIEWS_KEY))[REVIEWS_KEY] ?? {};
        await chrome.storage.local.set({ [REVIEWS_KEY]: { ...stored, [valid.libbyId]: valid } });
      });
    },
  },
  // The same envelope as Libby, the live server and the demo.
  tags: cachedRead(reads, "tags", async () => ({ tags: await tags() })),
  lookupIsbn: cachedRead(reads, "lookupIsbn", (isbn: string) => bookMetadata.byIsbn(isbn)),
  resolveIsbn: cachedRead(reads, "resolveIsbn", (isbn: string) => bookMetadata.resolveIsbn(isbn)),
  listAvailability: cachedRead(reads, "listAvailability", async (titleId: string) => {
    const client = await libbyClient();
    if (!client) throw new Error(libbyProblem() || "Connect Libby first");
    return listLibraryAvailability(titleId, client, publicCatalog);
  }),
  lists: cachedRead(reads, "lists", async () => {
    const client = await libbyClient();
    if (!client) throw new Error(libbyProblem() || "Connect Libby first");
    return readLists(client);
  }),
  pastCheckouts: cachedRead(reads, "pastCheckouts", async () => {
    const client = await libbyClient();
    if (!client) throw new Error(libbyProblem() || "Connect Libby first");
    return readPastCheckouts(client);
  }),
  demo: false,
  cards: cachedRead(reads, "cards", async () => {
    const client = await libbyClient();
    if (!client) throw new Error("Connect Libby first");
    return (await client.sync()).cards ?? [];
  }),
  shelf: cachedRead(reads, "shelf", async () => listShelf(await shelfClient(), publicCatalog)),
  // Sections load on their own, so Checked out and Holds never wait for a timeline export.
  shelfSection: cachedRead(reads, "shelfSection", async (section: keyof ShelfData) =>
    listShelfSection(await shelfClient(), section, publicCatalog),
  ),
  search: cachedRead(reads, "search", async (book: BookRequest, config: Config) => {
    const client = await libbyClient();
    if (!client) throw new Error(libbyProblem() || "Connect Libby first");
    const cards = (await client.sync()).cards ?? [];
    return createRunner(client, config).searchMatches(book, selectCards(cards, config));
  }),
  run: clearsCache(reads, async (books: BookRequest[], config: Config) => {
    const client = await libbyClient();
    if (!client) throw new Error(libbyProblem() || "Connect Libby first");
    return createRunner(client, config).run(books);
  }),
  previewSync: cachedRead(reads, "previewSync", sync.previewSync),
  applySync: clearsCache(reads, sync.applySync),
  getSyncSettings: sync.getSettings,
  saveSyncSettings: clearsCache(reads, sync.saveSettings),
};
