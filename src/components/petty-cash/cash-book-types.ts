import type {
  LedgerEntry,
  TransactionFieldErrors,
} from "@/lib/petty-cash";

export type Direction = "income" | "expense" | null;

export interface EntryDraft {
  tanggal: string;
  divisionId: string;
  categoryId: string;
  unit: string;
  keterangan: string;
  amountIn: number;
  amountOut: number;
  direction: Direction;
  file: File | null;
}

export interface EditingState {
  mode: "create" | "edit";
  entryId?: number;
  original?: LedgerEntry;
  draft: EntryDraft;
}

export type GridFieldErrors = TransactionFieldErrors & { receipt?: string };

export type GridField =
  | "tanggal"
  | "kategori"
  | "divisi"
  | "unit"
  | "keterangan"
  | "masuk"
  | "keluar"
  | "bukti";
