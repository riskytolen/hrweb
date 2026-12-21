import type { ArchiveWeekRange } from "@/lib/tms-epod-archive-shared";

export interface WeekPreview extends ArchiveWeekRange {
  completedAssignments: number;
  blockedAssignments: number;
  onlineEvidence: number;
  archivedEvidence: number;
  onlineBytes: number;
  archivedBytes: number;
  canBackup: boolean;
}

export interface PartSummary {
  id: string;
  partNo: number;
  filename: string;
  itemCount: number;
  totalBytes: number;
  status: "pending" | "verified";
  verifiedAt: string | null;
  localFilename: string | null;
  zipSha256: string | null;
  verifiedItemCount: number;
  deletedItemCount: number;
  remainingItemCount: number;
}

export interface JobSummary {
  id: string;
  monthStart: string;
  weekStart: string;
  periodStart: string;
  periodEnd: string;
  status: "ready" | "verified" | "partially_deleted" | "deleted";
  createdByEmail: string | null;
  createdAt: string;
  verifiedAt: string | null;
  deletedAt: string | null;
  parts: PartSummary[];
  stats: {
    itemCount: number;
    verifiedCount: number;
    deletedCount: number;
    skippedCount: number;
    failedCount: number;
    remainingCount: number;
    totalBytes: number;
    deletedBytes: number;
    remainingBytes: number;
  };
}

export interface ZipProgress {
  jobId: string;
  partNo: number;
  label: string;
  done: number;
  total: number;
}

export interface DeleteProgress {
  jobId: string;
  deletedFiles: number;
  remainingFiles: number;
  remainingBytes: number;
}

export type BackupArchiveView =
  | { view: "history" }
  | { view: "detail"; jobId: string };
