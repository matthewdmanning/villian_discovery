import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseLibraryApi, LOCAL_SERVER_URL } from "../../extension/src/server-api.ts";
import { demoApi } from "../../ui/src/shared/api.ts";

const json = (value, status = 200) => new Response(JSON.stringify(value), { status });

afterEach(() => vi.unstubAllGlobals());

describe("chooseLibraryApi", () => {
  it("uses the local server's data when the server answers", async () => {
    const fetchImpl = vi.fn(async () => json({ connected: true }));

    const api = await chooseLibraryApi(demoApi, fetchImpl);

    expect(api).not.toBe(demoApi);
    expect(fetchImpl).toHaveBeenCalledWith(`${LOCAL_SERVER_URL}/api/status`, expect.anything());
    const serverFetch = vi.fn(async () => json({ saved: true }));
    vi.stubGlobal("fetch", serverFetch);
    await api.reviews.write({ libbyId: "1" });
    expect(serverFetch).toHaveBeenCalledWith(
      `${LOCAL_SERVER_URL}/api/reviews`,
      expect.objectContaining({ method: "PUT" }),
    );
  });

  it("uses its own storage when the server does not answer", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    expect(await chooseLibraryApi(demoApi, fetchImpl)).toBe(demoApi);
  });

  it("uses its own storage when the server refuses this extension", async () => {
    expect(await chooseLibraryApi(demoApi, async () => json({ error: "Forbidden" }, 403))).toBe(demoApi);
  });

  it("uses its own storage when another program answers on the port", async () => {
    expect(await chooseLibraryApi(demoApi, async () => json({ hello: "world" }))).toBe(demoApi);
  });
});
