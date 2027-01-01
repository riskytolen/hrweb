import type { LedgerEntry, LedgerTotals } from "./petty-cash";

export type ExportFormat = "xlsx" | "csv";

const HEADERS = [
  "No.",
  "Tanggal",
  "Kategori",
  "Subkategori",
  "Divisi",
  "UNIT",
  "Keterangan",
  "Uang Masuk",
  "Uang Keluar",
  "Saldo",
  "Bukti",
  "Status",
];

export function buildLedgerExportRows(
  entries: LedgerEntry[],
  totals: LedgerTotals,
): (string | number)[][] {
  const rows: (string | number)[][] = [HEADERS];

  entries.forEach((entry, index) => {
    rows.push([
      index + 1,
      entry.tanggal,
      entry.kategori,
      entry.subkategori,
      entry.divisiNama,
      entry.unit ?? "",
      entry.keterangan,
      entry.cash_in || "",
      entry.cash_out || "",
      entry.saldoSetelah == null ? "" : entry.saldoSetelah,
      entry.receipt_name || (entry.receipt_path || entry.receipt_url ? "Terlampir" : ""),
      entry.status,
    ]);
  });

  rows.push([
    "",
    "",
    "",
    "",
    "",
    "",
    `TOTAL (${totals.activeCount} transaksi aktif; ${totals.voidCount} dibatalkan)`,
    totals.totalIn,
    totals.totalOut,
    "Saldo mengikuti baris aktif",
    "",
    "",
  ]);

  return rows;
}

function csvCell(value: string | number): string {
  const text = String(value ?? "");
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildLedgerCsv(entries: LedgerEntry[], totals: LedgerTotals): string {
  return buildLedgerExportRows(entries, totals)
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportLedger(
  format: ExportFormat,
  entries: LedgerEntry[],
  totals: LedgerTotals,
  filenameBase: string,
) {
  if (format === "csv") {
    const csv = `\uFEFF${buildLedgerCsv(entries, totals)}`;
    downloadBlob(
      new Blob([csv], { type: "text/csv;charset=utf-8;" }),
      `${filenameBase}.csv`,
    );
    return;
  }

  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  const rows = buildLedgerExportRows(entries, totals);
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = [
    { wch: 6 },
    { wch: 12 },
    { wch: 16 },
    { wch: 18 },
    { wch: 34 },
    { wch: 44 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 24 },
    { wch: 12 },
  ];
  sheet["!autofilter"] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: rows.length - 1, c: HEADERS.length - 1 },
    }),
  };
  XLSX.utils.book_append_sheet(workbook, sheet, "Buku Kas");
  XLSX.writeFile(workbook, `${filenameBase}.xlsx`);
}
