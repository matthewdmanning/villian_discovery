import { errorMessage } from "../shared/util.js";
import type { LibbyClient } from "./libby-client.js";
import { readPastCheckouts } from "./libby-lists.js";

/** A returned title as its source lists it, before the Shelf adds format and narrator. */
export interface ReturnedRow {
  id: string;
  title: string;
  author?: string;
}

export type ReturnedRows = { status: "available"; rows: ReturnedRow[] } | { status: "unavailable"; reason: string };

/** The Libby requests returned titles are read from. */
export type ReturnedClient = Pick<LibbyClient, "tags" | "taggings">;

/**
 * Use this function to read returned titles from Libby's Borrowed tag, the same source as past checkouts in Sync.
 * The tag also holds current loans; the Shelf leaves those out.
 */
export async function readReturnedRows(client: ReturnedClient): Promise<ReturnedRows> {
  try {
    const past = await readPastCheckouts(client);
    if (past.status === "unavailable") return past;
    return {
      status: "available",
      rows: past.items.map((item) => ({
        id: item.id,
        title: item.title,
        ...(item.author ? { author: item.author } : {}),
      })),
    };
  } catch (error) {
    return { status: "unavailable", reason: `Could not read Libby's Borrowed tag: ${errorMessage(error)}` };
  }
}
