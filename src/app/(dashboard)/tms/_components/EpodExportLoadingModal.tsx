"use client";

import { useEffect, useId, useRef } from "react";
import { FileText, ShieldCheck } from "lucide-react";
import Portal from "@/components/ui/Portal";
import type { EpodExportProgress } from "@/lib/tms-epod-pdf";

interface EpodExportLoadingModalProps {
  open: boolean;
  taskLabel?: string | null;
  progress?: EpodExportProgress | null;
}

const DEFAULT_PROGRESS: EpodExportProgress = {
  percent: 6,
  label: "Menyiapkan laporan...",
};

/**
 * Modal blocking saat laporan PDF e-POD dibuat.
 *
 * Sengaja tidak memiliki tombol tutup: proses ekspor tidak dapat dibatalkan
 * di tengah jalan dan modal baru hilang setelah file selesai diunduh atau
 * gagal. Esc/Tab ditahan agar tidak menutup modal di belakangnya.
 */
export default function EpodExportLoadingModal({
  open,
  taskLabel,
  progress,
}: EpodExportLoadingModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const dialog = dialogRef.current;
    dialog?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
      }
      if (event.key === "Tab") dialog?.focus({ preventScroll: true });
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  if (!open) return null;

  const current = progress ?? DEFAULT_PROGRESS;
  const percent = Math.min(100, Math.max(0, Math.round(current.percent)));
  const safeLabel = current.label.trim() || DEFAULT_PROGRESS.label;

  return (
    <Portal>
      <div className="fixed inset-0 z-[1400] flex items-center justify-center p-4 sm:p-6">
        <div
          className="absolute inset-0 animate-fade-in bg-slate-950/65 backdrop-blur-[6px]"
          aria-hidden="true"
        />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-busy="true"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          tabIndex={-1}
          className="relative w-full max-w-[390px] animate-scale-in overflow-hidden rounded-[28px] border border-border bg-card text-foreground shadow-[0_28px_90px_-24px_rgba(2,6,23,0.65)] outline-none"
        >
          <div className="h-1 w-full bg-gradient-to-r from-blue-600 via-sky-400 to-cyan-300" />
          <div className="px-6 pb-6 pt-7 sm:px-7">
            <div className="mx-auto mb-5 flex h-24 w-24 items-center justify-center">
              <div className="relative flex h-24 w-24 items-center justify-center">
                <div
                  className="absolute inset-1 rounded-full bg-blue-500/15 blur-xl"
                  aria-hidden="true"
                />
                <div
                  className="absolute inset-0 animate-spin rounded-full border-[3px] border-slate-200/90 border-r-sky-400 border-t-blue-600 motion-reduce:animate-none dark:border-slate-700/80"
                  aria-hidden="true"
                />
                <div
                  className="absolute inset-[9px] animate-spin rounded-full border border-dashed border-blue-300/80 motion-reduce:animate-none"
                  style={{ animationDuration: "9s", animationDirection: "reverse" }}
                  aria-hidden="true"
                />
                <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-sky-500 text-white shadow-lg shadow-blue-600/25">
                  <FileText className="h-6 w-6" aria-hidden="true" />
                </div>
              </div>
            </div>

            <div className="text-center">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary/80">
                Laporan e-POD{taskLabel ? ` • ${taskLabel}` : ""}
              </p>
              <h2 id={titleId} className="mt-1.5 text-lg font-extrabold tracking-tight text-foreground">
                Menyiapkan PDF e-POD
              </h2>
              <p
                id={descriptionId}
                aria-live="polite"
                className="mt-1.5 min-h-4 text-xs leading-relaxed text-muted-foreground"
              >
                {safeLabel}
              </p>
            </div>

            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                <span>Progres ekspor</span>
                <span className="tabular-nums text-foreground">{percent}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Progres pembuatan PDF e-POD"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="h-2 overflow-hidden rounded-full bg-muted ring-1 ring-border/70"
              >
                <div
                  className="relative h-full overflow-hidden rounded-full bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-400 transition-[width] duration-500 ease-out"
                  style={{ width: `${percent}%` }}
                >
                  <span
                    className="epod-progress-shine absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-center gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>Mohon tunggu, jangan tutup halaman ini.</span>
            </div>
          </div>
        </div>
      </div>
    </Portal>
  );
}
