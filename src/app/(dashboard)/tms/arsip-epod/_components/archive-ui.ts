import type { JobSummary } from "./types";

const MONTH_NAMES_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

export const JOB_STATUS_LABEL: Record<JobSummary["status"], string> = {
  ready: "Menunggu verifikasi",
  verified: "Terverifikasi",
  partially_deleted: "Penghapusan sebagian",
  deleted: "Selesai dihapus",
};

export const HISTORY_LIMIT = 30;

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return "—";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(parsed));
}

export function formatMonthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  if (!year || !monthNumber || monthNumber < 1 || monthNumber > 12) return month;
  return `${MONTH_NAMES_ID[monthNumber - 1]} ${year}`;
}

export function jobStatusBadgeClass(status: JobSummary["status"]): string {
  if (status === "deleted") return "bg-success-light text-success";
  if (status === "verified") return "bg-primary-light text-primary";
  if (status === "partially_deleted") return "bg-warning-light text-warning";
  return "bg-muted text-muted-foreground";
}

export function jobStatusIconClass(status: JobSummary["status"]): string {
  if (status === "deleted") return "bg-success-light text-success";
  if (status === "verified") return "bg-primary/10 text-primary";
  if (status === "partially_deleted") return "bg-warning-light text-warning";
  return "bg-muted text-muted-foreground";
}
