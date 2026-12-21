import type { ArchiveWeekRange } from "@/lib/tms-epod-archive-shared";
import type { EpodEvidence, EpodSubmission } from "@/lib/tms-epod";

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

export interface ArchivePartRef {
  jobId: string;
  jobStatus: string;
  periodStart: string;
  periodEnd: string;
  partId: string;
  partNo: number;
  filename: string;
  partStatus: string;
}

export interface SearchItem {
  id: string;
  taskId: string;
  taskNumber: string | null;
  status: string;
  operationalDate: string | null;
  licensePlate: string | null;
  vendorDriverName: string | null;
  assignedName: string | null;
  assignedRoleLabel: string | null;
  destinations: string[];
  stopCount: number;
  submissionCount: number;
  evidenceTotal: number;
  evidenceArchived: number;
  evidenceOnline: number;
  bytesTotal: number;
  bytesArchived: number;
  archiveParts: ArchivePartRef[];
}

export interface SearchResult {
  items: SearchItem[];
  total: number;
  page: number;
  limit: number;
}

export interface DetailEvidence extends EpodEvidence {
  signedUrl: string | null;
  archive: (ArchivePartRef & { entryPath: string }) | null;
}

export interface DetailSubmission {
  submission: EpodSubmission;
  evidence: DetailEvidence[];
}

export interface DetailStop {
  stop: {
    id: string;
    sequence: number;
    stopType: string;
    pointName: string | null;
    address: string | null;
  };
  submissions: DetailSubmission[];
}

export interface AssignmentDetail {
  id: string;
  taskId: string;
  taskNumber: string | null;
  status: string;
  operationalDate: string | null;
  licensePlate: string | null;
  vendorDriverName: string | null;
  assignedName: string | null;
  assignedRoleLabel: string | null;
  stops: DetailStop[];
}
