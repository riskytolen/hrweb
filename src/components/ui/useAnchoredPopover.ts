"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export interface AnchoredPopoverPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

interface UseAnchoredPopoverOptions {
  open: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
  panelRef: RefObject<HTMLElement | null>;
  minWidth?: number;
  maxWidth?: number;
  estimatedHeight?: number;
}

const INITIAL_POSITION: AnchoredPopoverPosition = {
  top: 0,
  left: 0,
  width: 300,
  maxHeight: 380,
};

/**
 * Menghitung posisi panel melayang di dalam viewport, mengikuti scroll/resize,
 * dan menutup panel saat klik di luar trigger maupun panel.
 */
export function useAnchoredPopover({
  open,
  onClose,
  triggerRef,
  panelRef,
  minWidth = 280,
  maxWidth = 340,
  estimatedHeight = 380,
}: UseAnchoredPopoverOptions) {
  const [position, setPosition] = useState<AnchoredPopoverPosition>(INITIAL_POSITION);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const availableWidth = Math.max(160, viewportWidth - 16);
    const width = Math.min(Math.max(rect.width, minWidth), maxWidth, availableWidth);
    const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));

    const cappedHeight = Math.max(180, Math.min(estimatedHeight, viewportHeight - 16));
    const spaceBelow = viewportHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openAbove = spaceBelow < cappedHeight && spaceAbove > spaceBelow;
    const availableHeight = openAbove ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(180, Math.min(cappedHeight, availableHeight));

    let top = openAbove ? rect.top - maxHeight - 6 : rect.bottom + 6;
    top = Math.max(8, Math.min(top, viewportHeight - maxHeight - 8));

    setPosition({ top, left, width, maxHeight });
  }, [estimatedHeight, maxWidth, minWidth, triggerRef]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    const handleViewportChange = () => updatePosition();
    const visualViewport = window.visualViewport;

    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    visualViewport?.addEventListener("resize", handleViewportChange);
    visualViewport?.addEventListener("scroll", handleViewportChange);

    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
      visualViewport?.removeEventListener("resize", handleViewportChange);
      visualViewport?.removeEventListener("scroll", handleViewportChange);
    };
  }, [open, panelRef, triggerRef, updatePosition]);

  return { position, updatePosition };
}
