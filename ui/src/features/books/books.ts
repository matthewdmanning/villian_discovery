import { detectFormat, type InputFormat, parseBooks } from "../../../../src/borrow/input.ts";
import { stripUndefined } from "../../../../src/shared/util.ts";
import type { BookDraftEdit } from "../../app/store.tsx";
import type { BookRequest } from "../../shared/api.ts";

export function parseBookDraft(
  text: string,
  format: "auto" | InputFormat,
  fileName?: string,
): { books: BookRequest[]; error?: string } {
  if (!text.trim()) return { books: [] };
  const fmt =
    format === "auto" ? (fileName ? detectFormat(fileName) : /^[[{]/.test(text.trimStart()) ? "json" : "text") : format;
  try {
    return { books: parseBooks(text, fmt) };
  } catch (e) {
    return { books: [], error: (e as Error).message };
  }
}

/** Applies the reader's per-row choices over the parsed books. A cleared choice (undefined) removes the parsed value. */
export function applyEdits(
  books: readonly BookRequest[],
  edits: Readonly<Record<number, BookDraftEdit>>,
): BookRequest[] {
  return books.map((book, index) => stripUndefined({ ...book, ...edits[index] }) as BookRequest);
}

/** Records a change to one row's choices, keeping its other choices. */
export function editRow(
  edits: Readonly<Record<number, BookDraftEdit>>,
  index: number,
  patch: BookDraftEdit,
): Record<number, BookDraftEdit> {
  return { ...edits, [index]: { ...edits[index], ...patch } };
}
