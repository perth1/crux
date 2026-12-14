/** Result of a CSV import check or import (lib/transactions/import.ts), shown by ImportCsv. */

export interface ImportRow {
  /** Line in the file (the header is line 1). */
  line: number;
  status: "ok" | "error" | "duplicate";
  /** As written in the file, except `label`: the resolved symbol or cash currency once known. */
  date: string;
  type: string;
  label: string;
  quantity: string;
  price: string;
  amount: string;
  note?: string | null;
  message?: string;
}

export interface ImportResult {
  status: "idle" | "error" | "preview" | "imported";
  message?: string;
  /** Imported, but the snapshot refresh after it did not finish. */
  warning?: string;
  rows: ImportRow[];
  counts: { ok: number; error: number; duplicate: number };
}
