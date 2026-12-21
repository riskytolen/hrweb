"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileArchive,
  FolderOpen,
  HardDrive,
  ImageIcon,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserRound,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import DatePicker from "@/components/ui/DatePicker";
import MonthPicker from "@/components/ui/MonthPicker";
import NoticeModal from "@/components/ui/NoticeModal";
import Select from "@/components/ui/Select";
import RouteGuard from "@/components/RouteGuard";
import { useAuth } from "@/components/AuthProvider";
import { cn } from "@/lib/utils";
import {
  buildSummaryCsv,
  type ArchiveManifest,
  type ArchiveWeekRange,
  type EpodArchiveSnapshot,
  EPOD_ARCHIVE_MANIFEST_FORMAT,
  EPOD_ARCHIVE_VERSION,
  addDays,
  formatBytes,
  formatDateId,
  formatDateRangeId,
  todayJakarta,
} from "@/lib/tms-epod-archive-shared";
import { buildZipStore, crc32Hex, readZipStore } from "@/lib/zip-store";
import type { EpodEvidence, EpodSubmission } from "@/lib/tms-epod";

interface WeekPreview extends ArchiveWeekRange {
  completedAssignments: number;
  blockedAssignments: number;
  onlineEvidence: number;
  archivedEvidence: number;
  onlineBytes: number;
  archivedBytes: number;
  canBackup: boolean;
}

interface PartSummary {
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

interface JobSummary {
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

interface PartFile {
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

interface ArchivePartRef {
  jobId: string;
  jobStatus: string;
  periodStart: string;
  periodEnd: string;
  partId: string;
  partNo: number;
  filename: string;
  partStatus: string;
}

interface SearchItem {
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

interface SearchResult {
  items: SearchItem[];
  total: number;
  page: number;
  limit: number;
}

interface DetailEvidence extends EpodEvidence {
  signedUrl: string | null;
  archive: (ArchivePartRef & { entryPath: string }) | null;
}

interface DetailSubmission {
  submission: EpodSubmission;
  evidence: DetailEvidence[];
}

interface DetailStop {
  stop: { id: string; sequence: number; stopType: string; pointName: string | null; address: string | null };
  submissions: DetailSubmission[];
}

interface AssignmentDetail {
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

interface OpenedZip {
  name: string;
  files: Map<string, Uint8Array>;
}

interface BackupNotice {
  title: string;
  message: string;
}

const JOB_STATUS_LABEL: Record<JobSummary["status"], string> = {
  ready: "Menunggu verifikasi",
  verified: "Terverifikasi — siap dihapus",
  partially_deleted: "Penghapusan sebagian",
  deleted: "Selesai dihapus",
};

type DatePreset = "7d" | "30d" | "90d" | "this-month" | "prev-month" | "this-year" | "custom";

const DATE_PRESET_OPTIONS: { value: DatePreset; label: string }[] = [
  { value: "7d", label: "7 hari terakhir" },
  { value: "30d", label: "30 hari terakhir" },
  { value: "90d", label: "90 hari terakhir" },
  { value: "this-month", label: "Bulan ini" },
  { value: "prev-month", label: "Bulan lalu" },
  { value: "this-year", label: "Tahun ini" },
  { value: "custom", label: "Kustom" },
];

const ARCHIVE_STATUS_OPTIONS = [
  { value: "all", label: "Semua status bukti" },
  { value: "archived", label: "Punya bukti diarsipkan" },
  { value: "online", label: "Masih ada bukti online" },
];

function presetDateRange(preset: Exclude<DatePreset, "custom">, today: string): { from: string; to: string } {
  if (preset === "7d") return { from: addDays(today, -6), to: today };
  if (preset === "30d") return { from: addDays(today, -29), to: today };
  if (preset === "90d") return { from: addDays(today, -89), to: today };
  const [year, month] = today.split("-").map(Number);
  if (preset === "this-month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === "this-year") return { from: `${year}-01-01`, to: today };
  const prev = new Date(Date.UTC(year, month - 2, 1));
  const startYear = prev.getUTCFullYear();
  const startMonth = prev.getUTCMonth() + 1;
  const monthKey = `${startYear}-${String(startMonth).padStart(2, "0")}`;
  const lastDay = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
  return { from: `${monthKey}-01`, to: `${monthKey}-${String(lastDay).padStart(2, "0")}` };
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return "—";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(new Date(parsed));
}

function previousMonthJakarta(): string {
  const [year, month] = todayJakarta().split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function parseResponse<T>(response: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const record = (payload ?? {}) as { data?: T; error?: string };
  if (!response.ok || record.error) {
    throw new Error(record.error || `Permintaan gagal (${response.status}).`);
  }
  return record.data as T;
}

function ZipImage({
  data,
  mimeType,
  alt,
  className,
}: {
  data: Uint8Array;
  mimeType: string | null;
  alt: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const blob = new Blob([new Uint8Array(data)], { type: mimeType || "image/jpeg" });
    const objectUrl = URL.createObjectURL(blob);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [data, mimeType]);
  if (!url) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} className={className} loading="lazy" />;
}

export default function ArsipEpodPage() {
  return (
    <RouteGuard permission="tms.epod">
      <ArsipEpodContent />
    </RouteGuard>
  );
}

function ArsipEpodContent() {
  const { isSuperAdmin, isLoading: authLoading } = useAuth();
  const [tab, setTab] = useState<"backup" | "search">("backup");
  const [month, setMonth] = useState(previousMonthJakarta());
  const [weeks, setWeeks] = useState<WeekPreview[]>([]);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [loadingMonth, setLoadingMonth] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<BackupNotice | null>(null);
  const closeNotice = useCallback(() => setNotice(null), []);
  const [zipProgress, setZipProgress] = useState<{
    jobId: string;
    partNo: number;
    label: string;
    done: number;
    total: number;
  } | null>(null);
  const [deleteConfirmJobId, setDeleteConfirmJobId] = useState<string | null>(null);
  const [deleteProgress, setDeleteProgress] = useState<{
    jobId: string;
    deletedFiles: number;
    remainingFiles: number;
    remainingBytes: number;
  } | null>(null);
  const activeTab = isSuperAdmin ? tab : "search";

  const selectedJob = useMemo(
    () => jobs.find((job) => job.id === selectedJobId) ?? null,
    [jobs, selectedJobId],
  );

  const replaceJob = useCallback((updated: JobSummary) => {
    setJobs((prev) => {
      const exists = prev.some((job) => job.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((job) => (job.id === updated.id ? updated : job));
    });
  }, []);

  const loadMonth = useCallback(async (targetMonth: string) => {
    setLoadingMonth(true);
    setError(null);
    try {
      const response = await fetch(`/api/tms/epod/backups?month=${encodeURIComponent(targetMonth)}`, {
        cache: "no-store",
      });
      const data = await parseResponse<{ weeks: WeekPreview[]; jobs: JobSummary[] }>(response);
      setWeeks(data.weeks ?? []);
      setJobs(data.jobs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data backup.");
      setWeeks([]);
      setJobs([]);
    } finally {
      setLoadingMonth(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !isSuperAdmin) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMonth(month);
  }, [month, loadMonth, isSuperAdmin, authLoading]);

  const handleCreateBackup = async (week: WeekPreview) => {
    const key = `create-${week.periodStart}`;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/tms/epod/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, periodStart: week.periodStart, periodEnd: week.periodEnd }),
      });
      const data = await parseResponse<{ job: JobSummary }>(response);
      if (data.job) {
        replaceJob(data.job);
        setSelectedJobId(data.job.id);
        setNotice({
          title: "Backup berhasil dibuat",
          message: `${data.job.parts.length} bagian ZIP (${formatBytes(data.job.stats.totalBytes)}) berhasil dibuat. Unduh tiap bagian, lalu verifikasi ZIP yang tersimpan agar file online dapat dihapus.`,
        });
      }
      await loadMonth(month);
      if (data.job) setSelectedJobId(data.job.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuat backup.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadPart = async (job: JobSummary, part: PartSummary) => {
    const key = `download-${part.id}`;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    setZipProgress({ jobId: job.id, partNo: part.partNo, label: "Menyiapkan daftar file…", done: 0, total: part.itemCount });
    try {
      const response = await fetch(`/api/tms/epod/backups/${job.id}/parts/${part.partNo}/files`, {
        cache: "no-store",
      });
      const data = await parseResponse<{
        job: JobSummary;
        part: PartSummary;
        snapshot: EpodArchiveSnapshot;
        files: PartFile[];
      }>(response);
      const files = data.files ?? [];
      const missingUrl = files.find((file) => !file.signedUrl);
      if (missingUrl) {
        throw new Error(
          `File ${missingUrl.entryPath} tidak dapat diambil: ${missingUrl.signedUrlError || "URL tidak tersedia"}.`,
        );
      }
      const downloaded = new Map<string, Uint8Array>();
      let done = 0;
      let cursor = 0;
      const total = files.length;
      setZipProgress({ jobId: job.id, partNo: part.partNo, label: "Mengunduh foto bukti…", done: 0, total });
      const worker = async () => {
        for (;;) {
          const index = cursor;
          cursor += 1;
          if (index >= total) return;
          const file = files[index];
          const res = await fetch(file.signedUrl as string);
          if (!res.ok) throw new Error(`Gagal mengunduh ${file.entryPath} (${res.status}).`);
          const buffer = await res.arrayBuffer();
          downloaded.set(file.entryPath, new Uint8Array(buffer));
          done += 1;
          setZipProgress({
            jobId: job.id,
            partNo: part.partNo,
            label: `Mengunduh foto bukti ${done}/${total}…`,
            done,
            total,
          });
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, Math.max(1, total)) }, () => worker()));

      setZipProgress({ jobId: job.id, partNo: part.partNo, label: "Menyusun ZIP & manifest…", done: total, total });
      const manifestFiles = files.map((file) => {
        const content = downloaded.get(file.entryPath);
        if (!content) throw new Error(`Isi file ${file.entryPath} tidak tersedia.`);
        return {
          path: file.entryPath,
          evidenceId: file.evidenceId,
          assignmentId: file.assignmentId,
          submissionId: file.submissionId,
          sizeBytes: content.byteLength,
          mimeType: file.mimeType,
          crc32: crc32Hex(content),
        };
      });
      const totalParts = data.job.parts.length || job.parts.length;
      const manifest: ArchiveManifest = {
        format: EPOD_ARCHIVE_MANIFEST_FORMAT,
        version: EPOD_ARCHIVE_VERSION,
        jobId: data.job.id,
        partId: data.part.id,
        partNo: data.part.partNo,
        totalParts,
        month: data.snapshot.month,
        periodStart: data.snapshot.periodStart,
        periodEnd: data.snapshot.periodEnd,
        createdAt: data.snapshot.generatedAt,
        files: manifestFiles,
      };
      const encoder = new TextEncoder();
      const guidance = [
        "ARSIP BUKTI e-POD HR WEB",
        "",
        `Paket: ${manifestFiles[0]?.path ? data.part.filename : data.part.filename}`,
        `Periode operasional: ${data.snapshot.periodStart} s.d. ${data.snapshot.periodEnd}`,
        `Dibuat: ${data.snapshot.generatedAt}`,
        "",
        "Cara memakai:",
        "1. Simpan file ZIP ini di komputer/perusahaan (disarankan salinan kedua).",
        "2. Buka menu TMS -> Arsip e-POD di HR Web.",
        "3. Pilih tab Backup & Penyimpanan -> Verifikasi ZIP, pilih file ZIP ini.",
        "4. Setelah semua bagian terverifikasi, file online boleh dihapus dari Supabase.",
        "5. Untuk melihat foto lama: tab Cari Arsip -> buka detail pengiriman -> Buka ZIP Lokal.",
        "",
        "Jangan mengubah isi ZIP. Perubahan satu byte akan menggagalkan verifikasi CRC32.",
      ].join("\r\n");
      const entries = [
        { path: "manifest.json", data: encoder.encode(JSON.stringify(manifest, null, 2)) },
        { path: "data/epod.json", data: encoder.encode(JSON.stringify(data.snapshot, null, 2)) },
        { path: "ringkasan.csv", data: encoder.encode(buildSummaryCsv(data.snapshot)) },
        { path: "petunjuk.txt", data: encoder.encode(guidance) },
        ...files
          .slice()
          .sort((a, b) => a.entryPath.localeCompare(b.entryPath))
          .map((file) => ({ path: file.entryPath, data: downloaded.get(file.entryPath) as Uint8Array })),
      ];
      const built = buildZipStore(entries);
      const zipBuffer = new ArrayBuffer(built.bytes.byteLength);
      new Uint8Array(zipBuffer).set(built.bytes);
      const blob = new Blob([zipBuffer], { type: "application/zip" });
      downloadBlob(blob, data.part.filename);
      setNotice({
        title: "ZIP berhasil diunduh",
        message: `File ${data.part.filename} (${formatBytes(blob.size)}) telah diunduh. Simpan file tersebut, lalu gunakan tombol Verifikasi ZIP untuk memilih file yang sudah tersimpan.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuat ZIP backup.");
    } finally {
      setZipProgress(null);
      setBusyKey(null);
    }
  };

  const handleVerifyFile = async (job: JobSummary, part: PartSummary, file: File) => {
    const key = `verify-${part.id}`;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = readZipStore(buffer);
      const manifestBytes = parsed.files.get("manifest.json");
      if (!manifestBytes) throw new Error("ZIP tidak memiliki manifest.json.");
      let manifest: ArchiveManifest;
      try {
        manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as ArchiveManifest;
      } catch {
        throw new Error("Manifest ZIP tidak dapat dibaca.");
      }
      if (
        manifest.format !== EPOD_ARCHIVE_MANIFEST_FORMAT ||
        manifest.version !== EPOD_ARCHIVE_VERSION ||
        manifest.jobId !== job.id ||
        manifest.partId !== part.id ||
        manifest.partNo !== part.partNo ||
        manifest.totalParts !== job.parts.length
      ) {
        throw new Error("Manifest ZIP tidak cocok dengan bagian backup yang dipilih.");
      }
      if (!Array.isArray(manifest.files)) throw new Error("Daftar file manifest tidak valid.");
      const dataBytes = parsed.files.get("data/epod.json");
      if (!dataBytes) throw new Error("ZIP tidak memiliki data/epod.json.");
      const parsedByPath = new Map(parsed.entries.map((entry) => [entry.path, entry]));
      const evidenceEntries = parsed.entries.filter(
        (entry) => !["manifest.json", "data/epod.json", "ringkasan.csv", "petunjuk.txt"].includes(entry.path),
      );
      if (evidenceEntries.length !== manifest.files.length) {
        throw new Error("Jumlah file bukti di ZIP tidak sama dengan manifest.");
      }
      for (const fileMeta of manifest.files) {
        const zipEntry = parsedByPath.get(fileMeta.path);
        const data = parsed.files.get(fileMeta.path);
        if (!zipEntry || !data) throw new Error(`File ${fileMeta.path} tidak ditemukan di ZIP.`);
        if (zipEntry.size !== fileMeta.sizeBytes || data.byteLength !== fileMeta.sizeBytes) {
          throw new Error(`Ukuran file ${fileMeta.path} tidak cocok dengan manifest.`);
        }
        if (crc32Hex(data) !== fileMeta.crc32.toLowerCase()) {
          throw new Error(`CRC32 manifest tidak cocok untuk ${fileMeta.path}.`);
        }
      }
      const sha256 = await sha256Hex(buffer);
      const response = await fetch(`/api/tms/epod/backups/${job.id}/parts/${part.partNo}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          fileSize: buffer.byteLength,
          sha256,
          files: manifest.files.map((entry) => ({
            path: entry.path,
            size: entry.sizeBytes,
            crc32: entry.crc32,
          })),
        }),
      });
      const data = await parseResponse<{ job: JobSummary }>(response);
      if (data.job) replaceJob(data.job);
      const allVerified = data.job?.status === "verified";
      const remainingParts = data.job
        ? data.job.parts.filter((entry) => entry.status !== "verified").length
        : 0;
      setNotice({
        title: allVerified ? "Semua bagian terverifikasi" : "Verifikasi ZIP berhasil",
        message: allVerified
          ? "Seluruh bagian ZIP cocok dengan manifest. File online kini dapat dihapus dari tombol Hapus File Online."
          : remainingParts > 0
            ? `Bagian ${part.partNo} terverifikasi. Masih ada ${remainingParts} bagian lain yang perlu diverifikasi.`
            : `Bagian ${part.partNo} terverifikasi dan cocok dengan manifest.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memverifikasi ZIP.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteJob = async (job: JobSummary) => {
    setDeleteConfirmJobId(null);
    setBusyKey(`delete-${job.id}`);
    setError(null);
    setNotice(null);
    let deletedTotal = 0;
    try {
      for (let iteration = 0; iteration < 500; iteration += 1) {
        const response = await fetch(`/api/tms/epod/backups/${job.id}/delete`, { method: "POST" });
        const data = await parseResponse<{
          processed: number;
          deleted: number;
          deletedBytes: number;
          skipped: number;
          failed: number;
          remaining: number;
          remainingBytes: number;
          job: JobSummary;
        }>(response);
        deletedTotal += data.deleted;
        replaceJob(data.job);
        setDeleteProgress({
          jobId: job.id,
          deletedFiles: deletedTotal,
          remainingFiles: data.remaining,
          remainingBytes: data.remainingBytes,
        });
        if (data.remaining === 0) {
          setNotice({
            title: "Penghapusan selesai",
            message: `${deletedTotal} file bukti telah dihapus dari Supabase Storage. Metadata pengiriman tetap tersimpan, dan foto dapat dibuka dari ZIP lokal.`,
          });
          break;
        }
        if (data.deleted === 0) {
          throw new Error(
            data.failed > 0
              ? `Penghapusan berhenti: ${data.failed} file gagal dihapus. Periksa pesan error lalu coba lagi.`
              : "Tidak ada file yang dapat dihapus pada batch ini.",
          );
        }
      }
      await loadMonth(month);
      setSelectedJobId(job.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus file online.");
    } finally {
      setDeleteProgress(null);
      setBusyKey(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Arsip e-POD"
        description="Backup ZIP mingguan, verifikasi file lokal, penghapusan foto online, dan pencarian arsip"
        icon={Archive}
        actions={
          <div className="flex items-center gap-1 rounded-2xl border border-border bg-card p-1 shadow-sm">
            {isSuperAdmin && (
              <button
                onClick={() => setTab("backup")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all",
                  activeTab === "backup"
                    ? "bg-primary text-white shadow-sm shadow-primary/25"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <HardDrive className="h-3.5 w-3.5" /> Backup & Penyimpanan
              </button>
            )}
            <button
              onClick={() => setTab("search")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all",
                activeTab === "search"
                  ? "bg-primary text-white shadow-sm shadow-primary/25"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Search className="h-3.5 w-3.5" /> Cari Arsip
            </button>
          </div>
        }
      />

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="break-words">{error}</span>
        </div>
      )}
      {activeTab === "backup" ? (
        !isSuperAdmin ? (
          <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
            Menu backup & penghapusan hanya untuk Super Admin internal.
          </div>
        ) : (
          <BackupTab
            month={month}
            setMonth={setMonth}
            weeks={weeks}
            jobs={jobs}
            loading={loadingMonth}
            selectedJob={selectedJob}
            selectedJobId={selectedJobId}
            setSelectedJobId={setSelectedJobId}
            busyKey={busyKey}
            zipProgress={zipProgress}
            deleteProgress={deleteProgress}
            deleteConfirmJobId={deleteConfirmJobId}
            setDeleteConfirmJobId={setDeleteConfirmJobId}
            onRefresh={() => loadMonth(month)}
            onCreate={handleCreateBackup}
            onDownload={handleDownloadPart}
            onVerify={handleVerifyFile}
            onDelete={handleDeleteJob}
          />
        )
      ) : (
        <SearchTab />
      )}

      {notice && (
        <NoticeModal
          title={notice.title}
          message={notice.message}
          onClose={closeNotice}
        />
      )}
    </div>
  );
}

function BackupTab(props: {
  month: string;
  setMonth: (value: string) => void;
  weeks: WeekPreview[];
  jobs: JobSummary[];
  loading: boolean;
  selectedJob: JobSummary | null;
  selectedJobId: string | null;
  setSelectedJobId: (value: string | null) => void;
  busyKey: string | null;
  zipProgress: { jobId: string; partNo: number; label: string; done: number; total: number } | null;
  deleteProgress: { jobId: string; deletedFiles: number; remainingFiles: number; remainingBytes: number } | null;
  deleteConfirmJobId: string | null;
  setDeleteConfirmJobId: (value: string | null) => void;
  onRefresh: () => void;
  onCreate: (week: WeekPreview) => void;
  onDownload: (job: JobSummary, part: PartSummary) => void;
  onVerify: (job: JobSummary, part: PartSummary, file: File) => void;
  onDelete: (job: JobSummary) => void;
}) {
  const {
    month,
    setMonth,
    weeks,
    jobs,
    loading,
    selectedJob,
    selectedJobId,
    setSelectedJobId,
    busyKey,
    zipProgress,
    deleteProgress,
    deleteConfirmJobId,
    setDeleteConfirmJobId,
    onRefresh,
    onCreate,
    onDownload,
    onVerify,
    onDelete,
  } = props;

  const allVerified =
    !!selectedJob &&
    selectedJob.parts.length > 0 &&
    selectedJob.parts.every((part) => part.status === "verified");
  const canDelete =
    selectedJob &&
    allVerified &&
    selectedJob.stats.remainingCount > 0 &&
    (selectedJob.status === "verified" || selectedJob.status === "partially_deleted");

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-primary/8 blur-2xl" />
        <div className="relative flex flex-wrap items-end gap-3">
          <div className="min-w-[220px]">
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" /> Bulan backup (tanggal operasional WIB)
            </p>
            <MonthPicker
              value={month}
              onChange={setMonth}
              maxMonth={todayJakarta().slice(0, 7)}
              placeholder="Pilih bulan backup"
              className="min-w-[220px]"
            />
          </div>
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading}>
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Muat ulang
          </Button>
          <div className="ml-auto max-w-md rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
            Pekan kalender <b className="text-foreground">Senin–Minggu</b>, dipotong pada batas bulan. Hanya pengiriman{" "}
            <b className="text-foreground">COMPLETED</b> yang dapat diarsipkan; bukti online tetap aman sampai Anda menghapusnya setelah verifikasi.
          </div>
        </div>
      </div>

      <section>
        <h2 className="mb-2 text-sm font-bold text-foreground">Pilih Pekan untuk Dibackup</h2>
        {loading && weeks.length === 0 ? (
          <div className="flex items-center gap-2 rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat ringkasan bulan…
          </div>
        ) : weeks.length === 0 ? (
          <p className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
            Tidak ada pekan untuk bulan ini.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {weeks.map((week) => {
              const key = `create-${week.periodStart}`;
              const creating = busyKey === key;
              return (
                <div key={week.periodStart} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">
                        Pekan {week.weekIndex}
                      </span>
                      <p className="mt-1.5 text-sm font-bold leading-snug text-foreground">
                        {formatDateRangeId(week.periodStart, week.periodEnd)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                      {week.onlineEvidence} file online
                    </span>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">Pengiriman selesai</dt>
                    <dd className="text-right font-semibold text-foreground">{week.completedAssignments}</dd>
                    <dt className="text-muted-foreground">Siap diarsipkan</dt>
                    <dd className="text-right font-semibold text-foreground">{formatBytes(week.onlineBytes)}</dd>
                    <dt className="text-muted-foreground">Sudah diarsipkan</dt>
                    <dd className="text-right font-semibold text-foreground">
                      {week.archivedEvidence} file ({formatBytes(week.archivedBytes)})
                    </dd>
                    {week.blockedAssignments > 0 && (
                      <>
                        <dt className="text-warning">Belum dapat diarsipkan</dt>
                        <dd className="text-right font-semibold text-warning">{week.blockedAssignments} pengiriman</dd>
                      </>
                    )}
                  </dl>
                  <div className="mt-3 flex justify-end">
                    <Button
                      size="sm"
                      onClick={() => onCreate(week)}
                      disabled={!week.canBackup || busyKey !== null}
                    >
                      {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileArchive className="h-3.5 w-3.5" />}
                      {creating ? "Membuat…" : "Buat Backup"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-sm font-bold text-foreground">Riwayat Backup Bulan Ini</h2>
        {jobs.length === 0 ? (
          <p className="rounded-2xl border border-border bg-card p-5 text-sm text-muted-foreground">
            Belum ada backup untuk bulan ini.
          </p>
        ) : (
          <div className="space-y-2">
            {jobs.map((job) => (
              <button
                key={job.id}
                onClick={() => setSelectedJobId(selectedJobId === job.id ? null : job.id)}
                className={cn(
                  "group flex w-full flex-wrap items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-left shadow-sm transition-all",
                  selectedJobId === job.id
                    ? "border-primary/60 ring-2 ring-primary/10"
                    : "border-border hover:border-primary/30 hover:bg-muted/30",
                )}
              >
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                    job.status === "deleted"
                      ? "bg-success-light text-success"
                      : job.status === "verified"
                        ? "bg-primary/10 text-primary"
                        : job.status === "partially_deleted"
                          ? "bg-warning-light text-warning"
                          : "bg-muted text-muted-foreground",
                  )}
                >
                  <FileArchive className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-foreground">
                    {formatDateId(job.periodStart)}
                    {job.periodEnd !== job.periodStart ? ` – ${formatDateId(job.periodEnd)}` : ""}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    {job.parts.length} bagian ZIP • {formatBytes(job.stats.totalBytes)} • dibuat {formatDateTime(job.createdAt)}
                  </span>
                </span>
                <span
                  className={cn(
                    "ml-auto rounded-full px-2.5 py-1 text-[10px] font-bold",
                    job.status === "deleted"
                      ? "bg-success-light text-success"
                      : job.status === "verified"
                        ? "bg-primary-light text-primary"
                        : job.status === "partially_deleted"
                          ? "bg-warning-light text-warning"
                          : "bg-muted text-muted-foreground",
                  )}
                >
                  {JOB_STATUS_LABEL[job.status]}
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    selectedJobId === job.id && "rotate-180 text-primary",
                  )}
                />
              </button>
            ))}
          </div>
        )}
      </section>

      {selectedJob && (
        <section className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-foreground">
                Detail Backup {formatDateId(selectedJob.periodStart)}
                {selectedJob.periodEnd !== selectedJob.periodStart ? ` – ${formatDateId(selectedJob.periodEnd)}` : ""}
              </h2>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {selectedJob.stats.itemCount} file • {formatBytes(selectedJob.stats.totalBytes)} • dihapus{" "}
                {selectedJob.stats.deletedCount} file ({formatBytes(selectedJob.stats.deletedBytes)})
                {selectedJob.stats.failedCount > 0 && ` • ${selectedJob.stats.failedCount} gagal`}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Dibuat oleh {selectedJob.createdByEmail ?? "—"} • {formatDateTime(selectedJob.createdAt)}
                {selectedJob.verifiedAt ? ` • Terverifikasi ${formatDateTime(selectedJob.verifiedAt)}` : ""}
              </p>
            </div>
            <span className="rounded-full bg-primary/10 px-3 py-1 text-[11px] font-bold text-primary">
              {JOB_STATUS_LABEL[selectedJob.status]}
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {selectedJob.parts.map((part) => {
              const dlKey = `download-${part.id}`;
              const verifyKey = `verify-${part.id}`;
              const downloading = busyKey === dlKey;
              const verifying = busyKey === verifyKey;
              const partProgress = zipProgress?.jobId === selectedJob.id && zipProgress.partNo === part.partNo ? zipProgress : null;
              return (
                <div key={part.id} className="rounded-xl border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-foreground">Bagian {part.partNo}</span>
                    <code className="break-all rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">{part.filename}</code>
                    <span className="text-[11px] text-muted-foreground">
                      {part.itemCount} file • {formatBytes(part.totalBytes)}
                    </span>
                    <span
                      className={cn(
                        "ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold",
                        part.status === "verified"
                          ? "bg-success-light text-success"
                          : "bg-warning-light text-warning",
                      )}
                    >
                      {part.status === "verified" ? <ShieldCheck className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                      {part.status === "verified"
                        ? `Terverifikasi${part.deletedItemCount > 0 ? ` • ${part.deletedItemCount} dihapus` : ""}`
                        : "Belum diverifikasi"}
                    </span>
                  </div>
                  {part.verifiedAt && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      File lokal: {part.localFilename ?? "—"} • {formatDateTime(part.verifiedAt)}
                    </p>
                  )}
                  {partProgress && (
                    <div className="mt-2">
                      <p className="text-[11px] text-muted-foreground">{partProgress.label}</p>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${partProgress.total > 0 ? Math.round((partProgress.done / partProgress.total) * 100) : 0}%` }}
                        />
                      </div>
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {part.status === "pending" ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onDownload(selectedJob, part)}
                          disabled={busyKey !== null || part.remainingItemCount === 0}
                        >
                          {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                          {downloading ? "Membuat ZIP…" : "Unduh ZIP"}
                        </Button>
                        <label
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted",
                            (busyKey !== null || part.remainingItemCount === 0) && "pointer-events-none opacity-50",
                          )}
                        >
                          {verifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                          {verifying ? "Memverifikasi…" : "Verifikasi ZIP"}
                          <input
                            type="file"
                            accept=".zip,application/zip"
                            className="hidden"
                            disabled={busyKey !== null || part.remainingItemCount === 0}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.target.value = "";
                              if (file) onVerify(selectedJob, part, file);
                            }}
                          />
                        </label>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-success">
                        <CheckCircle2 className="h-3.5 w-3.5" /> ZIP tersimpan & terverifikasi
                        {part.remainingItemCount > 0 ? " (file online masih ada)" : " (file online sudah dihapus)"}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {deleteProgress?.jobId === selectedJob.id && (
            <div className="mt-4 rounded-xl border border-warning/30 bg-warning-light/40 p-3 text-xs text-foreground">
              Menghapus file online… {deleteProgress.deletedFiles} terhapus, sisa {deleteProgress.remainingFiles} file (
              {formatBytes(deleteProgress.remainingBytes)}).
            </div>
          )}

          {canDelete && (
            <div className="mt-4 rounded-xl border border-border bg-muted/30 p-3">
              {deleteConfirmJobId === selectedJob.id ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-foreground">
                    Hapus {selectedJob.stats.remainingCount} file online ({formatBytes(selectedJob.stats.remainingBytes)}) dari
                    Supabase Storage? Metadata pengiriman tetap disimpan, tetapi foto hanya bisa dilihat dari ZIP lokal yang
                    sudah diverifikasi.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => onDelete(selectedJob)}
                      disabled={busyKey !== null}
                    >
                      {busyKey === `delete-${selectedJob.id}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Ya, hapus file online
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDeleteConfirmJobId(null)} disabled={busyKey !== null}>
                      Batal
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    Semua bagian telah diverifikasi. Penghapusan dilakukan bertahap dan dapat dilanjutkan bila terputus.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-danger"
                    onClick={() => setDeleteConfirmJobId(selectedJob.id)}
                    disabled={busyKey !== null}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Hapus File Online
                  </Button>
                </div>
              )}
            </div>
          )}
          {selectedJob.status === "deleted" && (
            <p className="mt-4 flex items-center gap-2 text-xs font-semibold text-success">
              <CheckCircle2 className="h-4 w-4" /> Semua file online backup ini telah dihapus. Foto tersedia di ZIP lokal.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function SearchTab() {
  const today = useMemo(() => todayJakarta(), []);
  const initialRange = useMemo(() => presetDateRange("30d", today), [today]);
  const [preset, setPreset] = useState<DatePreset>("30d");
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [driver, setDriver] = useState("");
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AssignmentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [openedZips, setOpenedZips] = useState<OpenedZip[]>([]);
  const [zipError, setZipError] = useState<string | null>(null);
  const [zipLoading, setZipLoading] = useState(false);

  const search = useCallback(
    async (targetPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          from,
          to,
          page: String(targetPage),
          limit: "20",
        });
        if (driver.trim()) params.set("driver", driver.trim());
        if (keyword.trim()) params.set("q", keyword.trim());
        if (statusFilter !== "all") params.set("status", statusFilter);
        const response = await fetch(`/api/tms/epod/archive/assignments?${params.toString()}`, { cache: "no-store" });
        const data = await parseResponse<SearchResult>(response);
        setResult(data);
        setPage(targetPage);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Gagal mencari arsip e-POD.");
        setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [from, to, driver, keyword, statusFilter],
  );

  const applyPreset = (value: string) => {
    const next = value as DatePreset;
    setPreset(next);
    if (next === "custom") return;
    const range = presetDateRange(next, today);
    setFrom(range.from);
    setTo(range.to);
  };

  const resetFilters = () => {
    const range = presetDateRange("30d", today);
    setPreset("30d");
    setFrom(range.from);
    setTo(range.to);
    setStatusFilter("all");
    setDriver("");
    setKeyword("");
  };

  useEffect(() => {
    // Muat hasil awal saat tab dibuka.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void search(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openDetail = async (id: string) => {
    setDetailId(id);
    setDetailLoading(true);
    setDetailError(null);
    setDetail(null);
    setOpenedZips([]);
    setZipError(null);
    try {
      const response = await fetch(`/api/tms/epod/archive/assignments/${id}`, { cache: "no-store" });
      const data = await parseResponse<AssignmentDetail>(response);
      setDetail(data);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : "Gagal memuat detail arsip.");
    } finally {
      setDetailLoading(false);
    }
  };

  const openZipFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setZipLoading(true);
    setZipError(null);
    try {
      const additions: OpenedZip[] = [];
      for (const file of Array.from(fileList)) {
        const buffer = await file.arrayBuffer();
        const parsed = readZipStore(buffer);
        additions.push({ name: file.name, files: parsed.files });
      }
      setOpenedZips((prev) => {
        const map = new Map(prev.map((zip) => [zip.name, zip]));
        for (const addition of additions) map.set(addition.name, addition);
        return [...map.values()];
      });
    } catch (err) {
      setZipError(err instanceof Error ? err.message : "ZIP tidak valid atau rusak.");
    } finally {
      setZipLoading(false);
    }
  };

  const findLocalEvidence = (evidence: DetailEvidence): { data: Uint8Array; zipName: string } | null => {
    const entryPath = evidence.archive?.entryPath ?? evidence.archiveEntryPath;
    if (!entryPath) return null;
    for (const zip of openedZips) {
      const data = zip.files.get(entryPath);
      if (data) return { data, zipName: zip.name };
    }
    return null;
  };

  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.limit)) : 1;

  return (
    <div className="space-y-5">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void search(1);
        }}
        className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-sm"
      >
        <div className="pointer-events-none absolute -left-12 -top-16 h-44 w-44 rounded-full bg-primary/8 blur-2xl" />
        <div className="relative grid gap-3 sm:grid-cols-2 xl:grid-cols-12">
          <div className="xl:col-span-3">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Rentang cepat
            </label>
            <Select
              value={preset}
              onChange={applyPreset}
              options={DATE_PRESET_OPTIONS}
              searchable={false}
              portal
              portalMinWidth={220}
            />
          </div>
          <div className="xl:col-span-2">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" /> Dari tanggal
            </label>
            <DatePicker
              value={from}
              onChange={(value) => {
                setFrom(value);
                setPreset("custom");
              }}
              maxDate={to}
              placeholder="Pilih tanggal"
            />
          </div>
          <div className="xl:col-span-2">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" /> Sampai tanggal
            </label>
            <DatePicker
              value={to}
              onChange={(value) => {
                setTo(value);
                setPreset("custom");
              }}
              minDate={from}
              maxDate={today}
              placeholder="Pilih tanggal"
            />
          </div>
          <div className="xl:col-span-2">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Archive className="h-3.5 w-3.5" /> Status bukti
            </label>
            <Select
              value={statusFilter}
              onChange={setStatusFilter}
              options={ARCHIVE_STATUS_OPTIONS}
              searchable={false}
              portal
              portalMinWidth={220}
            />
          </div>
          <div className="xl:col-span-3">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground" htmlFor="archive-driver">
              <UserRound className="h-3.5 w-3.5" /> Driver / petugas
            </label>
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="archive-driver"
                type="text"
                value={driver}
                onChange={(event) => setDriver(event.target.value)}
                placeholder="Nama driver"
                className="w-full rounded-xl border border-border bg-muted/30 py-2.5 pl-9 pr-3 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground/50 focus:border-primary focus:ring-2 focus:ring-primary/10"
              />
            </div>
          </div>
          <div className="xl:col-span-9">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground" htmlFor="archive-q">
              <Search className="h-3.5 w-3.5" /> Cari nomor tugas / nopol / tujuan
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="archive-q"
                type="text"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="Kata kunci pencarian"
                className="w-full rounded-xl border border-border bg-muted/30 py-2.5 pl-9 pr-3 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground/50 focus:border-primary focus:ring-2 focus:ring-primary/10"
              />
            </div>
          </div>
          <div className="flex items-end gap-2 xl:col-span-3">
            <Button type="button" variant="outline" onClick={resetFilters} disabled={loading} className="flex-1">
              <RotateCcw className="h-4 w-4" /> Reset
            </Button>
            <Button type="submit" disabled={loading} className="flex-1">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Cari
            </Button>
          </div>
        </div>
        <div className="relative mt-3 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/8 px-2.5 py-1 font-semibold text-primary">
            <CalendarDays className="h-3 w-3" /> {formatDateId(from)} — {formatDateId(to)}
          </span>
          {driver.trim() && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
              <UserRound className="h-3 w-3" /> {driver.trim()}
            </span>
          )}
          {keyword.trim() && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
              <Search className="h-3 w-3" /> {keyword.trim()}
            </span>
          )}
          {statusFilter !== "all" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
              <Archive className="h-3 w-3" /> {ARCHIVE_STATUS_OPTIONS.find((option) => option.value === statusFilter)?.label}
            </span>
          )}
          <span className="ml-auto hidden sm:inline">Tekan Enter atau tombol Cari untuk memperbarui hasil.</span>
        </div>
      </form>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <section className="rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-foreground">Hasil Pencarian</h2>
              <p className="text-[11px] text-muted-foreground">
                {result ? `${result.total} pengiriman ditemukan` : "Cari berdasarkan tanggal operasional dan driver"}
              </p>
            </div>
            {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          </div>
          {result && result.items.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Tidak ada pengiriman yang cocok.</p>
          ) : (
            <div className="divide-y divide-border/60">
              {(result?.items ?? []).map((item) => (
                <button
                  key={item.id}
                  onClick={() => void openDetail(item.id)}
                  className={cn(
                    "block w-full px-4 py-3 text-left transition-colors hover:bg-muted/40",
                    detailId === item.id && "bg-primary/5",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-foreground">{formatDateId(item.operationalDate)}</span>
                    <span className="font-mono text-[11px] font-semibold text-primary">{item.taskNumber || item.taskId}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                      {item.status}
                    </span>
                    {item.evidenceArchived > 0 && (
                      <span className="rounded-full bg-warning-light px-2 py-0.5 text-[10px] font-bold text-warning">
                        {item.evidenceArchived} diarsipkan
                      </span>
                    )}
                    {item.evidenceOnline > 0 && (
                      <span className="rounded-full bg-success-light px-2 py-0.5 text-[10px] font-bold text-success">
                        {item.evidenceOnline} online
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-foreground">
                    {item.assignedName || item.vendorDriverName || "Petugas belum diisi"}
                    {item.assignedRoleLabel ? ` (${item.assignedRoleLabel})` : ""}
                    {item.licensePlate ? ` • ${item.licensePlate}` : ""}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
                    {item.destinations.length > 0 ? item.destinations.join(", ") : "Tanpa nama tujuan"} • {item.stopCount} titik •{" "}
                    {formatBytes(item.bytesTotal)}
                  </p>
                  {item.archiveParts.length > 0 && (
                    <p className="mt-1 flex flex-wrap gap-1 text-[10px] text-muted-foreground">
                      {item.archiveParts.slice(0, 3).map((part) => (
                        <span key={part.partId} className="rounded bg-muted px-1.5 py-0.5 font-mono">
                          {part.filename}
                        </span>
                      ))}
                      {item.archiveParts.length > 3 && <span>+{item.archiveParts.length - 3} paket lain</span>}
                    </p>
                  )}
                </button>
              ))}
            </div>
          )}
          {result && result.total > result.limit && (
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
              <Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => void search(page - 1)}>
                <ChevronLeft className="h-3.5 w-3.5" /> Sebelumnya
              </Button>
              <span>
                Halaman {page} / {totalPages}
              </span>
              <Button size="sm" variant="outline" disabled={page >= totalPages || loading} onClick={() => void search(page + 1)}>
                Berikutnya <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-bold text-foreground">Detail & Foto Arsip</h2>
              <p className="text-[11px] text-muted-foreground">
                Buka ZIP lokal yang sesuai untuk menampilkan foto yang sudah diarsipkan.
              </p>
            </div>
            <label
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted",
                zipLoading && "pointer-events-none opacity-50",
              )}
            >
              {zipLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5" />}
              Buka ZIP Lokal
              <input
                type="file"
                accept=".zip,application/zip"
                multiple
                className="hidden"
                disabled={zipLoading}
                onChange={(event) => {
                  const files = event.target.files;
                  void openZipFiles(files);
                  event.target.value = "";
                }}
              />
            </label>
          </div>

          {openedZips.length > 0 && (
            <div className="border-b border-border bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
              ZIP terbuka: {openedZips.map((zip) => zip.name).join(", ")}
            </div>
          )}
          {zipError && (
            <div className="m-3 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {zipError}
            </div>
          )}

          {detailLoading ? (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Memuat detail…
            </div>
          ) : detailError ? (
            <p className="p-6 text-sm text-danger">{detailError}</p>
          ) : !detail ? (
            <div className="flex flex-col items-center justify-center gap-2 p-10 text-center text-muted-foreground">
              <ImageIcon className="h-8 w-8 opacity-40" />
              <p className="text-xs">Pilih salah satu pengiriman di kiri untuk melihat detail dan fotonya.</p>
            </div>
          ) : (
            <div className="max-h-[70vh] space-y-3 overflow-y-auto p-4">
              <div>
                <p className="font-mono text-sm font-bold text-primary">{detail.taskNumber || detail.taskId}</p>
                <p className="text-xs text-foreground">
                  {formatDateId(detail.operationalDate)} • {detail.assignedName || detail.vendorDriverName || "Petugas belum diisi"}
                  {detail.licensePlate ? ` • ${detail.licensePlate}` : ""} • {detail.status}
                </p>
              </div>
              {detail.stops.map((stopEntry) => {
                const stop = stopEntry.stop;
                return (
                  <div key={stop.id} className="rounded-xl border border-border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                        {stop.stopType === "LOADING" ? "Loading" : "Pengantaran"} #{stop.sequence}
                      </span>
                      <p className="text-xs font-semibold text-foreground">{stop.pointName || "Titik tanpa nama"}</p>
                    </div>
                    {stop.address && <p className="mt-0.5 text-[11px] text-muted-foreground">{stop.address}</p>}
                    {stopEntry.submissions.length === 0 ? (
                      <p className="mt-2 text-[11px] text-muted-foreground">Belum ada submission.</p>
                    ) : (
                      <div className="mt-2 space-y-2">
                        {stopEntry.submissions.map(({ submission, evidence }) => (
                          <div
                            key={submission.id}
                            className={cn(
                              "rounded-lg border p-2.5",
                              submission.isCurrent ? "border-border bg-background" : "border-dashed border-border bg-muted/30",
                            )}
                          >
                            <div className="flex flex-wrap items-center gap-2 text-[10px]">
                              <span className="font-bold text-foreground">Versi {submission.version}</span>
                              {submission.isCurrent && (
                                <span className="rounded-full bg-success-light px-1.5 py-0.5 font-bold text-success">Aktif</span>
                              )}
                              {submission.recipientName && (
                                <span className="text-muted-foreground">Penerima: {submission.recipientName}</span>
                              )}
                              <span className="text-muted-foreground">{formatDateTime(submission.capturedAtServer)}</span>
                            </div>
                            {evidence.length === 0 ? (
                              <p className="mt-1.5 text-[11px] text-muted-foreground">Tidak ada file bukti pada versi ini.</p>
                            ) : (
                              <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                                {evidence.map((item) => {
                                  const local = findLocalEvidence(item);
                                  const isSignature = item.evidenceType === "RECIPIENT_SIGNATURE";
                                  return (
                                    <div key={item.id} className="overflow-hidden rounded-lg border border-border bg-muted/40">
                                      <div className={cn("relative overflow-hidden bg-muted", isSignature ? "aspect-[2/1]" : "aspect-square")}>
                                        {local ? (
                                          <ZipImage
                                            data={local.data}
                                            mimeType={item.mimeType}
                                            alt={item.originalFilename ?? "Bukti e-POD"}
                                            className="h-full w-full object-cover"
                                          />
                                        ) : item.signedUrl ? (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img
                                            src={item.signedUrl}
                                            alt={item.originalFilename ?? "Bukti e-POD"}
                                            className="h-full w-full object-cover"
                                            loading="lazy"
                                          />
                                        ) : (
                                          <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-1 text-center text-[9px] text-muted-foreground">
                                            <ImageIcon className="h-4 w-4" />
                                            {item.archivedAt ? "Butuh ZIP lokal" : "Tidak tersedia"}
                                          </div>
                                        )}
                                      </div>
                                      <div className="px-1.5 py-1 text-[9px] leading-tight text-muted-foreground">
                                        {local ? (
                                          <span className="font-semibold text-success">ZIP: {local.zipName}</span>
                                        ) : item.signedUrl ? (
                                          <span className="font-semibold text-primary">Online</span>
                                        ) : item.archive ? (
                                          <span className="font-mono">{item.archive.filename}</span>
                                        ) : (
                                          <span>—</span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
