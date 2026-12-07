import { errorMessage } from "../shared/util.js";
import { timelineFromResponse } from "./libby-timeline.js";

/** A returned title as its source lists it, before the Shelf adds format and narrator. */
export interface ReturnedRow {
  id: string;
  title: string;
  author?: string;
}

export type ReturnedRows = { status: "available"; rows: ReturnedRow[] } | { status: "unavailable"; reason: string };

/** The Libby requests returned titles are read from. */
export interface ReturnedClient {
  timelineLoans(): Promise<unknown>;
}

/**
 * Use this function to read loan history from Libby's timeline, one title at a time, newest first.
 * The Shelf excludes current loans when presenting this history as returned titles.
 */
export async function readReturnedRows(client: ReturnedClient): Promise<ReturnedRows> {
  let timeline: ReturnType<typeof timelineFromResponse>;
  try {
    timeline = timelineFromResponse(await client.timelineLoans());
  } catch (error) {
    return { status: "unavailable", reason: `Could not read Libby's loan timeline: ${errorMessage(error)}` };
  }
  const rows = new Map<string, ReturnedRow>();
  for (const { title, author, activity } of timeline.toSorted((left, right) => right.timestamp - left.timestamp)) {
    // Loan exports can record borrows and renewals without a return event. Exclude unrelated activities.
    if (activity && !/borrow|return|renew/i.test(activity)) continue;
    if (!rows.has(title.titleId))
      rows.set(title.titleId, { id: title.titleId, title: title.text, ...(author ? { author } : {}) });
  }
  return { status: "available", rows: [...rows.values()] };
}
