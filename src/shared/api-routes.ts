// Every local server route, declared once. The server, the web UI and the extension type their calls against this.
import type { AwardQuery, AwardSocketResult } from "../awards/award-source.js";
import type { IsbnLookup, IsbnResolution } from "../books/book-metadata.js";
import type { BookRatingResult } from "../books/book-ratings.js";
import type { BookRecommendationResult } from "../books/book-recommendations.js";
import type { BookRequest } from "../borrow/input.js";
import type { BookResult, Runner } from "../borrow/runner.js";
import type { ListLibraryAvailability } from "../libby/libby-list-availability.js";
import type { ListsData, PastCheckouts } from "../libby/libby-lists.js";
import type { lookUpTitles, ShelfTab } from "../libby/libby-shelf.js";
import type { ReviewMergeResult } from "../reviews/review-file-store.js";
import type { ReviewDraft, ReviewDrafts } from "../reviews/review-io.js";
import type { SyncSettings } from "../sync/sync-config.js";
import type { SyncApplyReport, SyncPlan, SyncPreviewOptions } from "../sync/sync-plan.js";
import type { ShelfHistoryMergeResult } from "../sync/sync-shelf-history.js";
import type { LibbyCard } from "./types.js";

type Route<Input, Output> = { input: Input; output: Output };

/** Request body and reply of each route, keyed by method and path. */
export interface ApiContract {
  "GET /api/status": Route<void, { app: string; connected: boolean; build: string; pid: number }>;
  "POST /api/libby/session": Route<{ identityToken: string }, { saved: boolean }>;
  "POST /api/extension/report": Route<{ message: string }, { ok: boolean }>;
  "GET /api/cards": Route<void, LibbyCard[]>;
  "GET /api/shelf/checkedOut": Route<void, ShelfTab>;
  "GET /api/shelf/holds": Route<void, ShelfTab>;
  "GET /api/shelf/returned": Route<void, ShelfTab>;
  "POST /api/shelf/titles": Route<{ ids: string[] }, Awaited<ReturnType<typeof lookUpTitles>>>;
  "POST /api/timeline/import": Route<{ url: string } | { timeline: unknown }, { count: number; updatedAt: number }>;
  "GET /api/lists": Route<void, ListsData>;
  "GET /api/past-checkouts": Route<void, PastCheckouts>;
  "POST /api/lists/availability": Route<{ titleId: string }, ListLibraryAvailability[]>;
  "GET /api/tags": Route<void, unknown>;
  "POST /api/isbn": Route<{ isbn: string }, Awaited<ReturnType<IsbnLookup>>>;
  "POST /api/isbn/resolve": Route<{ isbn: string }, IsbnResolution>;
  "POST /api/ratings": Route<{ isbn: string }, BookRatingResult[]>;
  "POST /api/recommendations": Route<{ isbn: string; count?: number; userId?: string }, BookRecommendationResult[]>;
  "POST /api/search": Route<{ book: BookRequest; config?: unknown }, Awaited<ReturnType<Runner["searchMatches"]>>>;
  "POST /api/awards/search": Route<{ query: AwardQuery }, AwardSocketResult>;
  "POST /api/run": Route<{ books: BookRequest[]; config?: unknown }, BookResult[]>;
  "GET /api/reviews": Route<void, ReviewDrafts>;
  "PUT /api/reviews": Route<{ draft: ReviewDraft }, { saved: boolean }>;
  "POST /api/reviews/import": Route<{ drafts: ReviewDrafts }, ReviewMergeResult>;
  "GET /api/sync/settings": Route<void, SyncSettings>;
  "PUT /api/sync/settings": Route<unknown, SyncSettings>;
  "POST /api/sync/settings/import": Route<unknown, { imported: boolean }>;
  "POST /api/sync/history/import": Route<{ histories: Record<string, unknown> }, ShelfHistoryMergeResult>;
  "POST /api/sync/preview": Route<SyncPreviewOptions, SyncPlan>;
  "POST /api/sync/apply": Route<{ planId: string; approvals: unknown }, SyncApplyReport>;
}

export type ApiRoute = keyof ApiContract;

/**
 * How each route treats the server's kept reads: a `read` shares its result for a short cooldown, a `write`
 * changes an account or settings and so makes kept reads stale, and `direct` does neither.
 */
export const ROUTE_KINDS: Record<ApiRoute, "read" | "write" | "direct"> = {
  "GET /api/status": "direct",
  "POST /api/libby/session": "direct",
  "POST /api/extension/report": "direct",
  "GET /api/cards": "read",
  "GET /api/shelf/checkedOut": "read",
  "GET /api/shelf/holds": "read",
  "GET /api/shelf/returned": "read",
  "POST /api/shelf/titles": "read",
  "POST /api/timeline/import": "write",
  "GET /api/lists": "read",
  "GET /api/past-checkouts": "read",
  "POST /api/lists/availability": "read",
  "GET /api/tags": "read",
  "POST /api/isbn": "read",
  "POST /api/isbn/resolve": "read",
  "POST /api/ratings": "read",
  "POST /api/recommendations": "read",
  "POST /api/search": "read",
  "POST /api/awards/search": "read",
  "POST /api/run": "write",
  "GET /api/reviews": "direct",
  "PUT /api/reviews": "direct",
  "POST /api/reviews/import": "write",
  "GET /api/sync/settings": "direct",
  "PUT /api/sync/settings": "write",
  "POST /api/sync/settings/import": "write",
  "POST /api/sync/history/import": "write",
  "POST /api/sync/preview": "read",
  "POST /api/sync/apply": "write",
};
