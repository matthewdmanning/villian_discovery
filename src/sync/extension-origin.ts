import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

const trustedFileSchema = z.object({ origin: z.string() });

/** A Chrome extension origin: `chrome-extension://` and a 32-letter ID that uses only the letters a–p. */
const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

/** Decides which browser extension may call the local server. */
export interface ExtensionOriginGate {
  allows(origin: string): Promise<boolean>;
}

/**
 * Use this function to trust the first extension origin that calls the server and refuse every other one.
 * The trusted origin is saved at `path`, so it survives restarts; delete the file to trust a new extension.
 */
export function createExtensionOriginGate(path: string): ExtensionOriginGate {
  // Serialize checks so two first calls cannot both be trusted.
  let pending: Promise<unknown> = Promise.resolve();

  async function trustedOrigin(): Promise<string | undefined> {
    const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (text === undefined) return undefined;
    return trustedFileSchema.parse(JSON.parse(text)).origin;
  }

  return {
    allows(origin) {
      if (!EXTENSION_ORIGIN.test(origin)) return Promise.resolve(false);
      const check = pending.then(async () => {
        const trusted = await trustedOrigin();
        if (trusted !== undefined) return trusted === origin;
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        await writeFile(path, `${JSON.stringify({ origin }, null, 2)}\n`, { mode: 0o600 });
        return true;
      });
      pending = check.catch(() => undefined);
      // A damaged file refuses the call instead of trusting a new extension.
      return check.catch(() => false);
    },
  };
}
