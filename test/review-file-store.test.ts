import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createReviewFileStore } from "../src/review-file-store.js";
import type { ReviewDraft } from "../src/review-io.js";

const PAGE = "https://fable.co/book/dune";
const OTHER = "https://fable.co/book/piranesi";
const draft: ReviewDraft = {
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
    await store.write(PAGE, draft);
    expect(await createReviewFileStore(path).read()).toEqual({ [PAGE]: draft });
  });

  it("serializes simultaneous writes for different books", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await Promise.all([store.write(PAGE, draft), store.write(OTHER, { ...draft, text: "Other" })]);
    expect(await store.read()).toEqual({ [PAGE]: draft, [OTHER]: { ...draft, text: "Other" } });
  });

  it("rejects an invalid rating or URL before changing the saved file", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await store.write(PAGE, draft);
    const before = await readFile(path, "utf8");
    await expect(store.write(PAGE, { ...draft, rating: 3.3 })).rejects.toThrow("quarter-star");
    await expect(store.write("https://example.com/book/dune", draft)).rejects.toThrow("Fable book URL");
    expect(await readFile(path, "utf8")).toBe(before);
  });

  it("reads valid drafts past an invalid entry and keeps that entry on the next save", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await store.write(PAGE, draft);
    const bad = { rating: 9, didNotFinish: false, highlights: [], audience: [], text: "" };
    const stored = JSON.parse(await readFile(path, "utf8"));
    await writeFile(path, JSON.stringify({ ...stored, [OTHER]: bad, "https://fable.co/x": draft }));
    expect(await store.read()).toEqual({ [PAGE]: draft });
    await store.write(PAGE, { ...draft, text: "Revised" });
    expect(JSON.parse(await readFile(path, "utf8"))[OTHER]).toEqual(bad);
  });

  it("reports a corrupt file rather than replacing it", async () => {
    const path = await filePath();
    const store = createReviewFileStore(path);
    await store.write(PAGE, draft);
    await writeFile(path, "not json");
    await expect(store.read()).rejects.toThrow();
    await expect(store.write(OTHER, draft)).rejects.toThrow();
    expect(await readFile(path, "utf8")).toBe("not json");
  });
});

describe("review draft parsing", () => {
  const base = { didNotFinish: false, highlights: [], audience: [], text: "" };
  it("rejects a rating of 0", async () => {
    const { parseReviewDraft } = await import("../src/review-io.js");
    expect(() => parseReviewDraft({ ...base, rating: 0 })).toThrow("quarter-star");
    expect(parseReviewDraft({ ...base, rating: 0.25 }).rating).toBe(0.25);
  });
  it("keeps the saved book title", async () => {
    const { parseReviewDraft } = await import("../src/review-io.js");
    expect(parseReviewDraft({ ...base, title: "Dune" }).title).toBe("Dune");
  });
});
