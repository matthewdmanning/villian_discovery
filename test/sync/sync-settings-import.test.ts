import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SYNC_FALLBACKS } from "../../src/sync/sync-config.js";
import { importSyncSettings } from "../../src/sync/sync-settings-import.js";

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** Use this function to isolate settings import tests. Inputs: none; dependencies: `mkdtemp`, `tmpdir`, and `dirs`. */
async function settingsPath() {
  const dir = await mkdtemp(join(tmpdir(), "sync-settings-import-"));
  dirs.push(dir);
  return join(dir, "nested", "sync-settings.json");
}

describe("importSyncSettings", () => {
  it("creates and validates a complete settings file when absent", async () => {
    const path = await settingsPath();

    await expect(importSyncSettings(path, { progress: "latest" })).resolves.toBe(true);
    await expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ ...SYNC_FALLBACKS, progress: "latest" });
  });

  it("does not overwrite an existing valid or invalid file", async () => {
    const path = await settingsPath();
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, "not-json");

    await expect(importSyncSettings(path, { progress: "latest" })).resolves.toBe(false);
    await expect(readFile(path, "utf8")).resolves.toBe("not-json");
  });

  it("rejects invalid input without creating a file", async () => {
    const path = await settingsPath();

    await expect(importSyncSettings(path, { progress: "never" })).rejects.toThrow();
    await expect(readFile(path, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("lets exclusive creation choose one winner for concurrent imports", async () => {
    const path = await settingsPath();
    const results = await Promise.all([
      importSyncSettings(path, { progress: "latest" }),
      importSyncSettings(path, { progress: "choose" }),
    ]);

    expect(results.sort()).toEqual([false, true]);
    const saved = JSON.parse(await readFile(path, "utf8"));
    expect(["latest", "choose"]).toContain(saved.progress);
  });
});
