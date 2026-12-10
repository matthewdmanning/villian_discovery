import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createReviewFileStore } from "../../src/reviews/review-file-store.js";
import type { ReviewDraft } from "../../src/reviews/review-io.js";

const PAGE = "42";
const OTHER = "77";
const draft: ReviewDraft = {
  libbyId: PAGE,
  pageUrl: "https://fable.co/book/dune",
  rating: 3.25,
  didNotFinish: true,
  emoji: "😮",
  spice: "Medium",
  characters: ["Complex", "Memorable"],
  content: ["Emotional"],
  plot: ["Twists"],
  setting: ["Immersive"],
  writingStyle: ["Lyrical"],
  highlights: ["Characters", "Writing"],
  audience: ["Mystery"],
  text: "A desert epic.",
};
const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** Use this function to isolate each file-store test. Inputs: none; dependencies: `mkdtemp`, `tmpdir`, and `dirs`. */
async function filePath() {
  const dir = await mkdtemp(join(tmpdir(), "review-store-"));
  dirs.push(dir);
  return join(dir, "nested", "reviews.json");
}

describe("review file store", () => {
  it("returns an empty collection before the file exists and restores every answer after restart", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    expect(await store.read()).toEqual({});
    await store.write(draft);
    expect(await createReviewFileStore(path).read()).toEqual({ [PAGE]: draft });
  });

  it("serializes simultaneous writes for different books", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await Promise.all([store.write(draft), store.write({ ...draft, libbyId: OTHER, text: "Other" })]);
    expect(await store.read()).toEqual({ [PAGE]: draft, [OTHER]: { ...draft, libbyId: OTHER, text: "Other" } });
  });

  it("rejects an invalid rating or URL before changing the saved file", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await store.write(draft);
    const before = await readFile(path, "utf8");
    await expect(store.write({ ...draft, rating: 3.3 })).rejects.toThrow("quarter-star");
    await expect(store.write({ ...draft, pageUrl: "https://example.com/book/dune" })).rejects.toThrow("Fable book URL");
    expect(await readFile(path, "utf8")).toBe(before);
  });

  it("reads valid drafts past an invalid entry and keeps that entry on the next save", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await store.write(draft);
    const bad = { libbyId: OTHER, rating: 9, didNotFinish: false, highlights: [], audience: [], text: "" };
    const stored = JSON.parse(await readFile(path, "utf8"));
    await writeFile(path, JSON.stringify({ ...stored, [OTHER]: bad, "99": draft }));
    expect(await store.read()).toEqual({ [PAGE]: draft });
    await store.write({ ...draft, text: "Revised" });
    expect(JSON.parse(await readFile(path, "utf8"))[OTHER]).toEqual(bad);
  });

  it("merges legacy drafts without replacing valid or unreadable server entries", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await store.write(draft);
    const bad = { libbyId: OTHER, rating: 9, didNotFinish: false, highlights: [], audience: [], text: "" };
    await writeFile(path, JSON.stringify({ [PAGE]: draft, [OTHER]: bad }));

    const result = await store.mergeLegacy({
      [PAGE]: { ...draft, text: "Legacy copy" },
      [OTHER]: { ...draft, libbyId: OTHER },
      "99": { ...draft, libbyId: "99" },
    });

    expect(result).toEqual({ imported: ["99"], skipped: [PAGE, OTHER] });
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
      [PAGE]: draft,
      [OTHER]: bad,
      "99": { ...draft, libbyId: "99" },
    });
  });

  it("makes concurrent and repeated legacy merges safe", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    const legacy = { [PAGE]: draft, [OTHER]: { ...draft, libbyId: OTHER, text: "Other" } };

    const results = await Promise.all([store.mergeLegacy(legacy), store.mergeLegacy(legacy)]);

    expect(results).toEqual([
      { imported: [PAGE, OTHER], skipped: [] },
      { imported: [], skipped: [PAGE, OTHER] },
    ]);
    expect(await createReviewFileStore(path).read()).toEqual({ [PAGE]: draft, [OTHER]: legacy[OTHER] });
  });

  it("rejects an invalid legacy collection before changing the file", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await store.write(draft);
    const before = await readFile(path, "utf8");

    await expect(store.mergeLegacy({ [OTHER]: { ...draft, rating: 9 } })).rejects.toThrow("quarter-star");
    expect(await readFile(path, "utf8")).toBe(before);
  });

  it("reports a corrupt file rather than replacing it", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await store.write(draft);
    await writeFile(path, "not json");
    await expect(store.read()).rejects.toThrow();
    await expect(store.write({ ...draft, libbyId: OTHER })).rejects.toThrow();
    expect(await readFile(path, "utf8")).toBe("not json");
  });
});

describe("review draft parsing", () => {
  const base = { libbyId: "42", didNotFinish: false, highlights: [], audience: [], text: "" };
  it("rejects a rating of 0", async () => {
    const { parseReviewDraft } = await import("../../src/reviews/review-io.js");
    expect(() => parseReviewDraft({ ...base, rating: 0 })).toThrow("quarter-star");
    expect(parseReviewDraft({ ...base, rating: 0.25 }).rating).toBe(0.25);
  });
  it("keeps the saved book title", async () => {
    const { parseReviewDraft } = await import("../../src/reviews/review-io.js");
    expect(parseReviewDraft({ ...base, title: "Dune" }).title).toBe("Dune");
  });
});

describe("review keys", () => {
  const base = { libbyId: "42", didNotFinish: false, highlights: [], audience: [], text: "" };
  it("requires a Libby id and accepts a book without a Fable page", async () => {
    const { parseReviewDraft } = await import("../../src/reviews/review-io.js");
    expect(() => parseReviewDraft({ ...base, libbyId: "" })).toThrow("Libby title ID");
    expect(parseReviewDraft(base).pageUrl).toBeUndefined();
  });
  it("derives the Libby id from a synced book id", async () => {
    const { libbyIdOf } = await import("../../src/reviews/review-io.js");
    expect(libbyIdOf("libby:42")).toBe("42");
    expect(libbyIdOf("fable:42")).toBeUndefined();
  });
});

describe("review draft rules", () => {
  it("accepts exactly the quarter-star ratings the screen allows", async () => {
    const { parseReviewDraft } = await import("../../src/reviews/review-io.js");
    const base = { libbyId: "42", didNotFinish: false, highlights: [], audience: [], text: "" };
    for (let quarters = 0; quarters <= 21; quarters++) {
      const rating = quarters / 4;
      const allowed = quarters >= 1 && quarters <= 20;
      const parse = () => parseReviewDraft({ ...base, rating });
      if (allowed) expect(parse().rating, `rating ${rating}`).toBe(rating);
      else expect(parse, `rating ${rating}`).toThrow();
    }
  });

  it("returns an equal draft when a valid draft is parsed again", async () => {
    const { parseReviewDraft } = await import("../../src/reviews/review-io.js");
    expect(parseReviewDraft(draft)).toEqual(draft);
    expect(parseReviewDraft(JSON.parse(JSON.stringify(parseReviewDraft(draft))))).toEqual(draft);
  });
});

describe("review input checks", () => {
  const base = { libbyId: "42", didNotFinish: false, highlights: [], audience: [], text: "" };
  it("rejects each malformed field with a clear error", async () => {
    const { parseReviewDraft, parseReviewDrafts } = await import("../../src/reviews/review-io.js");
    expect(() => parseReviewDraft({ ...base, pageUrl: "https://example.com/book/x" })).toThrow("Fable book URL");
    expect(() => parseReviewDraft({ ...base, pageUrl: "not a url" })).toThrow("Fable book URL");
    expect(() => parseReviewDraft({ ...base, title: 5 })).toThrow("Invalid review draft");
    expect(() => parseReviewDraft({ ...base, spice: 5 })).toThrow("Invalid review draft");
    expect(() => parseReviewDraft({ ...base, plot: "Twists" })).toThrow("Invalid review draft");
    expect(() => parseReviewDraft({ ...base, plot: [1] })).toThrow("Invalid review draft");
    expect(() => parseReviewDraft({ ...base, text: 3 })).toThrow("Invalid review draft");
    expect(() => parseReviewDraft(null)).toThrow("Invalid review draft");
    expect(() => parseReviewDraft([])).toThrow("Invalid review draft");
    expect(() => parseReviewDrafts([])).toThrow("Invalid review collection");
  });

  it("leaves out a draft stored under a different Libby id", async () => {
    const { parseReviewDrafts } = await import("../../src/reviews/review-io.js");
    expect(parseReviewDrafts({ 7: base, 42: base })).toEqual({ 42: base });
  });
});

describe("review file shape", () => {
  it("reports a stored file that is not a collection", async () => {
    const path = await filePath();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "[]");
    await expect(createReviewFileStore(path).read()).rejects.toThrow("Invalid review collection");
  });
});
