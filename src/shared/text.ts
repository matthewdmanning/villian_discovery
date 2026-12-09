/** Text keys for comparing titles and names across sources. */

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

export function fold(s: string): string {
  return s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/&/g, " and ");
}
