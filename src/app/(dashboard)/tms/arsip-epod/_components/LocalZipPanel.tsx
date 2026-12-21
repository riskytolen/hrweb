"use client";

import { AlertTriangle, CheckCircle2, FileArchive, FolderOpen, Info, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/tms-epod-archive-shared";
import type { OpenedLocalZip } from "../_hooks/useLocalZipArchive";

interface LocalZipPanelProps {
  openedZips: OpenedLocalZip[];
  loading: boolean;
  error: string | null;
  expectedArchiveCount: number;
  matchedArchiveCount: number;
  onOpenFiles: (files: FileList | null) => void;
  onRemoveZip: (id: string) => void;
  onClearZips: () => void;
}

export default function LocalZipPanel({
  openedZips,
  loading,
  error,
  expectedArchiveCount,
  matchedArchiveCount,
  onOpenFiles,
  onRemoveZip,
  onClearZips,
}: LocalZipPanelProps) {
  const inputId = "archive-open-local-zip";
  const allMatched =
    expectedArchiveCount > 0 && matchedArchiveCount >= expectedArchiveCount;
  const someMatched = matchedArchiveCount > 0 && !allMatched;
  const openedButNoMatch = openedZips.length > 0 && expectedArchiveCount > 0 && matchedArchiveCount === 0;

  let summary = "Buka file ZIP backup yang tersimpan di komputer untuk menampilkan foto yang sudah diarsipkan.";
  let summaryTone = "text-muted-foreground";
  let SummaryIcon = Info;

  if (expectedArchiveCount === 0) {
    summary = openedZips.length > 0
      ? "ZIP terbuka, tetapi pengiriman ini tidak memiliki bukti arsip pada backup."
      : "Pengiriman ini tidak memiliki bukti yang terdaftar di arsip ZIP.";
  } else if (allMatched) {
    summary = `ZIP cocok — semua bukti arsip tersedia (${matchedArchiveCount}/${expectedArchiveCount}).`;
    summaryTone = "text-success";
    SummaryIcon = CheckCircle2;
  } else if (someMatched) {
    summary = `Sebagian cocok — ${matchedArchiveCount}/${expectedArchiveCount} bukti arsip ditemukan. Buka bagian ZIP lain untuk sisanya.`;
    summaryTone = "text-warning";
    SummaryIcon = Info;
  } else if (openedButNoMatch) {
    summary = "Tidak ada bukti pada pengiriman ini yang cocok dengan ZIP yang terbuka.";
    summaryTone = "text-warning";
    SummaryIcon = AlertTriangle;
  } else if (expectedArchiveCount > 0) {
    summary = `Masih ada ${expectedArchiveCount} bukti arsip. Buka ZIP lokal yang sesuai untuk menampilkannya.`;
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <FolderOpen className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-foreground">ZIP Lokal</h3>
              {openedZips.length > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                  {openedZips.length} ZIP terbuka
                </span>
              )}
            </div>
            <p className={cn("mt-1 flex items-start gap-1.5 text-[11px] leading-relaxed", summaryTone)}>
              <SummaryIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{summary}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {openedZips.length > 0 && (
            <button
              type="button"
              onClick={onClearZips}
              disabled={loading}
              className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              Lepaskan semua
            </button>
          )}
          <input
            id={inputId}
            type="file"
            accept=".zip,application/zip"
            multiple
            className="peer sr-only"
            disabled={loading}
            onChange={(event) => {
              const files = event.target.files;
              onOpenFiles(files);
              event.target.value = "";
            }}
          />
          <label
            htmlFor={inputId}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground transition-all hover:border-primary/30 hover:bg-muted peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30",
              loading && "pointer-events-none opacity-50",
            )}
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5" />}
            {loading ? "Membaca ZIP…" : "Buka ZIP Lokal"}
          </label>
        </div>
      </div>

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {openedZips.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {openedZips.map((zip) => (
            <div
              key={zip.id}
              className="flex items-start gap-2 rounded-xl border border-border/70 bg-muted/25 px-3 py-2"
            >
              <FileArchive className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="break-all font-mono text-[11px] leading-relaxed text-foreground">{zip.name}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                  <span>{zip.files.size} entri</span>
                  <span>· {formatBytes(zip.sizeBytes)}</span>
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 font-semibold",
                      zip.manifest ? "bg-success-light text-success" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {zip.manifest ? "Paket arsip" : "Tanpa manifest"}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRemoveZip(zip.id)}
                aria-label={`Lepaskan ${zip.name}`}
                title="Lepaskan ZIP dari memori"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
