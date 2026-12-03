import { describe, expect, it, vi } from "vitest";
import { createReviewRoutes } from "../../src/reviews/review-routes.js";

const draft = { libbyId: "42", didNotFinish: false, highlights: [], audience: [], text: "Good" };

describe("review routes", () => {
  it("reads the whole collection", async () => {
    const store = { read: vi.fn(async () => ({ 42: draft })), write: vi.fn() };
    expect(await createReviewRoutes(store)["GET /api/reviews"]()).toEqual({ 42: draft });
  });

  it("validates and writes one draft", async () => {
    const store = { read: vi.fn(), write: vi.fn(async () => {}) };
    expect(await createReviewRoutes(store)["PUT /api/reviews"]({ draft })).toEqual({ saved: true });
    expect(store.write).toHaveBeenCalledWith(draft);
  });

  it("rejects a bad or missing draft without writing", async () => {
    const store = { read: vi.fn(), write: vi.fn() };
    const put = createReviewRoutes(store)["PUT /api/reviews"];
    await expect(put({ draft: { ...draft, libbyId: "" } })).rejects.toThrow("Libby title ID");
    await expect(put({ draft: { ...draft, rating: 0 } })).rejects.toThrow("quarter-star");
    await expect(put(undefined)).rejects.toThrow("Invalid review draft");
    expect(store.write).not.toHaveBeenCalled();
  });
});
