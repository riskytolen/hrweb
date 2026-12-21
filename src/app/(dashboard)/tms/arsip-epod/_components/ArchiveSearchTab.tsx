"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Archive,
  CalendarDays,
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import Button from "@/components/ui/Button";
import DatePicker from "@/components/ui/DatePicker";
import Select from "@/components/ui/Select";
import { addDays, formatDateId, todayJakarta } from "@/lib/tms-epod-archive-shared";
import ArchiveDetailModal from "./ArchiveDetailModal";
import ArchiveResults from "./ArchiveResults";
import { useArchiveSearch, type ArchiveSearchFilterState } from "../_hooks/useArchiveSearch";
import { useArchiveDetail } from "../_hooks/useArchiveDetail";
import { useLocalZipArchive } from "../_hooks/useLocalZipArchive";

type DatePreset = "7d" | "30d" | "90d" | "this-month" | "prev-month" | "this-year" | "custom";

const DATE_PRESET_OPTIONS: { value: DatePreset; label: string }[] = [
  { value: "7d", label: "7 hari terakhir" },
  { value: "30d", label: "30 hari terakhir" },
  { value: "90d", label: "90 hari terakhir" },
  { value: "this-month", label: "Bulan ini" },
  { value: "prev-month", label: "Bulan lalu" },
  { value: "this-year", label: "Tahun ini" },
  { value: "custom", label: "Kustom" },
];

const ARCHIVE_STATUS_OPTIONS = [
  { value: "all", label: "Semua status bukti" },
  { value: "archived", label: "Punya bukti diarsipkan" },
  { value: "online", label: "Masih ada bukti online" },
];

function presetDateRange(preset: Exclude<DatePreset, "custom">, today: string): { from: string; to: string } {
  if (preset === "7d") return { from: addDays(today, -6), to: today };
  if (preset === "30d") return { from: addDays(today, -29), to: today };
  if (preset === "90d") return { from: addDays(today, -89), to: today };
  const [year, month] = today.split("-").map(Number);
  if (preset === "this-month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === "this-year") return { from: `${year}-01-01`, to: today };
  const prev = new Date(Date.UTC(year, month - 2, 1));
  const startYear = prev.getUTCFullYear();
  const startMonth = prev.getUTCMonth() + 1;
  const monthKey = `${startYear}-${String(startMonth).padStart(2, "0")}`;
  const lastDay = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
  return { from: `${monthKey}-01`, to: `${monthKey}-${String(lastDay).padStart(2, "0")}` };
}

export default function ArchiveSearchTab() {
  const today = useMemo(() => todayJakarta(), []);
  const initialRange = useMemo(() => presetDateRange("30d", today), [today]);
  const initialFilters = useMemo<ArchiveSearchFilterState>(
    () => ({
      from: initialRange.from,
      to: initialRange.to,
      driver: "",
      keyword: "",
      status: "all",
    }),
    [initialRange],
  );

  const [preset, setPreset] = useState<DatePreset>("30d");
  const {
    draft,
    applied,
    setFilters,
    result,
    loading,
    error,
    page,
    totalPages,
    search,
    goToPage,
    retry,
  } = useArchiveSearch(initialFilters);

  const {
    detail,
    loading: detailLoading,
    error: detailError,
    load: loadDetail,
    clear: clearDetail,
    retry: retryDetail,
  } = useArchiveDetail();
  const {
    openedZips,
    loading: zipLoading,
    error: zipError,
    openFiles: openZipFiles,
    removeZip,
    clearZips,
    findEntry: findLocalEntry,
  } = useLocalZipArchive();

  const [detailId, setDetailId] = useState<string | null>(null);

  const applyPreset = (value: string) => {
    const next = value as DatePreset;
    setPreset(next);
    if (next === "custom") return;
    const range = presetDateRange(next, today);
    setFilters({ from: range.from, to: range.to });
  };

  const resetFilters = () => {
    setPreset("30d");
    setFilters({
      from: initialRange.from,
      to: initialRange.to,
      driver: "",
      keyword: "",
      status: "all",
    });
  };

  const openDetail = useCallback(
    (id: string) => {
      setDetailId(id);
      void loadDetail(id);
    },
    [loadDetail],
  );

  const closeDetail = useCallback(() => {
    setDetailId(null);
    clearDetail();
  }, [clearDetail]);

  const selectedSummary = detailId ? result?.items.find((item) => item.id === detailId) ?? null : null;
  const dirty =
    draft.from !== applied.from ||
    draft.to !== applied.to ||
    draft.driver.trim() !== applied.driver ||
    draft.keyword.trim() !== applied.keyword ||
    draft.status !== applied.status;

  return (
    <div className="space-y-5">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
        className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-sm"
      >
        <div className="pointer-events-none absolute -left-12 -top-16 h-44 w-44 rounded-full bg-primary/8 blur-2xl" />
        <div className="relative grid gap-3 sm:grid-cols-2 xl:grid-cols-12">
          <div className="xl:col-span-3">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Rentang cepat
            </label>
            <Select
              value={preset}
              onChange={applyPreset}
              options={DATE_PRESET_OPTIONS}
              searchable={false}
              portal
              portalMinWidth={220}
            />
          </div>
          <div className="xl:col-span-2">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" /> Dari tanggal
            </label>
            <DatePicker
              value={draft.from}
              onChange={(value) => {
                setFilters({ from: value });
                setPreset("custom");
              }}
              maxDate={draft.to}
              placeholder="Pilih tanggal"
            />
          </div>
          <div className="xl:col-span-2">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" /> Sampai tanggal
            </label>
            <DatePicker
              value={draft.to}
              onChange={(value) => {
                setFilters({ to: value });
                setPreset("custom");
              }}
              minDate={draft.from}
              maxDate={today}
              placeholder="Pilih tanggal"
            />
          </div>
          <div className="xl:col-span-2">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Archive className="h-3.5 w-3.5" /> Status bukti
            </label>
            <Select
              value={draft.status}
              onChange={(value) => setFilters({ status: value })}
              options={ARCHIVE_STATUS_OPTIONS}
              searchable={false}
              portal
              portalMinWidth={220}
            />
          </div>
          <div className="xl:col-span-3">
            <label
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"
              htmlFor="archive-driver"
            >
              <UserRound className="h-3.5 w-3.5" /> Driver / petugas
            </label>
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="archive-driver"
                type="text"
                value={draft.driver}
                onChange={(event) => setFilters({ driver: event.target.value })}
                placeholder="Nama driver"
                className="w-full rounded-xl border border-border bg-muted/30 py-2.5 pl-9 pr-3 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground/50 focus:border-primary focus:ring-2 focus:ring-primary/10"
              />
            </div>
          </div>
          <div className="xl:col-span-9">
            <label
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"
              htmlFor="archive-q"
            >
              <Search className="h-3.5 w-3.5" /> Cari nomor tugas / nopol / tujuan
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="archive-q"
                type="text"
                value={draft.keyword}
                onChange={(event) => setFilters({ keyword: event.target.value })}
                placeholder="Kata kunci pencarian"
                className="w-full rounded-xl border border-border bg-muted/30 py-2.5 pl-9 pr-3 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground/50 focus:border-primary focus:ring-2 focus:ring-primary/10"
              />
            </div>
          </div>
          <div className="flex items-end gap-2 xl:col-span-3">
            <Button type="button" variant="outline" onClick={resetFilters} disabled={loading} className="flex-1">
              <RotateCcw className="h-4 w-4" /> Reset
            </Button>
            <Button type="submit" disabled={loading} className="flex-1">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Cari
            </Button>
          </div>
        </div>

        <div className="relative mt-3 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/8 px-2.5 py-1 font-semibold text-primary">
            <CalendarDays className="h-3 w-3" /> {formatDateId(applied.from)} — {formatDateId(applied.to)}
          </span>
          {applied.driver && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
              <UserRound className="h-3 w-3" /> {applied.driver}
            </span>
          )}
          {applied.keyword && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
              <Search className="h-3 w-3" /> {applied.keyword}
            </span>
          )}
          {applied.status !== "all" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 font-semibold text-foreground">
              <Archive className="h-3 w-3" />{" "}
              {ARCHIVE_STATUS_OPTIONS.find((option) => option.value === applied.status)?.label}
            </span>
          )}
          <span
            className={
              dirty
                ? "ml-auto hidden font-semibold text-warning sm:inline"
                : "ml-auto hidden sm:inline"
            }
          >
            {dirty
              ? "Filter berubah — tekan Cari untuk memperbarui hasil."
              : "Tekan Enter atau tombol Cari untuk memperbarui hasil."}
          </span>
        </div>
      </form>

      <ArchiveResults
        result={result}
        loading={loading}
        error={error}
        page={page}
        totalPages={totalPages}
        onPage={(targetPage) => void goToPage(targetPage)}
        onRetry={() => void retry()}
        onOpen={openDetail}
      />

      {detailId && (
        <ArchiveDetailModal
          assignmentId={detailId}
          summary={selectedSummary}
          detail={detail}
          detailLoading={detailLoading}
          detailError={detailError}
          onRetryDetail={() => void retryDetail()}
          onClose={closeDetail}
          openedZips={openedZips}
          zipLoading={zipLoading}
          zipError={zipError}
          onOpenZipFiles={(files) => void openZipFiles(files)}
          onRemoveZip={removeZip}
          onClearZips={clearZips}
          findLocalEntry={findLocalEntry}
        />
      )}
    </div>
  );
}
