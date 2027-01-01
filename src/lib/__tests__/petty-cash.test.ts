import { describe, expect, it } from "vitest";
import { buildLedgerExportRows } from "@/lib/petty-cash-export";
import {
  buildLedger,
  buildTransactionPayload,
  buildUnitSelectOptions,
  entryMatchesFilters,
  filterLedger,
  findTopUpCategory,
  formatAmount,
  formatSignedAmount,
  getCurrentBalance,
  getTransactionDraftErrors,
  sanitizeFileName,
  sortLedger,
  summarizeEntries,
  validateReceiptFile,
  validateTransactionDraft,
  type LedgerFilters,
  type LedgerTransaction,
} from "@/lib/petty-cash";
import type {
  DbPettyCashBagian,
  DbPettyCashCategory,
  DbPettyCashUnit,
} from "@/lib/supabase";

const categories: DbPettyCashCategory[] = [
  {
    id: 1,
    nama: "BBM",
    grup: "KATEGORI 1",
    subgrup: "1A",
    icon: null,
    color: "#0f766e",
    type: "expense",
    urutan: 1,
    status: "Aktif",
    created_at: "2027-01-01T00:00:00Z",
  },
  {
    id: 2,
    nama: "TOP-UP",
    grup: "PEMASUKAN",
    subgrup: null,
    icon: null,
    color: "#15803d",
    type: "income",
    urutan: 2,
    status: "Aktif",
    created_at: "2027-01-01T00:00:00Z",
  },
  {
    id: 3,
    nama: "ATK",
    grup: "GA",
    subgrup: null,
    icon: null,
    color: "#6d28d9",
    type: "expense",
    urutan: 3,
    status: "Aktif",
    created_at: "2027-01-01T00:00:00Z",
  },
];

const divisions: DbPettyCashBagian[] = [
  { id: 10, nama: "GUDANG", urutan: 1, status: "Aktif", created_at: "2027-01-01T00:00:00Z" },
  { id: 11, nama: "GA", urutan: 2, status: "Aktif", created_at: "2027-01-01T00:00:00Z" },
];

const units: DbPettyCashUnit[] = [
  { id: 1, nama: "B 9073 TXW", urutan: 2, status: "Aktif", created_at: "2027-01-01T00:00:00Z" },
  { id: 2, nama: "B 4159 EAH", urutan: 1, status: "Tidak Aktif", created_at: "2027-01-01T00:00:00Z" },
  { id: 3, nama: "B 1141 ZKV", urutan: 3, status: "Aktif", created_at: "2027-01-01T00:00:00Z" },
];

function tx(overrides: Partial<LedgerTransaction> & { id: number; tanggal: string }): LedgerTransaction {
  return {
    category_id: 1,
    bagian_id: 10,
    unit: null,
    keterangan: "Transaksi",
    cash_in: 0,
    cash_out: 0,
    receipt_url: null,
    receipt_path: null,
    receipt_name: null,
    status: "Aktif",
    void_reason: null,
    voided_at: null,
    voided_by: null,
    created_by: null,
    updated_by: null,
    created_at: "2027-01-01T00:00:00Z",
    updated_at: "2027-01-01T00:00:00Z",
    ...overrides,
  };
}

const defaultFilters: LedgerFilters = {
  startDate: "",
  endDate: "",
  group: "",
  divisionId: "",
  search: "",
  showVoided: true,
};

describe("petty cash ledger", () => {
  const transactions: LedgerTransaction[] = [
    tx({ id: 3, tanggal: "2027-01-03", category_id: 3, bagian_id: 11, cash_out: 50_000, keterangan: "Beli ATK" }),
    tx({ id: 1, tanggal: "2027-01-01", category_id: 2, bagian_id: null, cash_in: 1_000_000, keterangan: "Top up" }),
    tx({ id: 2, tanggal: "2027-01-02", category_id: 1, cash_out: 150_000, keterangan: "Isi bensin" }),
    tx({
      id: 4,
      tanggal: "2027-01-02",
      category_id: 1,
      cash_out: 999_000,
      keterangan: "Salah input",
      status: "Dibatalkan",
      void_reason: "Duplikat",
      voided_at: "2027-01-02T08:00:00Z",
    }),
  ];

  it("menghitung saldo berjalan secara kronologis dan mengabaikan yang dibatalkan", () => {
    const ledger = buildLedger(transactions, categories, divisions, 250_000);

    expect(ledger.map((row) => row.id)).toEqual([1, 2, 4, 3]);
    expect(ledger.map((row) => row.saldoSetelah)).toEqual([1_250_000, 1_100_000, null, 1_050_000]);
    expect(getCurrentBalance(ledger, 250_000)).toBe(1_050_000);
    expect(ledger.find((row) => row.id === 2)).toMatchObject({
      kategori: "KATEGORI 1 · 1A",
      subkategori: "BBM",
      divisiNama: "GUDANG",
    });
    expect(ledger.find((row) => row.id === 1)).toMatchObject({
      kategori: "TOP-UP",
      divisiNama: "—",
    });
  });

  it("merangkum hanya transaksi aktif tetapi menghitung transaksi dibatalkan terpisah", () => {
    const ledger = buildLedger(transactions, categories, divisions, 250_000);
    const summary = summarizeEntries(ledger);

    expect(summary).toEqual({
      totalIn: 1_000_000,
      totalOut: 200_000,
      activeCount: 3,
      voidCount: 1,
      totalCount: 4,
    });
  });

  it("memfilter berdasarkan tanggal, grup, divisi, pencarian, dan status batal", () => {
    const ledger = buildLedger(transactions, categories, divisions, 0);

    expect(filterLedger(ledger, { ...defaultFilters, showVoided: false }).map((row) => row.id)).toEqual([1, 2, 3]);
    expect(filterLedger(ledger, { ...defaultFilters, group: "GA" }).map((row) => row.id)).toEqual([3]);
    expect(filterLedger(ledger, { ...defaultFilters, divisionId: "11" }).map((row) => row.id)).toEqual([3]);
    expect(filterLedger(ledger, { ...defaultFilters, divisionId: "__NONE__" }).map((row) => row.id)).toEqual([1]);
    expect(
      filterLedger(ledger, {
        ...defaultFilters,
        startDate: "2027-01-02",
        endDate: "2027-01-02",
        showVoided: false,
      }).map((row) => row.id),
    ).toEqual([2]);
    expect(filterLedger(ledger, { ...defaultFilters, search: "bensin" }).map((row) => row.id)).toEqual([2]);
  });

  it("mengurutkan tanpa mengubah saldo berjalan yang sudah dihitung", () => {
    const ledger = buildLedger(transactions, categories, divisions, 0);
    const newestFirst = sortLedger(ledger, "desc");

    expect(newestFirst.map((row) => row.id)).toEqual([3, 4, 2, 1]);
    expect(newestFirst.find((row) => row.id === 1)?.saldoSetelah).toBe(1_000_000);
    expect(newestFirst.find((row) => row.id === 3)?.saldoSetelah).toBe(800_000);
  });

  it("menemukan kategori top-up aktif", () => {
    expect(findTopUpCategory(categories)?.id).toBe(2);
    expect(findTopUpCategory(categories.map((cat) => ({ ...cat, status: "Tidak Aktif" as const })))).toBeNull();
  });
});

describe("petty cash validation & format", () => {
  it("memvalidasi transaksi pengeluaran dan pemasukan", () => {
    const base = {
      tanggal: "2027-01-01",
      categoryId: 1,
      divisionId: 10,
      amount: 25_000,
      keterangan: "BBM",
    } as const;

    expect(validateTransactionDraft({ ...base, type: "expense" })).toBeNull();
    expect(validateTransactionDraft({ ...base, type: "expense", divisionId: null })).toBeNull();
    expect(validateTransactionDraft({ ...base, type: "expense", categoryId: null })).toContain("Kategori");
    expect(validateTransactionDraft({ ...base, type: "expense", amount: 0 })).toContain("Nominal");
    expect(validateTransactionDraft({ ...base, type: "expense", keterangan: "   " })).toBeNull();
    expect(validateTransactionDraft({ ...base, type: "expense", keterangan: "x".repeat(501) })).toContain("500");
    expect(validateTransactionDraft({ ...base, type: "income", divisionId: null })).toBeNull();
    expect(getTransactionDraftErrors({ ...base, type: "expense" })).toEqual({});
    expect(
      getTransactionDraftErrors({
        ...base,
        type: "expense",
        tanggal: "",
        divisionId: null,
        categoryId: null,
        amount: 0,
        keterangan: "",
      }),
    ).toEqual({
      tanggal: "Tanggal transaksi belum dipilih.",
      amount: "Nominal harus lebih dari 0.",
      category: "Kategori belum dipilih.",
    });
  });

  it("mencocokkan satu baris dengan filter yang sama seperti daftar ledger", () => {
    const ledger = buildLedger(
      [
        tx({
          id: 3,
          tanggal: "2027-01-03",
          category_id: 3,
          bagian_id: 11,
          cash_out: 50_000,
          keterangan: "Beli ATK",
        }),
      ],
      categories,
      divisions,
      0,
    );
    const filtered = filterLedger(ledger, { ...defaultFilters, group: "GA" });
    expect(filtered).toHaveLength(1);
    expect(entryMatchesFilters(filtered[0], { ...defaultFilters, group: "GA" })).toBe(true);
    expect(entryMatchesFilters(filtered[0], { ...defaultFilters, divisionId: "10" })).toBe(false);
  });

  it("menyusun payload dengan satu arah kas dan divisi hanya untuk pengeluaran", () => {
    const income = buildTransactionPayload({
      draft: {
        type: "income",
        tanggal: "2027-01-05",
        categoryId: 2,
        divisionId: 10,
        amount: 5_000_000,
        keterangan: "  Top-up kas  ",
      },
      receiptPath: "2027/nota.pdf",
      receiptName: "nota.pdf",
      userId: "user-1",
    });
    expect(income).toMatchObject({
      tanggal: "2027-01-05",
      category_id: 2,
      bagian_id: null,
      unit: null,
      cash_in: 5_000_000,
      cash_out: 0,
      keterangan: "Top-up kas",
      receipt_path: "2027/nota.pdf",
      receipt_name: "nota.pdf",
      updated_by: "user-1",
    });

    const expense = buildTransactionPayload({
      draft: {
        type: "expense",
        tanggal: "2027-01-06",
        categoryId: 1,
        divisionId: 10,
        unit: "  TR-01  ",
        amount: 45_000,
        keterangan: "Isi bensin",
      },
      receiptPath: null,
      receiptName: null,
      userId: null,
    });
    expect(expense).toMatchObject({
      category_id: 1,
      bagian_id: 10,
      unit: "TR-01",
      cash_in: 0,
      cash_out: 45_000,
    });
  });

  it("mengizinkan pengeluaran tanpa divisi, unit, bukti, dan keterangan", () => {
    const payload = buildTransactionPayload({
      draft: {
        type: "expense",
        tanggal: "2027-01-06",
        categoryId: 1,
        divisionId: null,
        unit: "   ",
        amount: 45_000,
        keterangan: "   ",
      },
      receiptPath: null,
      receiptName: null,
      userId: null,
    });
    expect(payload).toMatchObject({
      bagian_id: null,
      unit: null,
      keterangan: "",
      receipt_path: null,
      receipt_name: null,
      cash_out: 45_000,
    });
  });

  it("mengekspor UNIT tepat setelah Divisi tanpa menggeser kolom total", () => {
    const entries = buildLedger(
      [tx({ id: 1, tanggal: "2027-01-06", unit: "TR-01", cash_out: 45_000 })],
      categories,
      divisions,
      0,
    );
    const rows = buildLedgerExportRows(entries, summarizeEntries(entries));

    expect(rows[0]).toEqual([
      "No.", "Tanggal", "Kategori", "Subkategori", "Divisi", "UNIT",
      "Keterangan", "Uang Masuk", "Uang Keluar", "Saldo", "Bukti", "Status",
    ]);
    expect(rows[1][5]).toBe("TR-01");
    expect(rows[2]).toHaveLength(rows[0].length);
    expect(rows[2][8]).toBe(45_000);
  });

  it("menyusun pilihan UNIT dari master aktif dan mempertahankan unit transaksi lama", () => {
    expect(buildUnitSelectOptions(units).map((option) => option.label)).toEqual([
      "Pilih unit…",
      "B 9073 TXW",
      "B 1141 ZKV",
    ]);

    const inactive = buildUnitSelectOptions(units, "B 4159 EAH");
    expect(inactive.map((option) => option.label)).toEqual([
      "Pilih unit…",
      "B 4159 EAH",
      "B 9073 TXW",
      "B 1141 ZKV",
    ]);
    expect(inactive[1].description).toBe("Tidak Aktif");

    const legacy = buildUnitSelectOptions(units, "TR-01");
    expect(legacy).toHaveLength(4);
    expect(legacy.find((option) => option.value === "TR-01")).toMatchObject({
      description: "Unit transaksi lama",
    });
  });

  it("memvalidasi file bukti", () => {
    expect(validateReceiptFile({ size: 100, type: "image/png" } as File)).toBeNull();
    expect(validateReceiptFile({ size: 10, type: "image/gif" } as File)).toContain("Format");
    expect(validateReceiptFile({ size: 6 * 1024 * 1024, type: "application/pdf" } as File)).toContain("5 MB");
    expect(validateReceiptFile({ size: 0, type: "image/png" } as File)).toContain("kosong");
  });

  it("membersihkan nama file dan format angka", () => {
    expect(sanitizeFileName("  nota: bbm / Jan 2027.pdf ")).toBe("nota-bbm-Jan-2027.pdf");
    expect(formatAmount(1_250_000)).toBe("1.250.000");
    expect(formatSignedAmount(-75_000)).toBe("-75.000");
  });
});
