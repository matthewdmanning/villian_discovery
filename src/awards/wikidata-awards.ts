/**
 * Literary awards from Wikidata, queried on demand through the Wikidata Query Service SPARQL endpoint
 * (https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual). Answers use the W3C SPARQL 1.1 JSON
 * results format (https://www.w3.org/TR/sparql11-results-json/).
 *
 * WikiProject Award models a win as "award received" (P166) and a nomination as "nominated for" (P1411), with
 * "point in time" (P585) and "for work" (P1686) qualifiers. A statement on a person names the book in "for work";
 * a statement on a book needs no qualifier. Literary awards are instances of a subclass of literary award
 * (Q378427). Shortlists and longlists have no single model: some prizes qualify the nomination with an item such
 * as "Booker Prize shortlist" (P1552, P3831 or P2868), and many record none.
 */

import { z } from "zod";
import { canonicalIsbn } from "../books/book-metadata.js";
import type { OpenLibraryClient } from "../books/open-library.js";
import { ConfigError, ProviderError } from "../shared/errors.js";
import type { GatewayFetch } from "../shared/gateway/gateway.js";
import type {
  AwardEntry,
  AwardLookup,
  AwardQuery,
  AwardStageLabel,
  BookRef,
  WorkIdScheme,
  WorkIds,
} from "./award-source.js";
import { awardEntryKey, matchesAwardQuery } from "./award-source.js";

export const WIKIDATA_SOURCE_ID = "wikidata";
const ENDPOINT = "https://query.wikidata.org/sparql";
const ENTITY = "http://www.wikidata.org/entity/";
const QID = /^Q[1-9]\d*$/;
/**
 * Keep the query in the order written. Without this hint the service's optimizer runs the statement patterns
 * before binding the few works or awards asked about, and the query times out.
 */
const KEEP_ORDER = 'hint:Query hint:optimizer "None" .';
const STAGE_QUALIFIERS = "pq:P1552|pq:P3831|pq:P2868";

/** Wikidata properties holding other catalogs' work IDs. */
export const WORK_ID_PROPERTIES = {
  librarything: "P1085",
  openlibrary: "P648",
  goodreads: "P8383",
} as const satisfies Partial<Record<WorkIdScheme, string>>;
type LinkedScheme = keyof typeof WORK_ID_PROPERTIES;
const LINKED_SCHEMES = Object.keys(WORK_ID_PROPERTIES) as LinkedScheme[];

export interface WikidataAwardOptions {
  /** Use the gateway `fetch`: it sets the User-Agent and the timeout, and queues and caches requests. */
  fetch?: GatewayFetch;
  /** A search whose award text matches more awards than this fails and asks for more specific text. Default 50. */
  maxAwards?: number;
  /** A search that finds more statements than this fails and asks for a narrower search. Default 2000. */
  maxStatements?: number;
  /**
   * When a book's ISBN yields no award statements, ask Open Library for the book's work and match its
   * Open Library ID (P648). Costs one Open Library request when Wikidata alone found no awards. If Open Library fails, Wikidata's own answer is kept.
   */
  openLibrary?: Pick<OpenLibraryClient, "workForIsbn">;
}

const term = z.object({ type: z.string(), value: z.string() });
const sparqlResults = z.object({ results: z.object({ bindings: z.array(z.record(z.string(), term)) }) });
type Binding = z.infer<typeof sparqlResults>["results"]["bindings"][number];

/** The item ID of an entity URI; undefined for anything else, such as an "unknown value" blank node. */
const qid = (value: z.infer<typeof term> | undefined) => {
  if (value?.type !== "uri" || !value.value.startsWith(ENTITY)) return undefined;
  const id = value.value.slice(ENTITY.length);
  return QID.test(id) ? id : undefined;
};

const stringLiteral = (value: string) => JSON.stringify(value);
const items = (ids: Iterable<string>) => [...ids].map((id) => `wd:${id}`).join(" ");

/**
 * Every way an ISBN can be written with hyphens. Wikidata stores ISBNs hyphenated, and where the hyphens go
 * depends on registration ranges, so the query asks for each possible split and matches exactly.
 */
export function isbnSpellings(value: string): string[] {
  const isbn13 = canonicalIsbn(value);
  if (!isbn13) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
  const prefix = isbn13.slice(0, 3);
  const body = isbn13.slice(3, 12);
  const isbn10 = prefix === "978" ? body + isbn10CheckDigit(body) : undefined;
  const spellings = new Set<string>([isbn13, ...(isbn10 ? [isbn10] : [])]);
  for (let group = 1; group <= 5; group++) {
    for (let publisher = 1; group + publisher < body.length; publisher++) {
      const parts = [body.slice(0, group), body.slice(group, group + publisher), body.slice(group + publisher)];
      spellings.add([prefix, ...parts, isbn13[12]].join("-"));
      if (isbn10) spellings.add([...parts, isbn10[9]].join("-"));
    }
  }
  return [...spellings];
}

function isbn10CheckDigit(body: string): string {
  const sum = [...body].reduce((total, digit, index) => total + Number(digit) * (10 - index), 0);
  const check = (11 - (sum % 11)) % 11;
  return check === 10 ? "X" : String(check);
}

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to"]);

/**
 * Spellings of a title to try as exact labels: as given, in title case and in sentence case. Labels match
 * exactly, case included, and the service's fuzzy search is a rate-limited service of its own.
 */
export function titleSpellings(value: string): string[] {
  const title = value.trim().replace(/\s+/g, " ");
  if (!title) return [];
  const words = title.toLowerCase().split(" ");
  const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
  const titleCase = words
    .map((word, index) =>
      index === 0 || index === words.length - 1 || !SMALL_WORDS.has(word) ? capitalize(word) : word,
    )
    .join(" ");
  return [...new Set([title, titleCase, capitalize(words.join(" "))])];
}

/** "Stuart, Douglas" and "Douglas Stuart" both become "douglas stuart". */
export function authorKey(value: string): string {
  const name = value.trim().replace(/\s+/g, " ");
  const [last, first, ...rest] = name.split(",").map((part) => part.trim());
  return (first && !rest.length ? `${first} ${last}` : name).toLowerCase();
}

/**
 * Items that match the book: editions or works with the ISBN-13 (P212) or ISBN-10 (P957), items with one of the
 * given catalog IDs, or items whose English label is the title, by that author when one is given. Also returns
 * the works that matching editions belong to (P629).
 */
export const bookMatchQuery = (book: { isbn?: string; title?: string; author?: string; ids?: WorkIds }) => {
  const branches: string[] = [];
  if (book.ids?.wikidata) {
    if (!QID.test(book.ids.wikidata)) throw new Error(`"${book.ids.wikidata}" is not a Wikidata item ID.`);
    branches.push(`{ VALUES ?item { wd:${book.ids.wikidata} } }`);
  }
  if (book.isbn) {
    branches.push(`{ VALUES ?isbn { ${isbnSpellings(book.isbn).map(stringLiteral).join(" ")} }
    { ?item wdt:P212 ?isbn } UNION { ?item wdt:P957 ?isbn } }`);
  }
  for (const scheme of LINKED_SCHEMES) {
    const id = book.ids?.[scheme];
    if (id)
      branches.push(
        `{ VALUES ?match_${scheme} { ${stringLiteral(id)} } ?item wdt:${WORK_ID_PROPERTIES[scheme]} ?match_${scheme} }`,
      );
  }
  const titles = book.title ? titleSpellings(book.title) : [];
  if (titles.length) {
    const names = titles.flatMap((title) => [`${stringLiteral(title)}@en`, `${stringLiteral(title)}@mul`]).join(" ");
    const author = book.author
      ? `
    ?item wdt:P50 ?author .
    ?author rdfs:label|skos:altLabel ?authorName .
    FILTER(LANG(?authorName) IN ("en", "mul") && LCASE(STR(?authorName)) = ${stringLiteral(authorKey(book.author))})`
      : "";
    branches.push(`{ VALUES ?name { ${names} }
    { ?item rdfs:label ?name } UNION { ?item skos:altLabel ?name }${author} }`);
  }
  return `SELECT DISTINCT ?item ?work ?librarything ?openlibrary ?goodreads WHERE {
  ${KEEP_ORDER}
  ${branches.join("\n  UNION ")}
  OPTIONAL { ?item wdt:P629 ?work }
  BIND(COALESCE(?work, ?item) AS ?matchedWork)
  ${LINKED_SCHEMES.map((scheme) => `OPTIONAL { ?matchedWork wdt:${WORK_ID_PROPERTIES[scheme]} ?${scheme} }`).join("\n  ")}
}`;
};

/** Wins and nominations of the given items, stated on the item itself or on a person "for work". */
export const workAwardsQuery = (
  ids: Iterable<string>,
) => `SELECT ?work ?workLabel ?statement ?won ?award ?awardLabel ?time ?stage ?stageLabel ?librarything ?openlibrary ?goodreads WHERE {
  VALUES ?work { ${items(ids)} }
  ${KEEP_ORDER}
  {
    { ?work p:P166 ?statement . ?statement ps:P166 ?award . BIND(true AS ?won) }
    UNION { ?statement pq:P1686 ?work . ?statement ps:P166 ?award . BIND(true AS ?won) }
    UNION { ?work p:P1411 ?statement . ?statement ps:P1411 ?award . BIND(false AS ?won) }
    UNION { ?statement pq:P1686 ?work . ?statement ps:P1411 ?award . BIND(false AS ?won) }
  }
  ?statement wikibase:rank ?rank .
  FILTER(?rank != wikibase:DeprecatedRank)
  FILTER EXISTS { ?award wdt:P31/wdt:P279* wd:Q378427 }
  OPTIONAL { ?work rdfs:label ?workLabel . FILTER(LANG(?workLabel) = "en") }
  OPTIONAL { ?award rdfs:label ?awardLabel . FILTER(LANG(?awardLabel) = "en") }
  OPTIONAL { ?statement pq:P585 ?time }
  OPTIONAL { ?statement ${STAGE_QUALIFIERS} ?stage . OPTIONAL { ?stage rdfs:label ?stageLabel . FILTER(LANG(?stageLabel) = "en") } }
  ${LINKED_SCHEMES.map((scheme) => `OPTIONAL { ?work wdt:${WORK_ID_PROPERTIES[scheme]} ?${scheme} }`).join("\n  ")}
}`;

/** Literary awards whose English name or alias contains the text. */
export const awardNameQuery = (text: string, limit: number) => `SELECT DISTINCT ?award ?awardLabel WHERE {
  ?award wdt:P31/wdt:P279* wd:Q378427 .
  ?award rdfs:label|skos:altLabel ?name .
  FILTER(LANG(?name) = "en" && CONTAINS(LCASE(?name), ${stringLiteral(text.toLowerCase())}))
  OPTIONAL { ?award rdfs:label ?awardLabel . FILTER(LANG(?awardLabel) = "en") }
} LIMIT ${limit}`;

/**
 * Statements for the given awards. A person's statement counts only when it names the work, and deprecated
 * statements are known to be wrong. Wins come from P166 and every other stage from P1411.
 */
export const awardStatementsQuery = (
  ids: Iterable<string>,
  { won, nominated, year, limit }: { won: boolean; nominated: boolean; year?: number; limit: number },
) => {
  const branches = [
    ...(won ? ["{ ?statement ps:P166 ?award . ?subject p:P166 ?statement . BIND(true AS ?won) }"] : []),
    ...(nominated ? ["{ ?statement ps:P1411 ?award . ?subject p:P1411 ?statement . BIND(false AS ?won) }"] : []),
  ];
  return `SELECT ?work ?workLabel ?statement ?won ?award ?time ?stage ?stageLabel WHERE {
  VALUES ?award { ${items(ids)} }
  ${KEEP_ORDER}
  { ${branches.join(" UNION ")} }
  ?statement wikibase:rank ?rank .
  FILTER(?rank != wikibase:DeprecatedRank)
  ${year === undefined ? "OPTIONAL { ?statement pq:P585 ?time }" : `?statement pq:P585 ?time .\n  FILTER(YEAR(?time) = ${year})`}
  OPTIONAL { ?statement pq:P1686 ?forWork }
  FILTER(BOUND(?forWork) || NOT EXISTS { ?subject wdt:P31 wd:Q5 })
  BIND(COALESCE(?forWork, ?subject) AS ?work)
  OPTIONAL { ?work rdfs:label ?workLabel . FILTER(LANG(?workLabel) = "en") }
  OPTIONAL { ?statement ${STAGE_QUALIFIERS} ?stage . OPTIONAL { ?stage rdfs:label ?stageLabel . FILTER(LANG(?stageLabel) = "en") } }
} LIMIT ${limit + 1}`;
};

/** Classify a stage item by its English label: only shortlists, finalists and longlists name a stage. */
export function wikidataStage(label: string): AwardStageLabel | undefined {
  if (/long[\s-]?list/i.test(label)) return { stage: "longlist", label };
  if (/short[\s-]?list|finalist/i.test(label)) return { stage: "shortlist", label };
  return undefined;
}

interface Statement {
  award: string;
  won: boolean;
  works: Map<string, string | undefined>;
  years: Set<number>;
  stages: Map<string, string | undefined>;
}

/**
 * Group result rows into entries: one per statement and work, then one per award, work, year and outcome, since
 * a win can be stated on both the book and its author.
 */
export function wikidataEntries(rows: readonly Binding[], awardNames: ReadonlyMap<string, string>, isbns: string[]) {
  const statements = new Map<string, Statement>();
  const workIds = new Map<string, WorkIds>();
  for (const row of rows) {
    const award = qid(row.award);
    const work = qid(row.work);
    const key = row.statement?.value;
    if (!award || !work || !key) continue;
    const ids = workIds.get(work) ?? { wikidata: work };
    for (const scheme of LINKED_SCHEMES) {
      const id = row[scheme]?.value;
      // Open Library IDs on works are sometimes edition IDs (OL…M); only work IDs (OL…W) name the work.
      if (id && !ids[scheme] && (scheme !== "openlibrary" || /^OL\d+W$/.test(id))) ids[scheme] = id;
    }
    workIds.set(work, ids);
    const statement = statements.get(key) ?? {
      award,
      won: row.won?.value === "true",
      works: new Map(),
      years: new Set(),
      stages: new Map(),
    };
    statement.works.set(work, statement.works.get(work) ?? row.workLabel?.value);
    const year = row.time?.value.match(/^(\d{4})-/)?.[1];
    if (year) statement.years.add(Number(year));
    const stage = qid(row.stage);
    if (stage) statement.stages.set(stage, statement.stages.get(stage) ?? row.stageLabel?.value);
    statements.set(key, statement);
  }
  const entries = new Map<string, AwardEntry>();
  for (const statement of statements.values()) {
    const stages = [...statement.stages.values()].flatMap((label) => {
      const stage = label ? wikidataStage(label) : undefined;
      return stage ? [stage] : [];
    });
    if (statement.won) stages.unshift({ stage: "winner", label: "Winner" });
    else if (!stages.length) stages.push({ stage: "nominee", label: "Nominee" });
    const year = statement.years.size ? Math.min(...statement.years) : undefined;
    const award = {
      id: statement.award,
      name: awardNames.get(statement.award) ?? statement.award,
      aliases: [],
      type: "literary award",
      url: `https://www.wikidata.org/wiki/${statement.award}`,
    };
    for (const [workId, title] of statement.works) {
      const entry: AwardEntry = {
        source: WIKIDATA_SOURCE_ID,
        award,
        workId,
        ...(title ? { title } : {}),
        stages,
        ...(year !== undefined ? { year } : {}),
        isbns,
        workIds: workIds.get(workId) ?? { wikidata: workId },
      };
      const key = awardEntryKey(entry);
      if (!entries.has(key)) entries.set(key, entry);
    }
  }
  return [...entries.values()];
}

export function createWikidataAwardLookup(options: WikidataAwardOptions = {}): AwardLookup {
  const maxAwards = options.maxAwards ?? 50;
  const maxStatements = options.maxStatements ?? 2000;

  const query = async (sparql: string): Promise<Binding[]> => {
    let response: Response;
    try {
      response = await (options.fetch ?? fetch)(ENDPOINT, {
        method: "POST",
        headers: {
          Accept: "application/sparql-results+json",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ query: sparql }),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        // Queries only read, so a rate limited one is safe to send again.
        retryOnRateLimit: true,
      });
    } catch (error) {
      if (error instanceof ConfigError || error instanceof ProviderError) throw error;
      throw new ProviderError("The Wikidata Query Service could not be reached.");
    }
    if (response.status === 429) {
      const retry = response.headers.get("Retry-After");
      throw new ProviderError(
        `The Wikidata Query Service is rate limiting requests${retry ? `; retry after ${retry} seconds` : ""}.`,
      );
    }
    if (!response.ok) throw new ProviderError(`The Wikidata Query Service returned HTTP ${response.status}.`);
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new ProviderError("The Wikidata Query Service returned invalid JSON.");
    }
    const parsed = sparqlResults.safeParse(data);
    if (!parsed.success) throw new ProviderError("The Wikidata Query Service returned invalid results.");
    return parsed.data.results.bindings;
  };

  const awardNames = (rows: readonly Binding[]) => {
    const names = new Map<string, string>();
    for (const row of rows) {
      const id = qid(row.award);
      if (id && row.awardLabel && !names.has(id)) names.set(id, row.awardLabel.value);
    }
    return names;
  };

  const matchBook = async (book: BookRef): Promise<{ entries: AwardEntry[]; workIds: WorkIds[] }> => {
    let isbn: string | undefined;
    if (book.isbn !== undefined) {
      isbn = canonicalIsbn(book.isbn);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
    }
    const matched = new Set<string>();
    const linked: WorkIds[] = [];
    const own = book.ids?.wikidata;
    if (own) {
      if (!QID.test(own)) throw new Error(`"${own}" is not a Wikidata item ID.`);
      matched.add(own);
    }
    const match = async (ref: Parameters<typeof bookMatchQuery>[0]) => {
      for (const row of await query(bookMatchQuery(ref))) {
        for (const id of [qid(row.item), qid(row.work)]) if (id) matched.add(id);
        const work = qid(row.work) ?? qid(row.item);
        if (work) {
          const workIds: WorkIds = { wikidata: work };
          for (const scheme of LINKED_SCHEMES) {
            const id = row[scheme]?.value;
            if (id && (scheme !== "openlibrary" || /^OL\d+W$/.test(id))) workIds[scheme] = id;
          }
          linked.push(workIds);
        }
      }
    };
    const ids = Object.fromEntries(
      LINKED_SCHEMES.flatMap((scheme) => (book.ids?.[scheme] ? [[scheme, book.ids[scheme]]] : [])),
    );
    const title = book.title?.trim();
    if (isbn || title || own || Object.keys(ids).length) {
      await match({
        ...(isbn ? { isbn } : {}),
        ...(title ? { title } : {}),
        ...(title && book.author?.trim() ? { author: book.author } : {}),
        ids: { ...ids, ...(own ? { wikidata: own } : {}) },
      });
    }
    let rows = matched.size ? await query(workAwardsQuery(matched)) : [];
    if (!rows.length && isbn && options.openLibrary) {
      // Best effort: an Open Library failure must not discard the IDs and answers Wikidata already gave.
      const work = await options.openLibrary.workForIsbn(isbn).catch((error: unknown) => {
        if (error instanceof ProviderError) return undefined;
        throw error;
      });
      if (work) {
        const previous = new Set(matched);
        await match({ ids: { openlibrary: work } });
        const added = [...matched].filter((id) => !previous.has(id));
        if (added.length) rows = await query(workAwardsQuery(added));
      }
    }
    return { entries: wikidataEntries(rows, awardNames(rows), isbn ? [isbn] : []), workIds: linked };
  };
  return {
    id: WIKIDATA_SOURCE_ID,
    matchBook,
    async forBook(book: BookRef) {
      return (await matchBook(book)).entries;
    },
    async search(awardQuery: AwardQuery) {
      if (awardQuery.source !== undefined && awardQuery.source !== WIKIDATA_SOURCE_ID) return [];
      const text = awardQuery.award?.trim();
      if (!text) throw new Error("Wikidata searches need award text, such as Booker.");
      const stages = awardQuery.stages?.length ? awardQuery.stages : undefined;
      const won = !stages || stages.includes("winner");
      const nominated = !stages || stages.some((stage) => stage !== "winner");
      const names = awardNames(await query(awardNameQuery(text, maxAwards + 1)));
      if (names.size > maxAwards) {
        throw new Error(`"${text}" matches more than ${maxAwards} Wikidata awards; use more of the award's name.`);
      }
      if (!names.size) return [];
      const rows = await query(
        awardStatementsQuery(names.keys(), {
          won,
          nominated,
          ...(awardQuery.year !== undefined ? { year: awardQuery.year } : {}),
          limit: maxStatements,
        }),
      );
      if (rows.length > maxStatements) {
        throw new Error(`More than ${maxStatements} Wikidata results; add a year or stage, or name one award.`);
      }
      // The award text may have matched an alias, so it is not checked again. The query narrows by stage only as
      // far as win or nomination: shortlists and longlists are labels, checked here.
      const { award: _text, ...rest } = awardQuery;
      return wikidataEntries(rows, names, []).filter((entry) => matchesAwardQuery(entry, rest));
    },
  };
}
