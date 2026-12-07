import { describe, expect, it } from "vitest";
import { LibbyClient } from "../../src/libby/libby-client.js";
import { silentLogger } from "../../src/shared/logger.js";
import { fakeFetch } from "../fixtures.js";

describe("LibbyClient", () => {
  it("reads current account state", async () => {
    const transport = fakeFetch([{ match: /\/chip\/sync$/, respond: () => ({ body: { loans: [], holds: [] } }) }]);
    const client = new LibbyClient({
      timeoutMs: 1000,
      retries: 0,
      retryBaseMs: 1,
      userAgent: "test",
      logger: silentLogger,
      fetch: transport.fetch,
      identityToken: "token",
    });

    await client.sync();

    expect(transport.calls[0]?.url.pathname).toBe("/chip/sync");
  });
});
