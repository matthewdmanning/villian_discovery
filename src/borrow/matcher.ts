import type { ThunderMedia } from "../shared/types.js";
import type { BookRequest } from "./input.js";

export interface MatchOptions {
  minTitleScore: number;
  minAuthorScore: number;
  ignoreSubtitle: boolean;
  allowPreRelease: boolean;
  mediaTypes: readonly string[];
}

export interface Match {
  media: ThunderMedia;
  titleScore: number;
  authorScore: number | undefined;
  isbnMatch: boolean;
}

/** Picks the best matching title, or undefined if nothing clears the thresholds. */
export function bestMatch(book: BookRequest, items: ThunderMedia[], o: MatchOptions): Match | undefined {
  return rankedMatches(book, items, o)[0];
}

/** Retains matching editions so the planner can choose an eligible, available format. */
export function rankedMatches(book: BookRequest, items: ThunderMedia[], o: MatchOptions): Match[] {
  const types = book.mediaTypes?.length ? book.mediaTypes : o.mediaTypes;
  const matches: (Match & { rank: number })[] = [];
  for (const media of items) {
    const type = media.type?.id;
    if (type && !types.includes(type)) continue;
    if (media.isPreReleaseTitle && !o.allowPreRelease) continue;
    const m = scoreMatch(book, media, o);
    if (!m) continue;
    // Rank: ISBN match first, then title+author score, then preferred media type.
    const typeBonus = type ? (types.length - types.indexOf(type)) / (types.length * 100) : 0;
    const rank = (m.isbnMatch ? 10 : 0) + m.titleScore + (m.authorScore ?? 0) + typeBonus;
    matches.push({ ...m, rank });
  }
  return matches.sort((a, b) => b.rank - a.rank).map(({ rank: _rank, ...match }) => match);
}

export function scoreMatch(book: BookRequest, media: ThunderMedia, o: MatchOptions): Match | undefined {
  if (book.titleId) {
    return media.id === book.titleId ? { media, titleScore: 1, authorScore: undefined, isbnMatch: false } : undefined;
  }
  const isbnMatch = book.isbn ? mediaHasIsbn(media, book.isbn) : false;
  if (book.isbn && !book.title) {
    return isbnMatch ? { media, titleScore: 1, authorScore: undefined, isbnMatch } : undefined;
  }
  const { author, matchMode } = book;
  const fullTitle = [media.title, media.subtitle].filter(Boolean).join(" ");
  const authors = mediaAuthors(media);
  if (matchMode === "keywords") {
    if (book.title && !fuzzyKeywords(fullTitle, book.title)) return undefined;
    if (author && !authors.some((name) => fuzzyKeywords(name, author))) return undefined;
    return { media, titleScore: 1, authorScore: author ? 1 : undefined, isbnMatch };
  }
  const titleScore = book.title ? titleSimilarity(book.title, media, o.ignoreSubtitle) : 1;
  const authorScore = author ? authorSimilarity(author, media) : undefined;
  if (isbnMatch) return { media, titleScore, authorScore, isbnMatch };
  if (matchMode === "text") {
    // The literal phrase over title and authors, or the title-by-author reading, each tolerating small typos.
    const literal = book.text ?? book.title;
    if (literal && fuzzyKeywords([fullTitle, ...authors].join(" "), literal))
      return { media, titleScore, authorScore, isbnMatch };
    if (
      book.title &&
      author &&
      fuzzyKeywords(fullTitle, book.title) &&
      authors.some((name) => fuzzyKeywords(name, author))
    )
      return { media, titleScore, authorScore, isbnMatch };
  }
  if (titleScore < o.minTitleScore) return undefined;
  if (authorScore !== undefined && authorScore < o.minAuthorScore) return undefined;
  return { media, titleScore, authorScore, isbnMatch };
}

export function titleSimilarity(wanted: string, media: ThunderMedia, ignoreSubtitle: boolean): number {
  const w = normalizeTitle(wanted, ignoreSubtitle);
  const candidates = [media.title];
  if (media.subtitle) candidates.push(`${media.title}: ${media.subtitle}`);
  return Math.max(...candidates.map((c) => dice(w, normalizeTitle(c, ignoreSubtitle))));
}

/** Use this function to obtain author names from a media record while excluding narrators and other identified contributors. */
export function mediaAuthors(media: Pick<ThunderMedia, "firstCreatorName" | "creators">): string[] {
  const creators = (Array.isArray(media.creators) ? media.creators : []).flatMap((creator) => {
    const name = typeof creator?.name === "string" ? creator.name.trim() : "";
    const role = typeof creator?.role === "string" ? creator.role.trim().toLowerCase() : "";
    return name ? [{ name, role }] : [];
  });
  const fallback = typeof media.firstCreatorName === "string" ? media.firstCreatorName.trim() : "";
  const authors = creators.filter(({ role }) => role === "author" || role === "writer").map(({ name }) => name);
  if (authors.length) return [...new Set(authors)];
  if (!creators.some(({ role }) => role)) {
    return [...new Set([fallback, ...creators.map(({ name }) => name)].filter(Boolean))];
  }
  const nonAuthors = new Set(
    creators
      .filter(({ role }) => role)
      .map(({ name }) => normalizeName(name, true))
      .filter(Boolean),
  );
  return fallback && !nonAuthors.has(normalizeName(fallback, true)) ? [fallback] : [];
}

/** Use this function to read explicitly credited narrator names from catalog or shelf creator records, in credit order. */
export function mediaNarrators(media: Pick<ThunderMedia, "creators">): string[] {
  const names = new Map<string, string>();
  for (const creator of Array.isArray(media.creators) ? media.creators : []) {
    if (typeof creator?.role !== "string" || creator.role.trim().toLowerCase() !== "narrator") continue;
    const name = typeof creator.name === "string" ? creator.name.trim() : "";
    const key = name.toLowerCase();
    if (name && !names.has(key)) names.set(key, name);
  }
  return [...names.values()];
}

/** Use this function to compare ISBN editions by the catalog media's full title and explicit author IDs. Missing IDs leave the edition unconfirmed. */
export function catalogEditionKey(media: ThunderMedia): string | undefined {
  const authorIds = new Set<number>();
  for (const creator of Array.isArray(media.creators) ? media.creators : []) {
    if (typeof creator?.role !== "string" || !/^(author|writer)$/i.test(creator.role.trim())) continue;
    if (typeof creator.id !== "number" || !Number.isSafeInteger(creator.id) || creator.id <= 0) return undefined;
    authorIds.add(creator.id);
  }
  const normalize = (text: string) => text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const title = normalize(media.title);
  if (!title || !authorIds.size) return undefined;
  return JSON.stringify([title, normalize(media.subtitle ?? ""), [...authorIds].sort((a, b) => a - b)]);
}

export function authorSimilarity(wanted: string, media: ThunderMedia): number {
  const names = mediaAuthors(media);
  if (!names.length) return 0;
  const w = normalizeName(wanted);
  return Math.max(...names.map((n) => dice(w, normalizeName(n))));
}

export function mediaHasIsbn(media: ThunderMedia, isbn: string): boolean {
  const wanted = new Set([isbn, toIsbn13(isbn)].filter(Boolean));
  for (const f of media.formats ?? []) {
    for (const id of f.identifiers ?? []) {
      if (!/isbn/i.test(id.type)) continue;
      const v = id.value.replace(/[\s-]/g, "").toUpperCase();
      if (wanted.has(v) || wanted.has(toIsbn13(v) ?? "")) return true;
    }
  }
  return false;
}

export function toIsbn13(isbn: string): string | undefined {
  if (/^\d{13}$/.test(isbn)) return isbn;
  if (!/^\d{9}[\dX]$/.test(isbn)) return undefined;
  const core = `978${isbn.slice(0, 9)}`;
  const sum = [...core].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return core + ((10 - (sum % 10)) % 10);
}

/** ISBN-13 for any spelling of an ISBN: hyphens, spaces, an `isbn:` prefix and ISBN-10 all compare equal. */
export function isbn13(value: string): string | undefined {
  return toIsbn13(
    value
      .replace(/^isbn:/i, "")
      .replace(/[\s-]/g, "")
      .toUpperCase(),
  );
}

const ARTICLES = /^(the|a|an)\s+/;

export function normalizeTitle(s: string, ignoreSubtitle: boolean): string {
  let t = fold(s);
  if (ignoreSubtitle) t = t.split(/[:(]/)[0] ?? t;
  t = t
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.replace(ARTICLES, "");
}

/** Order-insensitive name key; retaining initials supports stricter work identity matching. */
export function normalizeName(s: string, includeInitials = false): string {
  return fold(s)
    .replace(/[^\p{L} ]+/gu, " ")
    .split(/\s+/)
    .filter((p) => p && (includeInitials || !/^[a-z]$/.test(p))) // Latin initials only on request; keep single-character names
    .sort()
    .join(" ");
}

function fold(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ");
}

const searchWords = (s: string) =>
  fold(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Whether the folded `query` appears in `value` as whole words: "weir" finds "Andy Weir", not "Weirdo". */
export function containsKeywords(value: string, query: string): boolean {
  const keywords = searchWords(query).join(" ");
  return Boolean(keywords && ` ${searchWords(value).join(" ")} `.includes(` ${keywords} `));
}

/** Edit distance with adjacent transpositions (optimal string alignment), stopping once it exceeds `limit`. */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous2: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        value = Math.min(value, previous2[j - 2]! + 1);
      current.push(value);
      best = Math.min(best, value);
    }
    if (best > limit) return limit + 1;
    previous2 = previous;
    previous = current;
  }
  return previous[b.length]!;
}

/** Typos allowed in one search word: none for short words or numbers, one from 4 letters, two from 8. */
function allowedTypos(word: string): number {
  if (/\p{N}/u.test(word)) return 0;
  return word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
}

/**
 * Whether `query` finds `value` for interactive search: the folded phrase appears in it as whole words, or every
 * query word matches a whole word of `value` exactly or within a small number of typos. Part of a word never matches.
 * Word order does not matter. Identifiers such as ISBNs and title IDs must be compared exactly instead.
 */
export function fuzzyKeywords(value: string, query: string): boolean {
  if (containsKeywords(value, query)) return true;
  const wanted = searchWords(query);
  if (!wanted.length) return false;
  const words = searchWords(value);
  return wanted.every((word) =>
    words.some(
      (candidate) =>
        candidate === word ||
        // A typo budget must not turn a cut-off word back into a prefix match: "weir" does not find "Weird".
        (allowedTypos(word) > 0 &&
          !candidate.startsWith(word) &&
          editDistance(word, candidate, allowedTypos(word)) <= allowedTypos(word)),
    ),
  );
}

/** Sørensen–Dice coefficient over character bigrams. 1 = identical. */
export function dice(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2);
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    const n = grams.get(g) ?? 0;
    if (n > 0) {
      grams.set(g, n - 1);
      hits++;
    }
  }
  return (2 * hits) / (a.length + b.length - 2);
}
