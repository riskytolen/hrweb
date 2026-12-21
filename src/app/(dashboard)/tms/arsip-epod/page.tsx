"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  HardDrive,
  ImageIcon,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import DatePicker from "@/components/ui/DatePicker";
import NoticeModal from "@/components/ui/NoticeModal";
import Select from "@/components/ui/Select";
import RouteGuard from "@/components/RouteGuard";
import { useAuth } from "@/components/AuthProvider";
import { cn } from "@/lib/utils";
import {
  buildSummaryCsv,
  type ArchiveManifest,
  type EpodArchiveSnapshot,
  EPOD_ARCHIVE_MANIFEST_FORMAT,
  EPOD_ARCHIVE_VERSION,
  addDays,
  formatBytes,
  formatDateId,
  todayJakarta,
} from "@/lib/tms-epod-archive-shared";
import { buildZipStore, crc32Hex, readZipStore } from "@/lib/zip-store";
import type { EpodEvidence, EpodSubmission } from "@/lib/tms-epod";
import BackupArchiveModal from "./_components/BackupArchiveModal";
import BackupTab from "./_components/BackupTab";
import { formatDateTime } from "./_components/archive-ui";
import type {
  BackupArchiveView,
  DeleteProgress,
  JobSummary,
  PartSummary,
  WeekPreview,
  ZipProgress,
} from "./_components/types";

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

interface NoticeDialog {
  view: "notice";
  tone: "success" | "danger";
  title: string;
  message: string;
  actionLabel?: string;
  jobId?: string;
  secondaryLabel?: string;
}

type ArchiveDialog = BackupArchiveView | NoticeDialog;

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
  const [loadingMonth, setLoadingMonth] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ArchiveDialog | null>(null);
  const [zipProgress, setZipProgress] = useState<ZipProgress | null>(null);
  const [deleteProgress, setDeleteProgress] = useState<DeleteProgress | null>(null);
  const activeTab = isSuperAdmin ? tab : "search";

  const closeDialog = useCallback(() => setDialog(null), []);
  const openHistory = useCallback(() => setDialog({ view: "history" }), []);
  const openDetail = useCallback((jobId: string) => setDialog({ view: "detail", jobId }), []);
  const backToHistory = useCallback(() => setDialog({ view: "history" }), []);

  const replaceJob = useCallback((updated: JobSummary) => {
    setJobs((prev) => {
      const exists = prev.some((job) => job.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((job) => (job.id === updated.id ? updated : job));
    });
  }, []);

  const loadMonth = useCallback(async (targetMonth: string) => {
    setLoadingMonth(true);
    setLoadError(null);
    try {
      const response = await fetch(`/api/tms/epod/backups?month=${encodeURIComponent(targetMonth)}`, {
        cache: "no-store",
      });
      const data = await parseResponse<{ weeks: WeekPreview[]; jobs: JobSummary[] }>(response);
      setWeeks(data.weeks ?? []);
      setJobs(data.jobs ?? []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Gagal memuat data backup.");
      setWeeks([]);
      setJobs([]);
    } finally {
      setLoadingMonth(false);
    }
  }, []);

  const activeProcessJobId = useMemo(() => {
    if (zipProgress) return zipProgress.jobId;
    if (deleteProgress) return deleteProgress.jobId;
    if (!busyKey || busyKey.startsWith("create-")) return null;
    if (busyKey.startsWith("delete-")) return busyKey.slice("delete-".length);
    const partId = busyKey.slice(busyKey.indexOf("-") + 1);
    for (const job of jobs) {
      if (job.parts.some((part) => part.id === partId)) return job.id;
    }
    return null;
  }, [zipProgress, deleteProgress, busyKey, jobs]);
  const creatingBackup = busyKey?.startsWith("create-") ?? false;
  const openActiveProcess = useCallback(() => {
    if (activeProcessJobId) setDialog({ view: "detail", jobId: activeProcessJobId });
  }, [activeProcessJobId]);

  useEffect(() => {
    if (authLoading || !isSuperAdmin) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMonth(month);
  }, [month, loadMonth, isSuperAdmin, authLoading]);

  const handleCreateBackup = async (week: WeekPreview) => {
    const key = `create-${week.periodStart}`;
    setBusyKey(key);
    setLoadError(null);
    try {
      const response = await fetch("/api/tms/epod/backups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, periodStart: week.periodStart, periodEnd: week.periodEnd }),
      });
      const data = await parseResponse<{ job: JobSummary }>(response);
      if (!data.job) throw new Error("Respons pembuatan backup tidak berisi data backup.");
      replaceJob(data.job);
      await loadMonth(month);
      replaceJob(data.job);
      setDialog({
        view: "notice",
        tone: "success",
        title: "Backup berhasil dibuat",
        message: `${data.job.parts.length} bagian ZIP (${formatBytes(data.job.stats.totalBytes)}) berhasil dibuat. Unduh tiap bagian, lalu verifikasi ZIP yang tersimpan agar file online dapat dihapus.`,
        actionLabel: "Buka Detail Backup",
        jobId: data.job.id,
        secondaryLabel: "Tutup",
      });
    } catch (err) {
      setDialog({
        view: "notice",
        tone: "danger",
        title: "Gagal membuat backup",
        message: err instanceof Error ? err.message : "Gagal membuat backup.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadPart = async (job: JobSummary, part: PartSummary) => {
    const key = `download-${part.id}`;
    setBusyKey(key);
    setLoadError(null);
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
        "3. Buka menu Backup & Penyimpanan -> Riwayat Backup -> pilih backup -> Verifikasi ZIP, lalu pilih file ZIP ini.",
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
      setDialog({
        view: "notice",
        tone: "success",
        title: "ZIP berhasil diunduh",
        message: `File ${data.part.filename} (${formatBytes(blob.size)}) telah diunduh. Periksa folder Unduhan browser untuk memastikan file tersimpan, lalu gunakan tombol Verifikasi ZIP di detail backup untuk memilih file tersebut.`,
        actionLabel: "Kembali ke Detail",
        jobId: job.id,
        secondaryLabel: "Tutup",
      });
    } catch (err) {
      setDialog({
        view: "notice",
        tone: "danger",
        title: "Gagal mengunduh ZIP",
        message: err instanceof Error ? err.message : "Gagal membuat ZIP backup.",
        actionLabel: "Kembali ke Detail",
        jobId: job.id,
      });
    } finally {
      setZipProgress(null);
      setBusyKey(null);
    }
  };

  const handleVerifyFile = async (job: JobSummary, part: PartSummary, file: File) => {
    const key = `verify-${part.id}`;
    setBusyKey(key);
    setLoadError(null);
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
      setDialog({
        view: "notice",
        tone: "success",
        title: allVerified ? "Semua bagian terverifikasi" : "Verifikasi ZIP berhasil",
        message: allVerified
          ? "Seluruh bagian ZIP cocok dengan manifest. File online kini dapat dihapus dari tombol Hapus File Online."
          : remainingParts > 0
            ? `Bagian ${part.partNo} terverifikasi. Masih ada ${remainingParts} bagian lain yang perlu diverifikasi.`
            : `Bagian ${part.partNo} terverifikasi dan cocok dengan manifest.`,
        actionLabel: "Kembali ke Detail",
        jobId: job.id,
        secondaryLabel: "Tutup",
      });
    } catch (err) {
      setDialog({
        view: "notice",
        tone: "danger",
        title: "Gagal memverifikasi ZIP",
        message: err instanceof Error ? err.message : "Gagal memverifikasi ZIP.",
        actionLabel: "Kembali ke Detail",
        jobId: job.id,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteJob = async (job: JobSummary) => {
    setBusyKey(`delete-${job.id}`);
    setLoadError(null);
    let deletedTotal = 0;
    let latestJob: JobSummary | null = null;
    let completed = false;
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
        latestJob = data.job;
        replaceJob(data.job);
        setDeleteProgress({
          jobId: job.id,
          deletedFiles: deletedTotal,
          remainingFiles: data.remaining,
          remainingBytes: data.remainingBytes,
        });
        if (data.remaining === 0) {
          completed = true;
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
      if (!completed) {
        throw new Error("Penghapusan belum selesai setelah batas percobaan. Silakan lanjutkan kembali dari detail backup.");
      }
      await loadMonth(month);
      if (latestJob) replaceJob(latestJob);
      setDialog({
        view: "notice",
        tone: "success",
        title: "Penghapusan selesai",
        message: `${deletedTotal} file bukti telah dihapus dari Supabase Storage. Metadata pengiriman tetap tersimpan, dan foto dapat dibuka dari ZIP lokal.`,
        actionLabel: "Kembali ke Detail",
        jobId: job.id,
        secondaryLabel: "Tutup",
      });
    } catch (err) {
      if (latestJob) replaceJob(latestJob);
      setDialog({
        view: "notice",
        tone: "danger",
        title: "Gagal menghapus file online",
        message: err instanceof Error ? err.message : "Gagal menghapus file online.",
        actionLabel: "Kembali ke Detail",
        jobId: job.id,
      });
    } finally {
      setDeleteProgress(null);
      setBusyKey(null);
    }
  };

  const archiveView: BackupArchiveView | null = dialog && dialog.view !== "notice" ? dialog : null;
  const activeNotice = dialog?.view === "notice" ? dialog : null;
  const noticeJobId = activeNotice?.jobId;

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

      {loadError && (
        <div className="mb-4 flex flex-wrap items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{loadError}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void loadMonth(month)}
            disabled={loadingMonth}
            className="text-danger"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loadingMonth && "animate-spin")} /> Coba lagi
          </Button>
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
            loading={loadingMonth}
            busyKey={busyKey}
            creatingBackup={creatingBackup}
            activeProcessJobId={activeProcessJobId}
            jobsCount={jobs.length}
            onRefresh={() => void loadMonth(month)}
            onOpenHistory={openHistory}
            onOpenProcess={openActiveProcess}
            onCreate={handleCreateBackup}
          />
        )
      ) : (
        <SearchTab />
      )}

      {archiveView && (
        <BackupArchiveModal
          view={archiveView}
          jobs={jobs}
          month={month}
          loading={loadingMonth}
          loadError={loadError}
          busyKey={busyKey}
          zipProgress={zipProgress}
          deleteProgress={deleteProgress}
          onClose={closeDialog}
          onBackToHistory={backToHistory}
          onSelectJob={openDetail}
          onRefresh={() => void loadMonth(month)}
          onDownload={handleDownloadPart}
          onVerify={handleVerifyFile}
          onDelete={handleDeleteJob}
        />
      )}

      {activeNotice && (
        <NoticeModal
          tone={activeNotice.tone}
          title={activeNotice.title}
          message={activeNotice.message}
          actionLabel={activeNotice.actionLabel}
          onAction={
            noticeJobId
              ? () => setDialog({ view: "detail", jobId: noticeJobId })
              : undefined
          }
          secondaryLabel={activeNotice.secondaryLabel}
          onSecondary={closeDialog}
          onClose={closeDialog}
        />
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
