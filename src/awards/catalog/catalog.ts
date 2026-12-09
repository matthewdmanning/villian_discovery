import { z } from "zod";
import type { AwardEntry } from "../award-source.js";
import data from "./awards-catalog.json" with { type: "json" };

/** A list a book can reach besides winning. Every award has winners, so they are not listed. */
const ListSchema = z.enum(["nominee", "shortlist", "longlist"]);
export type AwardList = z.infer<typeof ListSchema>;

const CatalogSchema = z.strictObject({
  awards: z.array(
    z.strictObject({
      id: z.string().min(1),
      name: z.string().min(1),
      /** Other names the award has had. Sources may use any of them. */
      aliases: z.array(z.string()),
      type: z.string().min(1),
      /** The lists besides "winner" that exist for this award. Empty when only winners are known. */
      lists: z.array(ListSchema),
      /** The text to ask the award sources with. More than one when the award is listed under several names. */
      sources: z.array(z.strictObject({ query: z.string().min(1) })).min(1),
    }),
  ),
});
export type CatalogAward = z.infer<typeof CatalogSchema>["awards"][number];

/** Awards shipped with the package. They change slowly, so the screen needs no request to list them. */
export const AWARD_CATALOG: readonly CatalogAward[] = CatalogSchema.parse(data).awards;

const nameKey = (value: string) => value.trim().toLocaleLowerCase();

/** Use this function to tell whether a source's entry belongs to a catalog award, by name or alias. */
export function entryIsForAward(entry: AwardEntry, award: CatalogAward): boolean {
  const names = new Set([award.name, ...award.aliases].map(nameKey));
  return [entry.award.name, ...entry.award.aliases].some((name) => names.has(nameKey(name)));
}
