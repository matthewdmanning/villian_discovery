import type { AwardEntry, AwardStage } from "../../../../src/awards/award-source.ts";
import { type AwardList, type CatalogAward, entryIsForAward } from "../../../../src/awards/catalog/catalog.ts";
import { canonicalIsbn } from "../../../../src/books/book-metadata.ts";
import type { BookRequest } from "../../../../src/borrow/input.ts";
import { fuzzyKeywords } from "../../../../src/borrow/matcher.ts";

export const listLabel: Record<AwardList, string> = {
  nominee: "Nominees",
  shortlist: "Short list",
  longlist: "Long list",
};

/** The stages ticked for each award, by catalog ID. An award is selected when it has any. */
export type AwardSelection = Record<string, AwardStage[]>;

/** Use this function to flip one stage of one award. An award with no stage left leaves the selection. */
export function toggleStage(selection: AwardSelection, awardId: string, stage: AwardStage): AwardSelection {
  const current = selection[awardId] ?? [];
  const next = current.includes(stage) ? current.filter((value) => value !== stage) : [...current, stage];
  const { [awardId]: _removed, ...rest } = selection;
  return next.length ? { ...rest, [awardId]: next } : rest;
}

/** Use this function to list entries of the selected awards that reached a selected stage, in award order. */
export function selectedEntries(
  awards: readonly CatalogAward[],
  fetched: Readonly<Record<string, readonly AwardEntry[]>>,
  selection: AwardSelection,
): AwardEntry[] {
  return awards.flatMap((award) => {
    const stages = selection[award.id];
    if (!stages?.length) return [];
    return (fetched[award.id] ?? []).filter(
      (entry) => entryIsForAward(entry, award) && entry.stages.some(({ stage }) => stages.includes(stage)),
    );
  });
}

/**
 * Use this function to apply the Search tab's text to an award entry. An ISBN matches exactly. Plain text and
 * `title:` match the entry's title. Award data has no author, so `author:` cannot narrow it.
 */
export function matchesAwardSearch(entry: AwardEntry, request: BookRequest | undefined): boolean {
  if (!request) return true;
  if (request.isbn) {
    const isbn = canonicalIsbn(request.isbn);
    return Boolean(isbn) && entry.isbns.includes(isbn as string);
  }
  if (request.titleId) return false;
  const wanted = request.matchMode === "text" ? (request.text ?? request.title) : request.title;
  return !wanted || fuzzyKeywords(entry.title ?? "", wanted);
}
