import type { BookResult, ResultStatus } from "../../shared/api.ts";

/** A chip also shows its dry-run twin: "held" includes "would-hold". */
const twin: Record<string, ResultStatus> = { borrowed: "would-borrow", held: "would-hold" };

export const countStatus = (rows: BookResult[], status: ResultStatus): number =>
  rows.filter((row) => row.status === status).length;

export const filterByChip = (rows: BookResult[], chip: string): BookResult[] =>
  rows.filter((row) => chip === "all" || row.status === chip || row.status === twin[chip]);

/** Rows with stable React keys; the same book can appear for several libraries. */
export const keyRows = (rows: BookResult[]): { row: BookResult; key: string }[] =>
  rows.map((row, index) => ({ row, key: `${row.input}-${row.library ?? "none"}-${index}` }));

/** The export's file name: the configured report's base name, or a default. */
export const reportFileName = (reportFile: string | undefined): string =>
  reportFile?.split("/").pop() || "libby-report.json";

export const reportJson = (rows: BookResult[]): string => JSON.stringify(rows, null, 2);
