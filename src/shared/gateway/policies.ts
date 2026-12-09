import type { HostPolicy } from "./gateway.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The hosts connectors may call. Wikidata answers change slowly, so repeat queries are kept for 7 days. The gap
 * keeps requests well below the Wikidata Query Service limits.
 */
export const HOST_POLICIES: readonly HostPolicy[] = [
  { host: "query.wikidata.org", minGapMs: 1_000, cacheTtlMs: 7 * DAY_MS, contactRequired: true, timeoutMs: 65_000 },
];
