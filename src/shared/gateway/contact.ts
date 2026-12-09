import { z } from "zod";
import { ConfigError } from "../errors.js";

const ContactFile = z.strictObject({
  /** An email address or website where a service operator can reach you. */
  contact: z
    .string()
    .trim()
    .min(3)
    .refine((text) => ![...text].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)),
});

export interface ContactStore {
  /** The stored text of the contact file, or undefined when the user has not made one. */
  read(): Promise<string | undefined>;
  write(text: string): Promise<void>;
  /** Where the file lives, for messages. */
  readonly location: string;
}

/**
 * Use this function to read the user's contact details from their config file. When the file does not exist,
 * ask once with `ask`, save the answer, and keep it for the rest of the run. Nothing leaves the machine until
 * the user has given an answer.
 */
export function createContactSource(
  store: ContactStore,
  ask: (question: string) => Promise<string | undefined>,
): () => Promise<string> {
  let known: Promise<string> | undefined;
  const load = async () => {
    const text = await store.read();
    if (text !== undefined) {
      try {
        return ContactFile.parse(JSON.parse(text)).contact;
      } catch {
        throw new ConfigError(`${store.location} must be {"contact": "you@example.org"}.`);
      }
    }
    const answer = (
      await ask("Wikimedia asks clients to give contact details. Enter an email address or website: ")
    )?.trim();
    if (!answer) throw new ConfigError(`Create ${store.location} with {"contact": "you@example.org"}.`);
    const parsed = ContactFile.safeParse({ contact: answer });
    if (!parsed.success) throw new ConfigError(`${store.location} must be {"contact": "you@example.org"}.`);
    const { contact } = parsed.data;
    await store.write(`${JSON.stringify({ contact }, null, 2)}\n`);
    return contact;
  };
  return () => {
    known ??= load().catch((error: unknown) => {
      known = undefined;
      throw error;
    });
    return known;
  };
}
