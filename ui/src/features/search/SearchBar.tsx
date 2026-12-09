import { Search } from "lucide-react";
import type { FormEvent } from "react";
import { screen } from "../../shared/spec.ts";

const queryLabel = screen("search")
  ?.regions.flatMap((r) => r.components)
  .find((c) => c.type === "field")?.label;

/** Use this component for the book query box shared by the Search and Awards tabs: title, author or ISBN. */
export function SearchBar({
  value,
  onChange,
  onSubmit,
  busy = false,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  busy?: boolean;
  error?: string | undefined;
}) {
  return (
    <>
      <form onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row">
        <label className={`input input-lg w-full grow border-2 border-pop shadow-pop-sm ${error ? "input-error" : ""}`}>
          <Search aria-hidden className="size-5 opacity-60" />
          <input
            type="search"
            aria-label={queryLabel ?? "Search books"}
            aria-describedby="search-query-help"
            placeholder="Project Hail Mary by Andy Weir"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-primary btn-pop btn-lg" disabled={!value.trim() || busy}>
          {busy && <span className="loading loading-spinner" />}
          Search
        </button>
      </form>
      <p id="search-query-help" className="text-sm text-base-content/75">
        Search by title, author, or ISBN. For a specific field, use <code>title:</code> or <code>author:</code>.
      </p>
      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
    </>
  );
}
