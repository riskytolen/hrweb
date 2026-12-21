"use client";

import { ImageIcon, ZoomIn } from "lucide-react";
import { cn } from "@/lib/utils";

export type GalleryItemSource = "online" | "local-zip";
export type GalleryItemAvailability = "ready" | "missing" | "error";

export interface GalleryImageItem {
  id: string;
  src: string | null;
  alt: string;
  kind?: "photo" | "signature";
  source?: GalleryItemSource;
  availability?: GalleryItemAvailability;
  caption?: string;
}

interface ImageGalleryProps {
  items: GalleryImageItem[];
  onSelect?: (item: GalleryImageItem, index: number) => void;
  columnsClassName?: string;
  emptyMessage?: string;
}

function resolveCaption(item: GalleryImageItem): string | null {
  if (item.caption) return item.caption;
  if (item.source === "local-zip") return "ZIP Lokal";
  if (item.source === "online") return "Online";
  if (item.availability === "missing") return "Belum tersedia";
  return null;
}

function MissingLabel(item: GalleryImageItem): string {
  if (item.caption) return item.caption;
  if (item.source === "local-zip") return "Butuh ZIP Lokal";
  if (item.availability === "error") return "Gagal dimuat";
  return "Belum tersedia";
}

export default function ImageGallery({
  items,
  onSelect,
  columnsClassName = "grid-cols-2 sm:grid-cols-3 md:grid-cols-4",
  emptyMessage,
}: ImageGalleryProps) {
  if (items.length === 0) {
    return emptyMessage ? <p className="text-[11px] text-muted-foreground">{emptyMessage}</p> : null;
  }

  return (
    <div className={cn("grid gap-2.5", columnsClassName)}>
      {items.map((item, index) => {
        const caption = resolveCaption(item);
        const isSignature = item.kind === "signature";
        const interactive = Boolean(item.src && onSelect);
        const frameClass = cn(
          "group relative block w-full overflow-hidden rounded-xl border border-border transition-all",
          isSignature ? "aspect-[2.2/1] bg-white" : "aspect-square bg-muted",
          interactive && "cursor-zoom-in hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30",
        );

        const content = (
          <>
            {item.src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.src}
                alt={item.alt}
                className={cn(
                  "h-full w-full",
                  isSignature ? "object-contain p-1" : "object-cover transition-transform duration-300 group-hover:scale-[1.03]",
                )}
                loading="lazy"
              />
            ) : (
              <span className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-center text-muted-foreground">
                <ImageIcon className={isSignature ? "h-5 w-5" : "h-5 w-5"} />
                <span className="text-[10px] font-medium leading-tight">{MissingLabel(item)}</span>
              </span>
            )}

            {item.src && interactive && (
              <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-slate-950/60 text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
                <ZoomIn className="h-3.5 w-3.5" />
              </span>
            )}

            {item.src && caption && (
              <span className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-start bg-gradient-to-t from-slate-950/70 via-slate-950/20 to-transparent p-1.5 pt-5">
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[9px] font-semibold leading-none backdrop-blur-sm",
                    item.source === "local-zip"
                      ? "bg-emerald-950/75 text-emerald-100"
                      : item.source === "online"
                        ? "bg-sky-950/75 text-sky-100"
                        : "bg-slate-900/75 text-slate-100",
                  )}
                >
                  {caption}
                </span>
              </span>
            )}
          </>
        );

        if (interactive) {
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect?.(item, index)}
              aria-label={`Perbesar ${item.alt}`}
              className={frameClass}
            >
              {content}
            </button>
          );
        }

        return (
          <div key={item.id} className={frameClass}>
            {content}
          </div>
        );
      })}
    </div>
  );
}
