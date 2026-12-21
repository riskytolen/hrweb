"use client";

import { Archive, CalendarDays, ChevronRight, MapPin, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatBytes, formatDateId } from "@/lib/tms-epod-archive-shared";
import type { SearchItem } from "./types";

function statusBadgeClass(status: string): string {
  const normalized = status.toUpperCase();
  if (normalized === "COMPLETED") return "bg-success-light text-success";
  if (normalized === "CANCELLED") return "bg-danger-light text-danger";
  return "bg-muted text-muted-foreground";
}

interface ArchiveResultCardProps {
  item: SearchItem;
  onOpen: (id: string) => void;
}

export default function ArchiveResultCard({ item, onOpen }: ArchiveResultCardProps) {
  const person = item.assignedName || item.vendorDriverName || "Petugas belum diisi";

  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      className="group block w-full rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-all hover:border-primary/40 hover:bg-primary/[0.02] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-bold text-primary">{item.taskNumber || item.taskId}</span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-bold",
                statusBadgeClass(item.status),
              )}
            >
              {item.status}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
              <CalendarDays className="h-3 w-3" /> {formatDateId(item.operationalDate)}
            </span>
          </div>
          <p className="mt-1.5 text-sm font-semibold text-foreground">
            {person}
            {item.assignedRoleLabel ? ` · ${item.assignedRoleLabel}` : ""}
          </p>
          {item.licensePlate && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Truck className="h-3.5 w-3.5" /> {item.licensePlate}
            </p>
          )}
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          <div className="flex flex-wrap gap-1.5">
            {item.evidenceOnline > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-success-light px-2.5 py-1 text-[10px] font-bold text-success">
                <span className="h-1.5 w-1.5 rounded-full bg-success" /> {item.evidenceOnline} online
              </span>
            )}
            {item.evidenceArchived > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-light px-2.5 py-1 text-[10px] font-bold text-warning">
                <span className="h-1.5 w-1.5 rounded-full bg-warning" /> {item.evidenceArchived} diarsipkan
              </span>
            )}
            {item.evidenceTotal === 0 && (
              <span className="rounded-full bg-muted px-2.5 py-1 text-[10px] font-bold text-muted-foreground">
                Tanpa bukti
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary transition-all group-hover:gap-1.5">
            Lihat Detail &amp; Foto <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
        <span className="flex min-w-0 flex-1 items-start gap-1.5">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="line-clamp-2">
            {item.destinations.length > 0 ? item.destinations.join(", ") : "Tanpa nama tujuan"}
          </span>
        </span>
        <span className="shrink-0">{item.stopCount} titik</span>
        <span className="shrink-0">· {item.submissionCount} versi</span>
        <span className="shrink-0">· {formatBytes(item.bytesTotal)}</span>
        {item.archiveParts.length > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1">
            <Archive className="h-3 w-3" /> {item.archiveParts.length} bagian ZIP
          </span>
        )}
      </div>
    </button>
  );
}
