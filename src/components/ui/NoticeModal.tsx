"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Check, CheckCircle2, X } from "lucide-react";
import Portal from "@/components/ui/Portal";
import Button from "@/components/ui/Button";

interface NoticeModalProps {
  title: string;
  message: ReactNode;
  onClose: () => void;
  badge?: string;
  actionLabel?: string;
}

export default function NoticeModal({
  title,
  message,
  onClose,
  badge = "Berhasil",
  actionLabel = "Mengerti",
}: NoticeModalProps) {
  const titleId = useId();
  const messageId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    actionRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [onClose]);

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={messageId}
          className="relative w-full max-w-sm animate-scale-in overflow-hidden rounded-[28px] border border-success/25 bg-card shadow-2xl shadow-slate-950/30"
        >
          <div className="h-1.5 bg-gradient-to-r from-emerald-400 via-success to-teal-500" />
          <div className="pointer-events-none absolute -right-12 -top-10 h-40 w-40 rounded-full bg-success/10 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-16 -left-14 h-40 w-40 rounded-full bg-primary/5 blur-2xl" />

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup notifikasi"
            className="absolute right-4 top-5 z-10 flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="relative px-6 pb-6 pt-8 text-center">
            <div className="relative mx-auto flex h-20 w-20 items-center justify-center">
              <span className="absolute inset-0 rotate-6 rounded-[24px] border border-success/20 bg-success/5" />
              <span className="absolute -right-3 -top-1 h-2 w-2 rounded-full bg-success/60" />
              <span className="absolute -left-4 bottom-2 h-1.5 w-1.5 rounded-full bg-primary/40" />
              <span className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 via-emerald-500 to-teal-600 text-white shadow-xl shadow-emerald-500/30">
                <Check className="h-8 w-8" strokeWidth={3} />
              </span>
            </div>

            <span className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-success-light px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-success">
              <CheckCircle2 className="h-3 w-3" /> {badge}
            </span>
            <h2 id={titleId} className="mt-2.5 text-xl font-bold tracking-tight text-foreground">
              {title}
            </h2>
            <p id={messageId} className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {message}
            </p>

            <Button
              ref={actionRef}
              type="button"
              variant="success"
              icon={Check}
              onClick={onClose}
              className="mt-6 w-full"
            >
              {actionLabel}
            </Button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
