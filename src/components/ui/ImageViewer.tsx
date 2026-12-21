"use client";

import { useEffect, useRef } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, ImageIcon, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { GalleryImageItem } from "@/components/ui/ImageGallery";

interface ImageViewerProps {
  titleId: string;
  item: GalleryImageItem;
  index: number;
  total: number;
  title: string;
  subtitle?: string;
  onBack: () => void;
  onClose?: () => void;
  onPrevious: () => void;
  onNext: () => void;
}

function sourceLabel(item: GalleryImageItem): string {
  if (item.caption) return item.caption;
  if (item.source === "local-zip") return "ZIP Lokal";
  if (item.source === "online") return "Online";
  return "Belum tersedia";
}

export default function ImageViewer({
  titleId,
  item,
  index,
  total,
  title,
  subtitle,
  onBack,
  onClose,
  onPrevious,
  onNext,
}: ImageViewerProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onPrevious();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onNext();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onPrevious, onNext]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-slate-950 text-slate-100">
      <header className="flex shrink-0 items-center gap-2 border-b border-white/10 px-3 py-3 sm:gap-3 sm:px-5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali ke detail"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/50"
        >
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Kembali ke Detail</span>
          <span className="sm:hidden">Detail</span>
        </button>
        <div className="min-w-0 flex-1">
          <h2 ref={headingRef} id={titleId} tabIndex={-1} className="truncate text-sm font-bold text-white outline-none">
            {title}
          </h2>
          {subtitle && <p className="truncate text-[11px] text-slate-400">{subtitle}</p>}
        </div>
        <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-slate-200">
          {index + 1} / {total}
        </span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup foto"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </header>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black/50 p-3 sm:p-6">
        {item.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.src}
            alt={item.alt}
            className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          />
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/5 px-6 py-8 text-center text-slate-300">
            <ImageIcon className="h-8 w-8 opacity-60" />
            <p className="text-sm font-semibold">Foto belum tersedia</p>
            <p className="max-w-xs text-xs text-slate-400">
              Buka ZIP lokal yang sesuai untuk menampilkan foto yang sudah diarsipkan.
            </p>
          </div>
        )}

        {total > 1 && (
          <>
            <button
              type="button"
              onClick={onPrevious}
              aria-label="Foto sebelumnya"
              className="absolute left-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-950/65 text-white backdrop-blur-sm transition-colors hover:bg-slate-900 sm:left-4"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Foto berikutnya"
              className="absolute right-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-950/65 text-white backdrop-blur-sm transition-colors hover:bg-slate-900 sm:right-4"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-2.5 text-[11px] text-slate-300 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
              item.source === "local-zip"
                ? "bg-emerald-500/20 text-emerald-200"
                : item.source === "online"
                  ? "bg-sky-500/20 text-sky-200"
                  : "bg-white/10 text-slate-200",
            )}
          >
            {sourceLabel(item)}
          </span>
          <span className="truncate">{item.alt}</span>
        </div>
        <span className="hidden text-slate-400 sm:inline">
          Gunakan ← → untuk berpindah foto · Esc untuk kembali
        </span>
      </footer>
    </div>
  );
}
