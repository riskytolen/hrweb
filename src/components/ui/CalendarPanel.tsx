"use client";

import { useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import { cn } from "@/lib/utils";

export const CALENDAR_MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

export const CALENDAR_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

const DAY_NAMES = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

export interface DateParts {
  year: number;
  /** Januari = 0. */
  month: number;
  day: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

export function todayIsoDate(now: Date = new Date()): string {
  return formatIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

export function parseIsoDateParts(value?: string | null): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const check = new Date(year, month, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function formatDateId(value?: string | null, short = false): string {
  const parts = parseIsoDateParts(value);
  if (!parts) return "";
  const names = short ? CALENDAR_MONTHS_SHORT : CALENDAR_MONTHS;
  return `${parts.day} ${names[parts.month]} ${parts.year}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function firstDayOfMonth(year: number, month: number): number {
  return new Date(year, month, 1).getDay();
}

interface CalendarPanelProps {
  selectedDate?: string | null;
  onSelectDate: (value: string) => void;
  minDate?: string;
  maxDate?: string;
  showTodayAction?: boolean;
  className?: string;
}

export default function CalendarPanel({
  selectedDate,
  onSelectDate,
  minDate,
  maxDate,
  showTodayAction = true,
  className,
}: CalendarPanelProps) {
  const today = new Date();
  const todayKey = formatIsoDate(today.getFullYear(), today.getMonth(), today.getDate());
  const selected = parseIsoDateParts(selectedDate);
  const initialYear = selected?.year ?? today.getFullYear();
  const initialMonth = selected?.month ?? today.getMonth();

  const [viewYear, setViewYear] = useState(initialYear);
  const [viewMonth, setViewMonth] = useState(initialMonth);
  const [viewMode, setViewMode] = useState<"days" | "months" | "years">("days");
  const [yearRangeStart, setYearRangeStart] = useState(
    Math.floor(initialYear / 12) * 12,
  );

  const monthKey = `${viewYear}-${pad2(viewMonth + 1)}`;
  const canPrevMonth = !minDate || monthKey > minDate.slice(0, 7);
  const canNextMonth = !maxDate || monthKey < maxDate.slice(0, 7);
  const minYear = minDate ? Number(minDate.slice(0, 4)) : null;
  const maxYear = maxDate ? Number(maxDate.slice(0, 4)) : null;
  const canPrevYear = minYear === null || viewYear > minYear;
  const canNextYear = maxYear === null || viewYear < maxYear;

  const goPrevMonth = () => {
    if (!canPrevMonth) return;
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((year) => year - 1);
    } else {
      setViewMonth((month) => month - 1);
    }
  };

  const goNextMonth = () => {
    if (!canNextMonth) return;
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((year) => year + 1);
    } else {
      setViewMonth((month) => month + 1);
    }
  };

  const isOutOfRange = (iso: string) =>
    Boolean((minDate && iso < minDate) || (maxDate && iso > maxDate));

  const monthDisabled = (year: number, month: number) => {
    const key = `${year}-${pad2(month + 1)}`;
    return Boolean((minDate && key < minDate.slice(0, 7)) || (maxDate && key > maxDate.slice(0, 7)));
  };

  const yearDisabled = (year: number) =>
    Boolean((minYear !== null && year < minYear) || (maxYear !== null && year > maxYear));

  const canPrevYearRange = minYear === null || yearRangeStart > minYear;
  const canNextYearRange = maxYear === null || yearRangeStart + 11 < maxYear;

  const totalDays = daysInMonth(viewYear, viewMonth);
  const leadingDays = firstDayOfMonth(viewYear, viewMonth);
  const todayAllowed = !isOutOfRange(todayKey);

  return (
    <div className={cn("w-full", className)}>
      {/* ── DAYS VIEW ── */}
      {viewMode === "days" && (
        <>
          <div className="flex items-center justify-between gap-1 pb-2">
            <button
              type="button"
              onClick={goPrevMonth}
              disabled={!canPrevMonth}
              aria-label="Bulan sebelumnya"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30 sm:h-8 sm:w-8"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("months")}
              className="rounded-lg px-3 py-1.5 text-sm font-bold text-foreground transition-colors hover:bg-primary/5 hover:text-primary"
            >
              {CALENDAR_MONTHS[viewMonth]} {viewYear}
            </button>
            <button
              type="button"
              onClick={goNextMonth}
              disabled={!canNextMonth}
              aria-label="Bulan berikutnya"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30 sm:h-8 sm:w-8"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7 gap-1">
            {DAY_NAMES.map((day) => (
              <div
                key={day}
                className="py-1 text-center text-[10px] font-bold uppercase tracking-wide text-muted-foreground/80"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: leadingDays }).map((_, index) => (
              <div key={`empty-${index}`} aria-hidden="true" />
            ))}
            {Array.from({ length: totalDays }, (_, index) => index + 1).map((day) => {
              const iso = formatIsoDate(viewYear, viewMonth, day);
              const disabled = isOutOfRange(iso);
              const isSelected = selectedDate === iso;
              const isToday = todayKey === iso;
              return (
                <button
                  key={day}
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelectDate(iso)}
                  aria-label={`${day} ${CALENDAR_MONTHS[viewMonth]} ${viewYear}`}
                  aria-pressed={isSelected}
                  className={cn(
                    "flex h-10 w-full items-center justify-center rounded-xl text-sm font-semibold transition-all sm:h-9 sm:text-xs",
                    disabled
                      ? "cursor-not-allowed text-muted-foreground/30"
                      : isSelected
                        ? "bg-gradient-to-br from-primary to-blue-500 text-white shadow-md shadow-primary/25"
                        : isToday
                          ? "bg-primary/[0.08] text-primary ring-1 ring-inset ring-primary/20 hover:bg-primary/[0.14]"
                          : "text-foreground hover:bg-muted",
                  )}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {showTodayAction && (
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
              <span className="text-[11px] text-muted-foreground">
                {selectedDate ? formatDateId(selectedDate) : "Belum ada tanggal dipilih"}
              </span>
              <button
                type="button"
                disabled={!todayAllowed}
                onClick={() => onSelectDate(todayKey)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/5 disabled:pointer-events-none disabled:opacity-40 sm:min-h-0 sm:px-2 sm:py-1 sm:text-[11px]"
              >
                <CalendarDays className="h-3.5 w-3.5" />
                Hari ini
              </button>
            </div>
          )}
        </>
      )}

      {/* ── MONTHS VIEW ── */}
      {viewMode === "months" && (
        <>
          <div className="flex items-center justify-between gap-1 pb-3">
            <button
              type="button"
              onClick={() => {
                if (canPrevYear) setViewYear(viewYear - 1);
              }}
              disabled={!canPrevYear}
              aria-label="Tahun sebelumnya"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30 sm:h-8 sm:w-8"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setYearRangeStart(Math.floor(viewYear / 12) * 12);
                setViewMode("years");
              }}
              className="rounded-lg px-2.5 py-1 text-sm font-bold text-foreground transition-colors hover:bg-primary/5 hover:text-primary"
            >
              {viewYear}
            </button>
            <button
              type="button"
              onClick={() => {
                if (canNextYear) setViewYear(viewYear + 1);
              }}
              disabled={!canNextYear}
              aria-label="Tahun berikutnya"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30 sm:h-8 sm:w-8"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {CALENDAR_MONTHS.map((month, index) => {
              const disabled = monthDisabled(viewYear, index);
              const isSelected =
                selected?.year === viewYear && selected?.month === index;
              const isCurrent =
                today.getFullYear() === viewYear && today.getMonth() === index;
              return (
                <button
                  key={month}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setViewMonth(index);
                    setViewMode("days");
                  }}
                  className={cn(
                    "min-h-10 rounded-xl py-2.5 text-sm font-semibold transition-all sm:min-h-0 sm:text-xs",
                    disabled
                      ? "cursor-not-allowed text-muted-foreground/30"
                      : isSelected
                        ? "bg-gradient-to-br from-primary to-blue-500 text-white shadow-md shadow-primary/25"
                        : isCurrent
                          ? "bg-primary/[0.08] text-primary ring-1 ring-inset ring-primary/20 hover:bg-primary/[0.14]"
                          : "text-foreground hover:bg-muted",
                  )}
                >
                  {month.slice(0, 3)}
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* ── YEARS VIEW ── */}
      {viewMode === "years" && (
        <>
          <div className="flex items-center justify-between gap-1 pb-3">
            <button
              type="button"
              onClick={() => setYearRangeStart((start) => start - 12)}
              disabled={!canPrevYearRange}
              aria-label="Rentang tahun sebelumnya"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30 sm:h-8 sm:w-8"
            >
              <ChevronsLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold text-foreground">
              {yearRangeStart} – {yearRangeStart + 11}
            </span>
            <button
              type="button"
              onClick={() => setYearRangeStart((start) => start + 12)}
              disabled={!canNextYearRange}
              aria-label="Rentang tahun berikutnya"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30 sm:h-8 sm:w-8"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {Array.from({ length: 12 }, (_, index) => yearRangeStart + index).map((year) => {
              const disabled = yearDisabled(year);
              const isSelected = selected?.year === year;
              const isCurrent = today.getFullYear() === year;
              return (
                <button
                  key={year}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setViewYear(year);
                    setViewMode("months");
                  }}
                  className={cn(
                    "min-h-10 rounded-xl py-2.5 text-sm font-semibold transition-all sm:min-h-0 sm:text-xs",
                    disabled
                      ? "cursor-not-allowed text-muted-foreground/30"
                      : isSelected
                        ? "bg-gradient-to-br from-primary to-blue-500 text-white shadow-md shadow-primary/25"
                        : isCurrent
                          ? "bg-primary/[0.08] text-primary ring-1 ring-inset ring-primary/20 hover:bg-primary/[0.14]"
                          : "text-foreground hover:bg-muted",
                  )}
                >
                  {year}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
