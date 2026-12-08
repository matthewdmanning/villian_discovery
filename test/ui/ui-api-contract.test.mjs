import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extensionApi, forgetCachedReads } from "../../extension/src/extension-api.ts";
import { parseBookLine } from "../../src/borrow/input.ts";
import { parseConfig } from "../../src/libby/config.ts";
import { LibbyClient } from "../../src/libby/libby-client.ts";
import { ThunderClient } from "../../src/libby/thunder-client.ts";
import { EMPTY_REVIEW_DRAFT } from "../../src/reviews/review-io.ts";
import { resolveSyncSettings, SYNC_FALLBACKS } from "../../src/sync/sync-config.ts";
import { liveApi } from "../../ui/src/app/live-api.ts";
import { demoApi } from "../../ui/src/demo/demo-api.ts";

// Libby, Thunder and Fable have no authoritative documentation, so no test fakes their endpoints. The extension
// case replaces this project's own clients and modules instead.
vi.mock("../../extension/src/fable-get.ts", () => ({
  isFableSignedIn: async () => false,
  createFableGet: () => undefined,
  createFablePost: () => undefined,
}));
vi.mock("../../extension/src/timeline-store.ts", () => ({
  timelineAccount: async () => "account",
  timelineForShelf: async () => undefined,
}));

// Catalog and metadata clients keep the `fetch` they see at import, so the fake must exist before the imports.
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
      "GET reviews": () => drafts,
      "PUT reviews": () => {
        drafts[body.draft.libbyId] = body.draft;
        return { saved: true };
      },
      "GET cards": () => [card],
      "GET shelf": () => shelf,
      "GET shelf/checkedOut": () => shelf.checkedOut,
      "GET shelf/holds": () => shelf.holds,
      "GET shelf/returned": () => shelf.returned,
      "GET tags": () => ({ tags: [tag] }),
      "GET lists": () => ({ tags: [tag], items: [listItem] }),
      "GET past-checkouts": () => ({ status: "available", source: "borrowed-tag", items: [listItem] }),
      "POST lists/availability": () => [{ card, status: "ok", media }],
      "POST isbn": () => ({ title: "Piranesi", authors: ["Susanna Clarke"], isbns: [ISBN], source: "open-library" }),
      "POST search": () => [{ card, media, titleScore: 1 }],
      "POST run": () => body.books.map((book) => ({ input: book.raw, title: book.title, status: "would-borrow" })),
      "POST sync/preview": () => plan,
      "POST sync/apply": () => (body.planId === plan.id ? { planId: plan.id, outcomes: [] } : undefined),
      "GET sync/settings": () => resolveSyncSettings(settings),
      "PUT sync/settings": () => {
        settings = body;
        return resolveSyncSettings(settings);
      },
    };
    if (!routes[route]) throw new Error(`Unexpected local route: ${route}`);
    const result = routes[route]();
    return result === undefined
      ? Response.json({ error: "Preview is unavailable" }, { status: 400 })
      : Response.json(result);
  };
}

/** Use this function to give a test one in-memory key-value area with the `chrome.storage` shape. */
function storageArea(initial = {}) {
  const data = { ...initial };
  return { get: async (key) => ({ [key]: data[key] }), set: async (values) => void Object.assign(data, values) };
}

beforeEach(() => {
  forgetCachedReads();
  const saved = new Map();
  const local = liveServer();
  vi.stubGlobal("localStorage", {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  });
  vi.stubGlobal("navigator", { locks: { request: async (_name, action) => action() } });
  vi.stubGlobal("chrome", {
    storage: { session: storageArea({ libbyIdentity: "test-token" }), local: storageArea() },
    tabs: { query: async () => [] },
  });
  vi.stubGlobal("fetch", network.fetch);
  vi.spyOn(LibbyClient.prototype, "sync").mockResolvedValue({ cards: [card], loans: [loan], holds: [hold] });
  vi.spyOn(LibbyClient.prototype, "tags").mockResolvedValue({ tags: [tag] });
  vi.spyOn(LibbyClient.prototype, "taggings").mockResolvedValue({
    tag: { taggings: [{ titleId: "100", sortTitle: "Piranesi" }] },
  });
  vi.spyOn(LibbyClient.prototype, "loanProgress").mockResolvedValue(undefined);
  vi.spyOn(ThunderClient.prototype, "searchLibrary").mockResolvedValue([media]);
  vi.spyOn(ThunderClient.prototype, "getLibraryMedia").mockResolvedValue(media);
  vi.spyOn(ThunderClient.prototype, "getMedia").mockResolvedValue(media);
  network.handle = (input, init = {}) => {
    const text = String(input instanceof Request ? input.url : input);
    if (text.startsWith("/api/"))
      return local(`${init.method} ${text.slice(5)}`, init.body ? JSON.parse(init.body) : undefined);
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

const { shelfSection: _unused, ...liveWithoutSections } = liveApi;
const realShelf = { checkedOut: ["loan"], holds: ["hold"] };
const demoShelf = { checkedOut: undefined, holds: undefined };

describe.each([
  ["demo", demoApi, demoShelf],
  ["live server", liveApi, realShelf],
  ["live server without shelfSection", liveWithoutSections, realShelf],
  ["extension", extensionApi, realShelf],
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

  it("reads the whole shelf, and each section when it can", async () => {
    const whole = await api.shelf();
    for (const section of ["checkedOut", "holds", "returned"]) {
      const tabs = [whole[section], ...(api.shelfSection ? [await api.shelfSection(section)] : [])];
      for (const tab of tabs) {
        // Demo mode has no shelf; no implementation here has returned history.
        const ids = expected[section];
        if (!ids) expect(tab).toEqual({ status: "unavailable", reason: expect.any(String) });
        else {
          expect(tab.status).toBe("available");
          expect(tab.items.map((item) => item.id)).toEqual(ids);
          for (const item of tab.items) expect(item).toEqual(named);
        }
      }
    }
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
