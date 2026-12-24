"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

interface ModalProps {
  children: ReactNode;
  onClose: () => void;
  onEscape?: () => void;
  /** Cegah penutupan lewat klik backdrop dan Escape, mis. selama proses berjalan. */
  closeDisabled?: boolean;
  labelledBy: string;
  describedBy?: string;
  panelClassName?: string;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Modal({
  children,
  onClose,
  onEscape,
  closeDisabled = false,
  labelledBy,
  describedBy,
  panelClassName,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const onEscapeRef = useRef(onEscape);
  const closeDisabledRef = useRef(closeDisabled);

  useEffect(() => {
    onCloseRef.current = onClose;
    onEscapeRef.current = onEscape;
    closeDisabledRef.current = closeDisabled;
  }, [onClose, onEscape, closeDisabled]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        if (closeDisabledRef.current) return;
        (onEscapeRef.current ?? onCloseRef.current)();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;

      const layerRoots = Array.from(
        document.querySelectorAll<HTMLElement>('[data-modal-layer="true"]'),
      ).filter((element) => element.getClientRects().length > 0);
      const roots = [dialogRef.current, ...layerRoots];
      const focusable = roots
        .flatMap((root) =>
          Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)),
        )
        .filter(
          (element, index, list) =>
            list.indexOf(element) === index &&
            (element.getClientRects().length > 0 || element === document.activeElement),
        );
      if (focusable.length === 0) {
        event.preventDefault();
        dialogRef.current.focus({ preventScroll: true });
        return;
      }

      const active = document.activeElement;
      const activeIndex = focusable.indexOf(active as HTMLElement);
      if (activeIndex === -1) {
        event.preventDefault();
        (event.shiftKey ? focusable[focusable.length - 1] : focusable[0]).focus();
        return;
      }
      if (event.shiftKey && activeIndex === 0) {
        event.preventDefault();
        focusable[focusable.length - 1].focus();
      } else if (!event.shiftKey && activeIndex === focusable.length - 1) {
        event.preventDefault();
        focusable[0].focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, []);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-sm sm:p-4"
      onMouseDown={(event) => {
        if (!closeDisabled && event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={cn(
          "relative flex max-h-[92dvh] w-full animate-scale-in flex-col overflow-hidden rounded-[28px] border bg-card text-foreground shadow-2xl shadow-slate-950/30 outline-none",
          panelClassName,
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
