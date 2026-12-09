/**
 * LibraryThing's Awards feed (awards.xml) and Works and Editions feed (works_to_isbn.xml), documented at
 * https://www.librarything.com/services/feeds/awards and https://www.librarything.com/services/feeds/works_editions.
 * LibraryThing emails the feeds' location and password to approved users, so this source reads files the user
 * downloaded. The feeds are XML, plain or gzipped.
 */

import { canonicalIsbn } from "../books/book-metadata.js";
import { type Award, type AwardEntry, type AwardSource, type AwardStageLabel, awardStage } from "./award-source.js";
import { readXmlFeed, type XmlEvent } from "./xml-feed.js";

export const LIBRARYTHING_SOURCE_ID = "librarything";
const NOTABLE_LISTS = "Notable Lists";

export interface LibraryThingAwardOptions {
  /** The downloaded awards.xml or awards.xml.gz. */
  awardsPath: string;
  /** The downloaded works_to_isbn.xml or .gz. Without it, entries have no ISBNs and books match by work ID only. */
  worksToIsbnPath?: string;
}

interface WorkDraft {
  workId?: string;
  result?: string;
  stages: string[];
  category?: string;
  year?: string;
  rank?: string;
}

interface AwardDraft {
  id: string;
  name?: string;
  aliases: string[];
  type?: string;
  url?: string;
  awardDate?: string;
  works: WorkDraft[];
}

const parseYear = (value: string | undefined) => {
  const year = value?.match(/^\d{4}\b/)?.[0];
  return year ? Number(year) : undefined;
};

/**
 * A work's stages. An award without stages records only `<result>`, Won or Nominated. Notable lists mark every
 * listed work Won, which means listed, not winner, so their works have no stage.
 */
function workStages(work: WorkDraft, awardType: string | undefined): AwardStageLabel[] {
  const result = awardType !== NOTABLE_LISTS && work.result ? [work.result] : [];
  const labels = work.stages.length ? work.stages : result;
  return [...new Set(labels)].map((label) => ({ stage: awardStage(label), label }));
}

function toEntries(draft: AwardDraft): AwardEntry[] {
  if (!draft.name) throw new Error(`LibraryThing award ${draft.id} has no name.`);
  const award: Award = {
    id: draft.id,
    name: draft.name,
    aliases: [...new Set(draft.aliases)].filter((alias) => alias !== draft.name),
    ...(draft.type ? { type: draft.type } : {}),
    ...(draft.url ? { url: draft.url } : {}),
  };
  return draft.works.flatMap((work) => {
    if (!work.workId) return [];
    const year = parseYear(work.year) ?? parseYear(draft.awardDate);
    return [
      {
        source: LIBRARYTHING_SOURCE_ID,
        award,
        workId: work.workId,
        stages: workStages(work, draft.type),
        ...(work.category ? { category: work.category } : {}),
        ...(year !== undefined ? { year } : {}),
        ...(work.rank ? { rank: work.rank } : {}),
        isbns: [],
        workIds: { librarything: work.workId },
      },
    ];
  });
}

/** Turn awards.xml events into entries, one award at a time. */
function awardsReader() {
  let award: AwardDraft | undefined;
  let work: WorkDraft | undefined;
  return (event: XmlEvent): AwardEntry[] => {
    const [root, awardTag, field, ...rest] = event.path;
    if (root !== "awardslist" || awardTag !== "award") return [];
    if (event.kind === "open") {
      if (field === undefined) award = { id: event.attributes.id ?? "", aliases: [], works: [] };
      else if (field === "works" && rest.length === 1 && rest[0] === "work") work = { stages: [] };
      return [];
    }
    if (!award) return [];
    if (field === undefined) {
      const done = award;
      award = undefined;
      if (!done.id) throw new Error("A LibraryThing award has no id.");
      return toEntries(done);
    }
    const value = event.text;
    if (rest.length === 0) {
      if (field === "name") award.name = value;
      else if (field === "awardtype") award.type = value;
      else if (field === "url") award.url = value;
      else if (field === "awarddate") award.awardDate = value;
    } else if (field === "names" && rest.join("/") === "name/wording" && value) {
      award.aliases.push(value);
    } else if (field === "works" && rest[0] === "work" && work) {
      const [, child, ...nested] = rest;
      if (child === undefined) {
        award.works.push(work);
        work = undefined;
      } else if (nested.length === 0) {
        if (child === "workcode") work.workId = value;
        else if (child === "result") work.result = value;
        else if (child === "category") work.category = value;
        else if (child === "year") work.year = value;
        else if (child === "orderstring") work.rank = value;
      } else if (child === "stages" && nested.join("/") === "stage/name" && value) {
        work.stages.push(value);
      }
    }
    return [];
  };
}

/** Read awards.xml, yielding each award's entries as soon as the award is read. */
export async function* readLibraryThingAwards(path: string): AsyncGenerator<AwardEntry> {
  const read = awardsReader();
  for await (const events of readXmlFeed(path)) {
    for (const event of events) yield* read(event);
  }
}

/**
 * Read works_to_isbn.xml for the given work IDs. ISBNs marked `uncertain` are split across two works, usually
 * in error, and the feed documentation advises skipping them.
 */
export async function readLibraryThingIsbns(
  path: string,
  workIds: ReadonlySet<string>,
): Promise<Map<string, string[]>> {
  const isbns = new Map<string, string[]>();
  let workId: string | undefined;
  for await (const events of readXmlFeed(path)) {
    for (const { kind, path: names, attributes, text } of events) {
      if (names[0] !== "works" || names[1] !== "work") continue;
      if (names.length === 2) {
        workId =
          kind === "open" && attributes.workcode && workIds.has(attributes.workcode) ? attributes.workcode : undefined;
        continue;
      }
      if (kind !== "close" || !workId || names.length !== 4 || names[2] !== "isbns" || names[3] !== "isbn") continue;
      if (attributes.uncertain === "true") continue;
      const isbn = canonicalIsbn(text);
      if (!isbn) continue;
      const list = isbns.get(workId);
      if (!list) isbns.set(workId, [isbn]);
      else if (!list.includes(isbn)) list.push(isbn);
    }
  }
  return isbns;
}

export function createLibraryThingAwardSource(options: LibraryThingAwardOptions): AwardSource {
  return {
    id: LIBRARYTHING_SOURCE_ID,
    async *entries() {
      if (!options.worksToIsbnPath) {
        yield* readLibraryThingAwards(options.awardsPath);
        return;
      }
      // The ISBN feed covers every work LibraryThing knows, so keep only the works that appear in an award.
      const entries: AwardEntry[] = [];
      for await (const entry of readLibraryThingAwards(options.awardsPath)) entries.push(entry);
      const isbns = await readLibraryThingIsbns(options.worksToIsbnPath, new Set(entries.map(({ workId }) => workId)));
      for (const entry of entries) yield { ...entry, isbns: isbns.get(entry.workId) ?? [] };
    },
  };
}
