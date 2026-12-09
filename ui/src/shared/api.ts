import type { IsbnLookup, IsbnResolution } from "../../../src/books/book-metadata.js";
import type { BookRequest } from "../../../src/borrow/input.js";
import type { BookResult, ResultStatus } from "../../../src/borrow/runner.js";
import { Runner, selectCards } from "../../../src/borrow/runner.js";
import { LibbyClient } from "../../../src/libby/libby-client.js";
import type { ListLibraryAvailability } from "../../../src/libby/libby-list-availability.ts";
import type { ListsData, PastCheckouts } from "../../../src/libby/libby-lists.ts";
import { type ShelfData, unavailableShelf } from "../../../src/libby/libby-shelf.ts";
import { ThunderClient } from "../../../src/libby/thunder-client.js";
import { parseReviewDraft, type ReviewDrafts, type ReviewIO } from "../../../src/reviews/review-io.ts";
import { silentLogger } from "../../../src/shared/logger.js";
import type { LibbyCard, ThunderMedia } from "../../../src/shared/types.js";
import type { SyncSettings } from "../../../src/sync/sync-config.ts";
import type { SyncApplyReport, SyncApprovals, SyncPlan, SyncPreviewOptions } from "../../../src/sync/sync-plan.ts";
import type { Config } from "./config.ts";
import { demoSyncApi } from "./sync-demo.ts";

/** One `search` row: what a card's library would match. */
export interface Match {
  card: LibbyCard;
  media: ThunderMedia;
  titleScore: number;
  authorScore?: number;
  isbnMatch?: boolean;
}

/**
 * What the UI needs from library operations and cross-service reconciliation.
 * A local server can implement this over the library; `demoApi` fakes it in the browser.
 */
export interface LibraryApi {
  readonly demo: boolean;
  reviews: ReviewIO;
  cards(tokenFile: string): Promise<LibbyCard[]>;
  shelf(): Promise<ShelfData>;
  shelfSection?(section: keyof ShelfData): Promise<ShelfData[keyof ShelfData]>;
  tags(): Promise<unknown>;
  lists(): Promise<ListsData>;
  /** Past Libby loans, from Libby's Borrowed tag. */
  pastCheckouts(): Promise<PastCheckouts>;
  listAvailability(titleId: string): Promise<ListLibraryAvailability[]>;
  lookupIsbn: IsbnLookup;
  resolveIsbn(isbn: string): Promise<IsbnResolution>;
  search(book: BookRequest, config: Config): Promise<Match[]>;
  run(books: BookRequest[], config: Config): Promise<BookResult[]>;
  previewSync(options?: SyncPreviewOptions): Promise<SyncPlan>;
  applySync(planId: string, approvals: SyncApprovals): Promise<SyncApplyReport>;
  getSyncSettings(): Promise<SyncSettings>;
  saveSyncSettings(input: unknown): Promise<SyncSettings>;
}

export type { PastCheckouts } from "../../../src/libby/libby-lists.ts";
export type { ShelfData, ShelfEntry, ShelfTab } from "../../../src/libby/libby-shelf.ts";
export type { BookRequest, BookResult, LibbyCard, ResultStatus };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const CARDS: LibbyCard[] = [
  {
    cardId: "1001",
    cardName: "Main",
    advantageKey: "lib1",
    limits: { loan: 10, hold: 10 },
    counts: { loan: 3, hold: 7 },
    lendingPeriods: {
      book: {
        options: [
          [7, "days"],
          [14, "days"],
          [21, "days"],
        ],
        preference: [14, "days"],
      },
      audiobook: {
        options: [
          [7, "days"],
          [14, "days"],
        ],
        preference: [7, "days"],
      },
    },
  },
  {
    cardId: "1002",
    cardName: "Branch",
    advantageKey: "lib2",
    limits: { loan: 5, hold: 5 },
    counts: { loan: 0, hold: 5 },
    lendingPeriods: {
      book: {
        options: [
          [7, "days"],
          [14, "days"],
        ],
        preference: [7, "days"],
      },
      audiobook: {
        options: [
          [7, "days"],
          [14, "days"],
        ],
        preference: [14, "days"],
      },
    },
  },
];

/** Stable pseudo-random number in [0, 1) per string, so demo output is repeatable. */
function seeded(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) / 2 ** 32;
}

function fakeMedia(book: BookRequest, card: LibbyCard, type: string): ThunderMedia {
  const r = seeded(`${book.raw}|${card.advantageKey}|${type}`);
  const owned = 1 + Math.floor(r * 6);
  const available = r > 0.55 ? Math.ceil((r - 0.55) * 4) : 0;
  return {
    id: book.titleId ?? String(5_000_000 + Math.floor(r * 999_999)),
    title: book.title ?? (book.isbn ? `ISBN ${book.isbn}` : book.titleId ? `Title ${book.titleId}` : "Demo title"),
    firstCreatorName: book.author ?? "Unknown",
    type: { id: type },
    isAvailable: available > 0,
    ownedCopies: owned,
    availableCopies: Math.min(available, owned),
    holdsCount: available ? 0 : Math.floor(r * 40),
    estimatedWaitDays: available ? 0 : 7 + Math.floor(r * 60),
    ...(book.isbn && {
      formats: [{ id: `${type}-demo`, identifiers: [{ type: "ISBN", value: book.isbn }] }],
    }),
  };
}

const demoReviews: ReviewDrafts = {};

export const demoApi: LibraryApi = {
  demo: true,
  reviews: {
    async read() {
      return structuredClone(demoReviews);
    },
    async write(draft) {
      const valid = parseReviewDraft(draft);
      demoReviews[valid.libbyId] = valid;
    },
  },
  ...demoSyncApi,
  async cards() {
    await wait(250);
    return CARDS;
  },
  async shelf() {
    await wait(250);
    return unavailableShelf("Shelf data is unavailable in demo mode; connect a real Libby account.");
  },
  async lists() {
    await wait(250);
    return {
      tags: [
        { uuid: "want-to-read", name: "Want to read" },
        { uuid: "favorites", name: "Favorites" },
      ],
      items: [
        { id: "1", title: "The Night Circus", author: "Erin Morgenstern", tags: ["want-to-read", "favorites"] },
        { id: "2", title: "Piranesi", author: "Susanna Clarke", tags: ["want-to-read"] },
        { id: "3", title: "Kindred", author: "Octavia E. Butler", tags: ["favorites"] },
      ],
    };
  },
  async pastCheckouts() {
    await wait(250);
    return {
      status: "available",
      source: "borrowed-tag",
      // Dune is checked out in the demo, so it is left out of past checkouts.
      items: [
        { id: "demo-dune", title: "Dune", author: "Herbert, Frank", tags: ["borrowed"] },
        { id: "demo-piranesi-audio", title: "Piranesi", author: "Clarke, Susanna", tags: ["borrowed"] },
        { id: "3", title: "Kindred", author: "Butler, Octavia E.", tags: ["borrowed"] },
        { id: "5", title: "The Left Hand of Darkness", author: "Le Guin, Ursula K.", tags: ["borrowed"] },
        { id: "6", title: "The Night Circus", author: "Morgenstern, Erin", tags: ["borrowed"] },
      ],
    };
  },
  async lookupIsbn(isbn) {
    await wait(250);
    return isbn === "9781635575637" || isbn === "163557563X"
      ? { title: "Piranesi", authors: ["Susanna Clarke"], isbns: ["9781635575637"], source: "open-library" }
      : null;
  },
  async resolveIsbn(isbn) {
    await wait(250);
    const exact =
      isbn === "9781635575637" || isbn === "163557563X"
        ? { title: "Piranesi", authors: ["Susanna Clarke"], isbns: ["9781635575637"], source: "open-library" as const }
        : null;
    return {
      exact,
      work: null,
      suggestions:
        !exact && isbn === "9780593135204"
          ? [
              {
                title: "Project Hail Mary",
                authors: ["Andy Weir"],
                isbns: ["9780593395561"],
                source: "google-books",
              },
            ]
          : [],
    };
  },
  async listAvailability(titleId) {
    await wait(250);
    return CARDS.map((card, index) => ({
      card,
      status: "ok" as const,
      media: {
        id: titleId,
        title: `Title ${titleId}`,
        isAvailable: index === 0,
        isHoldable: true,
        ownedCopies: 5,
        availableCopies: index === 0 ? 2 : 0,
        holdsCount: index === 0 ? 0 : 12,
        estimatedWaitDays: index === 0 ? 0 : 21,
      },
    }));
  },
  async tags() {
    await wait(250);
    return {
      tags: [
        { uuid: "want-to-read", name: "Want to read" },
        { uuid: "favorites", name: "Favorites" },
      ],
    };
  },
  async search(book, config) {
    await wait(500);
    return createDemoRunner(config, [book]).searchMatches(book, selectCards(CARDS, config));
  },
  async run(books, config) {
    await wait(700);
    return createDemoRunner(config, books).run(books);
  },
};

/** Use this function to create the production runner with deterministic demo HTTP responses for a run. Inputs are the resolved UI config and all books used to seed the request transport; dependencies are `LibbyClient`, `ThunderClient`, and `Runner`. */
function createDemoRunner(config: Config, books: BookRequest[]): Runner {
  const fetch = demoFetch(config, books);
  const http = { ...config.http, fetch, logger: silentLogger };
  return new Runner(config, {
    libby: new LibbyClient({ ...http, identityToken: "demo" }),
    thunder: new ThunderClient(http),
    logger: silentLogger,
  });
}

/** Use this function to answer the runner's Libby and Thunder requests with deterministic in-memory demo data. Inputs are the resolved UI config and all books used to select fake media; dependencies are `CARDS` and `fakeMedia`. */
function demoFetch(config: Config, books: BookRequest[]): typeof fetch {
  return async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/chip/sync")) {
      return Response.json({ result: "synchronized", cards: CARDS, loans: [], holds: [] });
    }
    if (url.pathname.includes("/libraries/") && url.pathname.endsWith("/media")) {
      const library = url.pathname.split("/").at(-2);
      const card = CARDS.find((candidate) => candidate.advantageKey === library);
      const query = url.searchParams.get("query");
      const identifier = url.searchParams.get("identifier");
      const title = url.searchParams.get("title") ?? undefined;
      const creator = url.searchParams.get("creator") ?? undefined;
      const book = books.find(
        (candidate) =>
          (identifier !== null && candidate.isbn === identifier) ||
          // Explicit fields arrive as the catalog's title and creator filters.
          (candidate.matchMode === "keywords" && candidate.title === title && candidate.author === creator) ||
          (query !== null &&
            !!candidate.title &&
            (query === candidate.text || query === [candidate.title, candidate.author].filter(Boolean).join(" "))),
      );
      if (!card || !book) return Response.json({ items: [] });
      const mediaTypes = (url.searchParams.get("mediaTypes")?.split(",").filter(Boolean) ?? config.mediaTypes).filter(
        (type) => type === "ebook" || type === "audiobook" || type === "magazine",
      );
      return Response.json({ items: mediaTypes.map((type) => fakeMedia(book, card, type)) });
    }
    if (url.pathname.includes("/libraries/") && url.pathname.includes("/media/")) {
      const library = url.pathname.split("/").at(-3);
      const card = CARDS.find((candidate) => candidate.advantageKey === library);
      const titleId = url.pathname.split("/").at(-1);
      const book = books.find((candidate) => candidate.titleId === titleId);
      if (!card || !book) return Response.json({}, { status: 404 });
      return Response.json(fakeMedia(book, card, book.mediaTypes?.[0] ?? config.mediaTypes[0] ?? "ebook"));
    }
    if (init.method === "POST" || init.method === "PUT") return Response.json({});
    throw new Error(`Unsupported demo request: ${init.method ?? "GET"} ${url.pathname}`);
  };
}
