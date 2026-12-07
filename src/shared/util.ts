/** `T` with `undefined`-valued keys made optional and non-undefined. */
export type StripUndefined<T> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
} & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

/** Drops keys whose value is undefined (for exactOptionalPropertyTypes). */
export function stripUndefined<T extends object>(o: T): StripUndefined<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as StripUndefined<T>;
}

/** Message of a thrown value: `Error#message`, else its string form. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Use this function to narrow untrusted JSON to a plain object (not null or an array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
