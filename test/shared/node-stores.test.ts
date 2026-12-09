import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createResponseCacheDirectory } from "../../src/shared/gateway/node-stores.js";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })));
});

describe("response cache directory", () => {
  it("keeps one file per request and removes a dropped one", async () => {
    const folder = await mkdtemp(join(tmpdir(), "gateway-cache-"));
    folders.push(folder);
    const cache = createResponseCacheDirectory(folder);
    const answer = { storedAt: 1, status: 200, body: "{}" };
    await cache.set("a", answer);
    await cache.set("b", answer);
    expect(await cache.get("a")).toEqual(answer);
    expect(await cache.get("missing")).toBeUndefined();
    expect(await readdir(folder)).toHaveLength(2);
    await cache.delete?.("a");
    expect(await cache.get("a")).toBeUndefined();
    expect(await readdir(folder)).toHaveLength(1);
  });
});
