import type { AwardQuery, AwardSocketResult } from "../../../src/awards/award-source.js";
import type { IsbnLookup, IsbnResolution } from "../../../src/books/book-metadata.js";
import type { BookRequest } from "../../../src/borrow/input.js";
import type { BookResult, ResultStatus } from "../../../src/borrow/runner.js";
import type { ListLibraryAvailability } from "../../../src/libby/libby-list-availability.ts";
import type { ListsData, PastCheckouts } from "../../../src/libby/libby-lists.ts";
import type { ShelfData } from "../../../src/libby/libby-shelf.ts";
import type { ReviewIO } from "../../../src/reviews/review-io.ts";
import type { ApiContract } from "../../../src/shared/api-routes.ts";
import type { LibbyCard, ThunderMedia } from "../../../src/shared/types.js";
import type { SyncSettings } from "../../../src/sync/sync-config.ts";
import type { SyncApplyReport, SyncApprovals, SyncPlan, SyncPreviewOptions } from "../../../src/sync/sync-plan.ts";
import type { Config } from "./config.ts";

/** One `search` row: what a card's library would match. */
export interface Match {
  card: LibbyCard;
  media: ThunderMedia;
  titleScore: number;
  authorScore?: number;
  isbnMatch?: boolean;
}

/**
 * What the UI needs from library operations and cross-service reconciliation.
 */
export interface LibraryApi {
  readonly demo: boolean;
  reviews: ReviewIO;
  cards(tokenFile: string): Promise<LibbyCard[]>;
  shelfSection(section: keyof ShelfData): Promise<ShelfData[keyof ShelfData]>;
  /** Format and narrators of titles by ID, for rows a section returned without them. */
  shelfTitles(ids: string[]): Promise<ApiContract["POST /api/shelf/titles"]["output"]>;
  tags(): Promise<unknown>;
  lists(): Promise<ListsData>;
  /** Past Libby loans, from Libby's Borrowed tag. */
  pastCheckouts(): Promise<PastCheckouts>;
  listAvailability(titleId: string): Promise<ListLibraryAvailability[]>;
  lookupIsbn: IsbnLookup;
  resolveIsbn(isbn: string): Promise<IsbnResolution>;
  search(book: BookRequest, config: Config): Promise<Match[]>;
  searchAwards(query: AwardQuery): Promise<AwardSocketResult>;
  run(books: BookRequest[], config: Config): Promise<BookResult[]>;
  previewSync(options?: SyncPreviewOptions): Promise<SyncPlan>;
  applySync(planId: string, approvals: SyncApprovals): Promise<SyncApplyReport>;
  getSyncSettings(): Promise<SyncSettings>;
  saveSyncSettings(input: unknown): Promise<SyncSettings>;
}

export type { PastCheckouts } from "../../../src/libby/libby-lists.ts";
export type { ShelfData, ShelfEntry, ShelfTab } from "../../../src/libby/libby-shelf.ts";
export type { BookRequest, BookResult, LibbyCard, ResultStatus };
