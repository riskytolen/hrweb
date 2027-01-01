"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import CalendarPanel, {
  formatDateId,
  parseIsoDateParts,
} from "@/components/ui/CalendarPanel";
import { useAnchoredPopover } from "@/components/ui/useAnchoredPopover";
import { formatLedgerDate } from "@/lib/petty-cash";

interface SheetDatePickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  variant?: "filter" | "cell";
  minDate?: string;
  maxDate?: string;
  disabled?: boolean;
  hasError?: boolean;
  clearable?: boolean;
  className?: string;
  ariaLabel?: string;
  dataGridField?: string;
  id?: string;
  onFocus?: () => void;
}

export default function SheetDatePicker({
  value,
  onChange,
  placeholder = "Pilih tanggal",
  variant = "filter",
  minDate,
  maxDate,
  disabled = false,
  hasError = false,
  clearable = false,
  className,
  ariaLabel,
  dataGridField,
  id,
  onFocus,
}: SheetDatePickerProps) {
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
    maxWidth: 312,
    estimatedHeight: 390,
  });

  useEffect(() => {
    if (!disabled) return;
    // Tutup panel saat kontrol dinonaktifkan (mis. baris sedang disimpan).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const hasValue = Boolean(parseIsoDateParts(value));
  const showClear = clearable && hasValue && !disabled;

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

  const filterTriggerClass = cn(
    "flex h-8 w-full items-center gap-1.5 rounded-md border bg-card px-2 text-left text-[11px] font-medium shadow-none outline-none transition-all",
    clearable && hasValue ? "pr-7" : "",
    disabled
      ? "cursor-not-allowed border-border/70 bg-muted/40 text-muted-foreground opacity-55"
      : hasError
        ? open
          ? "border-danger bg-danger/[0.03] ring-2 ring-danger/10"
          : "border-danger/70 bg-danger/[0.03] hover:border-danger"
        : open
          ? "border-primary bg-card ring-2 ring-primary/15"
          : "border-border/80 hover:border-primary/40 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/15",
    hasValue ? "text-foreground" : "text-muted-foreground/65",
  );

  const cellTriggerClass = cn(
    "flex h-9 w-full items-center gap-1.5 bg-transparent px-2 text-left outline-none transition-colors",
    "hover:bg-primary/[0.025] focus-visible:bg-primary/[0.035]",
    open && "bg-primary/[0.04]",
    hasError && "bg-danger/[0.055] ring-2 ring-inset ring-danger/65",
    disabled && "cursor-not-allowed text-muted-foreground/55",
    hasValue ? "font-mono text-[10.5px]" : "text-[10.5px]",
  );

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
        data-grid-field={dataGridField}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={hasValue ? formatDateId(value) : undefined}
        data-has-error={hasError ? "true" : undefined}
        onFocus={onFocus}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            openPicker();
          }
        }}
        onKeyDown={(event) => {
          if (
            !open &&
            (event.key === "ArrowDown" ||
              (variant === "filter" && event.key === "Enter") ||
              event.key === " ")
          ) {
            event.preventDefault();
            event.stopPropagation();
            openPicker();
          }
        }}
        className={variant === "cell" ? cellTriggerClass : filterTriggerClass}
      >
        {variant === "filter" ? (
          <>
            <CalendarDays
              className={cn(
                "h-3.5 w-3.5 shrink-0",
                hasError
                  ? "text-danger"
                  : open
                    ? "text-primary"
                    : "text-muted-foreground",
              )}
            />
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                hasValue ? "font-medium text-foreground" : "text-muted-foreground/65",
              )}
            >
              {hasValue ? formatDateId(value, true) : placeholder}
            </span>
            {!showClear && (
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
                  open && "rotate-180 text-primary",
                )}
              />
            )}
          </>
        ) : (
          <>
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                hasValue ? "text-foreground" : "text-muted-foreground/60",
              )}
            >
              {hasValue ? formatLedgerDate(value) : placeholder}
            </span>
            <CalendarDays
              className={cn(
                "h-3 w-3 shrink-0 transition-colors",
                hasError
                  ? "text-danger"
                  : open
                    ? "text-primary"
                    : "text-muted-foreground",
              )}
            />
          </>
        )}
      </button>

      {showClear && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Hapus tanggal"
          className={cn(
            "absolute top-1/2 flex -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
            variant === "cell" ? "right-1 h-6 w-6" : "right-1 h-5 w-5",
          )}
        >
          <X className={variant === "cell" ? "h-3.5 w-3.5" : "h-3 w-3"} />
        </button>
      )}

      {open &&
        createPortal(
          <div
            ref={panelRef}
            data-modal-layer="true"
            role="dialog"
            aria-label="Pilih tanggal"
            tabIndex={-1}
            style={{
              top: position.top,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
            className={cn(
              "fixed z-[440] animate-scale-in overflow-y-auto rounded-xl border border-slate-300/90 bg-card p-3 shadow-2xl shadow-slate-950/20 outline-none ring-1 ring-black/[0.02]",
              "dark:border-slate-700",
            )}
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
