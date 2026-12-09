import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import type { ContactStore } from "./contact.js";
import type { ResponseCache, StoredResponse } from "./gateway.js";

const APP = "libby-shelf";
const configDir = () => join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), APP);
const cacheDir = () => join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), APP);

async function readIfPresent(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function writeAtomic(path: string, text: string) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, text, "utf8");
  await rename(temporary, path);
}

export function createContactFile(path = join(configDir(), "contact.json")): ContactStore {
  return { location: path, read: () => readIfPresent(path), write: (text) => writeAtomic(path, text) };
}

/** Answers kept in one JSON file under the user's cache folder. */
export function createResponseCacheFile(path = join(cacheDir(), "http-cache.json")): ResponseCache {
  let writes: Promise<unknown> = Promise.resolve();
  const read = async (): Promise<Record<string, StoredResponse>> => {
    try {
      return JSON.parse((await readIfPresent(path)) ?? "{}") as Record<string, StoredResponse>;
    } catch {
      return {};
    }
  };
  return {
    async get(key) {
      return (await read())[key];
    },
    set(key, value) {
      const next = writes.then(async () => writeAtomic(path, JSON.stringify({ ...(await read()), [key]: value })));
      writes = next.catch(() => undefined);
      return next;
    },
  };
}

/** Ask on the terminal. Returns undefined when there is no terminal to ask on. */
export async function askOnTerminal(question: string): Promise<string | undefined> {
  if (!process.stdin.isTTY) return undefined;
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await terminal.question(question);
  } finally {
    terminal.close();
  }
}
