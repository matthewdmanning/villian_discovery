import { expect, it } from "vitest";
import { exploreLinks, hasPathPrefix, summarizeWrites } from "../../src/discovery/capture.js";

it("exploreLinks keeps same-site pages and drops account-changing or external links", () => {
  expect(
    exploreLinks(
      [
        "https://fable.co/book/123#reviews",
        "https://app.fable.co/clubs",
        "https://fable.co/logout",
        "https://fable.co/settings/delete-account",
        "https://fable.co/x?action=unsubscribe",
        "https://evil.example/fable.co",
        "mailto:hi@fable.co",
        "not a url",
      ],
      ["fable.co"],
    ),
  ).toEqual(["https://fable.co/book/123", "https://app.fable.co/clubs"]);
});

it("hasPathPrefix matches whole path segments, ignoring case", () => {
  const prefixes = ["/book", "/Library/"];
  expect(hasPathPrefix("/book", prefixes)).toBe(true);
  expect(hasPathPrefix("/book/123", prefixes)).toBe(true);
  expect(hasPathPrefix("/library/lists", prefixes)).toBe(true);
  expect(hasPathPrefix("/bookmarks", prefixes)).toBe(false);
  expect(hasPathPrefix("/clubs", prefixes)).toBe(false);
  expect(hasPathPrefix("/book", [])).toBe(false);
});

it("summarizeWrites keeps only non-GET requests to the allowed hosts and drops headers", () => {
  const entry = (method: string, url: string, text?: string) => ({
    request: {
      method,
      url,
      headers: [{ name: "authorization", value: "Bearer secret" }],
      ...(text ? { postData: { text } } : {}),
    },
    response: { status: 200, content: { text: '{"applied":true}' } },
  });
  const writes = summarizeWrites(
    [
      entry("GET", "https://fable.co/api/me"),
      entry("PUT", "https://fable.co/api/progress/1?x=1", '{"percent":40}'),
      entry("POST", "https://other.example/api/x", "{}"),
    ],
    ["fable.co"],
  );
  expect(writes).toEqual([
    { method: "PUT", path: "/api/progress/1?x=1", status: 200, body: { percent: 40 }, responseKeys: ["applied"] },
  ]);
});
