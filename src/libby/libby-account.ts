import type { SyncResponse } from "../shared/types.js";

/**
 * Use this function to tell whether two identities' `chip/sync` states belong to one Libby account. Each device (and
 * this tool's own pairing) holds its own identity token, so tokens cannot be compared; an account's devices share its
 * library cards instead. Cards are compared by ID, and an identity without cards matches nothing.
 */
export function sameLibbyAccount(left: Pick<SyncResponse, "cards">, right: Pick<SyncResponse, "cards">): boolean {
  const ids = (state: Pick<SyncResponse, "cards">) => new Set((state.cards ?? []).map((card) => card.cardId));
  const a = ids(left);
  const b = ids(right);
  return a.size > 0 && a.size === b.size && [...a].every((id) => b.has(id));
}
