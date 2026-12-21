/**
 * Helper bersama (server + browser) untuk arsip/backup ePOD.
 * Tidak ada import server di sini agar aman dipakai komponen client.
 */

import type { EpodAssignment, EpodEvidence, EpodStop, EpodSubmission } from "./tms-epod";

export const EPOD_ARCHIVE_FORMAT = "hrweb-epod-archive";
export const EPOD_ARCHIVE_MANIFEST_FORMAT = "hrweb-epod-archive-manifest";
export const EPOD_ARCHIVE_VERSION = 1;
/** Target maksimal satu bagian ZIP (byte), dihitung dari ukuran file asli. */
export const EPOD_ARCHIVE_TARGET_PART_BYTES = 100 * 1024 * 1024;
export const EPOD_ARCHIVE_MAX_DAYS_RANGE = 366;

export interface ArchiveWeekRange {
  month: string;
  weekIndex: number;
  periodStart: string;
  periodEnd: string;
}

export interface ArchiveSnapshotEvidence extends EpodEvidence {
  entryPath: string;
  archivedAt: string | null;
}

export interface ArchiveSnapshotSubmission extends Omit<EpodSubmission, "items"> {
  items: EpodSubmission["items"];
  evidence: ArchiveSnapshotEvidence[];
}

export interface ArchiveSnapshotStop extends Omit<EpodStop, "arrivalActual" | "departureActual"> {
  arrivalActual: string | null;
  departureActual: string | null;
  submissions: ArchiveSnapshotSubmission[];
}

export interface ArchiveSnapshotAssignment extends EpodAssignment {
  assignedName: string | null;
  operationalMonth: string | null;
  stops: ArchiveSnapshotStop[];
}

export interface ArchiveSnapshotFile {
  evidenceId: string;
  assignmentId: string;
  submissionId: string;
  entryPath: string;
  sizeBytes: number;
  mimeType: string | null;
}

export interface EpodArchiveSnapshot {
  format: typeof EPOD_ARCHIVE_FORMAT;
  version: typeof EPOD_ARCHIVE_VERSION;
  jobId: string;
  month: string;
  periodStart: string;
  periodEnd: string;
  generatedAt: string;
  generatedBy: string | null;
  targetPartBytes: number;
  assignments: ArchiveSnapshotAssignment[];
  files: ArchiveSnapshotFile[];
}

export interface ArchiveManifestFile {
  path: string;
  evidenceId: string;
  assignmentId: string;
  submissionId: string;
  sizeBytes: number;
  mimeType: string | null;
  crc32: string;
}

export interface ArchiveManifest {
  format: typeof EPOD_ARCHIVE_MANIFEST_FORMAT;
  version: typeof EPOD_ARCHIVE_VERSION;
  jobId: string;
  partId: string;
  partNo: number;
  totalParts: number;
  month: string;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  files: ArchiveManifestFile[];
}

export interface ArchivePartPlanItem {
  evidenceId: string;
  assignmentId: string;
  submissionId: string;
  bucketId: string;
  objectPath: string;
  entryPath: string;
  sizeBytes: number;
  mimeType: string | null;
  originalFilename: string | null;
}

export interface ArchivePartPlan {
  partNo: number;
  itemCount: number;
  totalBytes: number;
  items: ArchivePartPlanItem[];
}

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidMonth(value: string): boolean {
  return MONTH_RE.test(value);
}

function dateToUtcMs(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function utcMsToDate(ms: number): string {
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function addDays(date: string, days: number): string {
  return utcMsToDate(dateToUtcMs(date) + days * DAY_MS);
}

export function todayJakarta(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function daysBetween(start: string, end: string): number {
  return Math.round((dateToUtcMs(end) - dateToUtcMs(start)) / DAY_MS) + 1;
}

/**
 * Pecah satu bulan menjadi pekan kalender Senin–Minggu, dipotong pada batas
 * bulan. Contoh November 2026: 1 Nov (potongan pekan Okt), 2–8, 9–15, ... 30 Nov.
 */
export function getMonthWeekRanges(month: string): ArchiveWeekRange[] {
  if (!isValidMonth(month)) throw new Error("Format bulan harus YYYY-MM.");
  const [year, monthNumber] = month.split("-").map(Number);
  const monthStartMs = Date.UTC(year, monthNumber - 1, 1);
  const monthEndMs = Date.UTC(year, monthNumber, 0);
  const result: ArchiveWeekRange[] = [];
  let cursor = monthStartMs;
  let weekIndex = 1;

  while (cursor <= monthEndMs) {
    const dayOfWeek = new Date(cursor).getUTCDay(); // 0=Minggu, 1=Senin
    const mondayOffset = (dayOfWeek + 6) % 7;
    const weekMonday = cursor - mondayOffset * DAY_MS;
    const weekSunday = weekMonday + 6 * DAY_MS;
    const clippedStart = Math.max(weekMonday, monthStartMs);
    const clippedEnd = Math.min(weekSunday, monthEndMs);
    result.push({
      month,
      weekIndex,
      periodStart: utcMsToDate(clippedStart),
      periodEnd: utcMsToDate(clippedEnd),
    });
    weekIndex += 1;
    cursor = weekSunday + DAY_MS;
  }
  return result;
}

export function evidenceExtension(mimeType: string | null, objectPath: string): string {
  const fromPath = objectPath.split(".").pop()?.toLowerCase() ?? "";
  if (fromPath === "jpg" || fromPath === "jpeg" || fromPath === "png" || fromPath === "webp") {
    return fromPath === "jpeg" ? "jpg" : fromPath;
  }
  const mime = (mimeType ?? "").toLowerCase();
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

export function canonicalEvidenceEntryPath(args: {
  assignmentId: string;
  submissionId: string;
  evidenceId: string;
  mimeType: string | null;
  objectPath: string;
}): string {
  const ext = evidenceExtension(args.mimeType, args.objectPath);
  return `bukti/${args.assignmentId}/${args.submissionId}/${args.evidenceId}.${ext}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const digits = index === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toLocaleString("id-ID", { maximumFractionDigits: digits, minimumFractionDigits: 0 })} ${units[index]}`;
}

export function formatDateId(date: string | null | undefined): string {
  if (!date) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!match) return date;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return dt.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

const MONTH_NAMES_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function parseIsoDateParts(date: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** Rentang tanggal yang mudah dibaca, mis. "1–4 Oktober 2026" atau "1 November 2026". */
export function formatDateRangeId(start: string, end?: string): string {
  const a = parseIsoDateParts(start);
  if (!a) return end && end !== start ? `${start} – ${end}` : start;
  const b = end ? parseIsoDateParts(end) : a;
  if (!b || start === end) return `${a.day} ${MONTH_NAMES_ID[a.month - 1]} ${a.year}`;
  if (a.year === b.year && a.month === b.month) {
    return `${a.day}–${b.day} ${MONTH_NAMES_ID[a.month - 1]} ${a.year}`;
  }
  if (a.year === b.year) {
    return `${a.day} ${MONTH_NAMES_ID[a.month - 1]} – ${b.day} ${MONTH_NAMES_ID[b.month - 1]} ${a.year}`;
  }
  return `${a.day} ${MONTH_NAMES_ID[a.month - 1]} ${a.year} – ${b.day} ${MONTH_NAMES_ID[b.month - 1]} ${b.year}`;
}

export function archivePartFilename(
  periodStart: string,
  periodEnd: string,
  jobId: string,
  partNo: number,
): string {
  const shortId = jobId.replace(/-/g, "").slice(0, 8);
  return `epod_${periodStart}_${periodEnd}_${shortId}_part-${String(partNo).padStart(3, "0")}.zip`;
}

/** Ringkasan CSV (satu baris per assignment) untuk dibaca manusia. */
export function buildSummaryCsv(snapshot: EpodArchiveSnapshot): string {
  const header = [
    "tanggal_operasional",
    "nomor_tugas",
    "task_id",
    "status",
    "petugas",
    "role",
    "nopol",
    "jumlah_titik",
    "jumlah_submission",
    "jumlah_file_bukti",
    "ukuran_bukti_byte",
  ];
  const lines = [header.join(",")];
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  for (const assignment of snapshot.assignments) {
    const stops = assignment.stops ?? [];
    let submissionCount = 0;
    let fileCount = 0;
    let bytes = 0;
    for (const stop of stops) {
      for (const submission of stop.submissions ?? []) {
        submissionCount += 1;
        for (const evidence of submission.evidence ?? []) {
          fileCount += 1;
          bytes += Number(evidence.sizeBytes) || 0;
        }
      }
    }
    lines.push(
      [
        assignment.operationalDate ?? "",
        assignment.taskNumber ?? "",
        assignment.taskId,
        assignment.status,
        assignment.assignedName ?? assignment.vendorDriverName ?? "",
        assignment.assignedRole ?? "",
        assignment.licensePlate ?? "",
        stops.length,
        submissionCount,
        fileCount,
        bytes,
      ]
        .map(escape)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}
