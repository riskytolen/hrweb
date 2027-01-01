"use client";

import type { ReactNode, RefObject } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

interface ModalHeaderProps {
  titleId: string;
  titleRef?: RefObject<HTMLHeadingElement | null>;
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  icon?: ReactNode;
  leading?: ReactNode;
  actions?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  closeDisabled?: boolean;
  className?: string;
}

export default function ModalHeader({
  titleId,
  titleRef,
  eyebrow,
  title,
  description,
  badge,
  icon,
  leading,
  actions,
  onClose,
  closeLabel = "Tutup modal",
  closeDisabled = false,
  className,
}: ModalHeaderProps) {
  return (
    <header
      className={cn(
        "relative shrink-0 overflow-hidden border-b border-border/70 bg-card px-5 pb-4 pt-4 sm:px-6",
        className,
      )}
    >
      <div className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-primary/8 blur-2xl" />
      <div className="relative flex items-start gap-3">
        {leading ?? icon}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {eyebrow && (
              <p className="text-[10px] font-bold uppercase tracking-wider text-primary">{eyebrow}</p>
            )}
            {badge}
          </div>
          <h2
            ref={titleRef}
            id={titleId}
            tabIndex={-1}
            className="mt-1 text-lg font-bold leading-snug tracking-tight text-foreground outline-none sm:text-xl"
          >
            {title}
          </h2>
          {description && (
            <div className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{description}</div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              disabled={closeDisabled}
              aria-label={closeLabel}
              className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:pointer-events-none disabled:opacity-40 sm:h-8 sm:w-8"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
