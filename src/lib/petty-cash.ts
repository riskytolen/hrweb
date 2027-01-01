import type {
  DbPettyCashBagian,
  DbPettyCashCategory,
  DbPettyCashTransaction,
  DbPettyCashUnit,
} from "./supabase";

export const PETTY_CASH_RECEIPT_BUCKET = "petty-cash-receipts";
export const PETTY_CASH_MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
export const PETTY_CASH_RECEIPT_MIME_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;
export const PETTY_CASH_RECEIPT_ACCEPT =
  "image/jpeg,image/png,image/webp,application/pdf";

export const PETTY_CASH_TOPUP_GROUP = "PEMASUKAN";
export const PETTY_CASH_TOPUP_NAME = "TOP-UP";
export const PETTY_CASH_ALL_GROUP = "__ALL__";
export const PETTY_CASH_ALL_DIVISION = "__ALL__";

export interface CategorySheetColumn {
  key: string;
  topLabel: string;
  title: string;
  color: string;
  sections: { key: string | null; label: string }[];
}

/** Susunan kolom sheet Kategori mengikuti lampiran DATA BARU PATTY CASH. */
export const CATEGORY_SHEET_COLUMNS: CategorySheetColumn[] = [
  {
    key: "KATEGORI 1",
    topLabel: "KATEGORI 1",
    title: "KATEGORI 1",
    color: "#0f766e",
    sections: [
      { key: "1A", label: "1A" },
      { key: "1B", label: "1B" },
    ],
  },
  {
    key: "ANGSURAN",
    topLabel: "KATEGORI 2",
    title: "ANGSURAN",
    color: "#b45309",
    sections: [{ key: null, label: "" }],
  },
  {
    key: "VENDOR",
    topLabel: "KATEGORI 3",
    title: "VENDOR",
    color: "#1d4ed8",
    sections: [{ key: null, label: "" }],
  },
  {
    key: "GA",
    topLabel: "KATEGORI 4",
    title: "GA",
    color: "#6d28d9",
    sections: [{ key: null, label: "" }],
  },
  {
    key: "CSR",
    topLabel: "KATEGORI 5",
    title: "CSR",
    color: "#be123c",
    sections: [{ key: null, label: "" }],
  },
];

export type LedgerTransaction = DbPettyCashTransaction & {
  cash_in: number;
  cash_out: number;
};

export interface LedgerEntry extends LedgerTransaction {
  kategori: string;
  grupKategori: string;
  subkategori: string;
  divisiNama: string;
  /** Saldo berjalan setelah transaksi; null untuk transaksi dibatalkan. */
  saldoSetelah: number | null;
}

export interface LedgerFilters {
  startDate: string;
  endDate: string;
  group: string;
  divisionId: string;
  search: string;
  showVoided: boolean;
}

export type SortDirection = "asc" | "desc";

function toAmount(value: unknown): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

export function categoryGroupLabel(category: DbPettyCashCategory): string {
  if (category.grup === "KATEGORI 1") {
    return category.subgrup ? `KATEGORI 1 · ${category.subgrup}` : "KATEGORI 1";
  }
  if (category.grup === PETTY_CASH_TOPUP_GROUP) return PETTY_CASH_TOPUP_NAME;
  return category.grup || "LAINNYA";
}

export function categorySelectLabel(category: DbPettyCashCategory): string {
  const group = categoryGroupLabel(category);
  if (category.grup === PETTY_CASH_TOPUP_GROUP) return PETTY_CASH_TOPUP_NAME;
  return `${group} — ${category.nama}`;
}

export function findTopUpCategory(
  categories: DbPettyCashCategory[],
): DbPettyCashCategory | null {
  return (
    categories.find(
      (category) =>
        category.type !== "expense" &&
        category.grup === PETTY_CASH_TOPUP_GROUP &&
        category.status === "Aktif",
    ) ??
    categories.find(
      (category) =>
        category.nama === PETTY_CASH_TOPUP_NAME && category.status === "Aktif",
    ) ??
    null
  );
}

export interface UnitSelectOption {
  value: string;
  label: string;
  description?: string;
}

/**
 * Pilihan UNIT transaksi: semua unit aktif, ditambah unit transaksi lama
 * meskipun sudah nonaktif atau tidak lagi ada di master.
 */
export function buildUnitSelectOptions(
  units: DbPettyCashUnit[],
  currentUnit = "",
): UnitSelectOption[] {
  const selected = currentUnit.trim();
  const sorted = [...units]
    .filter((unit) => unit.status === "Aktif" || unit.nama === selected)
    .sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama, "id"));
  const options: UnitSelectOption[] = [
    { value: "", label: "Pilih unit…" },
    ...sorted.map((unit) => ({
      value: unit.nama,
      label: unit.nama,
      description: unit.status === "Aktif" ? undefined : "Tidak Aktif",
    })),
  ];
  if (selected && !sorted.some((unit) => unit.nama === selected)) {
    options.push({
      value: selected,
      label: selected,
      description: "Unit transaksi lama",
    });
  }
  return options;
}

export function buildLedger(
  transactions: LedgerTransaction[],
  categories: DbPettyCashCategory[],
  divisions: DbPettyCashBagian[],
  initialBalance: number,
): LedgerEntry[] {
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const divisionById = new Map(divisions.map((division) => [division.id, division]));
  const chronological = [...transactions].sort(
    (a, b) => a.tanggal.localeCompare(b.tanggal) || a.id - b.id,
  );

  let balance = toAmount(initialBalance);

  return chronological.map((transaction) => {
    const cashIn = toAmount(transaction.cash_in);
    const cashOut = toAmount(transaction.cash_out);
    const isActive = transaction.status !== "Dibatalkan";
    if (isActive) balance += cashIn - cashOut;

    const category = categoryById.get(transaction.category_id);
    const division = transaction.bagian_id
      ? divisionById.get(transaction.bagian_id)
      : undefined;

    return {
      ...transaction,
      cash_in: cashIn,
      cash_out: cashOut,
      kategori: category ? categoryGroupLabel(category) : "Kategori tidak ditemukan",
      grupKategori: category?.grup ?? "",
      subkategori: category?.nama ?? "—",
      divisiNama: division?.nama ?? "—",
      saldoSetelah: isActive ? balance : null,
    };
  });
}

export function getCurrentBalance(ledger: LedgerEntry[], initialBalance: number): number {
  return ledger.reduce(
    (balance, entry) =>
      entry.status === "Dibatalkan"
        ? balance
        : balance + entry.cash_in - entry.cash_out,
    toAmount(initialBalance),
  );
}

export interface LedgerTotals {
  totalIn: number;
  totalOut: number;
  activeCount: number;
  voidCount: number;
  totalCount: number;
}

/** Total hanya dari transaksi aktif; baris dibatalkan tetap dihitung terpisah. */
export function summarizeEntries(entries: LedgerEntry[]): LedgerTotals {
  let totalIn = 0;
  let totalOut = 0;
  let activeCount = 0;
  let voidCount = 0;

  for (const entry of entries) {
    if (entry.status === "Dibatalkan") {
      voidCount += 1;
      continue;
    }
    totalIn += entry.cash_in;
    totalOut += entry.cash_out;
    activeCount += 1;
  }

  return {
    totalIn,
    totalOut,
    activeCount,
    voidCount,
    totalCount: activeCount + voidCount,
  };
}

export function entryMatchesFilters(
  entry: LedgerEntry,
  filters: LedgerFilters,
): boolean {
  const query = filters.search.trim().toLowerCase();
  const divisionId = filters.divisionId;

  if (!filters.showVoided && entry.status === "Dibatalkan") return false;
  if (filters.startDate && entry.tanggal < filters.startDate) return false;
  if (filters.endDate && entry.tanggal > filters.endDate) return false;
  if (
    filters.group &&
    filters.group !== PETTY_CASH_ALL_GROUP &&
    entry.grupKategori !== filters.group
  ) {
    return false;
  }
  if (divisionId && divisionId !== PETTY_CASH_ALL_DIVISION) {
    if (divisionId === "__NONE__") {
      if (entry.bagian_id != null) return false;
    } else if (String(entry.bagian_id ?? "") !== divisionId) {
      return false;
    }
  }
  if (!query) return true;

  const haystack = [
    entry.tanggal,
    entry.divisiNama,
    entry.kategori,
    entry.subkategori,
    entry.keterangan,
    entry.receipt_name ?? "",
    entry.status,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

export function filterLedger(
  entries: LedgerEntry[],
  filters: LedgerFilters,
): LedgerEntry[] {
  return entries.filter((entry) => entryMatchesFilters(entry, filters));
}

export function sortLedger(entries: LedgerEntry[], direction: SortDirection): LedgerEntry[] {
  return [...entries].sort((a, b) => {
    const dateOrder = a.tanggal.localeCompare(b.tanggal);
    const order = dateOrder !== 0 ? dateOrder : a.id - b.id;
    return direction === "asc" ? order : -order;
  });
}

export function formatLedgerDate(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-");
  if (!year || !month || !day) return isoDate;
  return `${day}/${month}/${year}`;
}

const idNumberFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

export function formatAmount(value: number): string {
  return idNumberFormatter.format(toAmount(value));
}

export function formatSignedAmount(value: number): string {
  const amount = toAmount(value);
  return amount < 0 ? `-${idNumberFormatter.format(Math.abs(amount))}` : idNumberFormatter.format(amount);
}

export function validateReceiptFile(file: File): string | null {
  if (file.size <= 0) return "File bukti kosong.";
  if (file.size > PETTY_CASH_MAX_RECEIPT_BYTES) return "Ukuran bukti maksimal 5 MB.";
  if (!(PETTY_CASH_RECEIPT_MIME_TYPES as readonly string[]).includes(file.type)) {
    return "Format bukti harus JPG, PNG, WEBP, atau PDF.";
  }
  return null;
}

export function sanitizeFileName(name: string): string {
  const trimmed = name.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "-");
  return trimmed.replace(/-+/g, "-").replace(/^-|-$/g, "").slice(-120) || "bukti";
}

export function buildReceiptPath(file: File, now = new Date()): string {
  const unique =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${now.getFullYear()}/${now.getTime()}-${unique}-${sanitizeFileName(file.name)}`;
}

export interface TransactionDraft {
  type: "expense" | "income";
  tanggal: string;
  categoryId: number | null;
  divisionId: number | null;
  unit?: string;
  amount: number;
  keterangan: string;
}

export interface TransactionPayloadInput {
  draft: TransactionDraft;
  receiptPath: string | null;
  receiptName: string | null;
  userId: string | null;
}

/** Bentuk payload final; arah kas ditentukan oleh tipe transaksi, bukan nominal. */
export function buildTransactionPayload({
  draft,
  receiptPath,
  receiptName,
  userId,
}: TransactionPayloadInput) {
  const isIncome = draft.type === "income";
  return {
    tanggal: draft.tanggal,
    category_id: draft.categoryId as number,
    bagian_id: isIncome ? null : draft.divisionId,
    unit: draft.unit?.trim() || null,
    keterangan: draft.keterangan.trim(),
    cash_in: isIncome ? draft.amount : 0,
    cash_out: isIncome ? 0 : draft.amount,
    receipt_path: receiptPath,
    receipt_name: receiptName,
    updated_by: userId,
  };
}

export interface TransactionFieldErrors {
  tanggal?: string;
  amount?: string;
  category?: string;
  division?: string;
  keterangan?: string;
}

export function getTransactionDraftErrors(
  draft: TransactionDraft,
): TransactionFieldErrors {
  const errors: TransactionFieldErrors = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.tanggal)) {
    errors.tanggal = "Tanggal transaksi belum dipilih.";
  }
  if (!Number.isFinite(draft.amount) || draft.amount <= 0) {
    errors.amount = "Nominal harus lebih dari 0.";
  } else if (draft.amount > 999_999_999_999) {
    errors.amount = "Nominal terlalu besar.";
  }
  if (!draft.categoryId) errors.category = "Kategori belum dipilih.";
  if (draft.type === "expense" && !draft.divisionId) {
    errors.division = "Divisi wajib dipilih untuk pengeluaran.";
  }
  if (!draft.keterangan.trim()) {
    errors.keterangan = "Keterangan wajib diisi.";
  } else if (draft.keterangan.trim().length > 500) {
    errors.keterangan = "Keterangan maksimal 500 karakter.";
  }
  return errors;
}

export function validateTransactionDraft(draft: TransactionDraft): string | null {
  const errors = getTransactionDraftErrors(draft);
  return (
    errors.tanggal ??
    errors.amount ??
    errors.category ??
    errors.division ??
    errors.keterangan ??
    null
  );
}
