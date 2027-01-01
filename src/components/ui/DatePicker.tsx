"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import CalendarPanel, { formatDateId, parseIsoDateParts } from "@/components/ui/CalendarPanel";
import { useAnchoredPopover } from "@/components/ui/useAnchoredPopover";

interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  minDate?: string;
  maxDate?: string;
  disabled?: boolean;
  hasError?: boolean;
  clearable?: boolean;
  compact?: boolean;
  id?: string;
  ariaLabel?: string;
}

export default function DatePicker({
  value,
  onChange,
  placeholder = "Pilih tanggal",
  className,
  minDate,
  maxDate,
  disabled = false,
  hasError = false,
  clearable = false,
  compact = false,
  id,
  ariaLabel,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const closePicker = useCallback(() => {
    setOpen(false);
  }, []);

  const { position, updatePosition } = useAnchoredPopover({
    open,
    onClose: closePicker,
    triggerRef,
    panelRef,
    minWidth: 304,
    maxWidth: 320,
    estimatedHeight: 390,
  });

  useEffect(() => {
    if (!disabled) return;
    // Tutup panel saat kontrol dinonaktifkan (mis. modal sedang menyimpan).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [disabled]);

  const hasValue = Boolean(parseIsoDateParts(value));

  const openPicker = () => {
    if (disabled) return;
    updatePosition();
    setOpen(true);
  };

  const closeAndFocus = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      closeAndFocus();
    }
  };

  const selectDate = (nextValue: string) => {
    onChange(nextValue);
    closeAndFocus();
  };

  return (
    <div
      className={cn("relative", className)}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openPicker();
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            openPicker();
          }
        }}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-has-error={hasError ? "true" : undefined}
        className={cn(
          "flex w-full items-center border text-left transition-all outline-none",
          compact
            ? "h-8 gap-1.5 rounded-md px-2 text-xs shadow-none"
            : "h-[42px] gap-2 rounded-xl px-3 text-sm shadow-sm",
          clearable && hasValue && (compact ? "pr-7" : "pr-9"),
          hasError
            ? compact
              ? "border-danger/70 bg-danger/[0.03] focus-visible:border-danger focus-visible:ring-2 focus-visible:ring-danger/10"
              : "border-danger/70 bg-danger/[0.03] focus-visible:border-danger focus-visible:ring-4 focus-visible:ring-danger/10"
            : disabled
              ? "border-border/70 bg-muted/40 opacity-60 shadow-none"
              : open
                ? compact
                  ? "border-primary bg-card ring-2 ring-primary/15"
                  : "border-primary bg-card ring-4 ring-primary/10"
                : compact
                  ? "border-border/80 bg-card hover:border-primary/40 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/15"
                  : "border-border/80 bg-card hover:border-primary/40 focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/10",
          disabled && "cursor-not-allowed",
          hasValue ? "text-foreground" : "text-muted-foreground/60",
        )}
      >
        <Calendar
          className={cn(
            "shrink-0",
            compact ? "h-3.5 w-3.5" : "h-4 w-4",
            hasError ? "text-danger" : open ? "text-primary" : "text-muted-foreground",
          )}
        />
        <span className="flex-1 truncate font-medium">{hasValue ? formatDateId(value) : placeholder}</span>
        <ChevronDown
          className={cn(
            "shrink-0 text-muted-foreground transition-transform duration-200",
            compact ? "h-3 w-3" : "h-4 w-4",
            open && "rotate-180 text-primary",
          )}
        />
      </button>

      {clearable && hasValue && !disabled && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Hapus tanggal"
          className={cn(
            "absolute top-1/2 flex -translate-y-1/2 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
            compact ? "right-1 h-5 w-5 rounded" : "right-2 h-7 w-7 rounded-lg",
          )}
        >
          <X className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
        </button>
      )}

      {open &&
        createPortal(
          <div
            ref={panelRef}
            data-modal-layer="true"
            role="dialog"
            aria-label="Pilih tanggal"
            onKeyDown={handleKeyDown}
            style={{
              top: position.top,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
            className="fixed z-[440] animate-scale-in overflow-y-auto rounded-2xl border border-border/70 bg-card/95 p-3.5 shadow-2xl shadow-slate-950/20 backdrop-blur-xl"
          >
            <CalendarPanel
              selectedDate={hasValue ? value : null}
              onSelectDate={selectDate}
              minDate={minDate}
              maxDate={maxDate}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}
