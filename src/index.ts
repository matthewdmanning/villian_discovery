export * from "./awards/award-report.js";
export * from "./awards/award-source.js";
export * from "./awards/librarything-awards.js";
export * from "./awards/wikidata-awards.js";
export * from "./books/big-book.js";
export * from "./books/book-metadata.js";
export * from "./books/book-ratings.js";
export * from "./books/book-recommendations.js";
export * from "./books/open-library.js";
export * from "./books/recombee.js";
export * from "./borrow/input.js";
export * from "./borrow/matcher.js";
export * from "./borrow/planner.js";
export * from "./borrow/report.js";
export * from "./borrow/runner.js";
export * from "./libby/auth.js";
export * from "./libby/config.js";
export { DEFAULT_SENTRY_BASE_URL, isValidSuspendDays, LibbyClient } from "./libby/libby-client.js";
export { DEFAULT_THUNDER_BASE_URL, type LibrarySearch, ThunderClient } from "./libby/thunder-client.js";
export * from "./shared/errors.js";
export { createLogger, type Logger, type LogLevel } from "./shared/logger.js";
export type * from "./shared/types.js";
export * from "./sync/sync.js";
export * from "./sync/sync-config.js";
export * from "./sync/sync-plan.js";

import type { BookRequest } from "./borrow/input.js";
import { type BookResult, Runner } from "./borrow/runner.js";
import { resolveIdentityToken } from "./libby/auth.js";
import { type Config, type ConfigInput, configFromEnv, mergeConfig, parseConfig } from "./libby/config.js";
import { LibbyClient } from "./libby/libby-client.js";
import { ThunderClient } from "./libby/thunder-client.js";
import { createLogger, type Logger } from "./shared/logger.js";

/** Builds clients from a parsed config. `fetch` is injectable for tests. */
export async function createClients(cfg: Config, opts: { fetch?: typeof fetch; logger?: Logger } = {}) {
  const logger = opts.logger ?? createLogger(cfg.logLevel);
  const http = { ...cfg.http, logger, ...(opts.fetch ? { fetch: opts.fetch } : {}) };
  const identityToken = await resolveIdentityToken(cfg.auth);
  const libby = new LibbyClient({
    ...http,
    identityToken,
    ...(cfg.http.sentryBaseUrl ? { baseUrl: cfg.http.sentryBaseUrl } : {}),
  });
  const thunder = new ThunderClient({
    ...http,
    ...(cfg.http.thunderBaseUrl ? { baseUrl: cfg.http.thunderBaseUrl } : {}),
  });
  return { libby, thunder, logger };
}

/** One-call API: borrow or hold every book. Config layers: env < `config`. */
export async function processBooks(
  books: BookRequest[],
  config: ConfigInput = {},
  opts: { fetch?: typeof fetch; logger?: Logger; onResult?: (r: BookResult) => void } = {},
): Promise<BookResult[]> {
  const cfg = parseConfig(mergeConfig(configFromEnv(), config));
  const deps = await createClients(cfg, opts);
  return new Runner(cfg, deps).run(books, opts.onResult);
}
