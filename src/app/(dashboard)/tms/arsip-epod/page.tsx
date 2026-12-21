"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Archive, HardDrive, RefreshCw, Search } from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import NoticeModal from "@/components/ui/NoticeModal";
import RouteGuard from "@/components/RouteGuard";
import { useAuth } from "@/components/AuthProvider";
import { cn } from "@/lib/utils";
import {
  buildSummaryCsv,
  type ArchiveManifest,
  type EpodArchiveSnapshot,
  EPOD_ARCHIVE_MANIFEST_FORMAT,
  EPOD_ARCHIVE_VERSION,
  formatBytes,
  todayJakarta,
} from "@/lib/tms-epod-archive-shared";
import { buildZipStore, crc32Hex, readZipStore } from "@/lib/zip-store";
import ArchiveSearchTab from "./_components/ArchiveSearchTab";
import BackupArchiveModal from "./_components/BackupArchiveModal";
import BackupTab from "./_components/BackupTab";
import { parseArchiveResponse } from "./_lib/api";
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
      const data = await parseArchiveResponse<{ weeks: WeekPreview[]; jobs: JobSummary[] }>(response);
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
      const data = await parseArchiveResponse<{ job: JobSummary }>(response);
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
      const data = await parseArchiveResponse<{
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
      const data = await parseArchiveResponse<{ job: JobSummary }>(response);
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
        const data = await parseArchiveResponse<{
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
        <ArchiveSearchTab />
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

