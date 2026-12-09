import { describe, expect, it } from "vitest";
import { readXmlFeed } from "../../src/awards/xml-feed.js";

describe("readXmlFeed", () => {
  it("fails with a catchable error for a missing file", async () => {
    await expect(readXmlFeed("/nonexistent/awards.xml").next()).rejects.toThrow("ENOENT");
  });
});
