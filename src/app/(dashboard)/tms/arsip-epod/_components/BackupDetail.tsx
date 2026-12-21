"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  HardDrive,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import Button from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/tms-epod-archive-shared";
import { formatDateTime } from "./archive-ui";
import type { DeleteProgress, JobSummary, PartSummary, ZipProgress } from "./types";

interface BackupDetailProps {
  job: JobSummary;
  busyKey: string | null;
  zipProgress: ZipProgress | null;
  deleteProgress: DeleteProgress | null;
  onDownload: (job: JobSummary, part: PartSummary) => void;
  onVerify: (job: JobSummary, part: PartSummary, file: File) => void;
  onDelete: (job: JobSummary) => void;
}

export default function BackupDetail({
  job,
  busyKey,
  zipProgress,
  deleteProgress,
  onDownload,
  onVerify,
  onDelete,
}: BackupDetailProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const verifiedParts = job.parts.filter((part) => part.status === "verified").length;
  const allVerified = job.parts.length > 0 && verifiedParts === job.parts.length;
  const canDelete =
    allVerified &&
    job.stats.remainingCount > 0 &&
    (job.status === "verified" || job.status === "partially_deleted");
  const deleteBusy = busyKey === `delete-${job.id}` || deleteProgress?.jobId === job.id;
  const deleteTotal = deleteProgress ? deleteProgress.deletedFiles + deleteProgress.remainingFiles : 0;
  const deletePercent =
    deleteProgress && deleteTotal > 0
      ? Math.min(100, Math.round((deleteProgress.deletedFiles / deleteTotal) * 100))
      : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div className="rounded-2xl border border-border/80 bg-muted/25 p-3.5">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            <FileArchive className="h-3.5 w-3.5 text-primary" /> File
          </div>
          <p className="mt-1.5 text-lg font-bold leading-none text-foreground">{job.stats.itemCount}</p>
          <p className="mt-1.5 text-[11px] text-muted-foreground">bukti dalam backup</p>
        </div>
        <div className="rounded-2xl border border-border/80 bg-muted/25 p-3.5">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            <HardDrive className="h-3.5 w-3.5 text-primary" /> Ukuran
          </div>
          <p className="mt-1.5 text-lg font-bold leading-none text-foreground">{formatBytes(job.stats.totalBytes)}</p>
          <p className="mt-1.5 text-[11px] text-muted-foreground">total seluruh bagian</p>
        </div>
        <div className="col-span-2 rounded-2xl border border-border/80 bg-muted/25 p-3.5 sm:col-span-1">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Terverifikasi
          </div>
          <p className="mt-1.5 text-lg font-bold leading-none text-foreground">
            {verifiedParts}/{job.parts.length}
          </p>
          <p className="mt-1.5 text-[11px] text-muted-foreground">bagian ZIP</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground">
        <span>
          Dibuat oleh <b className="font-semibold text-foreground">{job.createdByEmail ?? "—"}</b>
        </span>
        <span className="hidden h-1 w-1 rounded-full bg-muted-foreground/40 sm:inline-block" />
        <span>{formatDateTime(job.createdAt)}</span>
        {job.verifiedAt && (
          <>
            <span className="hidden h-1 w-1 rounded-full bg-muted-foreground/40 sm:inline-block" />
            <span>Terverifikasi {formatDateTime(job.verifiedAt)}</span>
          </>
        )}
        {job.stats.deletedCount > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-success-light px-2 py-0.5 font-semibold text-success">
            {job.stats.deletedCount} file dihapus ({formatBytes(job.stats.deletedBytes)})
          </span>
        )}
        {job.stats.failedCount > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-danger-light px-2 py-0.5 font-semibold text-danger">
            <AlertTriangle className="h-3 w-3" /> {job.stats.failedCount} gagal
          </span>
        )}
      </div>

      <section>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-foreground">Bagian ZIP</h3>
          <span className="text-[11px] text-muted-foreground">{job.parts.length} bagian</span>
        </div>

        {job.parts.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-muted/20 p-5 text-center text-xs text-muted-foreground">
            Belum ada bagian ZIP untuk backup ini.
          </p>
        ) : (
          <div className="space-y-2.5">
            {job.parts.map((part) => {
              const dlKey = `download-${part.id}`;
              const verifyKey = `verify-${part.id}`;
              const downloading = busyKey === dlKey;
              const verifying = busyKey === verifyKey;
              const partProgress =
                zipProgress?.jobId === job.id && zipProgress.partNo === part.partNo ? zipProgress : null;
              const progressPercent =
                partProgress && partProgress.total > 0
                  ? Math.min(100, Math.round((partProgress.done / partProgress.total) * 100))
                  : 0;
              const actionsDisabled = busyKey !== null || part.remainingItemCount === 0;
              const verifyInputId = `verify-zip-${part.id}`;

              return (
                <div
                  key={part.id}
                  className={cn(
                    "rounded-2xl border p-4 transition-colors",
                    part.status === "verified"
                      ? "border-success/30 bg-success/[0.025]"
                      : "border-border bg-card",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-lg bg-primary/10 px-2 py-1 text-[11px] font-bold text-primary">
                        Bagian {part.partNo}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold",
                          part.status === "verified"
                            ? "bg-success-light text-success"
                            : "bg-warning-light text-warning",
                        )}
                      >
                        {part.status === "verified" ? (
                          <ShieldCheck className="h-3 w-3" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" />
                        )}
                        {part.status === "verified"
                          ? `Terverifikasi${part.deletedItemCount > 0 ? ` · ${part.deletedItemCount} dihapus` : ""}`
                          : "Belum diverifikasi"}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {part.itemCount} file · {formatBytes(part.totalBytes)}
                    </span>
                  </div>

                  <code className="mt-2.5 block break-all rounded-lg bg-muted/70 px-2.5 py-1.5 text-[10px] leading-relaxed text-muted-foreground">
                    {part.filename}
                  </code>

                  {part.verifiedAt && (
                    <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                      File lokal: <b className="font-semibold text-foreground">{part.localFilename ?? "—"}</b> ·{" "}
                      {formatDateTime(part.verifiedAt)}
                    </p>
                  )}

                  {partProgress && (
                    <div className="mt-3 rounded-xl border border-primary/15 bg-primary/5 p-3">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-primary">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                          <span className="break-words">{partProgress.label}</span>
                        </span>
                        {partProgress.total > 0 && <span className="shrink-0">{progressPercent}%</span>}
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-primary/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-primary to-sky-400 transition-all duration-300"
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {part.status === "pending" ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => onDownload(job, part)}
                          disabled={actionsDisabled}
                        >
                          {downloading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          {downloading ? "Membuat ZIP…" : "Unduh ZIP"}
                        </Button>

                        <input
                          id={verifyInputId}
                          type="file"
                          accept=".zip,application/zip"
                          className="peer sr-only"
                          disabled={actionsDisabled}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (file) onVerify(job, part, file);
                          }}
                        />
                        <label
                          htmlFor={verifyInputId}
                          className={cn(
                            "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground transition-all hover:border-primary/30 hover:bg-muted peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30",
                            actionsDisabled && "pointer-events-none opacity-50",
                          )}
                        >
                          {verifying ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          {verifying ? "Memverifikasi…" : "Verifikasi ZIP"}
                        </label>
                      </>
                    ) : (
                      <span className="inline-flex flex-wrap items-center gap-1 text-[11px] font-semibold text-success">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> ZIP tersimpan & terverifikasi
                        {part.remainingItemCount > 0 ? " (file online masih ada)" : " (file online sudah dihapus)"}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {deleteBusy && (
        <div className="rounded-2xl border border-warning/30 bg-warning-light/40 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-warning" /> Menghapus file online…
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {deleteProgress
              ? `${deleteProgress.deletedFiles} terhapus, sisa ${deleteProgress.remainingFiles} file (${formatBytes(deleteProgress.remainingBytes)}).`
              : "Memulai penghapusan bertahap…"}
          </p>
          {deleteProgress && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-warning/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 to-warning transition-all duration-300"
                style={{ width: `${deletePercent}%` }}
              />
            </div>
          )}
        </div>
      )}

      {canDelete && !deleteBusy && (
        <div className="rounded-2xl border border-border bg-muted/25 p-4">
          {confirmingDelete ? (
            <div>
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger">
                  <AlertTriangle className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">Hapus file online dari Supabase Storage?</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {job.stats.remainingCount} file ({formatBytes(job.stats.remainingBytes)}) akan dihapus. Metadata
                    pengiriman tetap disimpan, tetapi foto hanya bisa dilihat dari ZIP lokal yang sudah diverifikasi.
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setConfirmingDelete(false);
                    onDelete(job);
                  }}
                  disabled={busyKey !== null}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Ya, hapus file online
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={busyKey !== null}
                >
                  Batal
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                  Semua bagian telah diverifikasi. Penghapusan dilakukan bertahap dan dapat dilanjutkan bila terputus.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="text-danger hover:border-danger/30 hover:bg-danger/5"
                onClick={() => setConfirmingDelete(true)}
                disabled={busyKey !== null}
              >
                <Trash2 className="h-3.5 w-3.5" /> Hapus File Online
              </Button>
            </div>
          )}
        </div>
      )}

      {!allVerified && job.stats.remainingCount > 0 && !deleteBusy && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-border bg-muted/25 p-4 text-xs leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>
            Verifikasi seluruh bagian ZIP terlebih dahulu. Tombol hapus file online aktif setelah semua bagian
            terverifikasi.
          </p>
        </div>
      )}

      {job.status === "deleted" && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-success/25 bg-success-light/60 p-4 text-xs font-semibold text-success">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Semua file online backup ini telah dihapus. Foto tersedia di ZIP lokal.</p>
        </div>
      )}
    </div>
  );
}
