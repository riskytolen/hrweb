"use client";

import { useState } from "react";
import { ChevronDown, History, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import type { GalleryImageItem } from "@/components/ui/ImageGallery";
import EpodSubmissionCard, { type EpodSubmissionView } from "./EpodSubmissionCard";

export interface EpodStopSummary {
  id: string;
  sequence: number;
  stopType: string;
  pointName: string | null;
  address: string | null;
}

interface EpodSubmissionVersionsProps {
  submissions: EpodSubmissionView[];
  onSelectEvidence?: (item: GalleryImageItem) => void;
  emptyMessage?: string;
}

export function EpodSubmissionVersions({
  submissions,
  onSelectEvidence,
  emptyMessage = "Belum ada submission.",
}: EpodSubmissionVersionsProps) {
  const sorted = [...submissions].sort((a, b) => {
    if (a.submission.isCurrent !== b.submission.isCurrent) return a.submission.isCurrent ? -1 : 1;
    return b.submission.version - a.submission.version;
  });
  if (sorted.length === 0) {
    return <p className="text-xs text-muted-foreground">{emptyMessage}</p>;
  }
  const [primary, ...older] = sorted;

  return (
    <div className="space-y-2.5">
      <EpodSubmissionCard {...primary} onSelectEvidence={onSelectEvidence} />
      {older.length > 0 && (
        <details className="group rounded-2xl border border-border bg-muted/20">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              <History className="h-3.5 w-3.5" /> Riwayat Versi ({older.length})
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-2.5 border-t border-border/70 p-3">
            {older.map((item) => (
              <EpodSubmissionCard key={item.submission.id} {...item} onSelectEvidence={onSelectEvidence} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

interface EpodStopEvidenceProps {
  stop: EpodStopSummary;
  submissions: EpodSubmissionView[];
  onSelectEvidence?: (item: GalleryImageItem) => void;
  defaultOpen?: boolean;
}

export default function EpodStopEvidence({
  stop,
  submissions,
  onSelectEvidence,
  defaultOpen = false,
}: EpodStopEvidenceProps) {
  const [open, setOpen] = useState(defaultOpen);
  const photoCount = submissions.reduce((total, entry) => total + entry.photos.length, 0);
  const isLoading = stop.stopType === "LOADING";
  const isReturn = stop.stopType === "RETURN";
  const typeLabel = isLoading ? "Loading" : isReturn ? "Kembali ke awal" : "Pengantaran";
  const typeTone = isLoading
    ? "bg-primary/10 text-primary"
    : isReturn
      ? "bg-slate-500/10 text-slate-600"
      : "bg-success-light text-success";

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/30"
      >
        <span
          className={cn(
            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold",
            typeTone,
          )}
        >
          {stop.sequence}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                typeTone,
              )}
            >
              {typeLabel} #{stop.sequence}
            </span>
            <span className="text-sm font-bold leading-snug text-foreground">
              {stop.pointName || "Titik tanpa nama"}
            </span>
          </div>
          {stop.address && (
            <p className="mt-1 flex items-start gap-1 text-[11px] leading-relaxed text-muted-foreground">
              <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{stop.address}</span>
            </p>
          )}
          <p className="mt-1 text-[11px] text-muted-foreground">
            {submissions.length} versi · {photoCount} foto
          </p>
        </div>
        <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
        </span>
      </button>

      {open && (
        <div className="border-t border-border/70 bg-muted/15 p-3 sm:p-4">
          <EpodSubmissionVersions
            submissions={submissions}
            onSelectEvidence={onSelectEvidence}
            emptyMessage={
              isReturn
                ? "Titik kembali tidak memerlukan bukti e-POD."
                : "Belum ada submission untuk titik ini."
            }
          />
        </div>
      )}
    </section>
  );
}
