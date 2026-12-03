import { describe, expect, it } from "vitest";
import { formatEdition } from "../../ui/src/features/sync/sync-format.ts";

describe("match-picker edition labels", () => {
  it("lists title, author, format and ISBN for a Fable catalog edition", () => {
    expect(
      formatEdition({ title: "Project Hail Mary", author: "Andy Weir", format: "audiobook", isbn: "9780593135204" }),
    ).toBe("Project Hail Mary · by Andy Weir · Audiobook · ISBN 9780593135204");
  });

  it("says the format is unknown and skips a missing author and ISBN", () => {
    expect(formatEdition({ title: "Dune", subtitle: "Book One" })).toBe("Dune · Book One · Format unknown");
  });
});
