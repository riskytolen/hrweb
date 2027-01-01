"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  PETTY_CASH_ZOOM_DEFAULT,
  PETTY_CASH_ZOOM_MAX,
  PETTY_CASH_ZOOM_MIN,
  PETTY_CASH_ZOOM_STORAGE_KEY,
  clampZoomPercent,
  fitZoomPercent,
  nextZoomInPercent,
  nextZoomOutPercent,
  parseStoredZoom,
  type PettyCashSheetKey,
} from "@/lib/petty-cash-zoom";

export interface SheetZoomController {
  zoomPercent: number;
  fitMode: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  fitToWidth: () => void;
}

/**
 * Mengelola tingkat zoom lembar Petty Cash. Tanpa preferensi tersimpan,
 * tampilan otomatis memakai mode "Pas layar" agar tabel tidak terpotong.
 */
export function useSheetZoom(activeSheet: PettyCashSheetKey): SheetZoomController {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(PETTY_CASH_ZOOM_DEFAULT);
  const [fitMode, setFitMode] = useState(false);
  const [preferenceReady, setPreferenceReady] = useState(false);

  useEffect(() => {
    let stored: number | null = null;
    try {
      stored = parseStoredZoom(
        window.localStorage.getItem(PETTY_CASH_ZOOM_STORAGE_KEY),
      );
    } catch {
      stored = null;
    }
    /* eslint-disable react-hooks/set-state-in-effect */
    if (stored !== null) {
      setZoomPercent(stored);
      setFitMode(false);
    } else {
      setFitMode(true);
    }
    setPreferenceReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const applyFit = useCallback(() => {
    const element = viewportRef.current;
    if (!element) return;
    const next = fitZoomPercent(element.clientWidth, activeSheet);
    setZoomPercent((current) => (current === next ? current : next));
  }, [activeSheet]);

  useEffect(() => {
    if (!preferenceReady || !fitMode) return;
    const element = viewportRef.current;
    if (!element) return;

    applyFit();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", applyFit);
      return () => window.removeEventListener("resize", applyFit);
    }
    const observer = new ResizeObserver(applyFit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [applyFit, fitMode, preferenceReady]);

  const setManualZoom = useCallback((next: number) => {
    const clamped = clampZoomPercent(next);
    setFitMode(false);
    setZoomPercent(clamped);
    try {
      window.localStorage.setItem(PETTY_CASH_ZOOM_STORAGE_KEY, String(clamped));
    } catch {
      // Penyimpanan preferensi opsional; abaikan jika tidak tersedia.
    }
  }, []);

  const zoomIn = useCallback(() => {
    setManualZoom(nextZoomInPercent(zoomPercent));
  }, [setManualZoom, zoomPercent]);

  const zoomOut = useCallback(() => {
    setManualZoom(nextZoomOutPercent(zoomPercent));
  }, [setManualZoom, zoomPercent]);

  const resetZoom = useCallback(() => {
    setManualZoom(PETTY_CASH_ZOOM_DEFAULT);
  }, [setManualZoom]);

  const fitToWidth = useCallback(() => {
    setFitMode(true);
    try {
      window.localStorage.removeItem(PETTY_CASH_ZOOM_STORAGE_KEY);
    } catch {
      // Abaikan bila storage tidak tersedia.
    }
    const element = viewportRef.current;
    if (!element) return;
    const next = fitZoomPercent(element.clientWidth, activeSheet);
    setZoomPercent((current) => (current === next ? current : next));
  }, [activeSheet]);

  return {
    zoomPercent,
    fitMode,
    viewportRef,
    zoomIn,
    zoomOut,
    resetZoom,
    fitToWidth,
  };
}

interface SheetZoomControlsProps {
  zoomPercent: number;
  fitMode: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  onFit: () => void;
}

export function SheetZoomControls({
  zoomPercent,
  fitMode,
  onZoomIn,
  onZoomOut,
  onReset,
  onFit,
}: SheetZoomControlsProps) {
  const atMin = zoomPercent <= PETTY_CASH_ZOOM_MIN;
  const atMax = zoomPercent >= PETTY_CASH_ZOOM_MAX;

  return (
    <div
      role="group"
      aria-label="Zoom tampilan lembar kerja"
      className="inline-flex h-10 shrink-0 items-center overflow-hidden rounded-md border border-slate-300 bg-card text-foreground lg:h-8 dark:border-slate-700"
    >
      <button
        type="button"
        onClick={onZoomOut}
        disabled={atMin}
        title="Perkecil tampilan"
        aria-label="Perkecil tampilan"
        className="inline-flex h-full w-10 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35 lg:w-8"
      >
        <ZoomOut className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
      </button>
      <button
        type="button"
        onClick={onReset}
        title="Reset zoom ke 100%"
        aria-label={`Zoom ${zoomPercent} persen. Reset ke 100 persen`}
        className="inline-flex h-full min-w-[50px] items-center justify-center border-x border-slate-300 px-1.5 font-mono text-[11px] font-semibold tabular-nums transition-colors hover:bg-muted lg:min-w-[44px] dark:border-slate-700"
      >
        {zoomPercent}%
      </button>
      <button
        type="button"
        onClick={onZoomIn}
        disabled={atMax}
        title="Perbesar tampilan"
        aria-label="Perbesar tampilan"
        className="inline-flex h-full w-10 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35 lg:w-8"
      >
        <ZoomIn className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
      </button>
      <button
        type="button"
        onClick={onFit}
        aria-pressed={fitMode}
        title="Sesuaikan lebar tabel dengan layar"
        className={cn(
          "inline-flex h-full items-center gap-1.5 border-l border-slate-300 px-2.5 text-[10.5px] font-semibold transition-colors lg:px-2 dark:border-slate-700",
          fitMode
            ? "bg-primary/10 text-primary"
            : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <Maximize2 className="h-3.5 w-3.5 shrink-0" />
        Pas layar
      </button>
    </div>
  );
}

interface SheetZoomViewportProps {
  viewportRef: RefObject<HTMLDivElement | null>;
  zoomPercent: number;
  enabled?: boolean;
  children: ReactNode;
}

/**
 * Membungkus isi lembar dengan CSS zoom. Dengan `zoom` pada wadah, elemen
 * berlebar 100% otomatis mendapat ruang tata letak / skala sehingga tetap
 * mengisi lebar visual wadah, sementara tabel bisa dipaskan tanpa terpotong.
 */
export function SheetZoomViewport({
  viewportRef,
  zoomPercent,
  enabled = true,
  children,
}: SheetZoomViewportProps) {
  const scale = clampZoomPercent(zoomPercent) / 100;
  const innerStyle: CSSProperties | undefined = enabled
    ? { zoom: scale }
    : undefined;

  return (
    <div ref={viewportRef} className="relative overflow-hidden bg-card">
      <div style={innerStyle}>{children}</div>
    </div>
  );
}
