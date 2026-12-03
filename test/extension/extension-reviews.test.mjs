import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../extension/src/libby-session.ts", () => ({ libbyClient: vi.fn(), libbyProblem: () => "" }));
vi.mock("../../extension/src/fable-get.ts", () => ({
  createFableGet: vi.fn(),
  createFablePost: vi.fn(),
  isFableSignedIn: async () => false,
}));
const storage = new Map();
let held = Promise.resolve();
vi.stubGlobal("chrome", {
  storage: {
    local: {
      get: async (key) => ({ [key]: structuredClone(storage.get(key)) }),
      set: async (values) => {
        for (const [key, value] of Object.entries(values)) storage.set(key, structuredClone(value));
      },
    },
  },
  tabs: { create: vi.fn() },
});
// A minimal Web Locks stand-in: callbacks for one name run one after another.
vi.stubGlobal("navigator", {
  locks: {
    request: (_name, callback) => {
      const run = held.then(callback);
      held = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  },
});

const { extensionApi } = await import("../../extension/src/extension-api.ts");
const draft = (libbyId, text = "") => ({ libbyId, didNotFinish: false, highlights: [], audience: [], text });

beforeEach(() => storage.clear());

describe("extension review storage", () => {
  it("returns nothing before any draft is saved", async () => {
    expect(await extensionApi.reviews.read()).toEqual({});
  });

  it("saves a draft under its Libby id and reads it back", async () => {
    await extensionApi.reviews.write({ ...draft("42", "Good"), pageUrl: "https://fable.co/book/dune" });
    expect(await extensionApi.reviews.read()).toEqual({
      42: { ...draft("42", "Good"), pageUrl: "https://fable.co/book/dune" },
    });
  });

  it("keeps every draft when saves overlap", async () => {
    await Promise.all(["1", "2", "3"].map((id) => extensionApi.reviews.write(draft(id, id))));
    expect(Object.keys(await extensionApi.reviews.read()).sort()).toEqual(["1", "2", "3"]);
  });

  it("rejects an invalid draft without changing storage", async () => {
    await extensionApi.reviews.write(draft("1", "kept"));
    await expect(extensionApi.reviews.write({ ...draft("2"), rating: 0 })).rejects.toThrow("quarter-star");
    expect(Object.keys(await extensionApi.reviews.read())).toEqual(["1"]);
  });

  it("leaves an unreadable stored entry in place when saving another", async () => {
    const bad = { libbyId: "9", rating: 99 };
    storage.set("reviewDrafts", { 9: bad });
    await extensionApi.reviews.write(draft("1"));
    expect([...storage.values()][0][9]).toEqual(bad);
    expect(Object.keys(await extensionApi.reviews.read())).toEqual(["1"]);
  });
});
