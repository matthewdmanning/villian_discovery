import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Headphones,
  ListChecks,
  Moon,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  Sun,
  Trophy,
} from "lucide-react";
import { type ComponentType, lazy, Suspense } from "react";
import { Shelf } from "../features/shelf/Shelf.tsx";
import type { PostReview } from "../shared/SyncReview.tsx";
import { options, type ScreenId, screens } from "../shared/spec.ts";
import { compact } from "../shared/ui.tsx";
import { useStore } from "./store.tsx";
import { useTheme } from "./theme.ts";

const Books = lazy(() => import("../features/books/Books.tsx").then((module) => ({ default: module.Books })));
const Awards = lazy(() => import("../features/awards/Awards.tsx").then((module) => ({ default: module.Awards })));
const Player = lazy(() => import("../features/player/Player.tsx").then((module) => ({ default: module.Player })));
const Results = lazy(() => import("../features/search/Results.tsx").then((module) => ({ default: module.Results })));
const SearchScreen = lazy(() =>
  import("../features/search/Search.tsx").then((module) => ({ default: module.SearchScreen })),
);
const Settings = lazy(() =>
  import("../features/settings/Settings.tsx").then((module) => ({ default: module.Settings })),
);
const SyncScreen = lazy(() => import("../features/sync/Sync.tsx").then((module) => ({ default: module.SyncScreen })));
const Reviews = lazy(() => import("../features/reviews/Reviews.tsx").then((module) => ({ default: module.Reviews })));

const VIEWS: Record<ScreenId, { icon: ComponentType<{ className?: string }>; short: string; view: ComponentType }> = {
  books: { icon: BookOpen, short: "Books", view: Books },
  shelf: { icon: BookOpen, short: "Shelf", view: Shelf },
  settings: { icon: SlidersHorizontal, short: "Rules", view: Settings },
  search: { icon: Search, short: "Search", view: SearchScreen },
  awards: { icon: Trophy, short: "Awards", view: Awards },
  results: { icon: ListChecks, short: "Results", view: Results },
  sync: { icon: RefreshCw, short: "Sync", view: SyncScreen },
  reviews: { icon: Star, short: "Reviews", view: Reviews },
  player: { icon: Headphones, short: "Player", view: Player },
};

const navigationScreens = screens.filter((s) => s.id !== "results");

const mobileOnly = options.layout === "mobile";
/** Breakpoint classes: desktop chrome from `lg` up, unless the spec forces the mobile layout. */
const desk = mobileOnly ? "hidden" : "hidden lg:flex";
const phone = mobileOnly ? "" : "lg:hidden";

export function App({
  openLoan,
  postReview,
  showReviewStepNavigation = true,
}: {
  openLoan?: (url: string) => Promise<void>;
  postReview?: PostReview;
  showReviewStepNavigation?: boolean;
} = {}) {
  const { screen, go, api } = useStore();
  const [theme, toggleTheme] = useTheme();
  const activeScreen = screen === "results" ? "search" : screen;
  const View = VIEWS[activeScreen].view;
  const idx = navigationScreens.findIndex((s) => s.id === activeScreen);

  const brand = (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className="size-8" />
      <span className="font-display text-xl font-semibold">libby-shelf</span>
      {api.demo && <span className="badge badge-accent badge-sm font-semibold">demo</span>}
    </div>
  );
  const themeBtn = (
    <button type="button" className="btn btn-ghost btn-circle" aria-label="Toggle theme" onClick={toggleTheme}>
      {theme === "shelfie" ? <Moon className="size-5" /> : <Sun className="size-5" />}
    </button>
  );

  return (
    <div className="flex min-h-dvh">
      {options.navigation === "sidebar" && (
        <aside
          className={`${desk} sticky top-0 h-dvh w-64 shrink-0 flex-col gap-6 border-e-2 border-pop bg-base-100 pt-safe pb-safe ps-[max(1rem,env(safe-area-inset-left))] pe-4`}
        >
          {brand}
          <nav aria-label="Screens">
            <ul className="menu w-full gap-1 p-0">
              {navigationScreens.map((s) => {
                const Icon = VIEWS[s.id].icon;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      aria-current={s.id === activeScreen ? "page" : undefined}
                      className={`gap-3 rounded-field py-2.5 font-display text-base ${s.id === activeScreen ? "menu-active border-2 border-pop bg-primary text-primary-content shadow-pop-sm" : ""}`}
                      onClick={() => go(s.id)}
                    >
                      <Icon className="size-5" />
                      {s.title}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="mt-auto">{themeBtn}</div>
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className={`sticky top-0 z-20 flex items-center justify-between gap-3 border-b-2 border-pop bg-base-100/90 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 px-safe backdrop-blur ${options.navigation === "sidebar" && !mobileOnly ? "lg:hidden" : ""}`}
        >
          {brand}
          {options.navigation === "tabs" && (
            <nav aria-label="Screens" className={`${desk} tabs tabs-box gap-1 bg-base-200`}>
              {navigationScreens.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-current={s.id === activeScreen ? "page" : undefined}
                  className={`tab font-display ${s.id === activeScreen ? "tab-active" : ""}`}
                  onClick={() => go(s.id)}
                >
                  {s.title}
                </button>
              ))}
            </nav>
          )}
          {themeBtn}
        </header>

        {options.navigation === "wizard" && (
          <ul className={`${desk} steps steps-horizontal w-full px-safe pt-6`}>
            {navigationScreens.map((s, i) => (
              <li key={s.id} className={`step ${i <= idx ? "step-primary" : ""}`}>
                <button type="button" className="font-display text-sm" onClick={() => go(s.id)}>
                  {s.title}
                </button>
              </li>
            ))}
          </ul>
        )}

        <main
          className={`flex-1 px-safe ${compact ? "py-5" : "py-6 sm:py-10"} pb-dock ${mobileOnly ? "" : "lg:pb-safe"} ${mobileOnly ? "mx-auto w-full max-w-md" : ""}`}
        >
          <Suspense fallback={<p role="status">Loading…</p>}>
            {activeScreen === "reviews" ? (
              <Reviews {...(postReview ? { postReview } : {})} showStepNavigation={showReviewStepNavigation} />
            ) : activeScreen === "sync" ? (
              <SyncScreen {...(openLoan ? { openLoan } : {})} />
            ) : (
              <View />
            )}
          </Suspense>
          {options.navigation === "wizard" && (
            <div className="mx-auto mt-8 flex w-full max-w-5xl justify-between">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={idx <= 0}
                onClick={() => go(navigationScreens[idx - 1]!.id)}
              >
                <ChevronLeft className="size-4" /> Back
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={idx >= navigationScreens.length - 1}
                onClick={() => go(navigationScreens[idx + 1]!.id)}
              >
                Next <ChevronRight className="size-4" />
              </button>
            </div>
          )}
        </main>
      </div>

      <nav
        aria-label="Screens"
        className={`fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto border-t-2 border-pop bg-base-100 pb-[env(safe-area-inset-bottom)] ${phone}`}
      >
        {navigationScreens.map((s) => {
          const Icon = VIEWS[s.id].icon;
          return (
            <button
              key={s.id}
              type="button"
              aria-current={s.id === activeScreen ? "page" : undefined}
              className={`flex min-h-16 min-w-20 flex-1 flex-col items-center justify-center gap-1 px-2 text-xs ${s.id === activeScreen ? "bg-primary/20 font-bold text-base-content" : "text-base-content/75"}`}
              onClick={() => go(s.id)}
            >
              <Icon className="size-5" />
              <span className="font-display">{VIEWS[s.id].short}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
