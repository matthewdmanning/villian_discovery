import { describe, expect, it } from "vitest";
import { sameLibbyAccount } from "../../src/libby/libby-account.js";

const cards = (...ids: string[]) => ({ cards: ids.map((cardId) => ({ cardId })) }) as never;

describe("sameLibbyAccount", () => {
  it("matches identities that hold the same cards, in any order", () => {
    expect(sameLibbyAccount(cards("a", "b"), cards("b", "a"))).toBe(true);
  });

  it("rejects different or partly shared cards", () => {
    expect(sameLibbyAccount(cards("a"), cards("b"))).toBe(false);
    expect(sameLibbyAccount(cards("a", "b"), cards("a"))).toBe(false);
  });

  it("never matches an identity without cards", () => {
    expect(sameLibbyAccount(cards(), cards())).toBe(false);
    expect(sameLibbyAccount({}, cards("a"))).toBe(false);
  });
});
