"use client";

import { useState } from "react";
import {
  ArrowDownUp,
  Check,
  ChevronDown,
  Filter,
  FilterX,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { DbPettyCashBagian } from "@/lib/supabase";
import {
  PETTY_CASH_ALL_DIVISION,
  PETTY_CASH_ALL_GROUP,
  type LedgerFilters,
  type SortDirection,
} from "@/lib/petty-cash";
import SheetDatePicker from "@/components/petty-cash/SheetDatePicker";
import SheetSelect from "@/components/petty-cash/SheetSelect";

interface CashBookFiltersProps {
  filters: LedgerFilters;
  groupOptions: string[];
  divisionOptions: DbPettyCashBagian[];
  sortDir: SortDirection;
  hasActiveFilter: boolean;
  activeFilterCount: number;
  controlsLocked: boolean;
  onApply: (filters: LedgerFilters) => void;
  onReset: () => void;
  onSortToggle: () => void;
}

function groupDisplayName(group: string): string {
  return group === "PEMASUKAN" ? "TOP-UP" : group;
}

const FILTER_CHECKBOX_CLASS =
  "flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 text-[10.5px] font-medium text-foreground transition-colors hover:border-primary/40 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55";

export default function CashBookFilters({
  filters,
  groupOptions,
  divisionOptions,
  sortDir,
  hasActiveFilter,
  activeFilterCount,
  controlsLocked,
  onApply,
  onReset,
  onSortToggle,
}: CashBookFiltersProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);

  const categoryOptions = [
    { value: PETTY_CASH_ALL_GROUP, label: "Semua Kategori" },
    ...groupOptions.map((group) => ({
      value: group,
      label: groupDisplayName(group),
    })),
  ];
  const divisionFilterOptions = [
    { value: PETTY_CASH_ALL_DIVISION, label: "Semua Divisi" },
    ...divisionOptions.map((division) => ({
      value: String(division.id),
      label: division.nama,
    })),
    { value: "__NONE__", label: "Tanpa Divisi" },
  ];

  return (
    <>
      {/* Toolbar filter desktop */}
      <div className="hidden flex-wrap items-center gap-1.5 border-b border-slate-300 bg-slate-50/70 px-3 py-2 lg:flex dark:border-slate-700 dark:bg-slate-900/30">
        <span className="mr-0.5 inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
          <Filter className="h-3 w-3" />
          Filter
        </span>
        <SheetDatePicker
          value={filters.startDate}
          onChange={(value) => onApply({ ...filters, startDate: value })}
          placeholder="Dari tanggal"
          clearable
          disabled={controlsLocked}
          className="w-[134px]"
          ariaLabel="Filter dari tanggal"
        />
        <SheetDatePicker
          value={filters.endDate}
          onChange={(value) => onApply({ ...filters, endDate: value })}
          placeholder="Sampai tanggal"
          clearable
          disabled={controlsLocked}
          className="w-[134px]"
          ariaLabel="Filter sampai tanggal"
        />
        <SheetSelect
          ariaLabel="Filter kategori"
          value={filters.group}
          disabled={controlsLocked}
          onChange={(value) => onApply({ ...filters, group: value })}
          options={categoryOptions}
          className="w-[142px]"
        />
        <SheetSelect
          ariaLabel="Filter divisi"
          value={filters.divisionId}
          disabled={controlsLocked}
          onChange={(value) => onApply({ ...filters, divisionId: value })}
          options={divisionFilterOptions}
          className="w-[142px]"
        />
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={filters.search}
            disabled={controlsLocked}
            onChange={(event) => onApply({ ...filters, search: event.target.value })}
            placeholder="Cari keterangan, kategori, divisi…"
            aria-label="Cari transaksi"
            className="h-8 w-full rounded-md border border-border/80 bg-card pl-8 pr-2.5 text-[11px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 hover:border-primary/40 focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-55"
          />
        </div>
        <label className={FILTER_CHECKBOX_CLASS}>
          <input
            type="checkbox"
            checked={filters.showVoided}
            disabled={controlsLocked}
            onChange={(event) =>
              onApply({ ...filters, showVoided: event.target.checked })
            }
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border border-slate-400 bg-card text-transparent transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30 dark:border-slate-500"
          >
            <Check className="h-3 w-3" strokeWidth={3} />
          </span>
          Tampilkan batal
        </label>
        <button
          type="button"
          onClick={onSortToggle}
          disabled={controlsLocked}
          title="Ubah urutan tanggal"
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 text-[10.5px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-55"
        >
          <ArrowDownUp className="h-3.5 w-3.5" />
          {sortDir === "desc" ? "Terbaru dulu" : "Terlama dulu"}
        </button>
        {hasActiveFilter && (
          <button
            type="button"
            onClick={onReset}
            disabled={controlsLocked}
            className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[10.5px] font-semibold text-primary transition-colors hover:bg-primary/[0.07] disabled:cursor-not-allowed disabled:opacity-55"
          >
            <FilterX className="h-3.5 w-3.5" />
            Reset filter
          </button>
        )}
      </div>

      {/* Toolbar filter HP/tablet */}
      <div className="border-b border-slate-300 bg-slate-50/70 lg:hidden dark:border-slate-700 dark:bg-slate-900/30">
        <div className="flex items-center gap-2 px-3 py-2">
          <button
            type="button"
            onClick={() => setFiltersOpen((previous) => !previous)}
            disabled={controlsLocked}
            aria-expanded={filtersOpen}
            aria-controls={filtersOpen ? "petty-cash-mobile-filters" : undefined}
            className={cn(
              "inline-flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border bg-card px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55",
              hasActiveFilter
                ? "border-primary/40 text-primary"
                : "border-border/80 text-foreground",
            )}
          >
            <Filter className="h-4 w-4 shrink-0" />
            <span>Filter</span>
            {activeFilterCount > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary/10 px-1.5 text-[10px] font-bold text-primary">
                {activeFilterCount}
              </span>
            )}
            <ChevronDown
              className={cn(
                "ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
                filtersOpen && "rotate-180",
              )}
            />
          </button>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={onReset}
              disabled={controlsLocked}
              title="Reset filter"
              aria-label="Reset filter"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-card text-primary transition-colors active:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-55"
            >
              <FilterX className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onSortToggle}
            disabled={controlsLocked}
            title={
              sortDir === "desc"
                ? "Urutan: Terbaru dulu. Ketuk untuk membalik."
                : "Urutan: Terlama dulu. Ketuk untuk membalik."
            }
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3 text-xs font-semibold text-muted-foreground transition-colors active:bg-muted disabled:cursor-not-allowed disabled:opacity-55"
          >
            <ArrowDownUp className="h-4 w-4 shrink-0" />
            {sortDir === "desc" ? "Terbaru" : "Terlama"}
          </button>
        </div>

        {filtersOpen && (
          <div
            id="petty-cash-mobile-filters"
            className="grid grid-cols-2 gap-2 border-t border-slate-300/80 px-3 py-3 dark:border-slate-700"
          >
            <div className="relative col-span-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={filters.search}
                disabled={controlsLocked}
                onChange={(event) =>
                  onApply({ ...filters, search: event.target.value })
                }
                placeholder="Cari keterangan, kategori, divisi…"
                aria-label="Cari transaksi"
                className="h-11 w-full rounded-xl border border-border/80 bg-card pl-9 pr-3 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:cursor-not-allowed disabled:opacity-55 sm:text-sm"
              />
            </div>

            <SheetDatePicker
              value={filters.startDate}
              onChange={(value) => onApply({ ...filters, startDate: value })}
              placeholder="Dari tanggal"
              clearable
              disabled={controlsLocked}
              className="col-span-2 w-full min-[390px]:col-span-1"
              ariaLabel="Filter dari tanggal"
            />
            <SheetDatePicker
              value={filters.endDate}
              onChange={(value) => onApply({ ...filters, endDate: value })}
              placeholder="Sampai tanggal"
              clearable
              disabled={controlsLocked}
              className="col-span-2 w-full min-[390px]:col-span-1"
              ariaLabel="Filter sampai tanggal"
            />

            <div className="col-span-2">
              <SheetSelect
                ariaLabel="Filter kategori"
                value={filters.group}
                disabled={controlsLocked}
                onChange={(value) => onApply({ ...filters, group: value })}
                options={categoryOptions}
                className="w-full"
              />
            </div>
            <div className="col-span-2">
              <SheetSelect
                ariaLabel="Filter divisi"
                value={filters.divisionId}
                disabled={controlsLocked}
                onChange={(value) => onApply({ ...filters, divisionId: value })}
                options={divisionFilterOptions}
                className="w-full"
              />
            </div>

            <label className="col-span-2 flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-border/80 bg-card px-3 text-xs font-medium text-foreground has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55">
              <input
                type="checkbox"
                checked={filters.showVoided}
                disabled={controlsLocked}
                onChange={(event) =>
                  onApply({ ...filters, showVoided: event.target.checked })
                }
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-slate-400 bg-card text-transparent transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30 dark:border-slate-500"
              >
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
              Tampilkan transaksi dibatalkan
            </label>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={onReset}
                disabled={controlsLocked}
                className="col-span-2 inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/[0.06] px-3 text-xs font-semibold text-primary transition-colors active:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-55"
              >
                <FilterX className="h-4 w-4" />
                Reset filter
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
