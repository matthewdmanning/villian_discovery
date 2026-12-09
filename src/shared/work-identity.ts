/**
 * The single source of truth for deciding whether two book records name the same work. A work spans every
 * edition and format, so work-level data such as awards applies to all of them; reading progress does not, and
 * callers that match progress must also require compatible formats.
 *
 * Matching is tight: titles and authors must agree exactly after normalization. Abbreviations are allowed (a
 * given name written as an initial, "Dr" for "Doctor") and one side may drop a subtitle; misspellings and two
 * different subtitles are not, so there is no fuzzy scoring here.
 */
import { fold, normalizeName, normalizeTitle } from "./text.js";

export interface WorkRef {
  title: string;
  /** A subtitle the source keeps apart from the title. The other side may drop it, but not replace it. */
  subtitle?: string | undefined;
  /** Credited authors. A side listing fewer authors must have each of them on the other side. */
  authors: readonly string[];
}

/** Title words written both ways; both sides are expanded, so either spelling matches the other. */
const TITLE_ABBREVIATIONS: Record<string, string> = {
  dr: "doctor",
  mr: "mister",
  st: "saint",
  vol: "volume",
  pt: "part",
};
const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);

function titleKey(title: string, ignoreSubtitle: boolean): string {
  return normalizeTitle(title, ignoreSubtitle)
    .split(" ")
    .map((word) => TITLE_ABBREVIATIONS[word] ?? word)
    .join(" ");
}

/** A record's full title (a subtitle kept apart joined back on) and its main title without any subtitle. */
function titleForms(work: WorkRef): { full: string; main: string } {
  const full = titleKey(work.subtitle?.trim() ? `${work.title}: ${work.subtitle}` : work.title, false);
  return { full, main: titleKey(work.title, true) };
}

/**
 * Use this function to compare titles exactly after normalization and abbreviation expansion. One side may drop a
 * subtitle the other has ("Piranesi", "Piranesi: A Novel"); two different subtitles never match.
 */
export function sameTitle(left: WorkRef, right: WorkRef): boolean {
  const a = titleForms(left);
  const b = titleForms(right);
  if (!a.full || !b.full) return false;
  if (a.full === b.full) return true;
  // A title without a subtitle is its own main title; it matches the other side's main title.
  return (a.full === a.main && a.main === b.main) || (b.full === b.main && b.main === a.main);
}

/** Name parts in reading order: "Clarke, Susanna" becomes "susanna clarke" and "J.R.R." becomes "j r r". */
function nameParts(name: string): string[] {
  const commas = name.split(",").map((part) => part.trim());
  const ordered =
    commas.length === 2 && commas[1] && !NAME_SUFFIXES.has(fold(commas[1]).replace(/[^\p{L}]/gu, ""))
      ? `${commas[1]} ${commas[0]}`
      : name;
  return fold(ordered)
    .replace(/[^\p{L}]+/gu, " ")
    .split(" ")
    .filter((part) => part && !NAME_SUFFIXES.has(part));
}

/** One given name, or its initial. */
const samePart = (left: string, right: string) =>
  left === right || (left.length === 1 && right.startsWith(left)) || (right.length === 1 && left.startsWith(right));

/**
 * Use this function to compare two author names. The surname must match exactly and every given name must match
 * or be its initial ("S. Clarke", "Susanna Clarke"); names in another order match only when spelled out in full.
 */
export function sameAuthor(left: string, right: string): boolean {
  const full = normalizeName(left, true);
  if (full && full === normalizeName(right, true)) return true;
  const a = nameParts(left);
  const b = nameParts(right);
  if (a.length < 2 || a.length !== b.length || a.at(-1) !== b.at(-1)) return false;
  return a.slice(0, -1).every((part, index) => samePart(part, b[index]!));
}

/** Whether each author of the shorter list matches a different author of the longer one. */
function sameAuthors(left: readonly string[], right: readonly string[]): boolean {
  const [few, many] = left.length <= right.length ? [left, right] : [right, left];
  if (!few.length) return false;
  const used = new Set<number>();
  return few.every((name) => {
    const index = many.findIndex((other, position) => !used.has(position) && sameAuthor(name, other));
    if (index < 0) return false;
    used.add(index);
    return true;
  });
}

/** Use this function to decide whether two records name the same work: an exact title and matching authors. */
export function sameWork(left: WorkRef, right: WorkRef): boolean {
  return sameTitle(left, right) && sameAuthors(left.authors, right.authors);
}

/**
 * Use this function to index records before comparing them with `sameWork`: two records of one work always share
 * this key (the title's first word), but sharing it does not make them one work. Undefined when the record has no
 * usable title or author.
 */
export function workBucket(work: WorkRef): string | undefined {
  const [first] = titleKey(work.title, true).split(" ");
  return first && work.authors.some((name) => name.trim()) ? first : undefined;
}
