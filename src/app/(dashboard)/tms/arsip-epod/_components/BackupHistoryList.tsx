"use client";

import { AlertTriangle, Archive, ChevronRight, FileArchive, RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { formatBytes, formatDateRangeId } from "@/lib/tms-epod-archive-shared";
import {
  HISTORY_LIMIT,
  JOB_STATUS_LABEL,
  formatDateTime,
  jobStatusBadgeClass,
  jobStatusIconClass,
} from "./archive-ui";
import type { JobSummary } from "./types";

interface BackupHistoryListProps {
  jobs: JobSummary[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (jobId: string) => void;
}

export default function BackupHistoryList({
  jobs,
  loading,
  error,
  onRetry,
  onSelect,
}: BackupHistoryListProps) {
  if (loading && jobs.length === 0) {
    return (
      <div className="space-y-2.5" role="status" aria-live="polite">
        <span className="sr-only">Memuat riwayat backup…</span>
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="animate-pulse rounded-2xl border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="h-4 w-44 max-w-[55%] rounded bg-muted" />
              <div className="h-5 w-28 rounded-full bg-muted" />
            </div>
            <div className="mt-2.5 h-3 w-64 max-w-[80%] rounded bg-muted" />
            <div className="mt-5 h-3 w-36 rounded bg-muted" />
          </div>
        ))}
      </div>
    );
  }

  if (error && jobs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-danger/20 bg-danger/5 px-6 py-10 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-danger/10 text-danger">
          <AlertTriangle className="h-6 w-6" />
        </span>
        <h3 className="mt-4 text-sm font-bold text-foreground">Gagal memuat riwayat</h3>
        <p className="mt-1 max-w-sm break-words text-xs leading-relaxed text-muted-foreground">{error}</p>
        <Button size="sm" variant="outline" onClick={onRetry} disabled={loading} className="mt-4">
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Coba lagi
        </Button>
      </div>
    );
  }

  if (jobs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/20 px-6 py-12 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Archive className="h-6 w-6" />
        </span>
        <h3 className="mt-4 text-sm font-bold text-foreground">Belum ada backup bulan ini</h3>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
          Buat backup dari kartu pekan di halaman utama. Riwayat backup bulan ini akan tampil di sini.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {error && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-danger/25 bg-danger/10 px-3 py-2 text-[11px] text-danger">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            className="rounded-lg px-2 py-1 font-semibold underline-offset-2 hover:underline disabled:opacity-50"
          >
            Coba lagi
          </button>
        </div>
      )}

      {jobs.map((job) => (
        <button
          key={job.id}
          type="button"
          onClick={() => onSelect(job.id)}
          className="group w-full rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-all hover:border-primary/40 hover:bg-primary/[0.02] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-3">
              <span
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                  jobStatusIconClass(job.status),
                )}
              >
                <FileArchive className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold leading-snug text-foreground">
                  {formatDateRangeId(job.periodStart, job.periodEnd)}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {job.parts.length} bagian ZIP · {job.stats.itemCount} file · {formatBytes(job.stats.totalBytes)}
                </p>
              </div>
            </div>
            <span
              className={cn(
                "shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold",
                jobStatusBadgeClass(job.status),
              )}
            >
              {JOB_STATUS_LABEL[job.status]}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <span className="text-[11px] text-muted-foreground">Dibuat {formatDateTime(job.createdAt)}</span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary transition-all group-hover:gap-1.5">
              Lihat detail <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </button>
      ))}

      {jobs.length >= HISTORY_LIMIT && (
        <p className="rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
          Menampilkan {HISTORY_LIMIT} backup terbaru bulan ini.
        </p>
      )}
    </div>
  );
}
