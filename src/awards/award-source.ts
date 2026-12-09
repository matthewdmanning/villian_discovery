/** Literary award data from interchangeable sources, normalized so books can be annotated and searched by stage. */

import { canonicalIsbn } from "../books/book-metadata.js";
import { ProviderError } from "../shared/errors.js";
import { normalizeTitle } from "../shared/text.js";
import { errorMessage } from "../shared/util.js";

/** How far a book got. Awards name their stages differently, and not every award has every stage. */
export const AWARD_STAGES = ["winner", "shortlist", "longlist", "nominee", "other"] as const;
export type AwardStage = (typeof AWARD_STAGES)[number];

export interface AwardStageLabel {
  stage: AwardStage;
  /** The source's own wording, such as "Finalist" or "Honorable Mention". */
  label: string;
}

/** Catalogs whose work IDs sources can match on. Each source's own IDs use the scheme named after the source. */
export const WORK_ID_SCHEMES = ["librarything", "wikidata", "openlibrary", "goodreads"] as const;
export type WorkIdScheme = (typeof WORK_ID_SCHEMES)[number];
export type WorkIds = Partial<Record<WorkIdScheme, string>>;

/** What is known about a book. Sources match on what they can and ignore the rest. */
export interface BookRef {
  isbn?: string;
  /** Matched with the author, when given, to tell apart books that share a title. */
  title?: string;
  author?: string;
  ids?: WorkIds;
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
  /** The work's IDs in this and other catalogs, when the source knows them. */
  workIds?: WorkIds;
}

/** A source read whole from a downloaded file, such as a feed. Use createIndexedAwardLookup to query it. */
export interface AwardSource {
  readonly id: string;
  entries(): AsyncIterable<AwardEntry>;
}

/** A source that answers each question on demand. */
export interface AwardLookup {
  readonly id: string;
  /** Annotate a book: the source's award entries for the work matching anything in the reference. */
  forBook(book: BookRef): Promise<AwardEntry[]>;
  search(query: AwardQuery): Promise<AwardEntry[]>;
  /** Matched catalog IDs, including works without award entries. */
  matchBook?(book: BookRef): Promise<{ entries: AwardEntry[]; workIds: WorkIds[] }>;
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
  /** Entries whose title matches, ignoring case, punctuation, leading articles and subtitles. */
  forTitle(title: string): AwardEntry[];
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
  const byTitle = new Map<string, AwardEntry[]>();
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
      const title = entry.title && normalizeTitle(entry.title, true);
      if (title) add(byTitle, title, entry);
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
    forTitle: (title) => [...(byTitle.get(normalizeTitle(title, true)) ?? [])],
  };
}

/** The canonical ISBN, or an error for one that is not valid; undefined when the book has none. */
function bookIsbn(book: BookRef): string | undefined {
  if (book.isbn === undefined) return undefined;
  const isbn = canonicalIsbn(book.isbn);
  if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
  return isbn;
}

/** Identifies an entry across lookups: the same source, award, work, year and stages. */
export const awardEntryKey = (entry: AwardEntry) =>
  [
    entry.source,
    entry.award.id,
    entry.workId,
    entry.year,
    entry.category,
    entry.rank,
    entry.stages
      .map(({ label }) => label)
      .sort()
      .join("|"),
  ].join("\u0000");

/** Entries of an index for a book. Titles match only entries that carry a title; feeds without titles don't. */
export function indexEntriesForBook(index: AwardIndex, source: string, book: BookRef): AwardEntry[] {
  const isbn = bookIsbn(book);
  const ownId = book.ids?.[source as WorkIdScheme];
  const found = [
    ...(isbn ? index.forIsbn(isbn) : []),
    ...(ownId ? index.forWork(source, ownId) : []),
    ...(book.title?.trim() ? index.forTitle(book.title) : []),
  ];
  return [...new Map(found.map((entry) => [awardEntryKey(entry), entry])).values()];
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
    forBook: async (book) => indexEntriesForBook(await load(), source.id, book),
    search: async (query) => (await load()).search(query),
  };
}

export interface AwardSocketResult {
  entries: AwardEntry[];
  /** Sources that failed while others answered. */
  failures: { source: string; message: string }[];
}

export interface AwardSocket {
  /**
   * Ask every source about a book. Work IDs that one source reports for the book, such as Wikidata's link to a
   * LibraryThing work, are then offered to every source once, so a source can match a book it could not find
   * from the reference alone.
   */
  forBook(book: BookRef): Promise<AwardSocketResult>;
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

  const forBook = async (book: BookRef): Promise<AwardSocketResult> => {
    const isbn = bookIsbn(book);
    const title = book.title?.trim();
    const ids = Object.fromEntries(Object.entries(book.ids ?? {}).filter(([, id]) => id?.trim())) as WorkIds;
    if (!isbn && !title && !Object.keys(ids).length) throw new Error("Give an ISBN, a title or a work ID.");
    const reference: BookRef = {
      ...(isbn ? { isbn } : {}),
      ...(title ? { title } : {}),
      ...(book.author?.trim() ? { author: book.author.trim() } : {}),
      ids,
    };
    const linked: { ids: WorkIds; source: string }[] = [];
    const first = await ask(async (lookup) => {
      if (!lookup.matchBook) return lookup.forBook(reference);
      const result = await lookup.matchBook(reference);
      if (result.entries.every((entry) => entry.source === lookup.id)) {
        linked.push(...result.workIds.map((ids) => ({ ids, source: lookup.id })));
      }
      return result.entries;
    });
    const candidates = new Map<string, { ids: WorkIds; sources: Set<string> }>();
    for (const item of [
      ...linked,
      ...first.entries.flatMap((entry) => (entry.workIds ? [{ ids: entry.workIds, source: entry.source }] : [])),
    ]) {
      for (const [scheme, id] of Object.entries(item.ids) as [WorkIdScheme, string][]) {
        if (!id || ids[scheme] === id) continue;
        const key = `${scheme}\u0000${id}`;
        const candidate = candidates.get(key) ?? { ids: { [scheme]: id }, sources: new Set<string>() };
        candidate.sources.add(item.source);
        candidates.set(key, candidate);
      }
    }
    const entries = new Map(first.entries.map((entry) => [awardEntryKey(entry), entry]));
    const failures = [...first.failures];
    // Each catalog ID is queried independently: unrelated matches must never be combined into one work.
    for (const candidate of candidates.values()) {
      const targets = lookups.filter((lookup) => !candidate.sources.has(lookup.id));
      const settled = await Promise.allSettled(targets.map((lookup) => lookup.forBook({ ids: candidate.ids })));
      for (const [index, outcome] of settled.entries()) {
        const source = targets[index]!.id;
        const message =
          outcome.status === "rejected"
            ? errorMessage(outcome.reason)
            : outcome.value.some((entry) => entry.source !== source)
              ? `Award source ${source} returned another source's entry.`
              : undefined;
        if (message) {
          if (!failures.some((failure) => failure.source === source)) failures.push({ source, message });
        } else if (outcome.status === "fulfilled") {
          for (const entry of outcome.value)
            if (!entries.has(awardEntryKey(entry))) entries.set(awardEntryKey(entry), entry);
        }
      }
    }
    return { entries: [...entries.values()], failures };
  };

  return {
    forBook,
    byIsbn: (isbn) => forBook({ isbn }),
    search: (query) => ask((lookup) => lookup.search(query)),
  };
}
