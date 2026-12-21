"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { cn } from "@/lib/utils";

interface MonthPickerProps {
  /** Format YYYY-MM */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  minMonth?: string;
  maxMonth?: string;
  disabled?: boolean;
  hasError?: boolean;
}

const MONTHS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const DROPDOWN_WIDTH = 288;

function parseMonth(value: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]) };
}

function formatMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export default function MonthPicker({
  value,
  onChange,
  placeholder = "Pilih bulan",
  className,
  minMonth,
  maxMonth,
  disabled = false,
  hasError = false,
}: MonthPickerProps) {
  const [open, setOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"months" | "years">("months");
  const today = new Date();
  const selected = parseMonth(value);
  const [viewYear, setViewYear] = useState(selected?.year ?? today.getFullYear());
  const [yearRangeStart, setYearRangeStart] = useState(
    Math.floor((selected?.year ?? today.getFullYear()) / 12) * 12,
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const dropdownHeight = 330;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openAbove = spaceBelow < dropdownHeight && rect.top > spaceBelow;
    const estimatedHeight = openAbove ? 300 : 330;
    const top = openAbove
      ? Math.max(8, rect.top - estimatedHeight - 6)
      : rect.bottom + 6;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - DROPDOWN_WIDTH - 8));
    setPos({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current && !triggerRef.current.contains(target) &&
        dropdownRef.current && !dropdownRef.current.contains(target)
      ) {
        setOpen(false);
        setViewMode("months");
      }
    };
    const handleUpdate = () => updatePosition();
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("resize", handleUpdate);
    window.addEventListener("scroll", handleUpdate, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("resize", handleUpdate);
      window.removeEventListener("scroll", handleUpdate, true);
    };
  }, [open, updatePosition]);

  const openPicker = () => {
    if (disabled) return;
    if (!open) {
      const baseYear = selected?.year ?? today.getFullYear();
      setViewYear(baseYear);
      setYearRangeStart(Math.floor(baseYear / 12) * 12);
      setViewMode("months");
      updatePosition();
    }
    setOpen((prev) => !prev);
  };

  const isMonthDisabled = (year: number, month: number) => {
    const key = formatMonth(year, month);
    return Boolean((minMonth && key < minMonth) || (maxMonth && key > maxMonth));
  };

  const canGoPrevYear = !minMonth || viewYear > Number(minMonth.slice(0, 4));
  const canGoNextYear = !maxMonth || viewYear < Number(maxMonth.slice(0, 4));

  const selectMonth = (month: number) => {
    if (isMonthDisabled(viewYear, month)) return;
    onChange(formatMonth(viewYear, month));
    setOpen(false);
    setViewMode("months");
  };

  const pickShortcut = (offsetMonths: number) => {
    const d = new Date(today.getFullYear(), today.getMonth() + offsetMonths, 1);
    const key = formatMonth(d.getFullYear(), d.getMonth() + 1);
    if ((minMonth && key < minMonth) || (maxMonth && key > maxMonth)) return;
    onChange(key);
    setOpen(false);
    setViewMode("months");
  };

  const currentMonthKey = formatMonth(today.getFullYear(), today.getMonth() + 1);

  return (
    <div
      className="relative"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          setViewMode("months");
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={openPicker}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-2 rounded-xl border bg-muted/30 px-3 py-2.5 text-left text-sm text-foreground outline-none transition-all",
          open
            ? "border-primary ring-2 ring-primary/10"
            : hasError
              ? "border-danger ring-2 ring-danger/10"
              : "border-border hover:border-primary/40",
          disabled && "cursor-not-allowed opacity-50",
          className,
        )}
      >
        <Calendar className={cn("h-4 w-4 shrink-0", hasError ? "text-danger" : "text-muted-foreground")} />
        <span className={cn("flex-1 truncate font-semibold", !selected && "font-normal text-muted-foreground/60")}>
          {selected ? `${MONTHS[selected.month - 1]} ${selected.year}` : placeholder}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180 text-primary")} />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={dropdownRef}
            role="dialog"
            aria-label="Pilih bulan"
            className="fixed z-[200] w-[288px] animate-scale-in rounded-2xl border border-border bg-card p-3 shadow-2xl"
            style={{ top: pos.top, left: pos.left }}
          >
            {viewMode === "months" ? (
              <>
                <div className="mb-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => canGoPrevYear && setViewYear((year) => year - 1)}
                    disabled={!canGoPrevYear}
                    aria-label="Tahun sebelumnya"
                    className={cn(
                      "rounded-lg p-1.5 text-muted-foreground",
                      canGoPrevYear ? "hover:bg-muted hover:text-foreground" : "cursor-not-allowed opacity-30",
                    )}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setYearRangeStart(Math.floor(viewYear / 12) * 12);
                      setViewMode("years");
                    }}
                    className="rounded-lg px-3 py-1 text-sm font-bold text-foreground hover:bg-primary/10 hover:text-primary"
                  >
                    {viewYear}
                  </button>
                  <button
                    type="button"
                    onClick={() => canGoNextYear && setViewYear((year) => year + 1)}
                    disabled={!canGoNextYear}
                    aria-label="Tahun berikutnya"
                    className={cn(
                      "rounded-lg p-1.5 text-muted-foreground",
                      canGoNextYear ? "hover:bg-muted hover:text-foreground" : "cursor-not-allowed opacity-30",
                    )}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {MONTHS_SHORT.map((label, index) => {
                    const month = index + 1;
                    const key = formatMonth(viewYear, month);
                    const isSelected = selected?.year === viewYear && selected.month === month;
                    const isCurrent = key === currentMonthKey;
                    const isDisabled = isMonthDisabled(viewYear, month);
                    return (
                      <button
                        key={label}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => selectMonth(month)}
                        className={cn(
                          "relative rounded-xl py-2.5 text-xs font-semibold transition-colors",
                          isDisabled
                            ? "cursor-not-allowed text-muted-foreground/30"
                            : isSelected
                              ? "bg-primary text-white shadow-md shadow-primary/25"
                              : isCurrent
                                ? "bg-primary/10 font-bold text-primary ring-1 ring-primary/20"
                                : "text-foreground hover:bg-muted",
                        )}
                      >
                        {label}
                        {isCurrent && !isSelected && !isDisabled && (
                          <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-primary" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-2 flex items-center justify-between border-t border-border pt-2">
                  <button
                    type="button"
                    onClick={() => pickShortcut(-1)}
                    className="rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    Bulan lalu
                  </button>
                  <button
                    type="button"
                    onClick={() => pickShortcut(0)}
                    className="rounded-lg px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10"
                  >
                    Bulan ini
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setYearRangeStart((start) => start - 12)}
                    aria-label="Rentang tahun sebelumnya"
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <ChevronsLeft className="h-4 w-4" />
                  </button>
                  <span className="text-sm font-bold text-foreground">
                    {yearRangeStart} – {yearRangeStart + 11}
                  </span>
                  <button
                    type="button"
                    onClick={() => setYearRangeStart((start) => start + 12)}
                    aria-label="Rentang tahun berikutnya"
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <ChevronsRight className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {Array.from({ length: 12 }, (_, index) => yearRangeStart + index).map((year) => (
                    <button
                      key={year}
                      type="button"
                      onClick={() => {
                        setViewYear(year);
                        setViewMode("months");
                      }}
                      className={cn(
                        "rounded-xl py-2.5 text-xs font-semibold transition-colors",
                        selected?.year === year
                          ? "bg-primary text-white shadow-md shadow-primary/25"
                          : year === today.getFullYear()
                            ? "bg-primary/10 font-bold text-primary"
                            : "text-foreground hover:bg-muted",
                      )}
                    >
                      {year}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
