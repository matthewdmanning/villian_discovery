import { describe, expect, it } from "vitest";
import { catalogFilterOptions, isbnLookupMessage } from "../../ui/src/features/search/search-model.ts";

describe("ISBN lookup message", () => {
  const piranesi = { title: "Piranesi", authors: ["Susanna Clarke"], source: "open-library" };

  it("says nothing without an ISBN search or while the lookup is pending", () => {
    expect(isbnLookupMessage(undefined, piranesi)).toBeUndefined();
    expect(isbnLookupMessage("9781635575637", undefined)).toBeUndefined();
  });

  it("names the book and the metadata service that found it", () => {
    expect(isbnLookupMessage("9781635575637", piranesi)).toBe(
      "ISBN 9781635575637 is Piranesi by Susanna Clarke (Open Library).",
    );
    expect(
      isbnLookupMessage("9780593135204", {
        title: "Project Hail Mary",
        subtitle: "A Novel",
        authors: ["Andy Weir"],
        source: "google-books",
      }),
    ).toBe("ISBN 9780593135204 is Project Hail Mary: A Novel by Andy Weir (Google Books).");
  });

  it("explains an unknown ISBN and a book with no author to match tagged books against", () => {
    expect(isbnLookupMessage("9780000000002", null)).toBe("No book metadata found for this ISBN.");
    expect(isbnLookupMessage("9780000000002", null, 2)).toBe(
      "No exact ISBN match for 9780000000002. The possible results below may be other editions.",
    );
    expect(
      isbnLookupMessage("9780000000002", null, 0, {
        title: "Piranesi",
        authors: ["Susanna Clarke"],
        source: "open-library",
      }),
    ).toBe(
      "No exact ISBN match. Open Library lists ISBN 9780000000002 under the work Piranesi by Susanna Clarke; it may be another edition.",
    );
    expect(isbnLookupMessage("9781635575637", { ...piranesi, authors: [] })).toBe(
      "The ISBN lookup returned no author to match against tagged books.",
    );
  });
});

describe("catalog filter options", () => {
  const match = (advantageKey, libraryName, typeId) => ({
    card: { advantageKey, ...(libraryName ? { library: { name: libraryName } } : {}) },
    media: { type: typeId ? { id: typeId } : undefined },
  });

  it("lists each library and media type once, merging libraries that differ only in key case", () => {
    const options = catalogFilterOptions([
      match("Lib1", "Seattle Public Library", "ebook"),
      match("lib1", "Seattle Public Library", "AudioBook"),
      match("kcls", undefined, "audiobook"),
      match("kcls", undefined, undefined),
    ]);
    expect(options.libraries).toEqual([
      ["lib1", "Seattle Public Library"],
      ["kcls", "kcls"],
    ]);
    expect(options.formats).toEqual(["ebook", "audiobook"]);
  });
});
