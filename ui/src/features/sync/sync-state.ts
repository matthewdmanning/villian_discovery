import type { SyncApplyReport, SyncApprovals, SyncOperation, SyncPlan } from "../../../../src/sync/sync-plan.ts";
import { isAppConflict } from "./sync-format.ts";

/** Use this function to list the selected operations that have not yet been applied successfully. */
export function remainingOperations(
  operations: SyncOperation[],
  review: SyncApprovals,
  report?: Pick<SyncApplyReport, "outcomes">,
): SyncOperation[] {
  return operations.filter(
    (operation) =>
      review.selected.includes(operation.id) &&
      !report?.outcomes.some((outcome) => outcome.operationId === operation.id && outcome.status === "success"),
  );
}

/** Use this function to choose which operations the Shelf shows: conflicts and additions, or everything when the user asks, with removals first. */
export function visibleSyncOperations(operations: SyncOperation[], showNonConflicting: boolean): SyncOperation[] {
  return operations
    .filter((operation) => showNonConflicting || isAppConflict(operation) || operation.create)
    .sort((left, right) => Number(right.removal) - Number(left.removal));
}

/** Use this function to tell whether a selected operation is blocked or removes data without explicit removal approval. */
export function lacksApproval(remaining: SyncOperation[], review: SyncApprovals): boolean {
  return remaining.some(
    (operation) => operation.blocked || (operation.removal && !review.removals.includes(operation.id)),
  );
}

/** Use plan counts, not provider payloads, to describe a completed preview or apply in plain language. */
export function summarizeSyncResult(
  plan: Pick<SyncPlan, "operations">,
  report?: Pick<SyncApplyReport, "outcomes">,
): { status: "Success" | "Fail"; summary: string } {
  if (report) {
    const applied = report.outcomes.filter((outcome) => outcome.status === "success").length;
    const failed = report.outcomes.length - applied;
    if (failed > 0)
      return {
        status: "Fail",
        summary: `${applied ? `Applied ${applied} change${applied === 1 ? "" : "s"}; ` : ""}${failed} change${failed === 1 ? "" : "s"} could not be confirmed. Review the changes and try again.`,
      };
    return {
      status: "Success",
      summary: applied ? `Applied ${applied} change${applied === 1 ? "" : "s"}.` : "No changes were applied.",
    };
  }

  const reviewable = plan.operations.filter((operation) => !operation.blocked).length;
  return {
    status: "Success",
    summary: reviewable
      ? `${reviewable} change${reviewable === 1 ? "" : "s"} found. Review before applying.`
      : plan.operations.length
        ? `${plan.operations.length} change${plan.operations.length === 1 ? " requires" : "s require"} review before applying.`
        : "No changes needed.",
  };
}
