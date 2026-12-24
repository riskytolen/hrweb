import "server-only";

import { createAdminClient } from "./supabase-admin";
import {
  EPOD_PETUGAS_ROLE_LABELS,
  normalizeEpodAssignment,
  normalizeEpodEvidence,
  normalizeEpodStop,
  normalizeEpodSubmission,
  TMS_EPOD_BUCKET,
  type EpodAssignment,
  type EpodEvidence,
  type EpodPetugasRole,
  type EpodStop,
  type EpodSubmission,
} from "./tms-epod";
import {
  EPOD_ARCHIVE_FORMAT,
  EPOD_ARCHIVE_VERSION,
  archivePartFilename,
  canonicalEvidenceEntryPath,
  getMonthWeekRanges,
  isValidIsoDate,
  isValidMonth,
  type ArchivePartPlan,
  type ArchivePartPlanItem,
  type ArchiveWeekRange,
  type EpodArchiveSnapshot,
} from "./tms-epod-archive-shared";
import { fetchAllSupabaseRows } from "./supabase-pagination";
import { isRecordInScope, type ClientScope } from "./tms-tenant-auth";

type Admin = ReturnType<typeof createAdminClient>;
type Row = Record<string, unknown>;

const ASSIGNMENTS = "tms_epod_assignments";
const STOPS = "tms_epod_stops";
const SUBMISSIONS = "tms_epod_submissions";
const EVIDENCE = "tms_epod_evidence";
const JOBS = "tms_epod_backup_jobs";
const PARTS = "tms_epod_backup_parts";
const ITEMS = "tms_epod_backup_items";
const STORAGE_BUCKET = TMS_EPOD_BUCKET;
const SIGNED_URL_TTL_SECONDS = 3600;
const DELETE_BATCH_LIMIT = 30;
const INSERT_BATCH = 400;

export class ArchiveError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ArchiveError";
    this.status = status;
  }
}

export function rowsOf(value: unknown): Row[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Row => !!item && typeof item === "object");
}

function asRow(value: unknown): Row | null {
  return value && typeof value === "object" ? (value as Row) : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function chunkArray<T>(list: T[], size = 100): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
}

function monthBounds(month: string): { start: string; end: string } {
  if (!isValidMonth(month)) throw new ArchiveError("Format bulan harus YYYY-MM.");
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}` };
}

function resolveWeekRange(month: string, periodStart: string, periodEnd: string): ArchiveWeekRange {
  if (!isValidMonth(month)) throw new ArchiveError("Format bulan harus YYYY-MM.");
  if (!isValidIsoDate(periodStart) || !isValidIsoDate(periodEnd) || periodStart > periodEnd) {
    throw new ArchiveError("Rentang tanggal pekan tidak valid.");
  }
  const match = getMonthWeekRanges(month).find(
    (week) => week.periodStart === periodStart && week.periodEnd === periodEnd,
  );
  if (!match) throw new ArchiveError("Pekan yang dipilih tidak sesuai dengan bulan tersebut.");
  return match;
}

async function loadEmployeeNames(admin: Admin, ids: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  for (const chunk of chunkArray(unique, 100)) {
    const { data, error } = await admin.from("pegawai").select("id,nama").in("id", chunk);
    if (error) throw new Error(error.message);
    for (const row of rowsOf(data)) {
      const id = str(row.id);
      const nama = str(row.nama);
      if (id && nama) map.set(id, nama);
    }
  }
  return map;
}

// ─── Preview bulan & pekan ────────────────────────────────────────────────────

export interface ArchiveWeekPreview extends ArchiveWeekRange {
  completedAssignments: number;
  blockedAssignments: number;
  onlineEvidence: number;
  archivedEvidence: number;
  onlineBytes: number;
  archivedBytes: number;
  canBackup: boolean;
}

export async function getArchiveMonthPreview(month: string): Promise<ArchiveWeekPreview[]> {
  const bounds = monthBounds(month);
  const weeks = getMonthWeekRanges(month);
  const admin = createAdminClient();

  const data = await fetchAllSupabaseRows<Row>(
    (from, to) =>
      admin
        .from(ASSIGNMENTS)
        .select(
          "id,status,operational_date,stops:tms_epod_stops(id,submissions:tms_epod_submissions(id,evidence:tms_epod_evidence(id,size_bytes,archived_at)))",
        )
        .gte("operational_date", bounds.start)
        .lte("operational_date", bounds.end)
        .order("operational_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    "Gagal memuat pratinjau backup e-POD.",
  );

  const result = weeks.map((week) => ({
    ...week,
    completedAssignments: 0,
    blockedAssignments: 0,
    onlineEvidence: 0,
    archivedEvidence: 0,
    onlineBytes: 0,
    archivedBytes: 0,
    canBackup: false,
  }));

  for (const assignment of rowsOf(data)) {
    const date = str(assignment.operational_date);
    if (!date) continue;
    const week = result.find((entry) => date >= entry.periodStart && date <= entry.periodEnd);
    if (!week) continue;
    const status = str(assignment.status) ?? "OPEN";
    let onlineEvidence = 0;
    let archivedEvidence = 0;
    let onlineBytes = 0;
    let archivedBytes = 0;
    for (const stop of rowsOf(assignment.stops)) {
      for (const submission of rowsOf(stop.submissions)) {
        for (const evidence of rowsOf(submission.evidence)) {
          const size = num(evidence.size_bytes, 0);
          if (evidence.archived_at) {
            archivedEvidence += 1;
            archivedBytes += size;
          } else {
            onlineEvidence += 1;
            onlineBytes += size;
          }
        }
      }
    }
    if (status === "COMPLETED") {
      week.completedAssignments += 1;
      week.onlineEvidence += onlineEvidence;
      week.archivedEvidence += archivedEvidence;
      week.onlineBytes += onlineBytes;
      week.archivedBytes += archivedBytes;
    } else if (onlineEvidence > 0) {
      week.blockedAssignments += 1;
    }
  }
  for (const week of result) week.canBackup = week.onlineEvidence > 0;
  return result;
}

// ─── Membuat job backup (snapshot) ───────────────────────────────────────────

interface SourceAssignment {
  raw: Row;
  assignment: EpodAssignment;
  stops: Array<{
    stop: EpodStop;
    submissions: Array<{
      submission: EpodSubmission;
      evidence: Array<{ raw: Row; evidence: EpodEvidence }>;
    }>;
  }>;
}

async function fetchCompletedAssignments(
  admin: Admin,
  start: string,
  end: string,
): Promise<SourceAssignment[]> {
  const data = await fetchAllSupabaseRows<Row>(
    (from, to) =>
      admin
        .from(ASSIGNMENTS)
        .select(
          "*, stops:tms_epod_stops(*, submissions:tms_epod_submissions(*, evidence:tms_epod_evidence(*)))",
        )
        .eq("status", "COMPLETED")
        .gte("operational_date", start)
        .lte("operational_date", end)
        .order("operational_date", { ascending: true })
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    "Gagal mengambil pengiriman untuk backup e-POD.",
  );

  const result: SourceAssignment[] = [];
  for (const raw of rowsOf(data)) {
    const assignment = normalizeEpodAssignment(raw);
    if (!assignment) continue;
    const stops = rowsOf(raw.stops)
      .map((stopRaw) => {
        const stop = normalizeEpodStop(stopRaw);
        if (!stop) return null;
        const submissions = rowsOf(stopRaw.submissions)
          .map((subRaw) => {
            const submission = normalizeEpodSubmission(subRaw);
            if (!submission) return null;
            const evidence = rowsOf(subRaw.evidence)
              .map((evRaw) => {
                const evidence = normalizeEpodEvidence(evRaw);
                return evidence ? { raw: evRaw, evidence } : null;
              })
              .filter((item): item is { raw: Row; evidence: EpodEvidence } => item !== null)
              .sort(
                (a, b) =>
                  a.evidence.sortOrder - b.evidence.sortOrder || a.evidence.id.localeCompare(b.evidence.id),
              );
            return { submission, evidence };
          })
          .filter(
            (
              item,
            ): item is {
              submission: EpodSubmission;
              evidence: Array<{ raw: Row; evidence: EpodEvidence }>;
            } => item !== null,
          )
          .sort((a, b) => a.submission.version - b.submission.version);
        return { stop, submissions };
      })
      .filter(
        (
          item,
        ): item is {
          stop: EpodStop;
          submissions: Array<{
            submission: EpodSubmission;
            evidence: Array<{ raw: Row; evidence: EpodEvidence }>;
          }>;
        } => item !== null,
      )
      .sort((a, b) => a.stop.sequence - b.stop.sequence);
    result.push({ raw, assignment, stops });
  }
  return result;
}

export function planArchiveParts(
  items: ArchivePartPlanItem[],
  targetBytes: number,
): ArchivePartPlan[] {
  // Kelompokkan per evidence yang berasal dari submission yang sama agar satu
  // rangkaian bukti tidak tercecer bila ukurannya masih wajar.
  const bySubmission = new Map<string, ArchivePartPlanItem[]>();
  for (const item of items) {
    const list = bySubmission.get(item.submissionId) ?? [];
    list.push(item);
    bySubmission.set(item.submissionId, list);
  }

  const parts: Array<{ items: ArchivePartPlanItem[]; totalBytes: number }> = [];
  let current: { items: ArchivePartPlanItem[]; totalBytes: number } | null = null;
  const flush = () => {
    if (current && current.items.length > 0) parts.push(current);
    current = null;
  };
  const addSingle = (item: ArchivePartPlanItem) => {
    if (!current) current = { items: [], totalBytes: 0 };
    current.items.push(item);
    current.totalBytes += item.sizeBytes;
  };

  for (const group of bySubmission.values()) {
    const groupBytes = group.reduce((sum, item) => sum + item.sizeBytes, 0);
    if (groupBytes > targetBytes) {
      flush();
      for (const item of group) {
        if (current && current.items.length > 0 && current.totalBytes + item.sizeBytes > targetBytes) {
          flush();
        }
        addSingle(item);
      }
      continue;
    }
    if (current && current.items.length > 0 && current.totalBytes + groupBytes > targetBytes) {
      flush();
    }
    if (!current) current = { items: [], totalBytes: 0 };
    for (const item of group) {
      current.items.push(item);
      current.totalBytes += item.sizeBytes;
    }
  }
  flush();

  return parts.map((part, index) => ({
    partNo: index + 1,
    itemCount: part.items.length,
    totalBytes: part.totalBytes,
    items: part.items,
  }));
}

export interface CreateArchiveJobResult {
  jobId: string;
  snapshot: EpodArchiveSnapshot;
  parts: ArchivePartPlan[];
}

export async function createArchiveJob(input: {
  month: string;
  periodStart: string;
  periodEnd: string;
  userId: string;
  userEmail: string | null;
}): Promise<CreateArchiveJobResult> {
  const week = resolveWeekRange(input.month, input.periodStart, input.periodEnd);
  const admin = createAdminClient();
  const sources = await fetchCompletedAssignments(admin, week.periodStart, week.periodEnd);
  if (sources.length === 0) {
    throw new ArchiveError("Tidak ada pengiriman COMPLETED pada pekan ini.");
  }
  const employeeIds = sources
    .map((source) => source.assignment.assignedEmployeeId)
    .filter((id): id is string => !!id);
  const names = await loadEmployeeNames(admin, employeeIds);

  const jobId = crypto.randomUUID();
  const generatedAt = new Date().toISOString();
  const planItems: ArchivePartPlanItem[] = [];
  const snapshotAssignments: EpodArchiveSnapshot["assignments"] = [];

  for (const source of sources) {
    const assignment = source.assignment;
    const assignedName = assignment.assignedEmployeeId
      ? names.get(assignment.assignedEmployeeId) ?? null
      : null;
    const snapshotStops = source.stops.map((entry) => ({
      ...entry.stop,
      submissions: entry.submissions.map((subEntry) => ({
        ...subEntry.submission,
        evidence: subEntry.evidence.map(({ evidence }) => {
          const entryPath = canonicalEvidenceEntryPath({
            assignmentId: assignment.id,
            submissionId: evidence.submissionId,
            evidenceId: evidence.id,
            mimeType: evidence.mimeType,
            objectPath: evidence.objectPath,
          });
          if (!evidence.archivedAt) {
            planItems.push({
              evidenceId: evidence.id,
              assignmentId: assignment.id,
              submissionId: evidence.submissionId,
              bucketId: evidence.bucketId || STORAGE_BUCKET,
              objectPath: evidence.objectPath,
              entryPath,
              sizeBytes: Number(evidence.sizeBytes) || 0,
              mimeType: evidence.mimeType,
              originalFilename: evidence.originalFilename,
            });
          }
          return { ...evidence, entryPath };
        }),
      })),
    }));
    snapshotAssignments.push({
      ...assignment,
      assignedName,
      operationalMonth: assignment.operationalDate ? assignment.operationalDate.slice(0, 7) : null,
      stops: snapshotStops,
    });
  }

  if (planItems.length === 0) {
    throw new ArchiveError(
      "Semua bukti pada pekan ini sudah diarsipkan atau tidak ada file online yang perlu dibackup.",
    );
  }

  const parts = planArchiveParts(planItems, 100 * 1024 * 1024);
  const snapshot: EpodArchiveSnapshot = {
    format: EPOD_ARCHIVE_FORMAT,
    version: EPOD_ARCHIVE_VERSION,
    jobId,
    month: input.month,
    periodStart: week.periodStart,
    periodEnd: week.periodEnd,
    generatedAt,
    generatedBy: input.userEmail,
    targetPartBytes: 100 * 1024 * 1024,
    assignments: snapshotAssignments,
    files: planItems.map((item) => ({
      evidenceId: item.evidenceId,
      assignmentId: item.assignmentId,
      submissionId: item.submissionId,
      entryPath: item.entryPath,
      sizeBytes: item.sizeBytes,
      mimeType: item.mimeType,
    })),
  };

  const month = monthBounds(week.month);
  const { error: jobError } = await admin.from(JOBS).insert({
    id: jobId,
    month_start: month.start,
    week_start: week.periodStart,
    period_start: week.periodStart,
    period_end: week.periodEnd,
    status: "ready",
    snapshot,
    created_by: input.userId,
    created_by_email: input.userEmail,
  });
  if (jobError) throw new Error(jobError.message);

  try {
    const partRows = parts.map((part) => ({
      id: crypto.randomUUID(),
      job_id: jobId,
      part_no: part.partNo,
      filename: archivePartFilename(week.periodStart, week.periodEnd, jobId, part.partNo),
      item_count: part.itemCount,
      total_bytes: part.totalBytes,
      status: "pending",
    }));
    for (const chunk of chunkArray(partRows, INSERT_BATCH)) {
      const { error } = await admin.from(PARTS).insert(chunk);
      if (error) throw new Error(error.message);
    }
    const partIdByNo = new Map(partRows.map((part) => [part.part_no, part.id]));
    const itemRows = parts.flatMap((part) =>
      part.items.map((item) => ({
        job_id: jobId,
        part_id: partIdByNo.get(part.partNo),
        evidence_id: item.evidenceId,
        assignment_id: item.assignmentId,
        submission_id: item.submissionId,
        bucket_id: item.bucketId,
        object_path: item.objectPath,
        entry_path: item.entryPath,
        size_bytes: item.sizeBytes,
        mime_type: item.mimeType,
        original_filename: item.originalFilename,
        status: "pending",
      })),
    );
    for (const chunk of chunkArray(itemRows, INSERT_BATCH)) {
      const { error } = await admin.from(ITEMS).insert(chunk);
      if (error) throw new Error(error.message);
    }
  } catch (error) {
    await admin.from(JOBS).delete().eq("id", jobId);
    throw error;
  }

  return { jobId, snapshot, parts };
}

// ─── Ringkasan job ───────────────────────────────────────────────────────────

export interface ArchivePartSummary {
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

export interface ArchiveJobSummary {
  id: string;
  monthStart: string;
  weekStart: string;
  periodStart: string;
  periodEnd: string;
  status: "ready" | "verified" | "partially_deleted" | "deleted";
  createdBy: string;
  createdByEmail: string | null;
  createdAt: string;
  verifiedAt: string | null;
  deletedAt: string | null;
  parts: ArchivePartSummary[];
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

function summarizeJob(job: Row, parts: Row[], items: Row[]): ArchiveJobSummary {
  const partSummaries: ArchivePartSummary[] = parts
    .slice()
    .sort((a, b) => num(a.part_no) - num(b.part_no))
    .map((part) => {
      const partItems = items.filter((item) => item.part_id === part.id);
      const deletedItemCount = partItems.filter((item) => item.status === "deleted").length;
      const remainingItemCount = partItems.filter((item) =>
        ["pending", "verified", "deleting", "failed"].includes(String(item.status)),
      ).length;
      return {
        id: String(part.id),
        partNo: num(part.part_no),
        filename: String(part.filename ?? ""),
        itemCount: num(part.item_count),
        totalBytes: num(part.total_bytes),
        status: part.status === "verified" ? "verified" : "pending",
        verifiedAt: str(part.verified_at),
        localFilename: str(part.local_filename),
        zipSha256: str(part.zip_sha256),
        verifiedItemCount: partItems.filter((item) => item.status === "verified" || item.status === "deleted").length,
        deletedItemCount,
        remainingItemCount,
      };
    });
  const totalBytes = items.reduce((sum, item) => sum + num(item.size_bytes), 0);
  const deletedItems = items.filter((item) => item.status === "deleted");
  const remainingItems = items.filter((item) =>
    ["pending", "verified", "deleting", "failed"].includes(String(item.status)),
  );
  return {
    id: String(job.id),
    monthStart: String(job.month_start),
    weekStart: String(job.week_start),
    periodStart: String(job.period_start),
    periodEnd: String(job.period_end),
    status: (job.status as ArchiveJobSummary["status"]) ?? "ready",
    createdBy: String(job.created_by),
    createdByEmail: str(job.created_by_email),
    createdAt: String(job.created_at),
    verifiedAt: str(job.verified_at),
    deletedAt: str(job.deleted_at),
    parts: partSummaries,
    stats: {
      itemCount: items.length,
      verifiedCount: items.filter((item) => item.status === "verified" || item.status === "deleted").length,
      deletedCount: deletedItems.length,
      skippedCount: items.filter((item) => item.status === "skipped").length,
      failedCount: items.filter((item) => item.status === "failed").length,
      remainingCount: remainingItems.length,
      totalBytes,
      deletedBytes: deletedItems.reduce((sum, item) => sum + num(item.size_bytes), 0),
      remainingBytes: remainingItems.reduce((sum, item) => sum + num(item.size_bytes), 0),
    },
  };
}

export async function getArchiveJob(jobId: string): Promise<ArchiveJobSummary | null> {
  const admin = createAdminClient();
  const { data: job, error } = await admin.from(JOBS).select("*").eq("id", jobId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!job) return null;
  const [parts, items] = await Promise.all([
    fetchAllSupabaseRows<Row>(
      (from, to) =>
        admin
          .from(PARTS)
          .select("*")
          .eq("job_id", jobId)
          .order("part_no", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil bagian backup e-POD.",
    ),
    fetchAllSupabaseRows<Row>(
      (from, to) =>
        admin
          .from(ITEMS)
          .select("id,part_id,status,size_bytes")
          .eq("job_id", jobId)
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil daftar file backup e-POD.",
    ),
  ]);
  return summarizeJob(job as Row, parts, items);
}

export async function listArchiveJobs(month?: string): Promise<ArchiveJobSummary[]> {
  const admin = createAdminClient();
  let query = admin
    .from(JOBS)
    .select("*")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(30);
  if (month) {
    const bounds = monthBounds(month);
    query = query.gte("period_start", bounds.start).lte("period_end", bounds.end);
  }
  const { data: jobs, error } = await query;
  if (error) throw new Error(error.message);
  const jobRows = rowsOf(jobs);
  if (jobRows.length === 0) return [];
  const jobIds = jobRows.map((job) => String(job.id));
  const [allParts, allItems] = await Promise.all([
    fetchAllSupabaseRows<Row>(
      (from, to) =>
        admin
          .from(PARTS)
          .select("*")
          .in("job_id", jobIds)
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil bagian backup e-POD.",
    ),
    fetchAllSupabaseRows<Row>(
      (from, to) =>
        admin
          .from(ITEMS)
          .select("id,job_id,part_id,status,size_bytes")
          .in("job_id", jobIds)
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil daftar file backup e-POD.",
    ),
  ]);
  return jobRows.map((job) =>
    summarizeJob(
      job,
      allParts.filter((part) => part.job_id === job.id),
      allItems.filter((item) => item.job_id === job.id),
    ),
  );
}

// ─── Signed URL file per bagian ──────────────────────────────────────────────

export interface ArchivePartFile {
  itemId: string;
  evidenceId: string;
  assignmentId: string;
  submissionId: string;
  entryPath: string;
  sizeBytes: number;
  mimeType: string | null;
  originalFilename: string | null;
  signedUrl: string | null;
  signedUrlError: string | null;
}

export interface ArchivePartExport {
  job: ArchiveJobSummary;
  part: ArchivePartSummary;
  snapshot: EpodArchiveSnapshot;
  files: ArchivePartFile[];
}

async function createSignedUrlMap(
  admin: Admin,
  bucket: string,
  paths: string[],
): Promise<{ urls: Map<string, string>; errors: Map<string, string> }> {
  const urls = new Map<string, string>();
  const errors = new Map<string, string>();
  for (const chunk of chunkArray(paths, 80)) {
    const { data, error } = await admin.storage.from(bucket).createSignedUrls(chunk, SIGNED_URL_TTL_SECONDS);
    if (error) {
      for (const path of chunk) errors.set(path, error.message);
      continue;
    }
    const resultRows = Array.isArray(data) ? data : [];
    const byPath = new Map<string, { signedUrl?: string | null; error?: string | null }>();
    for (const entry of resultRows) {
      if (entry && typeof entry === "object" && "path" in entry) {
        const typed = entry as { path?: string; signedUrl?: string | null; error?: string | null };
        if (typed.path) byPath.set(typed.path, typed);
      }
    }
    for (const path of chunk) {
      const row = byPath.get(path);
      if (row?.signedUrl) urls.set(path, row.signedUrl);
      else errors.set(path, row?.error || "URL file tidak tersedia.");
    }
  }
  return { urls, errors };
}

export async function getArchivePartExport(
  jobId: string,
  partNo: number,
): Promise<ArchivePartExport | null> {
  const admin = createAdminClient();
  const { data: jobRow, error: jobError } = await admin.from(JOBS).select("*").eq("id", jobId).maybeSingle();
  if (jobError) throw new Error(jobError.message);
  if (!jobRow) return null;
  const parts = await fetchAllSupabaseRows<Row>(
    (from, to) =>
      admin
        .from(PARTS)
        .select("*")
        .eq("job_id", jobId)
        .order("part_no", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    "Gagal mengambil bagian backup e-POD.",
  );
  const partRow = parts.find((part) => num(part.part_no) === partNo);
  if (!partRow) return null;
  const items = await fetchAllSupabaseRows<Row>(
    (from, to) =>
      admin
        .from(ITEMS)
        .select("*")
        .eq("part_id", partRow.id)
        .order("entry_path", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    "Gagal mengambil daftar file bagian backup e-POD.",
  );
  const expectedItemCount = num(partRow.item_count);
  if (items.length !== expectedItemCount) {
    throw new ArchiveError(
      `Daftar file bagian backup tidak lengkap (${items.length} dari ${expectedItemCount} file). Muat ulang detail backup lalu coba lagi.`,
      409,
    );
  }
  const allItems = await fetchAllSupabaseRows<Row>(
    (from, to) =>
      admin
        .from(ITEMS)
        .select("id,part_id,status,size_bytes")
        .eq("job_id", jobId)
        .order("id", { ascending: true })
        .range(from, to),
    "Gagal mengambil daftar file backup e-POD.",
  );

  const bucket = str(items[0]?.bucket_id) ?? STORAGE_BUCKET;
  const { urls, errors } = await createSignedUrlMap(
    admin,
    bucket,
    items
      .filter((item) => !item.deleted_at && item.status !== "deleted")
      .map((item) => String(item.object_path)),
  );

  const files: ArchivePartFile[] = items.map((item) => {
    const objectPath = String(item.object_path);
    return {
      itemId: String(item.id),
      evidenceId: String(item.evidence_id ?? ""),
      assignmentId: String(item.assignment_id ?? ""),
      submissionId: String(item.submission_id ?? ""),
      entryPath: String(item.entry_path),
      sizeBytes: num(item.size_bytes),
      mimeType: str(item.mime_type),
      originalFilename: str(item.original_filename),
      signedUrl: urls.get(objectPath) ?? null,
      signedUrlError: item.status === "deleted" ? "File sudah dihapus dari Storage." : errors.get(objectPath) ?? null,
    };
  });

  const summary = summarizeJob(jobRow as Row, parts, rowsOf(allItems));
  const part = summary.parts.find((entry) => entry.partNo === partNo);
  if (!part) return null;
  const snapshot = jobRow.snapshot as EpodArchiveSnapshot;
  return { job: summary, part, snapshot, files };
}

// ─── Verifikasi bagian ZIP lokal ─────────────────────────────────────────────

export interface VerifyPartPayload {
  fileName: string;
  fileSize: number;
  sha256: string | null;
  files: Array<{ path: string; size: number; crc32: string }>;
}

export async function verifyArchivePart(
  jobId: string,
  partNo: number,
  payload: VerifyPartPayload,
  actorUserId: string,
): Promise<ArchiveJobSummary> {
  if (!payload.fileName || !Number.isFinite(payload.fileSize) || payload.fileSize <= 0) {
    throw new ArchiveError("Informasi file ZIP tidak valid.");
  }
  if (payload.sha256 && !/^[a-f0-9]{64}$/i.test(payload.sha256)) {
    throw new ArchiveError("Checksum SHA-256 ZIP tidak valid.");
  }
  if (!Array.isArray(payload.files) || payload.files.length > 20000) {
    throw new ArchiveError("Daftar file manifest tidak valid.");
  }
  const admin = createAdminClient();
  const { data: job, error: jobError } = await admin.from(JOBS).select("*").eq("id", jobId).maybeSingle();
  if (jobError) throw new Error(jobError.message);
  if (!job) throw new ArchiveError("Backup tidak ditemukan.", 404);
  if (job.status === "partially_deleted" || job.status === "deleted") {
    throw new ArchiveError("Backup yang sudah mulai dihapus tidak dapat diverifikasi ulang.");
  }
  const { data: partRow, error: partError } = await admin
    .from(PARTS)
    .select("*")
    .eq("job_id", jobId)
    .eq("part_no", partNo)
    .maybeSingle();
  if (partError) throw new Error(partError.message);
  if (!partRow) throw new ArchiveError("Bagian backup tidak ditemukan.", 404);
  if (partRow.status === "verified") {
    const current = await getArchiveJob(jobId);
    if (!current) throw new ArchiveError("Backup tidak ditemukan.", 404);
    return current;
  }

  const items = await fetchAllSupabaseRows<Row>(
    (from, to) =>
      admin
        .from(ITEMS)
        .select("id,entry_path,size_bytes")
        .eq("part_id", partRow.id)
        .order("entry_path", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    "Gagal mengambil daftar file bagian backup e-POD.",
  );
  const expectedItemCount = num(partRow.item_count);
  if (items.length !== expectedItemCount) {
    throw new ArchiveError(
      `Daftar file bagian backup tidak lengkap (${items.length} dari ${expectedItemCount} file). Muat ulang detail backup lalu coba lagi.`,
      409,
    );
  }
  if (items.length !== payload.files.length) {
    throw new ArchiveError(
      `Jumlah file di ZIP (${payload.files.length}) tidak sesuai daftar backup (${items.length}). Unduh ulang ZIP dari bagian backup ini lalu verifikasi lagi.`,
    );
  }
  const expectedByPath = new Map(items.map((item) => [String(item.entry_path), item]));
  const seen = new Set<string>();
  for (const file of payload.files) {
    const path = str(file.path);
    if (!path || seen.has(path)) throw new ArchiveError("Daftar file manifest ganda atau tidak valid.");
    seen.add(path);
    const expected = expectedByPath.get(path);
    if (!expected) throw new ArchiveError(`File ${path} tidak termasuk dalam bagian backup ini.`);
    const expectedSize = num(expected.size_bytes);
    if (!Number.isFinite(file.size) || file.size < 0) {
      throw new ArchiveError(`Ukuran file ${path} tidak valid.`);
    }
    if (expectedSize > 0 && file.size !== expectedSize) {
      throw new ArchiveError(
        `Ukuran file ${path} tidak cocok (ZIP ${file.size} byte, backup ${expectedSize} byte).`,
      );
    }
    if (!/^[0-9a-f]{8}$/i.test(String(file.crc32 ?? ""))) {
      throw new ArchiveError(`Checksum CRC32 ${path} tidak valid.`);
    }
  }
  if (seen.size !== expectedByPath.size) {
    throw new ArchiveError("Ada file backup yang tidak tercantum di manifest ZIP.");
  }

  const { error: updatePartError } = await admin
    .from(PARTS)
    .update({
      status: "verified",
      verified_at: new Date().toISOString(),
      verified_by: actorUserId,
      local_filename: payload.fileName.slice(0, 300),
      zip_sha256: payload.sha256 ? payload.sha256.toLowerCase() : null,
    })
    .eq("id", partRow.id)
    .eq("status", "pending");
  if (updatePartError) throw new Error(updatePartError.message);

  const { error: updateItemsError } = await admin
    .from(ITEMS)
    .update({ status: "verified" })
    .eq("part_id", partRow.id)
    .eq("status", "pending");
  if (updateItemsError) throw new Error(updateItemsError.message);

  const allParts = await fetchAllSupabaseRows<Row>(
    (from, to) =>
      admin
        .from(PARTS)
        .select("status")
        .eq("job_id", jobId)
        .order("id", { ascending: true })
        .range(from, to),
    "Gagal memeriksa status bagian backup e-POD.",
  );
  const allVerified = allParts.length > 0 && allParts.every((part) => part.status === "verified");
  if (allVerified) {
    const { error: jobUpdateError } = await admin
      .from(JOBS)
      .update({ status: "verified", verified_at: new Date().toISOString() })
      .eq("id", jobId)
      .eq("status", "ready");
    if (jobUpdateError) throw new Error(jobUpdateError.message);
  }
  const updated = await getArchiveJob(jobId);
  if (!updated) throw new ArchiveError("Backup tidak ditemukan.", 404);
  return updated;
}

// ─── Penghapusan bertahap file Storage ───────────────────────────────────────

export interface DeleteBatchResult {
  processed: number;
  deleted: number;
  deletedBytes: number;
  skipped: number;
  failed: number;
  remaining: number;
  remainingBytes: number;
  job: ArchiveJobSummary;
}

export async function deleteArchiveBatch(
  jobId: string,
  actorUserId: string,
): Promise<DeleteBatchResult> {
  const admin = createAdminClient();
  const initial = await getArchiveJob(jobId);
  if (!initial) throw new ArchiveError("Backup tidak ditemukan.", 404);
  if (initial.status === "deleted") {
    return {
      processed: 0,
      deleted: 0,
      deletedBytes: 0,
      skipped: 0,
      failed: 0,
      remaining: 0,
      remainingBytes: 0,
      job: initial,
    };
  }
  if (initial.parts.length === 0 || initial.parts.some((part) => part.status !== "verified")) {
    throw new ArchiveError("Semua bagian ZIP harus diunduh dan diverifikasi terlebih dahulu.", 409);
  }
  if (initial.status !== "verified" && initial.status !== "partially_deleted") {
    throw new ArchiveError("Backup belum siap untuk penghapusan.", 409);
  }

  const { data: candidateData, error: candidateError } = await admin
    .from(ITEMS)
    .select("id,part_id,evidence_id,assignment_id,submission_id,bucket_id,object_path,size_bytes")
    .eq("job_id", jobId)
    .in("status", ["verified", "failed", "deleting"])
    .order("entry_path", { ascending: true })
    .order("id", { ascending: true })
    .limit(DELETE_BATCH_LIMIT);
  if (candidateError) throw new Error(candidateError.message);
  const candidates = rowsOf(candidateData);
  if (candidates.length === 0) {
    const refreshed = await getArchiveJob(jobId);
    if (!refreshed) throw new ArchiveError("Backup tidak ditemukan.", 404);
    if (refreshed.stats.remainingCount === 0 && refreshed.status !== "deleted") {
      await admin
        .from(JOBS)
        .update({ status: "deleted", deleted_at: new Date().toISOString() })
        .eq("id", jobId);
      const finalJob = await getArchiveJob(jobId);
      if (finalJob) {
        return {
          processed: 0,
          deleted: 0,
          deletedBytes: 0,
          skipped: 0,
          failed: 0,
          remaining: 0,
          remainingBytes: 0,
          job: finalJob,
        };
      }
    }
    return {
      processed: 0,
      deleted: 0,
      deletedBytes: 0,
      skipped: 0,
      failed: 0,
      remaining: refreshed.stats.remainingCount,
      remainingBytes: refreshed.stats.remainingBytes,
      job: refreshed,
    };
  }

  const candidateIds = candidates.map((item) => String(item.id));
  const { data: claimedData, error: claimError } = await admin
    .from(ITEMS)
    .update({ status: "deleting" })
    .in("id", candidateIds)
    .in("status", ["verified", "failed", "deleting"])
    .select("id,part_id,evidence_id,assignment_id,submission_id,bucket_id,object_path,size_bytes");
  if (claimError) throw new Error(claimError.message);
  const claimed = rowsOf(claimedData);
  if (claimed.length === 0) {
    const refreshed = await getArchiveJob(jobId);
    if (!refreshed) throw new ArchiveError("Backup tidak ditemukan.", 404);
    return {
      processed: 0,
      deleted: 0,
      deletedBytes: 0,
      skipped: 0,
      failed: 0,
      remaining: refreshed.stats.remainingCount,
      remainingBytes: refreshed.stats.remainingBytes,
      job: refreshed,
    };
  }

  const evidenceIds = [...new Set(claimed.map((item) => str(item.evidence_id)).filter((v): v is string => !!v))];
  const assignmentIds = [...new Set(claimed.map((item) => str(item.assignment_id)).filter((v): v is string => !!v))];
  const evidenceMap = new Map<string, Row>();
  const assignmentStatus = new Map<string, string>();
  for (const chunk of chunkArray(evidenceIds, 100)) {
    const { data, error } = await admin
      .from(EVIDENCE)
      .select("id,bucket_id,object_path,archived_at,submission_id")
      .in("id", chunk);
    if (error) throw new Error(error.message);
    for (const row of rowsOf(data)) evidenceMap.set(String(row.id), row);
  }
  for (const chunk of chunkArray(assignmentIds, 100)) {
    const { data, error } = await admin.from(ASSIGNMENTS).select("id,status").in("id", chunk);
    if (error) throw new Error(error.message);
    for (const row of rowsOf(data)) assignmentStatus.set(String(row.id), String(row.status));
  }

  const eligible: Row[] = [];
  const skippedIds: string[] = [];
  const failedEarly: Array<{ id: string; message: string }> = [];
  for (const item of claimed) {
    const evidenceId = str(item.evidence_id);
    const assignmentId = str(item.assignment_id);
    const evidence = evidenceId ? evidenceMap.get(evidenceId) : null;
    if (!evidenceId || !evidence) {
      skippedIds.push(String(item.id));
      continue;
    }
    if (assignmentId && assignmentStatus.get(assignmentId) !== "COMPLETED") {
      failedEarly.push({ id: String(item.id), message: "Pengiriman tidak lagi berstatus COMPLETED." });
      continue;
    }
    if (evidence.archived_at) {
      skippedIds.push(String(item.id));
      continue;
    }
    if (
      String(evidence.bucket_id) !== String(item.bucket_id) ||
      String(evidence.object_path) !== String(item.object_path)
    ) {
      failedEarly.push({ id: String(item.id), message: "Lokasi file bukti berubah sejak backup dibuat." });
      continue;
    }
    eligible.push(item);
  }

  const deletedIds: string[] = [];
  const deletedEvidence: Row[] = [];
  const failed: Array<{ id: string; message: string }> = [...failedEarly];
  const byBucket = new Map<string, { items: Row[]; paths: string[] }>();
  for (const item of eligible) {
    const bucket = String(item.bucket_id);
    const entry = byBucket.get(bucket) ?? { items: [], paths: [] };
    entry.items.push(item);
    entry.paths.push(String(item.object_path));
    byBucket.set(bucket, entry);
  }

  for (const [bucket, entry] of byBucket) {
    let removeErrorMessage: string | null = null;
    try {
      for (const pathChunk of chunkArray(entry.paths, 100)) {
        const { error } = await admin.storage.from(bucket).remove(pathChunk);
        if (error) {
          removeErrorMessage = error.message;
          break;
        }
      }
    } catch (error) {
      removeErrorMessage = error instanceof Error ? error.message : "Gagal menghapus file Storage.";
    }
    if (removeErrorMessage) {
      for (const item of entry.items) failed.push({ id: String(item.id), message: removeErrorMessage });
    } else {
      for (const item of entry.items) {
        deletedIds.push(String(item.id));
        const evidence = evidenceMap.get(String(item.evidence_id));
        if (evidence) deletedEvidence.push({ ...evidence, part_id: item.part_id });
      }
    }
  }

  const now = new Date().toISOString();
  if (skippedIds.length > 0) {
    const { error } = await admin
      .from(ITEMS)
      .update({ status: "skipped", last_error: "File sudah diarsipkan sebelumnya atau metadata tidak ditemukan." })
      .in("id", skippedIds);
    if (error) throw new Error(error.message);
  }
  if (failed.length > 0) {
    for (const chunk of chunkArray(failed, 100)) {
      for (const failure of chunk) {
        const { error } = await admin
          .from(ITEMS)
          .update({ status: "failed", last_error: failure.message.slice(0, 500) })
          .eq("id", failure.id)
          .eq("status", "deleting");
        if (error) throw new Error(error.message);
      }
    }
  }
  if (deletedIds.length > 0) {
    const { error: itemError } = await admin
      .from(ITEMS)
      .update({ status: "deleted", deleted_at: now, deleted_by: actorUserId, last_error: null })
      .in("id", deletedIds);
    if (itemError) throw new Error(itemError.message);

    // Tandai metadata evidence sebagai terarsip (kelompokkan per part).
    const evidenceByPart = new Map<string, string[]>();
    for (const evidence of deletedEvidence) {
      const partId = String(evidence.part_id);
      const list = evidenceByPart.get(partId) ?? [];
      list.push(String(evidence.id));
      evidenceByPart.set(partId, list);
    }
    for (const [partId, ids] of evidenceByPart) {
      for (const chunk of chunkArray(ids, 100)) {
        const { error } = await admin
          .from(EVIDENCE)
          .update({
            archived_at: now,
            archived_by: actorUserId,
            archive_part_id: partId,
          })
          .in("id", chunk)
          .is("archived_at", null);
        if (error) throw new Error(error.message);
      }
    }

    // Tandai submission yang seluruh evidence-nya sudah terarsip.
    const submissionIds = [
      ...new Set(deletedEvidence.map((evidence) => str(evidence.submission_id)).filter((v): v is string => !!v)),
    ];
    const pendingSubmissions = new Set<string>();
    for (const chunk of chunkArray(submissionIds, 100)) {
      const rows = await fetchAllSupabaseRows<Row>(
        (from, to) =>
          admin
            .from(EVIDENCE)
            .select("submission_id")
            .in("submission_id", chunk)
            .is("archived_at", null)
            .order("id", { ascending: true })
            .range(from, to),
        "Gagal memeriksa sisa bukti online.",
      );
      for (const row of rows) {
        if (row.submission_id) pendingSubmissions.add(String(row.submission_id));
      }
    }
    const completedSubmissionIds = submissionIds.filter((id) => !pendingSubmissions.has(id));
    for (const chunk of chunkArray(completedSubmissionIds, 100)) {
      const { error } = await admin
        .from(SUBMISSIONS)
        .update({ evidence_purged_at: now })
        .in("id", chunk)
        .is("evidence_purged_at", null);
      if (error) throw new Error(error.message);
    }
  }

  const refreshed = await getArchiveJob(jobId);
  if (!refreshed) throw new ArchiveError("Backup tidak ditemukan.", 404);
  let finalJob = refreshed;
  if (refreshed.stats.remainingCount === 0 && refreshed.status !== "deleted") {
    await admin
      .from(JOBS)
      .update({ status: "deleted", deleted_at: now })
      .eq("id", jobId);
    finalJob = (await getArchiveJob(jobId)) ?? refreshed;
  } else if (deletedIds.length > 0 && refreshed.status === "verified") {
    await admin.from(JOBS).update({ status: "partially_deleted" }).eq("id", jobId);
    finalJob = (await getArchiveJob(jobId)) ?? refreshed;
  }

  const deletedBytes = claimed
    .filter((item) => deletedIds.includes(String(item.id)))
    .reduce((sum, item) => sum + num(item.size_bytes), 0);

  return {
    processed: claimed.length,
    deleted: deletedIds.length,
    deletedBytes,
    skipped: skippedIds.length,
    failed: failed.length,
    remaining: finalJob.stats.remainingCount,
    remainingBytes: finalJob.stats.remainingBytes,
    job: finalJob,
  };
}

// ─── Pencarian arsip & detail assignment ────────────────────────────────────

export interface ArchiveSearchFilters {
  from: string;
  to: string;
  driver?: string;
  q?: string;
  /** all | archived (punya bukti terarsip) | online (punya bukti masih online). */
  status?: string;
  page?: number;
  limit?: number;
}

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

export interface ArchiveSearchItem {
  id: string;
  taskId: string;
  taskNumber: string | null;
  status: string;
  operationalDate: string | null;
  licensePlate: string | null;
  vendorDriverName: string | null;
  assignedEmployeeId: string | null;
  assignedRole: EpodPetugasRole | null;
  assignedRoleLabel: string | null;
  assignedName: string | null;
  clientId: string | null;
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

export interface ArchiveSearchResult {
  items: ArchiveSearchItem[];
  total: number;
  page: number;
  limit: number;
}

function normalizeArchiveRefRows(data: unknown): Map<string, ArchivePartRef[]> {
  const map = new Map<string, ArchivePartRef[]>();
  for (const row of rowsOf(data)) {
    const evidenceId = str(row.evidence_id);
    if (!evidenceId) continue;
    const part = asRow(row.part ?? row.tms_epod_backup_parts);
    const job = asRow(part?.job ?? part?.tms_epod_backup_jobs);
    if (!part || !job) continue;
    const ref: ArchivePartRef = {
      jobId: String(job.id),
      jobStatus: String(job.status ?? "ready"),
      periodStart: String(job.period_start),
      periodEnd: String(job.period_end),
      partId: String(part.id),
      partNo: num(part.part_no),
      filename: String(part.filename ?? ""),
      partStatus: String(part.status ?? "pending"),
    };
    const list = map.get(evidenceId) ?? [];
    if (!list.some((entry) => entry.partId === ref.partId)) list.push(ref);
    map.set(evidenceId, list);
  }
  return map;
}

async function loadArchiveRefsByEvidence(
  admin: Admin,
  evidenceIds: string[],
): Promise<Map<string, ArchivePartRef[]>> {
  const map = new Map<string, ArchivePartRef[]>();
  for (const chunk of chunkArray([...new Set(evidenceIds.filter(Boolean))], 100)) {
    const rows = await fetchAllSupabaseRows<Row>(
      (from, to) =>
        admin
          .from(ITEMS)
          .select(
            "evidence_id,part:tms_epod_backup_parts(id,part_no,filename,status,job_id,job:tms_epod_backup_jobs(id,status,period_start,period_end))",
          )
          .in("evidence_id", chunk)
          .neq("status", "skipped")
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil tautan arsip bukti e-POD.",
    );
    const partial = normalizeArchiveRefRows(rows);
    for (const [key, value] of partial) {
      const list = map.get(key) ?? [];
      for (const ref of value) {
        if (!list.some((entry) => entry.partId === ref.partId)) list.push(ref);
      }
      map.set(key, list);
    }
  }
  return map;
}

export async function searchArchiveAssignments(
  filters: ArchiveSearchFilters,
  clientScope: ClientScope = "all",
): Promise<ArchiveSearchResult> {
  if (!isValidIsoDate(filters.from) || !isValidIsoDate(filters.to)) {
    throw new ArchiveError("Tanggal filter tidak valid.");
  }
  if (filters.from > filters.to) throw new ArchiveError("Tanggal awal harus sebelum tanggal akhir.");
  if (clientScope !== "all" && clientScope.length === 0) {
    return { items: [], total: 0, page: 1, limit: 20 };
  }
  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const limit = Math.min(50, Math.max(1, Math.trunc(filters.limit ?? 20)));
  const admin = createAdminClient();
  const data = await fetchAllSupabaseRows<Row>(
    (from, to) =>
      admin
        .from(ASSIGNMENTS)
        .select(
          "*, stops:tms_epod_stops(id,point_name,address,stop_sequence,stop_type,submissions:tms_epod_submissions(id,version,is_current,evidence:tms_epod_evidence(id,size_bytes,archived_at,evidence_type,mime_type)))",
        )
        .gte("operational_date", filters.from)
        .lte("operational_date", filters.to)
        .order("operational_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    "Gagal mencari arsip e-POD.",
  );

  const rawAssignments = rowsOf(data);
  const scoped = rawAssignments.filter((row) => isRecordInScope(str(row.client_id), clientScope));
  const employeeIds = scoped.map((row) => str(row.assigned_employee_id)).filter((v): v is string => !!v);
  const names = await loadEmployeeNames(admin, employeeIds);

  const driverTerm = (filters.driver ?? "").trim().toLowerCase();
  const searchTerm = (filters.q ?? "").trim().toLowerCase();
  const statusFilter = filters.status === "archived" || filters.status === "online" ? filters.status : "all";

  interface Prepared {
    row: Row;
    assignment: EpodAssignment;
    assignedName: string | null;
    destinations: string[];
    stopCount: number;
    submissionCount: number;
    evidenceIds: string[];
    evidenceTotal: number;
    evidenceArchived: number;
    evidenceOnline: number;
    bytesTotal: number;
    bytesArchived: number;
  }
  const prepared: Prepared[] = [];
  for (const row of scoped) {
    const assignment = normalizeEpodAssignment(row);
    if (!assignment) continue;
    const stops = rowsOf(row.stops);
    const destinations = new Set<string>();
    const evidenceIds: string[] = [];
    let stopCount = 0;
    let submissionCount = 0;
    let evidenceTotal = 0;
    let evidenceArchived = 0;
    let evidenceOnline = 0;
    let bytesTotal = 0;
    let bytesArchived = 0;
    for (const stop of stops) {
      if (stop.stop_type === "DELIVERY" || (stops.length === 1 && stop.stop_type !== "RETURN")) {
        const point = str(stop.point_name) ?? str(stop.address);
        if (point) destinations.add(point);
      }
      const submissions = rowsOf(stop.submissions);
      if (submissions.length > 0) stopCount += 1;
      for (const submission of submissions) {
        submissionCount += 1;
        for (const evidence of rowsOf(submission.evidence)) {
          const id = str(evidence.id);
          if (id) evidenceIds.push(id);
          const size = num(evidence.size_bytes);
          evidenceTotal += 1;
          bytesTotal += size;
          if (evidence.archived_at) {
            evidenceArchived += 1;
            bytesArchived += size;
          } else {
            evidenceOnline += 1;
          }
        }
      }
    }
    if (evidenceTotal === 0) continue;
    const assignedName = assignment.assignedEmployeeId
      ? names.get(assignment.assignedEmployeeId) ?? null
      : null;
    const driverHaystack = [assignedName, assignment.vendorDriverName].filter(Boolean).join(" ").toLowerCase();
    if (driverTerm && !driverHaystack.includes(driverTerm)) continue;
    const destinationText = [...destinations].join(" ").toLowerCase();
    const searchHaystack = [
      assignment.taskNumber,
      assignment.taskId,
      assignment.licensePlate,
      destinationText,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (searchTerm && !searchHaystack.includes(searchTerm)) continue;
    prepared.push({
      row,
      assignment,
      assignedName,
      destinations: [...destinations],
      stopCount,
      submissionCount,
      evidenceIds,
      evidenceTotal,
      evidenceArchived,
      evidenceOnline,
      bytesTotal,
      bytesArchived,
    });
  }

  const matched =
    statusFilter === "all"
      ? prepared
      : prepared.filter((entry) =>
          statusFilter === "archived" ? entry.evidenceArchived > 0 : entry.evidenceOnline > 0,
        );

  const total = matched.length;
  const pageItems = matched.slice((page - 1) * limit, page * limit);
  const pageEvidenceIds = pageItems.flatMap((item) => item.evidenceIds);
  const refsByEvidence = await loadArchiveRefsByEvidence(admin, pageEvidenceIds);

  const items: ArchiveSearchItem[] = pageItems.map((entry) => {
    const refMap = new Map<string, ArchivePartRef>();
    for (const evidenceId of entry.evidenceIds) {
      for (const ref of refsByEvidence.get(evidenceId) ?? []) {
        if (!refMap.has(ref.partId)) refMap.set(ref.partId, ref);
      }
    }
    const assignment = entry.assignment;
    return {
      id: assignment.id,
      taskId: assignment.taskId,
      taskNumber: assignment.taskNumber,
      status: assignment.status,
      operationalDate: assignment.operationalDate,
      licensePlate: assignment.licensePlate,
      vendorDriverName: assignment.vendorDriverName,
      assignedEmployeeId: assignment.assignedEmployeeId,
      assignedRole: assignment.assignedRole,
      assignedRoleLabel: assignment.assignedRole
        ? EPOD_PETUGAS_ROLE_LABELS[assignment.assignedRole] ?? assignment.assignedRole
        : null,
      assignedName: entry.assignedName,
      clientId: assignment.clientId,
      destinations: entry.destinations,
      stopCount: entry.stopCount,
      submissionCount: entry.submissionCount,
      evidenceTotal: entry.evidenceTotal,
      evidenceArchived: entry.evidenceArchived,
      evidenceOnline: entry.evidenceOnline,
      bytesTotal: entry.bytesTotal,
      bytesArchived: entry.bytesArchived,
      archiveParts: [...refMap.values()].sort((a, b) => b.periodStart.localeCompare(a.periodStart)),
    };
  });

  return { items, total, page, limit };
}

export interface ArchiveDetailEvidence extends EpodEvidence {
  signedUrl: string | null;
  archive: ArchivePartRef & { entryPath: string } | null;
}

export interface ArchiveAssignmentDetail {
  id: string;
  taskId: string;
  taskNumber: string | null;
  status: string;
  operationalDate: string | null;
  licensePlate: string | null;
  vendorDriverName: string | null;
  assignedName: string | null;
  assignedRole: EpodPetugasRole | null;
  assignedRoleLabel: string | null;
  clientId: string | null;
  stops: Array<{
    stop: EpodStop;
    submissions: Array<{
      submission: EpodSubmission;
      evidence: ArchiveDetailEvidence[];
    }>;
  }>;
}

export async function getArchiveAssignmentDetail(
  assignmentId: string,
  clientScope: ClientScope = "all",
): Promise<ArchiveAssignmentDetail | null> {
  const admin = createAdminClient();
  const { data: assignmentRow, error } = await admin
    .from(ASSIGNMENTS)
    .select("*")
    .eq("id", assignmentId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const assignment = normalizeEpodAssignment(assignmentRow);
  if (!assignment) return null;
  if (!isRecordInScope(assignment.clientId, clientScope)) return null;
  const names = assignment.assignedEmployeeId
    ? await loadEmployeeNames(admin, [assignment.assignedEmployeeId])
    : new Map<string, string>();

  const stopRows = await fetchAllSupabaseRows<Row>(
    (from, to) =>
      admin
        .from(STOPS)
        .select("*")
        .eq("assignment_id", assignmentId)
        .order("stop_sequence", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    "Gagal mengambil titik pengiriman arsip e-POD.",
  );

  let subRows: Row[] = [];
  if (stopRows.length > 0) {
    subRows = await fetchAllSupabaseRows<Row>(
      (from, to) =>
        admin
          .from(SUBMISSIONS)
          .select("*")
          .in(
            "stop_id",
            stopRows.map((stop) => String(stop.id)),
          )
          .order("version", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil submission arsip e-POD.",
    );
  }

  let evRows: Row[] = [];
  if (subRows.length > 0) {
    evRows = await fetchAllSupabaseRows<Row>(
      (from, to) =>
        admin
          .from(EVIDENCE)
          .select("*")
          .in(
            "submission_id",
            subRows.map((submission) => String(submission.id)),
          )
          .order("sort_order", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil bukti arsip e-POD.",
    );
  }
  const evIds = evRows.map((row) => String(row.id));
  const refs = await loadArchiveRefsByEvidence(admin, evIds);

  const onlinePaths = evRows
    .filter((row) => !row.archived_at)
    .map((row) => ({ id: String(row.id), bucket: String(row.bucket_id || STORAGE_BUCKET), path: String(row.object_path) }));
  const signedUrls = new Map<string, string>();
  for (const bucket of new Set(onlinePaths.map((entry) => entry.bucket))) {
    const { urls } = await createSignedUrlMap(
      admin,
      bucket,
      onlinePaths.filter((entry) => entry.bucket === bucket).map((entry) => entry.path),
    );
    for (const entry of onlinePaths.filter((item) => item.bucket === bucket)) {
      const url = urls.get(entry.path);
      if (url) signedUrls.set(entry.id, url);
    }
  }

  const stops = stopRows
    .map((stopRow) => {
      const stop = normalizeEpodStop(stopRow);
      if (!stop) return null;
      const submissions = subRows
        .filter((submission) => String(submission.stop_id) === stop.id)
        .map((submissionRow) => {
          const submission = normalizeEpodSubmission(submissionRow);
          if (!submission) return null;
          const evidence: ArchiveDetailEvidence[] = evRows
            .filter((row) => String(row.submission_id) === submission.id)
            .map((row) => normalizeEpodEvidence(row))
            .filter((item): item is EpodEvidence => item !== null)
            .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
            .map((item) => {
              const refsForEvidence = refs.get(item.id) ?? [];
              const preferred =
                refsForEvidence.find((ref) => ref.jobStatus === "verified" || ref.jobStatus === "partially_deleted") ??
                refsForEvidence.find((ref) => ref.jobStatus === "ready") ??
                refsForEvidence[0] ??
                null;
              return {
                ...item,
                signedUrl: item.archivedAt ? null : signedUrls.get(item.id) ?? null,
                archive: preferred
                  ? {
                      ...preferred,
                      entryPath:
                        item.archiveEntryPath ??
                        canonicalEvidenceEntryPath({
                          assignmentId: assignment.id,
                          submissionId: item.submissionId,
                          evidenceId: item.id,
                          mimeType: item.mimeType,
                          objectPath: item.objectPath,
                        }),
                    }
                  : null,
              };
            });
          return { submission, evidence };
        })
        .filter(
          (
            entry,
          ): entry is {
            submission: EpodSubmission;
            evidence: ArchiveDetailEvidence[];
          } => entry !== null,
        );
      return { stop, submissions };
    })
    .filter(
      (
        entry,
      ): entry is {
        stop: EpodStop;
        submissions: Array<{ submission: EpodSubmission; evidence: ArchiveDetailEvidence[] }>;
      } => entry !== null,
    );

  return {
    id: assignment.id,
    taskId: assignment.taskId,
    taskNumber: assignment.taskNumber,
    status: assignment.status,
    operationalDate: assignment.operationalDate,
    licensePlate: assignment.licensePlate,
    vendorDriverName: assignment.vendorDriverName,
    assignedName: assignment.assignedEmployeeId ? names.get(assignment.assignedEmployeeId) ?? null : null,
    assignedRole: assignment.assignedRole,
    assignedRoleLabel: assignment.assignedRole
      ? EPOD_PETUGAS_ROLE_LABELS[assignment.assignedRole] ?? assignment.assignedRole
      : null,
    clientId: assignment.clientId,
    stops,
  };
}
