import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AwardEntry, buildAwardIndex, createIndexedAwardLookup } from "../../src/awards/award-source.js";
import {
  createLibraryThingAwardSource,
  readLibraryThingAwards,
  readLibraryThingIsbns,
} from "../../src/awards/librarything-awards.js";

// Excerpts of LibraryThing's published feed samples; see the comment at the top of each file.
const awardsPath = fileURLToPath(new URL("./fixtures/librarything-awards.xml", import.meta.url));
const worksToIsbnPath = fileURLToPath(new URL("./fixtures/librarything-works-to-isbn.xml", import.meta.url));

async function collect(path: string): Promise<AwardEntry[]> {
  const entries: AwardEntry[] = [];
  for await (const entry of readLibraryThingAwards(path)) entries.push(entry);
  return entries;
}

const find = (entries: AwardEntry[], awardId: string, workId: string) =>
  entries.find((entry) => entry.award.id === awardId && entry.workId === workId);

describe("LibraryThing awards feed", () => {
  let directory: string;
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "librarything-awards-"));
  });
  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("reads every award work with its stages, year and category", async () => {
    const entries = await collect(awardsPath);
    expect(entries).toHaveLength(22);
    expect(find(entries, "2481", "25037749")).toEqual({
      source: "librarything",
      award: {
        id: "2481",
        name: "Not the Booker Prize",
        aliases: [],
        type: "Awards",
        url: "https://www.librarything.com/award/2481/Not-the-Booker-Prize",
      },
      workId: "25037749",
      stages: [
        { stage: "winner", label: "Winner" },
        { stage: "shortlist", label: "Shortlist" },
      ],
      year: 2020,
      isbns: [],
      workIds: { librarything: "25037749" },
    });
    expect(find(entries, "233", "144")).toMatchObject({
      award: { name: "Quill Award", aliases: ["The Quill Award"] },
      stages: [{ stage: "winner", label: "Winner" }],
      category: "General Fiction",
      year: 2005,
    });
  });

  it("uses the result as the stage only when an award records no stages", async () => {
    const entries = await collect(awardsPath);
    expect(find(entries, "1631", "33185076")).toMatchObject({
      award: { name: "Rosenthal Family Foundation Award" },
      stages: [{ stage: "winner", label: "Won" }],
      year: 2026,
    });
    // A notable list marks every work Won; that means listed, so the work has no stage and its rank is kept.
    expect(find(entries, "221", "110")).toMatchObject({
      award: { type: "Notable Lists" },
      stages: [],
      rank: "55",
      year: 2005,
    });
  });

  it("reads a gzipped feed, as LibraryThing provides it", async () => {
    const gzipped = join(directory, "awards.xml.gz");
    await writeFile(gzipped, gzipSync(await readFile(awardsPath)));
    expect(await collect(gzipped)).toEqual(await collect(awardsPath));
  });

  it("reports malformed XML", async () => {
    const broken = join(directory, "broken.xml");
    await writeFile(broken, "<awardslist><award id='1'><name>Cut off</awardslist>");
    await expect(collect(broken)).rejects.toThrow();
  });

  it("maps requested works to ISBN-13s and skips uncertain ISBNs", async () => {
    const isbns = await readLibraryThingIsbns(worksToIsbnPath, new Set(["115", "144", "20"]));
    expect(isbns.get("115")).toEqual(["9780439358064", "9780439358071"]);
    expect(isbns.get("144")).toEqual(["9780143036692", "9780670033942", "9780739452059"]);
    expect(isbns.has("110")).toBe(false);
    expect(isbns.has("20")).toBe(false);
  });
});

describe("LibraryThing award index", () => {
  it("annotates a book by ISBN and searches by award, stage, year and category", async () => {
    const index = await buildAwardIndex([createLibraryThingAwardSource({ awardsPath, worksToIsbnPath })]);
    expect(index.size).toBe(22);

    const [shortlisted, ...others] = index.forIsbn("0-439-35806-X");
    expect(others).toEqual([]);
    expect(shortlisted).toMatchObject({
      award: { name: "WH Smith Literary Award" },
      workId: "115",
      stages: [{ stage: "shortlist", label: "Shortlist" }],
      year: 2004,
    });
    // An uncertain ISBN of that work is not used.
    expect(index.forIsbn("0439136369")).toEqual([]);

    expect(index.search({ award: "booker", stages: ["shortlist"] }).map(({ workId }) => workId)).toEqual([
      "25037749",
      "24461105",
      "25003295",
      "23695909",
    ]);
    expect(index.search({ award: "booker", stages: ["winner"] }).map(({ workId }) => workId)).toEqual(["25037749"]);
    expect(index.search({ award: "the quill award", category: "fiction", year: 2005 })).toHaveLength(1);
    expect(index.search({ stages: ["longlist"] })).toEqual([]);
    expect(index.search({ award: "ISFDB" })).toHaveLength(5);
    expect(index.forWork("librarything", "110")[0]?.isbns).toEqual(["9780380794294", "9780575600317", "9780380786756"]);
  });

  it("annotates by work ID when no ISBN feed is given", async () => {
    const lookup = createIndexedAwardLookup(createLibraryThingAwardSource({ awardsPath }));
    expect(await lookup.forBook({ isbn: "043935806X" })).toEqual([]);
    expect(await lookup.forBook({ ids: { librarything: "115" } })).toHaveLength(1);
    // The feed has no titles, so a title alone matches nothing.
    expect(await lookup.forBook({ title: "Harry Potter and the Order of the Phoenix" })).toEqual([]);
  });
});
