import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** Use this function to read a private JSON file that holds one object; a missing file reads as `{}`. Inputs: `path` is the file; `invalidMessage` is the error text for a file that holds no object. */
export async function readJsonObjectFile(path: string, invalidMessage: string): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(invalidMessage);
  return value as Record<string, unknown>;
}

/** Use this function to replace a private JSON file atomically: it writes a temporary file readable only by this user, then renames it over `path`. */
export async function writePrivateJsonFile(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    await chmod(temp, 0o600);
    await rename(temp, path);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

/** The private JSON object file a store keeps its raw entries in. */
export interface JsonObjectFile {
  /** Load the entries as written, so a save keeps entries that no longer validate. */
  read(): Promise<Record<string, unknown>>;
  /** Atomically replace the complete collection. */
  write(next: Record<string, unknown>): Promise<void>;
}

/** Use this function when a store keeps one raw object in a private file. Inputs: `path` is the file; `invalidMessage` is the error text for a file that holds no object. */
export function createJsonObjectFile(path: string, invalidMessage: string): JsonObjectFile {
  return {
    read: () => readJsonObjectFile(path, invalidMessage),
    write: (next) => writePrivateJsonFile(path, next),
  };
}
