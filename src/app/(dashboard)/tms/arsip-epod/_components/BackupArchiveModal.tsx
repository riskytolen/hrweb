"use client";

import { useEffect, useId, useRef } from "react";
import { AlertTriangle, Archive, ArrowLeft, RefreshCw, X } from "lucide-react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { formatDateRangeId } from "@/lib/tms-epod-archive-shared";
import BackupDetail from "./BackupDetail";
import BackupHistoryList from "./BackupHistoryList";
import { JOB_STATUS_LABEL, formatMonthLabel, jobStatusBadgeClass } from "./archive-ui";
import type {
  BackupArchiveView,
  DeleteProgress,
  JobSummary,
  PartSummary,
  ZipProgress,
} from "./types";

interface BackupArchiveModalProps {
  view: BackupArchiveView;
  jobs: JobSummary[];
  month: string;
  loading: boolean;
  loadError: string | null;
  busyKey: string | null;
  zipProgress: ZipProgress | null;
  deleteProgress: DeleteProgress | null;
  onClose: () => void;
  onBackToHistory: () => void;
  onSelectJob: (jobId: string) => void;
  onRefresh: () => void;
  onDownload: (job: JobSummary, part: PartSummary) => void;
  onVerify: (job: JobSummary, part: PartSummary, file: File) => void;
  onDelete: (job: JobSummary) => void;
}

export default function BackupArchiveModal({
  view,
  jobs,
  month,
  loading,
  loadError,
  busyKey,
  zipProgress,
  deleteProgress,
  onClose,
  onBackToHistory,
  onSelectJob,
  onRefresh,
  onDownload,
  onVerify,
  onDelete,
}: BackupArchiveModalProps) {
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const historyScrollRef = useRef(0);
  const isDetail = view.view === "detail";
  const job = view.view === "detail" ? jobs.find((entry) => entry.id === view.jobId) ?? null : null;

  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
    const scroll = scrollRef.current;
    if (!scroll) return;
    if (view.view === "history") {
      scroll.scrollTop = historyScrollRef.current;
    } else {
      scroll.scrollTop = 0;
    }
  }, [view]);

  return (
    <Modal onClose={onClose} labelledBy={titleId} panelClassName="h-[min(88dvh,780px)] max-w-3xl border-border">
      <div className="h-1.5 shrink-0 bg-gradient-to-r from-primary via-blue-500 to-sky-400" />

      <header className="relative shrink-0 overflow-hidden border-b border-border/70 bg-card px-5 pb-4 pt-4 sm:px-6">
        <div className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-primary/8 blur-2xl" />
        <div className="relative flex items-start gap-3">
          {isDetail ? (
            <button
              type="button"
              onClick={onBackToHistory}
              aria-label="Kembali ke Riwayat"
              className="mt-0.5 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="sm:hidden">Riwayat</span>
              <span className="hidden sm:inline">Kembali ke Riwayat</span>
            </button>
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Archive className="h-5 w-5" />
            </span>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-primary">
                {isDetail ? "Detail Backup" : "Riwayat Backup"}
              </p>
              {isDetail && job && (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-bold",
                    jobStatusBadgeClass(job.status),
                  )}
                >
                  {JOB_STATUS_LABEL[job.status]}
                </span>
              )}
            </div>
            <h2
              ref={titleRef}
              id={titleId}
              tabIndex={-1}
              className="mt-1 text-lg font-bold leading-snug tracking-tight text-foreground outline-none sm:text-xl"
            >
              {isDetail
                ? job
                  ? formatDateRangeId(job.periodStart, job.periodEnd)
                  : "Backup tidak ditemukan"
                : formatMonthLabel(month)}
            </h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
              {isDetail
                ? job
                  ? "Kelola bagian ZIP, verifikasi, dan penghapusan file online."
                  : "Data backup ini tidak tersedia pada daftar bulan terpilih."
                : "Pilih backup untuk melihat detail dan mengelola ZIP."}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!isDetail && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading || busyKey !== null}
                aria-label="Muat ulang riwayat"
                title="Muat ulang riwayat"
                className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
              >
                <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal"
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <div
        ref={scrollRef}
        onScroll={(event) => {
          if (view.view === "history") historyScrollRef.current = event.currentTarget.scrollTop;
        }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5"
      >
        {!isDetail ? (
          <BackupHistoryList
            jobs={jobs}
            loading={loading}
            error={loadError}
            onRetry={onRefresh}
            onSelect={onSelectJob}
          />
        ) : job ? (
          <BackupDetail
            job={job}
            busyKey={busyKey}
            zipProgress={zipProgress}
            deleteProgress={deleteProgress}
            onDownload={onDownload}
            onVerify={onVerify}
            onDelete={onDelete}
          />
        ) : (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/20 px-6 py-10 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-warning-light text-warning">
              <AlertTriangle className="h-6 w-6" />
            </span>
            <h3 className="mt-4 text-sm font-bold text-foreground">Backup tidak ditemukan</h3>
            <p className="mt-1 max-w-sm break-words text-xs leading-relaxed text-muted-foreground">
              {loadError || "Data backup ini tidak tersedia pada daftar bulan terpilih. Coba muat ulang riwayat."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="outline" onClick={onBackToHistory}>
                <ArrowLeft className="h-3.5 w-3.5" /> Riwayat
              </Button>
              <Button size="sm" onClick={onRefresh} disabled={loading}>
                <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Muat ulang
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
