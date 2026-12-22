"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, Check, ChevronDown, Clock, Minus, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import CalendarPanel, {
  formatDateId,
  parseIsoDateParts,
  todayIsoDate,
} from "@/components/ui/CalendarPanel";
import { useAnchoredPopover } from "@/components/ui/useAnchoredPopover";

interface DateTimeParts {
  date: string;
  hour: number;
  minute: number;
}

interface DateTimePickerProps {
  /** Format lokal: YYYY-MM-DDTHH:mm */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  minDate?: string;
  maxDate?: string;
  disabled?: boolean;
  hasError?: boolean;
  clearable?: boolean;
  id?: string;
  ariaLabel?: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatDateTimeValue(date: string, hour: number, minute: number): string {
  return `${date}T${pad2(hour)}:${pad2(minute)}`;
}

export function parseDateTimeValue(value?: string | null): DateTimeParts | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value ?? "");
  if (!match) return null;
  if (!parseIsoDateParts(match[1])) return null;
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { date: match[1], hour, minute };
}

interface TimeUnitInputProps {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  onStep: (delta: number) => void;
}

function TimeUnitInput({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
  onStep,
}: TimeUnitInputProps) {
  const [text, setText] = useState(pad2(value));
  const [previousValue, setPreviousValue] = useState(value);

  if (previousValue !== value) {
    setPreviousValue(value);
    setText(pad2(value));
  }

  const commit = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) {
      setText(pad2(value));
      return;
    }
    const next = Math.min(max, Math.max(min, parsed));
    onChange(next);
    setText(pad2(next));
  };

  return (
    <div className="flex flex-col items-center gap-1.5">
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <div className="flex items-center overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/10">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onStep(-1)}
          aria-label={`Kurangi ${label.toLowerCase()}`}
          className="flex h-9 w-8 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <input
          type="text"
          inputMode="numeric"
          maxLength={2}
          value={text}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, "").slice(0, 2);
            setText(digits);
            if (digits.length === 2) {
              const parsed = Number.parseInt(digits, 10);
              if (parsed >= min && parsed <= max) onChange(parsed);
            }
          }}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp") {
              event.preventDefault();
              onStep(1);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              onStep(-1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              commit(event.currentTarget.value);
              event.currentTarget.blur();
            }
          }}
          className="h-9 w-10 border-x border-border/70 bg-transparent text-center text-sm font-bold tabular-nums text-foreground outline-none focus:bg-primary/[0.04] disabled:cursor-not-allowed disabled:bg-muted/40 disabled:text-muted-foreground"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => onStep(1)}
          aria-label={`Tambah ${label.toLowerCase()}`}
          className="flex h-9 w-8 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function DateTimePicker({
  value,
  onChange,
  placeholder = "Pilih tanggal & waktu",
  className,
  minDate,
  maxDate,
  disabled = false,
  hasError = false,
  clearable = false,
  id,
  ariaLabel,
}: DateTimePickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const parsed = parseDateTimeValue(value);
  const fallbackHour = 9;
  const hour = parsed?.hour ?? fallbackHour;
  const minute = parsed?.minute ?? 0;
  const datePart = parsed?.date ?? "";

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
    estimatedHeight: 510,
  });

  useEffect(() => {
    if (!disabled) return;
    // Tutup panel saat kontrol dinonaktifkan (mis. modal sedang menyimpan).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [disabled]);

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

  const emit = (date: string, nextHour: number, nextMinute: number) => {
    onChange(formatDateTimeValue(date, nextHour, nextMinute));
  };

  const selectDate = (iso: string) => {
    emit(iso, hour, minute);
  };

  const changeHour = (nextHour: number) => {
    emit(datePart || todayIsoDate(), Math.min(23, Math.max(0, nextHour)), minute);
  };

  const changeMinute = (nextMinute: number) => {
    emit(datePart || todayIsoDate(), hour, Math.min(59, Math.max(0, nextMinute)));
  };

  const selectNow = () => {
    const now = new Date();
    onChange(
      formatDateTimeValue(
        todayIsoDate(now),
        now.getHours(),
        now.getMinutes(),
      ),
    );
    closeAndFocus();
  };

  return (
    <div className={cn("relative", className)} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (open) {
            setOpen(false);
          } else {
            updatePosition();
            setOpen(true);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            updatePosition();
            setOpen(true);
          }
        }}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-has-error={hasError ? "true" : undefined}
        className={cn(
          "flex h-[42px] w-full items-center gap-2 rounded-xl border px-3 text-left text-sm shadow-sm transition-all outline-none",
          clearable && parsed && "pr-9",
          hasError
            ? "border-danger/70 bg-danger/[0.03] focus-visible:border-danger focus-visible:ring-4 focus-visible:ring-danger/10"
            : disabled
              ? "border-border/70 bg-muted/40 opacity-60 shadow-none"
              : open
                ? "border-primary bg-card ring-4 ring-primary/10"
                : "border-border/80 bg-card hover:border-primary/40 focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/10",
          disabled && "cursor-not-allowed",
          parsed ? "text-foreground" : "text-muted-foreground/60",
        )}
      >
        <Calendar
          className={cn(
            "h-4 w-4 shrink-0",
            hasError ? "text-danger" : open ? "text-primary" : "text-muted-foreground",
          )}
        />
        <span className="flex-1 truncate font-medium">
          {parsed ? (
            <>
              {formatDateId(parsed.date, true)}
              <span className="mx-1.5 text-muted-foreground/50">•</span>
              {pad2(parsed.hour)}:{pad2(parsed.minute)}
            </>
          ) : (
            placeholder
          )}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
            open && "rotate-180 text-primary",
          )}
        />
      </button>

      {clearable && parsed && !disabled && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Hapus tanggal dan waktu"
          className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {open &&
        createPortal(
          <div
            ref={panelRef}
            data-modal-layer="true"
            role="dialog"
            aria-label="Pilih tanggal dan waktu"
            onKeyDown={handleKeyDown}
            style={{
              top: position.top,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
            className="fixed z-[450] animate-scale-in overflow-y-auto rounded-2xl border border-border/70 bg-card/95 p-3.5 shadow-2xl shadow-slate-950/20 backdrop-blur-xl"
          >
            <CalendarPanel
              selectedDate={datePart || null}
              onSelectDate={selectDate}
              minDate={minDate}
              maxDate={maxDate}
              showTodayAction={false}
            />

            <div className="mt-3 space-y-3 border-t border-border/70 pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <Clock className="h-3.5 w-3.5 text-primary" />
                  Waktu pengiriman
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={selectNow}
                  className="rounded-lg px-2 py-1 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/5 disabled:pointer-events-none disabled:opacity-40"
                >
                  Sekarang
                </button>
              </div>

              <div className="flex items-end justify-center gap-2">
                <TimeUnitInput
                  label="Jam"
                  value={hour}
                  min={0}
                  max={23}
                  disabled={disabled}
                  onChange={changeHour}
                  onStep={(delta) => changeHour((hour + delta + 24) % 24)}
                />
                <span className="pb-2 text-lg font-bold text-muted-foreground/60">:</span>
                <TimeUnitInput
                  label="Menit"
                  value={minute}
                  min={0}
                  max={59}
                  disabled={disabled}
                  onChange={changeMinute}
                  onStep={(delta) => changeMinute((minute + delta + 60) % 60)}
                />
              </div>

              <button
                type="button"
                onClick={closeAndFocus}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary/10 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/15"
              >
                <Check className="h-3.5 w-3.5" />
                Selesai
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
