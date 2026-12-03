/** Ask several independent providers about one ISBN and keep each provider's answer separate. */

import { ProviderError } from "../shared/errors.js";
import { errorMessage } from "../shared/util.js";
import { canonicalIsbn } from "./book-metadata.js";

export interface IsbnResult {
  source: string;
  isbn: string;
}

export interface IsbnSource<I, R extends IsbnResult> {
  readonly id: string;
  byIsbn(isbn: string, input: I): Promise<R | null>;
}

/**
 * Query every source with the canonical ISBN-13. A source that fails, or answers for another source or
 * book, is left out without hiding the others. When no source succeeds, the error names every reason and is
 * a ProviderError, unless every source rejected the input for the same reason.
 */
export function createSourceSocket<I, R extends IsbnResult>(
  label: string,
  sources: readonly IsbnSource<I, R>[],
): (isbn: string, input: I) => Promise<R[]> {
  if (new Set(sources.map((source) => source.id)).size !== sources.length) {
    throw new Error(`${label} source IDs must be unique.`);
  }
  return async (value, input) => {
    const isbn = canonicalIsbn(value);
    if (!isbn) throw new Error("Enter a valid ISBN-10 or ISBN-13.");
    const settled = await Promise.allSettled(sources.map((source) => source.byIsbn(isbn, input)));
    const results: R[] = [];
    const failures: unknown[] = [];
    for (const [index, outcome] of settled.entries()) {
      if (outcome.status === "rejected") {
        failures.push(outcome.reason);
        continue;
      }
      const result = outcome.value;
      if (!result) continue;
      if (result.source === sources[index]!.id && result.isbn === isbn) results.push(result);
      else failures.push(new ProviderError(`${label} source ${sources[index]!.id} returned a mismatched book.`));
    }
    if (failures.length && failures.length === sources.length) {
      if (failures.length === 1) throw failures[0];
      const reasons = [...new Set(failures.map((error) => errorMessage(error)))];
      // Every source rejected the same input, such as a bad count: report it once, as the caller's mistake.
      if (reasons.length === 1 && !failures.some((error) => error instanceof ProviderError)) throw failures[0];
      throw new ProviderError(`${label} sources could not be reached: ${reasons.join(" ")}`);
    }
    return results;
  };
}
