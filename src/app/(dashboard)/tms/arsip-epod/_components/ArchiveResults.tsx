"use client";

import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import Button from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import ArchiveResultCard from "./ArchiveResultCard";
import type { SearchResult } from "./types";

interface ArchiveResultsProps {
  result: SearchResult | null;
  loading: boolean;
  error: string | null;
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
  onRetry: () => void;
  onOpen: (id: string) => void;
}

export default function ArchiveResults({
  result,
  loading,
  error,
  page,
  totalPages,
  onPage,
  onRetry,
  onOpen,
}: ArchiveResultsProps) {
  const startItem = result && result.total > 0 ? (page - 1) * result.limit + 1 : 0;
  const endItem = result ? Math.min(page * result.limit, result.total) : 0;

  return (
    <section className="space-y-3" aria-busy={loading}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-foreground">Hasil Pencarian</h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {loading && !result
              ? "Mencari arsip e-POD…"
              : result
                ? `${result.total} pengiriman ditemukan${result.total > 0 ? ` · menampilkan ${startItem}–${endItem}` : ""}`
                : "Cari berdasarkan tanggal operasional dan driver"}
          </p>
        </div>
        {loading && result && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">
            <Loader2 className="h-3 w-3 animate-spin" /> Memperbarui hasil…
          </span>
        )}
      </div>

      {error ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-danger/20 bg-danger/5 px-6 py-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-danger/10 text-danger">
            <AlertTriangle className="h-6 w-6" />
          </span>
          <h3 className="mt-4 text-sm font-bold text-foreground">Gagal mencari arsip</h3>
          <p className="mt-1 max-w-md break-words text-xs leading-relaxed text-muted-foreground">{error}</p>
          <Button size="sm" variant="outline" onClick={onRetry} disabled={loading} className="mt-4">
            <Search className="h-3.5 w-3.5" /> Coba lagi
          </Button>
        </div>
      ) : loading && !result ? (
        <div className="space-y-2.5" role="status" aria-live="polite">
          <span className="sr-only">Memuat hasil pencarian…</span>
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="animate-pulse rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-2">
                  <div className="h-4 w-48 rounded bg-muted" />
                  <div className="h-3.5 w-36 rounded bg-muted" />
                  <div className="h-3 w-52 rounded bg-muted" />
                </div>
                <div className="h-6 w-32 rounded-full bg-muted" />
              </div>
              <div className="mt-4 h-3 w-2/3 rounded bg-muted" />
            </div>
          ))}
        </div>
      ) : !result || result.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center shadow-sm">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Search className="h-6 w-6" />
          </span>
          <h3 className="mt-4 text-sm font-bold text-foreground">Tidak ada pengiriman yang cocok</h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            Coba perluas rentang tanggal, ubah status bukti, atau gunakan kata kunci yang berbeda.
          </p>
        </div>
      ) : (
        <>
          <div className={cn("space-y-2.5 transition-opacity", loading && "opacity-60")}>
            {result.items.map((item) => (
              <ArchiveResultCard key={item.id} item={item} onOpen={onOpen} />
            ))}
          </div>

          {result.total > result.limit && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground shadow-sm">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1 || loading}
                onClick={() => onPage(page - 1)}
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Sebelumnya
              </Button>
              <span className="tabular-nums">
                Halaman {page} / {totalPages}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages || loading}
                onClick={() => onPage(page + 1)}
              >
                Berikutnya <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
