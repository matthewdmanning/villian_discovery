import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { InputFormat } from "../../../src/borrow/input.ts";
import type { ReviewDraft, ReviewDrafts } from "../../../src/reviews/review-io.ts";
import type { SyncField } from "../../../src/sync/sync.ts";
import type { SyncApplyReport, SyncApprovals, SyncPlan } from "../../../src/sync/sync-plan.ts";
import { type BookRequest, type BookResult, demoApi, type LibbyCard, type LibraryApi } from "../shared/api.ts";
import { type Config, type ConfigInput, resolve, setPath } from "../shared/config.ts";
import { options, type ScreenId, screens } from "../shared/spec.ts";
import { useResource } from "../shared/use-resource.ts";

export type BookDraftEdit = {
  mediaTypes?: BookRequest["mediaTypes"] | undefined;
  action?: BookRequest["action"] | undefined;
  libraries?: BookRequest["libraries"] | undefined;
};
export type BookDraft = {
  text: string;
  fileName?: string | undefined;
  format: "auto" | InputFormat;
  edits: Record<number, BookDraftEdit>;
};
/** How long to wait after the last review edit before saving. */
export const REVIEW_SAVE_DELAY_MS = 500;
export type { ReviewDraft } from "../../../src/reviews/review-io.ts";

interface Store {
  api: LibraryApi;
  screen: ScreenId;
  go(id: ScreenId): void;
  overrides: ConfigInput;
  config: Config;
  configError?: string;
  set(path: string, value: unknown): void;
  cards: LibbyCard[];
  cardsLoading: boolean;
  cardsError?: string;
  refreshCards(): void;
  /** Reload cards immediately after an observed account change. */
  forceRefreshCards(): void;
  books: BookRequest[];
  setBooks(b: BookRequest[]): void;
  draft: BookDraft;
  setDraft(patch: Partial<BookDraft>): void;
  results: { rows: BookResult[]; dryRun: boolean } | undefined;
  setResults(r: { rows: BookResult[]; dryRun: boolean } | undefined): void;
  syncResult:
    | { rows: SyncField[]; plan: SyncPlan; report?: SyncApplyReport; comparedAt: string; review: SyncApprovals }
    | undefined;
  setSyncResult(result: Store["syncResult"]): void;
  syncBusy: boolean;
  setSyncBusy(value: boolean): void;
  syncError: string | undefined;
  setSyncError(value: string | undefined): void;
  /** Unposted reviews by Libby title ID, retained while moving between screens. */
  reviewDrafts: Readonly<Record<string, ReviewDraft>>;
  setReviewDraft(libbyId: string, patch: Partial<ReviewDraft>): void;
  reviewReady: boolean;
  reviewError: string | undefined;
  flushReviews(): Promise<void>;
  /** Libby title ID of the book being reviewed. */
  reviewBook: string | undefined;
  setReviewBook(libbyId: string | undefined): void;
}

const Ctx = createContext<Store | null>(null);
const KEY = "libby-shelf.config";
const NO_CARDS: LibbyCard[] = [];

/** Saved overrides. The UI starts in dry run (wireframe default) until the user turns it off. */
function load(): ConfigInput {
  try {
    return { dryRun: true, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as ConfigInput) };
  } catch {
    return { dryRun: true };
  }
}

export function StoreProvider({ children, api = demoApi }: { children: ReactNode; api?: LibraryApi }) {
  const first = screens.some((s) => s.id === options.defaultScreen)
    ? options.defaultScreen
    : (screens[0]?.id ?? "shelf");
  const [screen, go] = useState<ScreenId>(first);
  const [resolved, setResolved] = useState(() => {
    const overrides = load();
    return { overrides, ...resolve(overrides) };
  });
  const tokenFile = resolved.config.auth.tokenFile;
  const cardsResource = useResource(useCallback(() => api.cards(tokenFile), [api, tokenFile]));
  const cards = cardsResource.data ?? NO_CARDS;
  const { loading: cardsLoading, error: cardsError, reload: refreshCards, forceReload: reloadCards } = cardsResource;
  const [books, setBooks] = useState<BookRequest[]>([]);
  const [draft, setDraftState] = useState<BookDraft>({ text: "", format: "auto", edits: {} });
  const [results, setResults] = useState<Store["results"]>();
  const [syncResult, setSyncResult] = useState<Store["syncResult"]>();
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncError, setSyncError] = useState<string>();
  const [reviewDrafts, setReviewDrafts] = useState<ReviewDrafts>({});
  const reviewDraftsRef = useRef<ReviewDrafts>({});
  const reviewWrites = useRef<Promise<void>>(Promise.resolve());
  const reviewFailure = useRef<string | undefined>(undefined);
  const [reviewReady, setReviewReady] = useState(false);
  const [reviewError, setReviewError] = useState<string>();
  const [reviewBook, setReviewBook] = useState<string>();
  const pendingReviews = useRef(new Set<string>());
  const reviewTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Queue a write for every draft changed since the last save. */
  const saveReviews = useCallback(() => {
    clearTimeout(reviewTimer.current);
    reviewTimer.current = undefined;
    for (const libbyId of pendingReviews.current) {
      const draft = reviewDraftsRef.current[libbyId];
      if (!draft) continue;
      reviewWrites.current = reviewWrites.current
        .then(() => api.reviews.write(draft))
        .then(
          () => {
            reviewFailure.current = undefined;
            setReviewError(undefined);
          },
          (error: unknown) => {
            reviewFailure.current = error instanceof Error ? error.message : String(error);
            setReviewError(`Could not save review: ${reviewFailure.current}`);
          },
        );
    }
    pendingReviews.current.clear();
  }, [api]);
  const setReviewDraft = useCallback(
    (libbyId: string, patch: Partial<ReviewDraft>) => {
      const next: ReviewDraft = {
        didNotFinish: false,
        highlights: [],
        audience: [],
        text: "",
        ...reviewDraftsRef.current[libbyId],
        ...patch,
        libbyId,
      };
      reviewDraftsRef.current = { ...reviewDraftsRef.current, [libbyId]: next };
      setReviewDrafts(reviewDraftsRef.current);
      // Wait for a pause in typing so one burst of edits is one save.
      pendingReviews.current.add(libbyId);
      clearTimeout(reviewTimer.current);
      reviewTimer.current = setTimeout(saveReviews, REVIEW_SAVE_DELAY_MS);
    },
    [saveReviews],
  );
  const flushReviews = useCallback(async () => {
    saveReviews();
    await reviewWrites.current;
    if (reviewFailure.current) throw new Error(reviewFailure.current);
  }, [saveReviews]);
  // Save pending edits when the store goes away.
  useEffect(() => saveReviews, [saveReviews]);

  useEffect(() => {
    let active = true;
    void api.reviews.read().then(
      (saved) => {
        if (!active) return;
        reviewDraftsRef.current = { ...saved, ...reviewDraftsRef.current };
        setReviewDrafts(reviewDraftsRef.current);
        setReviewReady(true);
      },
      (error: unknown) => {
        if (!active) return;
        setReviewError(`Could not load reviews: ${error instanceof Error ? error.message : String(error)}`);
        setReviewReady(true);
      },
    );
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(resolved.overrides));
    } catch {
      /* storage blocked: settings last for this tab only */
    }
  }, [resolved.overrides]);

  const set = useCallback(
    (path: string, value: unknown) =>
      setResolved((state) => {
        const overrides = setPath(state.overrides, path, value);
        return { overrides, ...resolve(overrides, state.config) };
      }),
    [],
  );
  const setDraft = useCallback(
    (patch: Partial<BookDraft>) =>
      setDraftState((d) => ({
        ...d,
        ...patch,
        ...(Object.hasOwn(patch, "text") || Object.hasOwn(patch, "fileName") || Object.hasOwn(patch, "format")
          ? { edits: {} }
          : {}),
      })),
    [],
  );
  const { overrides, config, error } = resolved;

  const value: Store = {
    api,
    screen,
    go,
    overrides,
    config,
    ...(error && { configError: error }),
    set,
    cards,
    cardsLoading,
    ...(cardsError && { cardsError }),
    refreshCards,
    forceRefreshCards: reloadCards,
    books,
    setBooks,
    draft,
    setDraft,
    results,
    setResults,
    syncResult,
    setSyncResult,
    syncBusy,
    setSyncBusy,
    syncError,
    setSyncError,
    reviewDrafts,
    setReviewDraft,
    reviewReady,
    reviewError,
    flushReviews,
    reviewBook,
    setReviewBook,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside StoreProvider");
  return s;
}
