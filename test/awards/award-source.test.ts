import { describe, expect, it } from "vitest";
import {
  type AwardEntry,
  type AwardLookup,
  type AwardSource,
  awardStage,
  type BookRef,
  buildAwardIndex,
  createAwardSocket,
  createIndexedAwardLookup,
  matchesAwardQuery,
} from "../../src/awards/award-source.js";
import { ProviderError } from "../../src/shared/errors.js";

describe("award stages", () => {
  it.each([
    ["Winner", "winner"],
    ["Won", "winner"],
    ["Shortlist", "shortlist"],
    ["Short list", "shortlist"],
    ["Finalist", "shortlist"],
    ["Longlist", "longlist"],
    ["Long-listed", "longlist"],
    ["Nominee", "nominee"],
    ["Nominated", "nominee"],
    ["Honorable Mention", "other"],
    ["Runner-Up", "other"],
  ] as const)("maps %s to %s", (label, stage) => {
    expect(awardStage(label)).toBe(stage);
  });
});

const entry = (overrides: Partial<AwardEntry> = {}): AwardEntry => ({
  source: "one",
  award: { id: "1", name: "Example Prize", aliases: ["The Example"] },
  workId: "w1",
  title: "The Example Book",
  stages: [{ stage: "longlist", label: "Longlist" }],
  year: 2024,
  category: "Fiction",
  isbns: ["9780143036692"],
  ...overrides,
});

describe("award queries", () => {
  it("matches any requested stage and text in a name, alias or category", () => {
    expect(matchesAwardQuery(entry(), { award: "the example", stages: ["shortlist", "longlist"] })).toBe(true);
    expect(matchesAwardQuery(entry(), { category: "fict", year: 2024 })).toBe(true);
    expect(matchesAwardQuery(entry(), { stages: ["winner"] })).toBe(false);
    expect(matchesAwardQuery(entry(), { year: 2023 })).toBe(false);
    expect(matchesAwardQuery(entry({ stages: [] }), { stages: ["longlist"] })).toBe(false);
    expect(matchesAwardQuery(entry({ stages: [] }), { award: "prize" })).toBe(true);
  });
});

describe("award index", () => {
  const source = (id: string, entries: AwardEntry[]): AwardSource => ({
    id,
    async *entries() {
      yield* entries;
    },
  });

  it("combines sources and keeps each source's work IDs apart", async () => {
    const index = await buildAwardIndex([source("one", [entry()]), source("two", [entry({ source: "two" })])]);
    expect(index.forIsbn("0143036696").map(({ source }) => source)).toEqual(["one", "two"]);
    expect(index.forWork("two", "w1")).toHaveLength(1);
    expect(index.search({ source: "one" })).toHaveLength(1);
    expect(() => index.forIsbn("not an isbn")).toThrow("valid ISBN");
  });

  it("rejects duplicate source IDs and entries attributed to another source", async () => {
    await expect(buildAwardIndex([source("one", []), source("one", [])])).rejects.toThrow("unique");
    await expect(buildAwardIndex([source("one", [entry({ source: "two" })])])).rejects.toThrow("another source");
  });
});

describe("award socket", () => {
  const lookup = (id: string, answer: (book?: BookRef) => Promise<AwardEntry[]>): AwardLookup => ({
    id,
    forBook: answer,
    search: () => answer(),
  });

  it("combines sources and reports a failed source without hiding the others", async () => {
    const socket = createAwardSocket([
      lookup("one", async () => [entry()]),
      lookup("two", async () => {
        throw new ProviderError("The Wikidata Query Service could not be reached.");
      }),
    ]);
    await expect(socket.byIsbn("0143036696")).resolves.toEqual({
      entries: [entry()],
      failures: [{ source: "two", message: "The Wikidata Query Service could not be reached." }],
    });
    await expect(socket.byIsbn("bad")).rejects.toThrow("valid ISBN");
    await expect(socket.forBook({ title: " ", ids: { goodreads: "" } })).rejects.toThrow("ISBN, a title or a work ID");
  });

  it("offers work IDs one source found to every source once", async () => {
    // Wikidata links its work to a LibraryThing work; LibraryThing knows the book only by that ID.
    const asked: BookRef[] = [];
    const linked = entry({ source: "linked", workIds: { wikidata: "Q1", librarything: "115" } });
    const feed = entry({ source: "feed", workId: "115", workIds: { librarything: "115" } });
    const socket = createAwardSocket([
      lookup("linked", async (book) => (book?.title ? [linked] : [])),
      lookup("feed", async (book) => {
        if (book) asked.push(book);
        return book?.ids?.librarything === "115" ? [feed] : [];
      }),
    ]);
    const { entries } = await socket.forBook({ title: "Example", author: "A. Writer" });
    expect(entries).toEqual([linked, feed]);
    expect(asked).toEqual([
      { title: "Example", author: "A. Writer", ids: {} },
      { ids: { wikidata: "Q1" } },
      { ids: { librarything: "115" } },
    ]);
  });

  it("keeps categories and forwards every matched catalog ID, even without awards", async () => {
    const indexed = createIndexedAwardLookup({
      id: "one",
      async *entries() {
        yield entry({ category: "Fiction" });
        yield entry({ category: "Debut" });
      },
    });
    expect(await indexed.forBook({ isbn: "9780143036692" })).toHaveLength(2);
    const linked: AwardLookup = {
      id: "linked",
      forBook: async () => [],
      search: async () => [],
      matchBook: async () => ({ entries: [], workIds: [{ librarything: "1" }, { librarything: "2" }] }),
    };
    const feed = lookup("feed", async (book) =>
      book?.ids?.librarything ? [entry({ source: "feed", workId: book.ids.librarything })] : [],
    );
    const result = await createAwardSocket([linked, feed]).forBook({ title: "Example" });
    expect(result.entries.map((item) => item.workId)).toEqual(["1", "2"]);
  });

  it("reports a failure when all follow-up lookups fail", async () => {
    const linked = lookup("linked", async (book) =>
      book?.title ? [entry({ source: "linked", workIds: { librarything: "1" } })] : [],
    );
    const feed = lookup("feed", async (book) => {
      if (book?.ids?.librarything) throw new ProviderError("feed unavailable");
      return [];
    });
    const result = await createAwardSocket([linked, feed]).forBook({ title: "Example" });
    expect(result.failures).toEqual([{ source: "feed", message: "feed unavailable" }]);
  });

  it("fails when every source fails, and refuses entries attributed to another source", async () => {
    const down = async () => {
      throw new ProviderError("down");
    };
    await expect(createAwardSocket([lookup("one", down), lookup("two", down)]).search({})).rejects.toThrow(
      "Award sources failed: one: down two: down",
    );
    await expect(createAwardSocket([lookup("two", async () => [entry()])]).search({})).rejects.toThrow(
      "another source's entry",
    );
    expect(() => createAwardSocket([])).toThrow("at least one");
  });

  it("reads a file-backed source once for every lookup", async () => {
    let reads = 0;
    const file: AwardSource = {
      id: "one",
      async *entries() {
        reads++;
        yield entry();
      },
    };
    const indexed = createIndexedAwardLookup(file);
    expect(await indexed.forBook({ title: "example book: a novel" })).toHaveLength(1);
    expect(await indexed.forBook({ isbn: "9780143036692" })).toHaveLength(1);
    expect(await indexed.search({ award: "example" })).toHaveLength(1);
    expect(reads).toBe(1);
  });
});
