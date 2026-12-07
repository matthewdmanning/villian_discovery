import { describe, expect, it } from "vitest";
import { LibbyClient } from "../../src/libby/libby-client.js";
import { silentLogger } from "../../src/shared/logger.js";
import { fakeFetch } from "../fixtures.js";

describe("LibbyClient", () => {
  it("reads the complete loan timeline", async () => {
    const transport = fakeFetch([{ match: /\/timeline\/all,loans,all$/, respond: () => ({ body: { timeline: [] } }) }]);
    const client = new LibbyClient({
      timeoutMs: 1000,
      retries: 0,
      retryBaseMs: 1,
      userAgent: "test",
      logger: silentLogger,
      fetch: transport.fetch,
      identityToken: "token",
    });

    await client.timelineLoans();

    expect(transport.calls[0]?.url.pathname).toBe("/timeline/all,loans,all");
  });
});
