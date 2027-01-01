"use client";

import {
  ArrowDownUp,
  Check,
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
  controlsLocked: boolean;
  onApply: (filters: LedgerFilters) => void;
  onReset: () => void;
  onSortToggle: () => void;
}

function groupDisplayName(group: string): string {
  return group === "PEMASUKAN" ? "TOP-UP" : group;
}

const FILTER_CHECKBOX_CLASS =
  "flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2 text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55 sm:h-8 sm:rounded-md sm:px-2 sm:text-[10.5px]";

export default function CashBookFilters({
  filters,
  groupOptions,
  divisionOptions,
  sortDir,
  hasActiveFilter,
  controlsLocked,
  onApply,
  onReset,
  onSortToggle,
}: CashBookFiltersProps) {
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
    <div className="grid grid-cols-2 items-center gap-1.5 border-b border-slate-300 bg-slate-50/70 px-3 py-2 sm:flex sm:flex-wrap dark:border-slate-700 dark:bg-slate-900/30">
      <span className="col-span-2 hidden items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-muted-foreground sm:mr-0.5 sm:inline-flex">
        <Filter className="h-3 w-3" />
        Filter
      </span>
      <SheetDatePicker
        value={filters.startDate}
        onChange={(value) => onApply({ ...filters, startDate: value })}
        placeholder="Dari tanggal"
        clearable
        disabled={controlsLocked}
        className="w-full min-w-0 sm:w-[134px]"
        ariaLabel="Filter dari tanggal"
      />
      <SheetDatePicker
        value={filters.endDate}
        onChange={(value) => onApply({ ...filters, endDate: value })}
        placeholder="Sampai tanggal"
        clearable
        disabled={controlsLocked}
        className="w-full min-w-0 sm:w-[134px]"
        ariaLabel="Filter sampai tanggal"
      />
      <SheetSelect
        ariaLabel="Filter kategori"
        value={filters.group}
        disabled={controlsLocked}
        onChange={(value) => onApply({ ...filters, group: value })}
        options={categoryOptions}
        className="w-full min-w-0 sm:w-[142px]"
      />
      <SheetSelect
        ariaLabel="Filter divisi"
        value={filters.divisionId}
        disabled={controlsLocked}
        onChange={(value) => onApply({ ...filters, divisionId: value })}
        options={divisionFilterOptions}
        className="w-full min-w-0 sm:w-[142px]"
      />
      <div className="relative col-span-2 min-w-0 flex-1 sm:col-span-1 sm:min-w-[180px]">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          value={filters.search}
          disabled={controlsLocked}
          onChange={(event) => onApply({ ...filters, search: event.target.value })}
          placeholder="Cari keterangan, kategori, divisi…"
          aria-label="Cari transaksi"
          className="h-10 w-full rounded-lg border border-border/80 bg-card pl-8 pr-2.5 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 hover:border-primary/40 focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-55 sm:h-8 sm:rounded-md sm:text-[11px]"
        />
      </div>
      <label className={cn(FILTER_CHECKBOX_CLASS, "col-span-1 justify-center sm:justify-start")}>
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
        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border/80 bg-card px-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-55 sm:h-8 sm:justify-start sm:rounded-md sm:px-2 sm:text-[10.5px]"
      >
        <ArrowDownUp className="h-3.5 w-3.5" />
        {sortDir === "desc" ? "Terbaru dulu" : "Terlama dulu"}
      </button>
      {hasActiveFilter && (
        <button
          type="button"
          onClick={onReset}
          disabled={controlsLocked}
          className="col-span-2 inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/[0.07] disabled:cursor-not-allowed disabled:opacity-55 sm:col-span-1 sm:h-8 sm:rounded-md sm:px-2 sm:text-[10.5px]"
        >
          <FilterX className="h-3.5 w-3.5" />
          Reset filter
        </button>
      )}
    </div>
  );
}
