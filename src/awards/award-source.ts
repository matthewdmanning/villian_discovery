/** Literary award data from interchangeable sources, normalized so books can be annotated and searched by stage. */

import { canonicalIsbn } from "../books/book-metadata.js";

/** How far a book got. Awards name their stages differently, and not every award has every stage. */
export const AWARD_STAGES = ["winner", "shortlist", "longlist", "nominee", "other"] as const;
export type AwardStage = (typeof AWARD_STAGES)[number];

export interface AwardStageLabel {
  stage: AwardStage;
  /** The source's own wording, such as "Finalist" or "Honorable Mention". */
  label: string;
}

export interface Award {
  /** The source's award ID. */
  id: string;
  name: string;
  /** Other names the source lists for the award. */
  aliases: string[];
  /** The source's kind of award, such as "Awards" or "Notable Lists". */
  type?: string;
  url?: string;
}

export interface AwardEntry {
  /** The source's ID, such as "librarything". */
  source: string;
  award: Award;
  /** The source's ID for the work. */
  workId: string;
  /** Empty when the award records no stage for the work, as for most notable lists. */
  stages: AwardStageLabel[];
  category?: string;
  year?: number;
  /** The work's position, for ranked lists. */
  rank?: string;
  /** Canonical ISBN-13s of the work's editions; empty when the source has none for it. */
  isbns: string[];
}

export interface AwardSource {
  readonly id: string;
  entries(): AsyncIterable<AwardEntry>;
}

export interface AwardQuery {
  /** Case-insensitive text found in the award's name or one of its aliases. */
  award?: string;
  /** Match an entry that reached any of these stages. */
  stages?: readonly AwardStage[];
  year?: number;
  /** Case-insensitive text found in the entry's category. */
  category?: string;
  source?: string;
}

export interface AwardIndex {
  readonly size: number;
  search(query: AwardQuery): AwardEntry[];
  /** Annotate a book: every award entry for any edition with this ISBN. */
  forIsbn(isbn: string): AwardEntry[];
  forWork(source: string, workId: string): AwardEntry[];
}

const STAGE_WORDS: [RegExp, AwardStage][] = [
  [/^(winners?|won)$/, "winner"],
  [/^(short[\s-]?list(ed)?|finalists?)$/, "shortlist"],
  [/^long[\s-]?list(ed)?$/, "longlist"],
  [/^(nominees?|nominated|nominations?)$/, "nominee"],
];

/** Map a source's stage wording to a stage. Wording that names no standard stage, such as "Runner-Up", is "other". */
export function awardStage(label: string): AwardStage {
  const words = label.trim().toLowerCase();
  return STAGE_WORDS.find(([pattern]) => pattern.test(words))?.[1] ?? "other";
}

const includesText = (value: string | undefined, text: string) =>
  value?.toLowerCase().includes(text.toLowerCase()) === true;

export function matchesAwardQuery(entry: AwardEntry, query: AwardQuery): boolean {
  const award = query.award?.trim();
  if (award && ![entry.award.name, ...entry.award.aliases].some((name) => includesText(name, award))) return false;
  if (query.stages?.length && !entry.stages.some(({ stage }) => query.stages?.includes(stage))) return false;
  if (query.year !== undefined && entry.year !== query.year) return false;
  const category = query.category?.trim();
  if (category && !includesText(entry.category, category)) return false;
  return query.source === undefined || entry.source === query.source;
}

/** Load every source once and index the entries by ISBN and by source work. */
export async function buildAwardIndex(sources: readonly AwardSource[]): Promise<AwardIndex> {
  if (new Set(sources.map((source) => source.id)).size !== sources.length) {
    throw new Error("Award source IDs must be unique.");
  }
  const entries: AwardEntry[] = [];
  const byIsbn = new Map<string, AwardEntry[]>();
  const byWork = new Map<string, AwardEntry[]>();
  const add = <K>(map: Map<K, AwardEntry[]>, key: K, entry: AwardEntry) => {
    const list = map.get(key);
    if (list) list.push(entry);
    else map.set(key, [entry]);
  };
  for (const source of sources) {
    for await (const entry of source.entries()) {
      if (entry.source !== source.id) throw new Error(`Award source ${source.id} returned another source's entry.`);
      entries.push(entry);
      add(byWork, `${entry.source}\u0000${entry.workId}`, entry);
      for (const isbn of entry.isbns) add(byIsbn, isbn, entry);
    }
  }
  return {
    size: entries.length,
    search: (query) => entries.filter((entry) => matchesAwardQuery(entry, query)),
    forIsbn(value) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      return [...(byIsbn.get(isbn) ?? [])];
    },
    forWork: (source, workId) => [...(byWork.get(`${source}\u0000${workId}`) ?? [])],
  };
}
