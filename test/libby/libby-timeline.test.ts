import { describe, expect, it } from "vitest";
import {
  findTimelineEntries,
  isShareTimelineUrl,
  mergeTimeline,
  readSavedTimeline,
  timelineUrls,
} from "../../src/libby/libby-timeline.js";

const entry = (titleId: string, timestamp: number, activity = "Returned") => ({
  title: { text: `Title ${titleId}`, url: "https://example.test", titleId },
  author: "Author",
  timestamp,
  activity,
  cover: { contentType: "image/jpeg", url: "https://example.test/c.jpg" },
});

describe("libby timeline", () => {
  it("finds export-shaped entries wherever the response nests them", () => {
    expect(findTimelineEntries({ version: 1, timeline: [entry("1", 10)] })).toEqual([
      { title: { text: "Title 1", titleId: "1" }, author: "Author", timestamp: 10, activity: "Returned" },
    ]);
    expect(findTimelineEntries({ data: { items: [entry("2", 20)] } })).toHaveLength(1);
  });

  it("ignores responses that are not timelines", () => {
    expect(findTimelineEntries({ loans: [{ id: "1", title: "Not a timeline" }] })).toEqual([]);
    expect(findTimelineEntries([{ title: { text: "No id" }, timestamp: 1 }])).toEqual([]);
    expect(findTimelineEntries("text")).toEqual([]);
  });

  it("merges captures newest first without duplicating entries", () => {
    const first = mergeTimeline(undefined, findTimelineEntries([entry("1", 10), entry("2", 20)]), 100);
    const next = mergeTimeline(first, findTimelineEntries([entry("2", 20), entry("3", 30)]), 200);
    expect(next.updatedAt).toBe(200);
    expect(next.entries.map((item) => item.title.titleId)).toEqual(["3", "2", "1"]);
  });

  it("keeps a borrow and a return of one title as separate entries", () => {
    const merged = mergeTimeline(undefined, findTimelineEntries([entry("1", 10, "Borrowed"), entry("1", 20)]));
    expect(merged.entries).toHaveLength(2);
  });

  it("reads a saved timeline from storage and rejects unusable data", () => {
    const saved = mergeTimeline(undefined, findTimelineEntries([entry("1", 10)]), 50);
    expect(readSavedTimeline(JSON.parse(JSON.stringify(saved)))?.updatedAt).toBe(50);
    expect(readSavedTimeline({ entries: [] })).toBeUndefined();
    expect(readSavedTimeline("nope")).toBeUndefined();
  });
});

describe("timelineUrls", () => {
  const page = "https://libbyapp.com/shelf/timeline/";
  const now = Date.UTC(2026, 11, 8, 12);

  it("reads every year of loans and returns without a previous update", () => {
    expect(timelineUrls(undefined, now)).toEqual([`${page}all,loans,all`, `${page}all,returns,all`]);
  });

  it("reads only the years since the previous update, newest first", () => {
    expect(timelineUrls(Date.UTC(2025, 5, 1, 12), now)).toEqual([
      `${page}2026,loans,all`,
      `${page}2026,returns,all`,
      `${page}2025,loans,all`,
      `${page}2025,returns,all`,
    ]);
  });

  it("reads the current year when the previous update was this year or claims a future time", () => {
    expect(timelineUrls(Date.UTC(2026, 0, 2), now, ["returns"])).toEqual([`${page}2026,returns,all`]);
    expect(timelineUrls(now + 1e12, now, ["returns"])).toEqual([`${page}2026,returns,all`]);
  });

  it("treats a missing update time as no previous update", () => {
    expect(timelineUrls(0, now, ["loans"])).toEqual([`${page}all,loans,all`]);
  });
});

describe("isShareTimelineUrl", () => {
  it("accepts only HTTPS links on share.libbyapp.com", () => {
    expect(isShareTimelineUrl("https://share.libbyapp.com/data/abc/libbytimeline-all-loans.json")).toBe(true);
    expect(isShareTimelineUrl("http://share.libbyapp.com/data/abc.json")).toBe(false);
    expect(isShareTimelineUrl("https://libbyapp.com/shelf/timeline/all,loans,all")).toBe(false);
    expect(isShareTimelineUrl("https://share.libbyapp.com.example.com/x.json")).toBe(false);
    expect(isShareTimelineUrl(undefined)).toBe(false);
  });
});
