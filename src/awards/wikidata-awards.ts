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
import { ProviderError } from "../shared/errors.js";
import type { AwardEntry, AwardLookup, AwardQuery, AwardStageLabel } from "./award-source.js";
import { matchesAwardQuery } from "./award-source.js";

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

export interface WikidataAwardOptions {
  fetch?: typeof fetch;
  /** Wikimedia asks clients to identify themselves, ideally with contact details. */
  userAgent?: string;
  timeoutMs?: number;
  /** A search whose award text matches more awards than this fails and asks for more specific text. Default 50. */
  maxAwards?: number;
  /** A search that finds more statements than this fails and asks for a narrower search. Default 2000. */
  maxStatements?: number;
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

/** Editions or works with the ISBN-13 (P212) or ISBN-10 (P957), and the works they are editions of (P629). */
export const isbnQuery = (isbn: string) => `SELECT ?item ?work WHERE {
  VALUES ?isbn { ${isbnSpellings(isbn).map(stringLiteral).join(" ")} }
  { ?item wdt:P212 ?isbn } UNION { ?item wdt:P957 ?isbn }
  OPTIONAL { ?item wdt:P629 ?work }
}`;

/** Wins and nominations of the given items, stated on the item itself or on a person "for work". */
export const workAwardsQuery = (
  ids: Iterable<string>,
) => `SELECT ?work ?workLabel ?statement ?won ?award ?awardLabel ?time ?stage ?stageLabel WHERE {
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
  for (const row of rows) {
    const award = qid(row.award);
    const work = qid(row.work);
    const key = row.statement?.value;
    if (!award || !work || !key) continue;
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
      const key = [award.id, workId, year, stages.map(({ label }) => label).join("|")].join("\u0000");
      if (entries.has(key)) continue;
      entries.set(key, {
        source: WIKIDATA_SOURCE_ID,
        award,
        workId,
        ...(title ? { title } : {}),
        stages,
        ...(year !== undefined ? { year } : {}),
        isbns,
      });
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
          "User-Agent": options.userAgent ?? "libby-shelf-awards/0.1",
        },
        body: new URLSearchParams({ query: sparql }),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(options.timeoutMs ?? 65_000),
      });
    } catch {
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

  return {
    id: WIKIDATA_SOURCE_ID,
    async byIsbn(value) {
      const isbn = canonicalIsbn(value);
      if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
      const works = new Set<string>();
      for (const row of await query(isbnQuery(isbn))) {
        for (const id of [qid(row.item), qid(row.work)]) if (id) works.add(id);
      }
      if (!works.size) return [];
      const rows = await query(workAwardsQuery(works));
      return wikidataEntries(rows, awardNames(rows), [isbn]);
    },
    async search(awardQuery: AwardQuery) {
      const text = awardQuery.award?.trim();
      if (!text) throw new Error("Wikidata searches need award text, such as Booker.");
      if (awardQuery.source !== undefined && awardQuery.source !== WIKIDATA_SOURCE_ID) return [];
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
