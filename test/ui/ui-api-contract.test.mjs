import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseBookLine } from "../../src/borrow/input.ts";
import { parseConfig } from "../../src/libby/config.ts";
import { EMPTY_REVIEW_DRAFT } from "../../src/reviews/review-io.ts";
import { ROUTE_KINDS } from "../../src/shared/api-routes.ts";
import { resolveSyncSettings, SYNC_FALLBACKS } from "../../src/sync/sync-config.ts";
import { liveApi } from "../../ui/src/app/live-api.ts";
import { demoApi } from "../../ui/src/demo/demo-api.ts";

// Install the fake before the live API calls so every contract request stays local.
const network = vi.hoisted(() => {
  const fake = { handle: undefined, fetch: async (input, init) => fake.handle(input, init) };
  vi.stubGlobal("fetch", fake.fetch);
  return fake;
});

const ISBN = "9781635575637";
const card = { cardId: "card", advantageKey: "library" };
const media = {
  id: "100",
  title: "Piranesi",
  firstCreatorName: "Susanna Clarke",
  type: { id: "ebook" },
  isAvailable: true,
  isHoldable: true,
  ownedCopies: 1,
  availableCopies: 1,
};
const loan = { id: "loan", cardId: "card", title: "Loan", type: { id: "ebook" } };
const hold = { id: "hold", cardId: "card", title: "Hold", type: { id: "ebook" } };
const tag = { uuid: "borrowed-uuid", name: "Borrowed" };
const listItem = { id: "100", title: "Piranesi", tags: [tag.uuid] };
const shelf = {
  checkedOut: { status: "available", items: [loan] },
  holds: { status: "available", items: [hold] },
  returned: { status: "unavailable", reason: "Returned history is not connected yet." },
};

/** Use this function to answer the local server's routes the way `src/sync-server.ts` shapes them. */
function liveServer() {
  const drafts = {};
  let settings = {};
  const plan = { id: "plan", rows: [], operations: [], snapshots: { libby: [], fable: [] } };
  return (route, body) => {
    const routes = {
      "GET /api/reviews": () => drafts,
      "PUT /api/reviews": () => {
        drafts[body.draft.libbyId] = body.draft;
        return { saved: true };
      },
      "GET /api/cards": () => [card],
      "GET /api/shelf/checkedOut": () => shelf.checkedOut,
      "GET /api/shelf/holds": () => shelf.holds,
      "GET /api/shelf/returned": () => shelf.returned,
      "GET /api/tags": () => ({ tags: [tag] }),
      "GET /api/lists": () => ({ tags: [tag], items: [listItem] }),
      "GET /api/past-checkouts": () => ({ status: "available", source: "borrowed-tag", items: [listItem] }),
      "POST /api/lists/availability": () => [{ card, status: "ok", media }],
      "POST /api/isbn": () => ({
        title: "Piranesi",
        authors: ["Susanna Clarke"],
        isbns: [ISBN],
        source: "open-library",
      }),
      "POST /api/search": () => [{ card, media, titleScore: 1 }],
      "POST /api/run": () => body.books.map((book) => ({ input: book.raw, title: book.title, status: "would-borrow" })),
      "POST /api/sync/preview": () => plan,
      "POST /api/sync/apply": () => (body.planId === plan.id ? { planId: plan.id, outcomes: [] } : undefined),
      "GET /api/sync/settings": () => resolveSyncSettings(settings),
      "PUT /api/sync/settings": () => {
        settings = body;
        return resolveSyncSettings(settings);
      },
    };
    // The route must be one the real server declares.
    if (!(route in ROUTE_KINDS) || !routes[route]) throw new Error(`Unexpected local route: ${route}`);
    const result = routes[route]();
    return result === undefined
      ? Response.json({ error: "Preview is unavailable" }, { status: 400 })
      : Response.json(result);
  };
}

beforeEach(() => {
  const saved = new Map();
  const local = liveServer();
  vi.stubGlobal("localStorage", {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  });
  vi.stubGlobal("fetch", network.fetch);
  network.handle = (input, init = {}) => {
    const text = String(input instanceof Request ? input.url : input);
    if (text.startsWith("/api/")) return local(`${init.method} ${text}`, init.body ? JSON.parse(init.body) : undefined);
    // Open Library documents this endpoint: https://openlibrary.org/dev/docs/api/books
    if (new URL(text).hostname === "openlibrary.org")
      return Response.json({ [`ISBN:${ISBN}`]: { title: "Piranesi", authors: [{ name: "Susanna Clarke" }] } });
    throw new Error(`Unexpected request: ${text}`);
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Demo mode has no shelf; no implementation here has returned history.
const unavailable = { status: "unavailable", reason: expect.any(String) };
const available = (id) => ({
  status: "available",
  items: [expect.objectContaining({ id, title: expect.any(String) })],
});
const realShelf = { checkedOut: available("loan"), holds: available("hold"), returned: unavailable };
const demoShelf = { checkedOut: unavailable, holds: unavailable, returned: unavailable };

describe.each([
  ["demo", demoApi, demoShelf],
  ["live server", liveApi, realShelf],
])("LibraryApi contract: %s", (_name, api, expected) => {
  const config = parseConfig({ dryRun: true });
  const book = parseBookLine("Piranesi by Susanna Clarke");
  const named = expect.objectContaining({ id: expect.any(String), title: expect.any(String) });
  const taggedItem = expect.objectContaining({
    id: expect.any(String),
    title: expect.any(String),
    tags: expect.any(Array),
  });

  it("declares whether its data is demo data", () => {
    expect(api.demo).toBe(api === demoApi);
  });

  it("saves and reads one review draft", async () => {
    const draft = { ...EMPTY_REVIEW_DRAFT, libbyId: "100", text: "Good" };
    await api.reviews.write(draft);
    expect((await api.reviews.read())["100"]).toMatchObject({ libbyId: "100", text: "Good" });
  });

  it("reads cards, tags, lists and past checkouts", async () => {
    const cards = await api.cards("");
    expect(cards.length).toBeGreaterThan(0);
    for (const item of cards) expect(item.cardId).toEqual(expect.any(String));

    const tagShape = expect.objectContaining({ uuid: expect.any(String), name: expect.any(String) });
    expect(await api.tags()).toEqual({ tags: expect.arrayContaining([tagShape]) });
    const lists = await api.lists();
    expect(lists.tags).toEqual(expect.arrayContaining([tagShape]));
    expect(lists.items.length).toBeGreaterThan(0);
    for (const item of lists.items) expect(item).toEqual(taggedItem);

    const past = await api.pastCheckouts();
    expect(past).toMatchObject({ status: "available", source: "borrowed-tag" });
    for (const item of past.items) expect(item).toEqual(taggedItem);
  });

  it.each(["checkedOut", "holds", "returned"])("reads the %s shelf section", async (section) => {
    expect(await api.shelfSection(section)).toEqual(expected[section]);
  });

  it("looks up availability, ISBNs, search matches and a dry run", async () => {
    const availability = await api.listAvailability("100");
    expect(availability.length).toBeGreaterThan(0);
    for (const row of availability)
      expect(row).toMatchObject({ card: { cardId: expect.any(String) }, status: "ok", media: { id: "100" } });

    expect(await api.lookupIsbn(ISBN)).toMatchObject({ title: "Piranesi", authors: ["Susanna Clarke"] });

    const matches = await api.search(book, config);
    expect(matches.length).toBeGreaterThan(0);
    for (const match of matches)
      expect(match).toMatchObject({
        card: { cardId: expect.any(String) },
        media: named,
        titleScore: expect.any(Number),
      });

    const results = await api.run([book], config);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ input: book.raw, title: "Piranesi", status: "would-borrow" });
  });

  it("saves sync settings, previews, and applies only a known plan", async () => {
    expect(await api.getSyncSettings()).toMatchObject({ version: 1 });
    const progress = SYNC_FALLBACKS.progress === "latest" ? "choose" : "latest";
    expect(await api.saveSyncSettings({ progress })).toMatchObject({ progress });
    expect(await api.getSyncSettings()).toMatchObject({ progress });

    const plan = await api.previewSync();
    expect(plan).toMatchObject({
      id: expect.any(String),
      rows: expect.any(Array),
      operations: expect.any(Array),
      snapshots: { libby: expect.any(Array), fable: expect.any(Array) },
    });
    const none = { selected: [], removals: [] };
    expect(await api.applySync(plan.id, none)).toMatchObject({ planId: plan.id, outcomes: expect.any(Array) });
    await expect(api.applySync("unknown", none)).rejects.toThrow("Preview is unavailable");
  });
});
