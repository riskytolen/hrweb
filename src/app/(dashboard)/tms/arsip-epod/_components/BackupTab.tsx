"use client";

import { CalendarDays, FileArchive, History, Loader2, RefreshCw } from "lucide-react";
import Button from "@/components/ui/Button";
import MonthPicker from "@/components/ui/MonthPicker";
import { cn } from "@/lib/utils";
import { formatBytes, formatDateRangeId, todayJakarta } from "@/lib/tms-epod-archive-shared";
import type { WeekPreview } from "./types";

interface BackupTabProps {
  month: string;
  setMonth: (value: string) => void;
  weeks: WeekPreview[];
  loading: boolean;
  busyKey: string | null;
  creatingBackup: boolean;
  activeProcessJobId: string | null;
  jobsCount: number;
  onRefresh: () => void;
  onOpenHistory: () => void;
  onOpenProcess: () => void;
  onCreate: (week: WeekPreview) => void;
}

export default function BackupTab({
  month,
  setMonth,
  weeks,
  loading,
  busyKey,
  creatingBackup,
  activeProcessJobId,
  jobsCount,
  onRefresh,
  onOpenHistory,
  onOpenProcess,
  onCreate,
}: BackupTabProps) {
  const hasActiveProcess = activeProcessJobId !== null;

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
              disabled={busyKey !== null}
              placeholder="Pilih bulan backup"
              className="min-w-[220px]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={loading || busyKey !== null}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Muat ulang
            </Button>
            <Button
              variant={hasActiveProcess ? "primary" : "outline"}
              size="sm"
              onClick={hasActiveProcess ? onOpenProcess : onOpenHistory}
              disabled={creatingBackup}
            >
              {creatingBackup || hasActiveProcess ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <History className="h-3.5 w-3.5" />
              )}
              {creatingBackup ? "Membuat Backup…" : hasActiveProcess ? "Lihat Proses" : "Riwayat Backup"}
              {!creatingBackup && !hasActiveProcess && jobsCount > 0 && (
                <span className="ml-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                  {jobsCount}
                </span>
              )}
            </Button>
          </div>

          <div className="ml-auto max-w-md rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
            Pekan kalender <b className="text-foreground">Senin–Minggu</b>, dipotong pada batas bulan. Hanya pengiriman{" "}
            <b className="text-foreground">COMPLETED</b> yang dapat diarsipkan; bukti online tetap aman sampai Anda
            menghapusnya setelah verifikasi.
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
                      {creating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileArchive className="h-3.5 w-3.5" />
                      )}
                      {creating ? "Membuat…" : "Buat Backup"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
