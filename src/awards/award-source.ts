/** Literary award data from interchangeable sources, normalized so books can be annotated and searched by stage. */

import { canonicalIsbn } from "../books/book-metadata.js";
import { ProviderError } from "../shared/errors.js";
import { errorMessage } from "../shared/util.js";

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
  /** The work's title, when the source gives one. */
  title?: string;
  /** Empty when the award records no stage for the work, as for most notable lists. */
  stages: AwardStageLabel[];
  category?: string;
  year?: number;
  /** The work's position, for ranked lists. */
  rank?: string;
  /** Canonical ISBN-13s of the work's editions; empty when the source has none for it. */
  isbns: string[];
}

/** A source read whole from a downloaded file, such as a feed. Use createIndexedAwardLookup to query it. */
export interface AwardSource {
  readonly id: string;
  entries(): AsyncIterable<AwardEntry>;
}

/** A source that answers each question on demand. */
export interface AwardLookup {
  readonly id: string;
  /** Annotate a book: the source's award entries for the work with this ISBN. */
  byIsbn(isbn: string): Promise<AwardEntry[]>;
  search(query: AwardQuery): Promise<AwardEntry[]>;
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

/** Query a file-backed source through an index, read on first use and kept. */
export function createIndexedAwardLookup(source: AwardSource): AwardLookup {
  let index: Promise<AwardIndex> | undefined;
  const load = () => {
    index ??= buildAwardIndex([source]).catch((error: unknown) => {
      index = undefined;
      throw error;
    });
    return index;
  };
  return {
    id: source.id,
    byIsbn: async (isbn) => (await load()).forIsbn(isbn),
    search: async (query) => (await load()).search(query),
  };
}

export interface AwardSocketResult {
  entries: AwardEntry[];
  /** Sources that failed while others answered. */
  failures: { source: string; message: string }[];
}

export interface AwardSocket {
  byIsbn(isbn: string): Promise<AwardSocketResult>;
  search(query: AwardQuery): Promise<AwardSocketResult>;
}

/** Ask every source. A failed source is reported without hiding the others; if all fail, the call fails. */
export function createAwardSocket(lookups: readonly AwardLookup[]): AwardSocket {
  if (!lookups.length) throw new Error("Choose at least one award source.");
  if (new Set(lookups.map((lookup) => lookup.id)).size !== lookups.length) {
    throw new Error("Award source IDs must be unique.");
  }
  const ask = async (call: (lookup: AwardLookup) => Promise<AwardEntry[]>): Promise<AwardSocketResult> => {
    const settled = await Promise.allSettled(lookups.map(call));
    const entries: AwardEntry[] = [];
    const failures: AwardSocketResult["failures"] = [];
    const errors: unknown[] = [];
    for (const [index, outcome] of settled.entries()) {
      const source = lookups[index]!.id;
      if (outcome.status === "rejected") {
        errors.push(outcome.reason);
        failures.push({ source, message: errorMessage(outcome.reason) });
      } else if (outcome.value.some((entry) => entry.source !== source)) {
        const error = new ProviderError(`Award source ${source} returned another source's entry.`);
        errors.push(error);
        failures.push({ source, message: error.message });
      } else {
        entries.push(...outcome.value);
      }
    }
    if (errors.length === lookups.length) {
      if (errors.length === 1) throw errors[0];
      throw new ProviderError(
        `Award sources failed: ${failures.map(({ source, message }) => `${source}: ${message}`).join(" ")}`,
      );
    }
    return { entries, failures };
  };
  return {
    byIsbn(value) {
      const isbn = canonicalIsbn(value);
      if (!isbn) return Promise.reject(new Error("Enter a valid ISBN-10 or ISBN-13."));
      return ask((lookup) => lookup.byIsbn(isbn));
    },
    search: (query) => ask((lookup) => lookup.search(query)),
  };
}
