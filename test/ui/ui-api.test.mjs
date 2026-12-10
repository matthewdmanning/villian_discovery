import { afterEach, describe, expect, it, vi } from "vitest";
import { parseConfig } from "../../src/libby/config.ts";
import { call } from "../../ui/src/app/live-api.ts";
import { demoApi } from "../../ui/src/demo/demo-api.ts";

describe("liveApi call", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const serverDownOnce = () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue(new Response('{"connected":false}'));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };

  it("waits for a restarted server and sends a repeatable call again", async () => {
    vi.useFakeTimers();
    const fetch = serverDownOnce();
    const status = call("GET", "status");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await status).toEqual({ connected: false });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("never sends a borrow or apply call twice", async () => {
    const fetch = serverDownOnce();
    await expect(call("POST", "run", {}, false)).rejects.toThrow("Failed to fetch");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("demoApi.run", () => {
  it("keeps duplicate books with different media overrides independent", async () => {
    const config = parseConfig({ delayMs: 0, action: "hold", libraries: ["lib1"], skipExisting: false });
    const book = { raw: "Dune", title: "Dune" };
    const results = await demoApi.run(
      [
        { ...book, mediaTypes: ["ebook"] },
        { ...book, mediaTypes: ["audiobook"] },
      ],
      config,
    );
    expect(results.map(({ status, mediaType }) => [status, mediaType])).toEqual([
      ["held", "ebook"],
      ["held", "audiobook"],
    ]);
  });
  it("enforces hold limits across books in one run", async () => {
    const config = parseConfig({ delayMs: 0, action: "hold", hold: { placement: "first", maxPerRun: 1 } });
    const results = await demoApi.run(
      [
        { raw: "one", title: "One" },
        { raw: "two", title: "Two" },
      ],
      config,
    );

    expect(results.map((result) => result.status)).toEqual(["held", "skipped"]);
    expect(results[1]?.message).toContain("hold limit for this run reached");
  });

  it("uses placement and card limits when placing holds", async () => {
    const config = parseConfig({ delayMs: 0, action: "hold", hold: { placement: "all" } });
    const results = await demoApi.run([{ raw: "one", title: "One" }], config);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ status: "held", library: "lib1", cardId: "1001" });
  });

  it("preserves exact title-id and ISBN lookup behavior", async () => {
    const config = parseConfig({ delayMs: 0, action: "hold", libraries: ["lib1"] });
    const exact = await demoApi.run([{ raw: "id:5054011", titleId: "5054011" }], config);
    const isbn = await demoApi.run([{ raw: "9780593135204", isbn: "9780593135204" }], config);

    expect(exact[0]).toMatchObject({ status: "held", titleId: "5054011", library: "lib1" });
    expect(isbn[0]).toMatchObject({ status: "held", mediaType: "ebook", library: "lib1" });
  });

  it("preserves dry-run statuses and preferred media types", async () => {
    const config = parseConfig({
      delayMs: 0,
      action: "hold",
      dryRun: true,
      mediaTypes: ["audiobook", "ebook"],
      hold: { placement: "first", maxPerRun: 1 },
    });
    const results = await demoApi.run(
      [
        { raw: "one", title: "One" },
        { raw: "two", title: "Two" },
      ],
      config,
    );

    expect(results.map((result) => result.status)).toEqual(["would-hold", "skipped"]);
    expect(results[0].mediaType).toBe("audiobook");
  });

  it("uses the selected card lending period for a borrow", async () => {
    const config = parseConfig({ delayMs: 0, libraries: ["lib2"], borrow: { lendingPeriod: "preference" } });
    const book = { raw: "Borrow A", title: "Borrow A", mediaTypes: ["audiobook"] };
    const results = await demoApi.run([book], config);
    expect(results[0]).toMatchObject({ status: "borrowed", mediaType: "audiobook", library: "lib2", loanDays: 14 });
    const shorter = await demoApi.run([book], { ...config, borrow: { ...config.borrow, lendingPeriod: 7 } });
    expect(shorter[0]).toMatchObject({ status: "borrowed", loanDays: 7 });
  });
});

describe("liveApi lists", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("reads lists with GET and asks about one title with POST", async () => {
    const fetch = vi.fn().mockImplementation(async () => new Response("[]"));
    vi.stubGlobal("fetch", fetch);
    const { liveApi } = await import("../../ui/src/app/live-api.ts");
    await liveApi.lists();
    await liveApi.listAvailability("42");
    expect(fetch.mock.calls[0][0]).toBe("/api/lists");
    expect(fetch.mock.calls[0][1].method).toBe("GET");
    expect(fetch.mock.calls[1][0]).toBe("/api/lists/availability");
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: "POST", body: JSON.stringify({ titleId: "42" }) });
  });
  it("surfaces the server's message when a list call fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"error":"Connect Libby first"}', { status: 400 })));
    const { liveApi } = await import("../../ui/src/app/live-api.ts");
    await expect(liveApi.lists()).rejects.toThrow("Connect Libby first");
  });
});

describe("liveApi server-owned data", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("uses the shared status, ratings, and recommendations routes", async () => {
    const fetch = vi.fn().mockImplementation(async () => new Response("[]"));
    vi.stubGlobal("fetch", fetch);
    const { liveApi } = await import("../../ui/src/app/live-api.ts");
    await liveApi.status();
    await liveApi.ratings("9780593135204");
    await liveApi.recommendations("9780593135204", { count: 3, userId: "reader" });
    expect(fetch.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      ["/api/status", "GET", undefined],
      ["/api/ratings", "POST", JSON.stringify({ isbn: "9780593135204" })],
      ["/api/recommendations", "POST", JSON.stringify({ isbn: "9780593135204", count: 3, userId: "reader" })],
    ]);
  });
});

describe("liveApi reviews", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("reads the local collection and writes one book through the review endpoint", async () => {
    const fetch = vi.fn().mockImplementation(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const { liveApi } = await import("../../ui/src/app/live-api.ts");
    await liveApi.reviews.read();
    const draft = { libbyId: "42", didNotFinish: false, highlights: [], audience: [], text: "A review" };
    await liveApi.reviews.write(draft);
    expect(fetch.mock.calls[0][0]).toBe("/api/reviews");
    expect(fetch.mock.calls[0][1].method).toBe("GET");
    expect(fetch.mock.calls[1][0]).toBe("/api/reviews");
    expect(fetch.mock.calls[1][1]).toMatchObject({
      method: "PUT",
      body: JSON.stringify({ draft }),
    });
  });
});

describe("demoApi lists", () => {
  it("returns tagged titles whose tags all exist", async () => {
    const { tags, items } = await demoApi.lists();
    const known = new Set(tags.map((tag) => tag.uuid));
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) for (const tag of item.tags) expect(known.has(tag)).toBe(true);
  });
  it("reports availability for every demo card, including one with a wait", async () => {
    const [cards, rows] = await Promise.all([demoApi.cards(""), demoApi.listAvailability("7")]);
    expect(rows.map((row) => row.card.cardId)).toEqual(cards.map((card) => card.cardId));
    expect(rows.every((row) => row.status === "ok" && row.media.id === "7")).toBe(true);
    expect(rows.some((row) => row.media.isAvailable)).toBe(true);
    expect(rows.some((row) => !row.media.isAvailable && row.media.estimatedWaitDays > 0)).toBe(true);
  });
});
