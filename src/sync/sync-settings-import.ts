import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { resolveSyncSettings, type SyncSettings } from "./sync-config.js";

/** Use this function to import legacy sync settings only when the server has no settings file yet. Inputs: `path` is the server settings file; `input` is an untrusted partial settings object; dependencies: `resolveSyncSettings`, `mkdir`, and exclusive `writeFile`. */
export async function importSyncSettings(path: string, input: unknown): Promise<boolean> {
  const settings: SyncSettings = resolveSyncSettings(input);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  try {
    await writeFile(path, `${JSON.stringify(settings, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}
