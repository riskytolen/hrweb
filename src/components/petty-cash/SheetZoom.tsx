"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import {
  PETTY_CASH_ZOOM_DEFAULT,
  PETTY_CASH_ZOOM_MAX,
  PETTY_CASH_ZOOM_MIN,
  PETTY_CASH_ZOOM_STORAGE_KEY,
  clampZoomPercent,
  fitZoomPercent,
  parseStoredZoom,
  pinchZoomPercent,
  wheelZoomFactor,
  type PettyCashSheetKey,
} from "@/lib/petty-cash-zoom";

const WHEEL_COMMIT_DELAY_MS = 180;
const WHEEL_LINE_HEIGHT_PX = 16;

export interface SheetZoomController {
  zoomPercent: number;
  viewportRef: RefObject<HTMLDivElement | null>;
  applyGestureZoom: (nextPercent: number) => void;
  commitGestureZoom: () => void;
}

/**
 * Mengelola tingkat zoom lembar Petty Cash. Tanpa preferensi tersimpan,
 * tampilan otomatis memakai mode pas layar agar tabel tidak terpotong.
 * Zoom manual dilakukan lewat gestur cubit (touch) atau Ctrl + wheel/cubit trackpad.
 */
export function useSheetZoom(activeSheet: PettyCashSheetKey): SheetZoomController {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(PETTY_CASH_ZOOM_DEFAULT);
  const [fitMode, setFitMode] = useState(false);
  const [preferenceReady, setPreferenceReady] = useState(false);
  const zoomRef = useRef<number>(PETTY_CASH_ZOOM_DEFAULT);
  const manualRef = useRef(false);

  useLayoutEffect(() => {
    zoomRef.current = zoomPercent;
  }, [zoomPercent]);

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
      manualRef.current = true;
      zoomRef.current = stored;
      setZoomPercent(stored);
      setFitMode(false);
    } else {
      manualRef.current = false;
      setFitMode(true);
    }
    setPreferenceReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const applyFit = useCallback(() => {
    const element = viewportRef.current;
    if (!element) return;
    const next = fitZoomPercent(element.clientWidth, activeSheet);
    zoomRef.current = next;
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

  const applyGestureZoom = useCallback((nextPercent: number) => {
    const clamped = clampZoomPercent(nextPercent);
    manualRef.current = true;
    zoomRef.current = clamped;
    setFitMode(false);
    setZoomPercent((current) => (current === clamped ? current : clamped));
  }, []);

  const commitGestureZoom = useCallback(() => {
    if (!manualRef.current) return;
    try {
      window.localStorage.setItem(
        PETTY_CASH_ZOOM_STORAGE_KEY,
        String(clampZoomPercent(zoomRef.current)),
      );
    } catch {
      // Penyimpanan preferensi opsional; abaikan jika tidak tersedia.
    }
  }, []);

  return {
    zoomPercent,
    viewportRef,
    applyGestureZoom,
    commitGestureZoom,
  };
}

interface SheetZoomViewportProps {
  viewportRef: RefObject<HTMLDivElement | null>;
  zoomPercent: number;
  enabled?: boolean;
  onZoomChange: (nextPercent: number) => void;
  onZoomCommit: () => void;
  children: ReactNode;
}

interface PinchGestureState {
  firstTouchId: number;
  secondTouchId: number;
  startDistance: number;
  startZoom: number;
  lastRequestedZoom: number;
  pendingZoom: number | null;
  rafId: number | null;
}

interface ZoomAnchorState {
  scrollEl: HTMLElement;
  anchorX: number;
  anchorY: number;
  contentX: number;
  contentY: number;
  /** Pertahankan titik jangkar selama gestur cubit aktif; wheel hanya sekali pakai. */
  persistent: boolean;
}

function distanceBetweenTouches(first: Touch, second: Touch): number {
  return Math.hypot(
    second.clientX - first.clientX,
    second.clientY - first.clientY,
  );
}

function findTouchById(
  touches: TouchList,
  identifier: number,
): Touch | null {
  for (let index = 0; index < touches.length; index += 1) {
    const touch = touches.item(index);
    if (touch && touch.identifier === identifier) return touch;
  }
  return null;
}

function findScrollableAncestor(
  target: EventTarget | null,
  boundary: HTMLElement,
): HTMLElement | null {
  let node: Element | null =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;
  while (node && node !== boundary) {
    const style = window.getComputedStyle(node);
    const scrollableX = style.overflowX === "auto" || style.overflowX === "scroll";
    const scrollableY = style.overflowY === "auto" || style.overflowY === "scroll";
    if (scrollableX || scrollableY) return node as HTMLElement;
    node = node.parentElement;
  }
  return null;
}

function captureAnchor(
  scrollEl: HTMLElement | null,
  anchorX: number,
  anchorY: number,
  scale: number,
  persistent: boolean,
): ZoomAnchorState | null {
  if (!scrollEl) return null;
  const safeScale = scale > 0 ? scale : 1;
  const rect = scrollEl.getBoundingClientRect();
  return {
    scrollEl,
    anchorX,
    anchorY,
    contentX: scrollEl.scrollLeft + (anchorX - rect.left) / safeScale,
    contentY: scrollEl.scrollTop + (anchorY - rect.top) / safeScale,
    persistent,
  };
}

/**
 * Membungkus isi lembar dengan CSS zoom. Cubit dua jari dan Ctrl + wheel
 * mengubah zoom lembar saja tanpa memperbesar halaman, dengan titik jangkar
 * di tengah jari/kursor agar isi tidak melompat.
 */
export function SheetZoomViewport({
  viewportRef,
  zoomPercent,
  enabled = true,
  onZoomChange,
  onZoomCommit,
  children,
}: SheetZoomViewportProps) {
  const pinchRef = useRef<PinchGestureState | null>(null);
  const anchorRef = useRef<ZoomAnchorState | null>(null);
  const zoomPercentRef = useRef(zoomPercent);
  const enabledRef = useRef(enabled);
  const onZoomChangeRef = useRef(onZoomChange);
  const onZoomCommitRef = useRef(onZoomCommit);

  useLayoutEffect(() => {
    enabledRef.current = enabled;
    onZoomChangeRef.current = onZoomChange;
    onZoomCommitRef.current = onZoomCommit;
  });

  useLayoutEffect(() => {
    zoomPercentRef.current = zoomPercent;
    const anchor = anchorRef.current;
    if (!anchor) return;
    if (!enabled || !anchor.scrollEl.isConnected) {
      anchorRef.current = null;
      return;
    }
    const scale = clampZoomPercent(zoomPercent) / 100;
    if (scale <= 0) return;
    const rect = anchor.scrollEl.getBoundingClientRect();
    anchor.scrollEl.scrollLeft =
      anchor.contentX - (anchor.anchorX - rect.left) / scale;
    anchor.scrollEl.scrollTop =
      anchor.contentY - (anchor.anchorY - rect.top) / scale;
    if (!anchor.persistent) anchorRef.current = null;
  }, [enabled, zoomPercent]);

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;

    let wheelCommitTimer: number | null = null;
    let wheelRawZoom: number | null = null;

    const clearWheelSession = (commit: boolean) => {
      if (wheelCommitTimer != null) {
        window.clearTimeout(wheelCommitTimer);
        wheelCommitTimer = null;
      }
      wheelRawZoom = null;
      if (commit) onZoomCommitRef.current();
    };

    const finishPinch = (applyPending: boolean) => {
      const pinch = pinchRef.current;
      if (!pinch) return;
      pinchRef.current = null;
      if (pinch.rafId != null) {
        window.cancelAnimationFrame(pinch.rafId);
        pinch.rafId = null;
      }
      const pending = pinch.pendingZoom;
      pinch.pendingZoom = null;
      if (
        applyPending &&
        pending != null &&
        pending !== pinch.lastRequestedZoom
      ) {
        pinch.lastRequestedZoom = pending;
        const anchor = anchorRef.current;
        if (anchor) anchor.persistent = false;
        onZoomChangeRef.current(pending);
      } else {
        anchorRef.current = null;
      }
      onZoomCommitRef.current();
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (!enabledRef.current) return;
      if (pinchRef.current || event.touches.length < 2) return;
      const first = event.touches.item(0);
      const second = event.touches.item(1);
      if (!first || !second) return;
      const startDistance = distanceBetweenTouches(first, second);
      if (startDistance <= 0) return;

      clearWheelSession(true);
      const startZoom = clampZoomPercent(zoomPercentRef.current);
      pinchRef.current = {
        firstTouchId: first.identifier,
        secondTouchId: second.identifier,
        startDistance,
        startZoom,
        lastRequestedZoom: startZoom,
        pendingZoom: null,
        rafId: null,
      };

      const anchorX = (first.clientX + second.clientX) / 2;
      const anchorY = (first.clientY + second.clientY) / 2;
      anchorRef.current = captureAnchor(
        findScrollableAncestor(event.target, element),
        anchorX,
        anchorY,
        startZoom / 100,
        true,
      );
    };

    const handleTouchMove = (event: TouchEvent) => {
      const pinch = pinchRef.current;
      if (!pinch) return;
      if (event.touches.length < 2) return;
      if (!enabledRef.current) {
        finishPinch(false);
        return;
      }
      const first = findTouchById(event.touches, pinch.firstTouchId);
      const second = findTouchById(event.touches, pinch.secondTouchId);
      if (!first || !second) {
        finishPinch(true);
        return;
      }
      if (event.cancelable) event.preventDefault();

      const nextZoom = pinchZoomPercent(
        pinch.startZoom,
        pinch.startDistance,
        distanceBetweenTouches(first, second),
      );
      pinch.pendingZoom = nextZoom;
      if (pinch.rafId != null) return;
      pinch.rafId = window.requestAnimationFrame(() => {
        const active = pinchRef.current;
        if (!active) return;
        active.rafId = null;
        const pending = active.pendingZoom;
        active.pendingZoom = null;
        if (pending == null || pending === active.lastRequestedZoom) return;
        active.lastRequestedZoom = pending;
        onZoomChangeRef.current(pending);
      });
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (!pinchRef.current) return;
      if (event.type === "touchcancel" || event.touches.length < 2) {
        finishPinch(event.type !== "touchcancel");
      }
    };

    const handleWheel = (event: WheelEvent) => {
      if (!enabledRef.current || !event.ctrlKey) return;
      event.preventDefault();
      if (event.deltaY === 0 || pinchRef.current) return;

      const pageHeight = window.innerHeight || 800;
      const delta =
        event.deltaMode === 1
          ? event.deltaY * WHEEL_LINE_HEIGHT_PX
          : event.deltaMode === 2
            ? event.deltaY * pageHeight
            : event.deltaY;
      const baseZoom = wheelRawZoom ?? zoomPercentRef.current;
      const rawNext = Math.min(
        PETTY_CASH_ZOOM_MAX,
        Math.max(PETTY_CASH_ZOOM_MIN, baseZoom * wheelZoomFactor(delta)),
      );
      wheelRawZoom = rawNext;
      const nextZoom = Math.round(rawNext);
      if (nextZoom !== zoomPercentRef.current) {
        anchorRef.current = captureAnchor(
          findScrollableAncestor(event.target, element),
          event.clientX,
          event.clientY,
          zoomPercentRef.current / 100,
          false,
        );
        onZoomChangeRef.current(nextZoom);
      }
      if (wheelCommitTimer != null) {
        window.clearTimeout(wheelCommitTimer);
      }
      wheelCommitTimer = window.setTimeout(() => {
        wheelCommitTimer = null;
        wheelRawZoom = null;
        onZoomCommitRef.current();
      }, WHEEL_COMMIT_DELAY_MS);
    };

    element.addEventListener("touchstart", handleTouchStart, { passive: true });
    element.addEventListener("touchmove", handleTouchMove, { passive: false });
    element.addEventListener("touchend", handleTouchEnd, { passive: true });
    element.addEventListener("touchcancel", handleTouchEnd, { passive: true });
    element.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      element.removeEventListener("touchstart", handleTouchStart);
      element.removeEventListener("touchmove", handleTouchMove);
      element.removeEventListener("touchend", handleTouchEnd);
      element.removeEventListener("touchcancel", handleTouchEnd);
      element.removeEventListener("wheel", handleWheel);
      const hadWheelSession = wheelCommitTimer != null;
      const pinch = pinchRef.current;
      if (pinch?.rafId != null) window.cancelAnimationFrame(pinch.rafId);
      pinchRef.current = null;
      anchorRef.current = null;
      clearWheelSession(hadWheelSession);
    };
  }, [viewportRef]);

  const scale = clampZoomPercent(zoomPercent) / 100;
  const innerStyle: CSSProperties | undefined = enabled
    ? { zoom: scale }
    : undefined;

  return (
    <div
      ref={viewportRef}
      className="relative overflow-hidden bg-card"
      style={{ touchAction: "pan-x pan-y" }}
    >
      <div style={innerStyle}>{children}</div>
    </div>
  );
}
