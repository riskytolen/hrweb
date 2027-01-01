"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  FilterX,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Table2,
  Tags,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import Portal from "@/components/ui/Portal";
import RouteGuard from "@/components/RouteGuard";
import { useAuth } from "@/components/AuthProvider";
import { cn, formatCurrency, localDateStr } from "@/lib/utils";
import {
  supabase,
  type DbPettyCashBagian,
  type DbPettyCashCategory,
  type DbPettyCashSettings,
  type DbPettyCashTransaction,
  type DbPettyCashUnit,
} from "@/lib/supabase";
import { fetchAllSupabaseRows } from "@/lib/supabase-pagination";
import {
  PETTY_CASH_ALL_DIVISION,
  PETTY_CASH_ALL_GROUP,
  PETTY_CASH_RECEIPT_BUCKET,
  buildLedger,
  filterLedger,
  getCurrentBalance,
  sortLedger,
  summarizeEntries,
  type LedgerEntry,
  type LedgerFilters,
  type LedgerTransaction,
  type SortDirection,
} from "@/lib/petty-cash";
import { exportLedger, type ExportFormat } from "@/lib/petty-cash-export";
import CashBookGrid, {
  type CashBookGridHandle,
} from "@/components/petty-cash/CashBookGrid";
import SheetDatePicker from "@/components/petty-cash/SheetDatePicker";
import SheetSelect from "@/components/petty-cash/SheetSelect";
import TransactionDetailModal from "@/components/petty-cash/TransactionDetailModal";
import VoidModal from "@/components/petty-cash/VoidModal";
import SettingsModal from "@/components/petty-cash/SettingsModal";
import {
  CategorySheet,
  DivisionSheet,
  UnitSheet,
} from "@/components/petty-cash/MasterSheets";

type ActiveSheet = "buku-kas" | "kategori" | "divisi" | "unit";
type NotifyType = "success" | "error";

interface ToastState {
  type: NotifyType;
  title: string;
  message?: string;
}

const DEFAULT_FILTERS: LedgerFilters = {
  startDate: "",
  endDate: "",
  group: PETTY_CASH_ALL_GROUP,
  divisionId: PETTY_CASH_ALL_DIVISION,
  search: "",
  showVoided: true,
};

const SHEET_TABS: { key: ActiveSheet; label: string; icon: typeof Table2 }[] = [
  { key: "buku-kas", label: "Buku Kas", icon: Table2 },
  { key: "kategori", label: "Kategori", icon: Tags },
  { key: "divisi", label: "Divisi", icon: Building2 },
  { key: "unit", label: "Unit", icon: Truck },
];

const SHEET_TITLES: Record<ActiveSheet, string> = {
  "buku-kas": "Buku Kas",
  kategori: "Kategori",
  divisi: "Divisi",
  unit: "Unit",
};

const FILTER_GROUP_ORDER = [
  "KATEGORI 1",
  "ANGSURAN",
  "VENDOR",
  "GA",
  "CSR",
  "PEMASUKAN",
];

function groupDisplayName(group: string): string {
  return group === "PEMASUKAN" ? "TOP-UP" : group;
}

function LoadingGrid() {
  return (
    <div className="min-h-[640px] bg-card" aria-hidden="true">
      <div className="flex h-[33px] items-stretch border-b border-slate-300 bg-slate-50/80 dark:border-slate-700 dark:bg-slate-900/40">
        <div className="w-[88px] border-r border-slate-300 dark:border-slate-700" />
        <div className="w-8 border-r border-slate-300 dark:border-slate-700" />
        <div className="h-2.5 w-72 self-center rounded bg-muted px-3" />
      </div>
      <div className="flex h-[52px] border-b border-slate-300 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
        <div className="w-[42px] border-r border-slate-300 dark:border-slate-700" />
        {Array.from({ length: 10 }).map((_, index) => (
          <div
            key={index}
            className="flex-1 border-r border-slate-300 p-2 last:border-r-0 dark:border-slate-700"
          >
            <div className="h-2.5 w-2/3 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>
      {Array.from({ length: 16 }).map((_, rowIndex) => (
        <div
          key={rowIndex}
          className="flex h-9 border-b border-slate-300 dark:border-slate-700"
          style={{ opacity: Math.max(0.25, 1 - rowIndex * 0.045) }}
        >
          <div className="w-[42px] border-r border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-900" />
          {Array.from({ length: 10 }).map((_, colIndex) => (
            <div
              key={colIndex}
              className="flex-1 border-r border-slate-300 p-2 last:border-r-0 dark:border-slate-700"
            >
              <div className="h-2.5 w-full max-w-[100px] animate-pulse rounded bg-muted/70" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function PettyCashPage() {
  const { getPermissionLevel, isLoading: authLoading } = useAuth();
  const permLevel = getPermissionLevel("petty-cash");
  const canInput = permLevel === "input" || permLevel === "edit";
  const canEdit = permLevel === "edit";

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [categories, setCategories] = useState<DbPettyCashCategory[]>([]);
  const [divisions, setDivisions] = useState<DbPettyCashBagian[]>([]);
  const [units, setUnits] = useState<DbPettyCashUnit[]>([]);
  const [settings, setSettings] = useState<DbPettyCashSettings | null>(null);

  const [activeSheet, setActiveSheet] = useState<ActiveSheet>("buku-kas");
  const [filters, setFilters] = useState<LedgerFilters>({ ...DEFAULT_FILTERS });
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [gridEditing, setGridEditing] = useState(false);
  const gridRef = useRef<CashBookGridHandle>(null);

  const [detailEntry, setDetailEntry] = useState<LedgerEntry | null>(null);
  const [voidEntry, setVoidEntry] = useState<LedgerEntry | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback(
    (type: NotifyType, title: string, message?: string) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast({ type, title, message });
      toastTimerRef.current = setTimeout(() => setToast(null), 4200);
    },
    [],
  );

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const fetchTransactions = useCallback(async () => {
    const rows = await fetchAllSupabaseRows<DbPettyCashTransaction>(
      (from, to) =>
        supabase
          .from("petty_cash_transactions")
          .select("*")
          .order("tanggal", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil transaksi Petty Cash.",
    );
    setTransactions(
      rows.map((row) => ({
        ...row,
        cash_in: Number(row.cash_in) || 0,
        cash_out: Number(row.cash_out) || 0,
      })),
    );
  }, []);

  const fetchCategories = useCallback(async () => {
    const rows = await fetchAllSupabaseRows<DbPettyCashCategory>(
      (from, to) =>
        supabase
          .from("petty_cash_categories")
          .select("*")
          .order("urutan", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil kategori Petty Cash.",
    );
    setCategories(rows);
  }, []);

  const fetchDivisions = useCallback(async () => {
    const rows = await fetchAllSupabaseRows<DbPettyCashBagian>(
      (from, to) =>
        supabase
          .from("petty_cash_bagians")
          .select("*")
          .order("urutan", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil divisi Petty Cash.",
    );
    setDivisions(rows);
  }, []);

  const fetchUnits = useCallback(async () => {
    const rows = await fetchAllSupabaseRows<DbPettyCashUnit>(
      (from, to) =>
        supabase
          .from("petty_cash_units")
          .select("*")
          .order("urutan", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      "Gagal mengambil unit Petty Cash.",
    );
    setUnits(rows);
  }, []);

  const fetchSettings = useCallback(async () => {
    const { data, error } = await supabase
      .from("petty_cash_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    setSettings((data as DbPettyCashSettings | null) ?? null);
  }, []);

  const loadAll = useCallback(async () => {
    await Promise.all([
      fetchTransactions(),
      fetchCategories(),
      fetchDivisions(),
      fetchUnits(),
      fetchSettings(),
    ]);
  }, [
    fetchTransactions,
    fetchCategories,
    fetchDivisions,
    fetchUnits,
    fetchSettings,
  ]);

  useEffect(() => {
    if (authLoading || permLevel === "none") return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        await loadAll();
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof Error ? error.message : "Gagal memuat data Petty Cash.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [authLoading, permLevel, loadAll]);

  useEffect(() => {
    if (!exportOpen) return;
    const handler = (event: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(event.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [exportOpen]);

  const initialBalance = Number(settings?.initial_balance ?? 0);
  const lowThreshold = Number(settings?.low_balance_threshold ?? 0);

  const ledger = useMemo(
    () => buildLedger(transactions, categories, divisions, initialBalance),
    [transactions, categories, divisions, initialBalance],
  );
  const currentBalance = useMemo(
    () => getCurrentBalance(ledger, initialBalance),
    [ledger, initialBalance],
  );
  const filteredEntries = useMemo(() => filterLedger(ledger, filters), [ledger, filters]);
  const displayedEntries = useMemo(
    () => sortLedger(filteredEntries, sortDir),
    [filteredEntries, sortDir],
  );
  const totals = useMemo(() => summarizeEntries(filteredEntries), [filteredEntries]);

  const groupOptions = useMemo(() => {
    const existing = new Set(categories.map((category) => category.grup));
    const ordered = FILTER_GROUP_ORDER.filter((group) => existing.has(group));
    for (const group of existing) {
      if (group && !ordered.includes(group)) ordered.push(group);
    }
    return ordered;
  }, [categories]);

  const divisionOptions = useMemo(
    () =>
      [...divisions].sort(
        (a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama, "id"),
      ),
    [divisions],
  );

  const hasActiveFilter =
    filters.startDate !== "" ||
    filters.endDate !== "" ||
    filters.group !== PETTY_CASH_ALL_GROUP ||
    filters.divisionId !== PETTY_CASH_ALL_DIVISION ||
    filters.search.trim() !== "" ||
    filters.showVoided !== true;

  const hasActiveTransactions = ledger.some((entry) => entry.status !== "Dibatalkan");
  const lowBalance =
    hasActiveTransactions && lowThreshold > 0 && currentBalance < lowThreshold;
  const controlsLocked = loading || gridEditing;

  const guardEditing = useCallback(() => {
    if (gridRef.current?.isEditing()) {
      notify(
        "error",
        "Masih Ada Baris Diedit",
        "Klik ✓ untuk menyimpan atau ✕ untuk membatalkan baris terlebih dahulu.",
      );
      return false;
    }
    return true;
  }, [notify]);

  const handleSheetChange = (sheet: ActiveSheet) => {
    if (sheet === activeSheet) return;
    if (!guardEditing()) return;
    setActiveSheet(sheet);
  };

  const applyFilters = (next: LedgerFilters) => {
    if (!guardEditing()) return;
    setFilters(next);
  };

  const resetFilters = useCallback(() => {
    if (gridRef.current?.isEditing()) return;
    setFilters({ ...DEFAULT_FILTERS });
  }, []);

  const handleSortToggle = () => {
    if (!guardEditing()) return;
    setSortDir((previous) => (previous === "desc" ? "asc" : "desc"));
  };

  const handleRefresh = async () => {
    if (refreshing || loading) return;
    if (!guardEditing()) return;
    setRefreshing(true);
    try {
      await loadAll();
      setLoadError(null);
      notify("success", "Data Diperbarui", "Buku Kas sudah disinkronkan ulang.");
    } catch (error) {
      notify(
        "error",
        "Gagal Memuat Ulang",
        error instanceof Error ? error.message : "Terjadi kesalahan.",
      );
    } finally {
      setRefreshing(false);
    }
  };

  const openReceipt = useCallback(
    async (entry: LedgerEntry) => {
      if (entry.receipt_path) {
        const previewWindow = window.open("about:blank", "_blank");
        if (previewWindow) previewWindow.opener = null;
        try {
          const { data, error } = await supabase.storage
            .from(PETTY_CASH_RECEIPT_BUCKET)
            .createSignedUrl(entry.receipt_path, 300);
          if (error || !data?.signedUrl) {
            throw new Error(error?.message || "Bukti tidak dapat dibuka.");
          }
          if (previewWindow) previewWindow.location.href = data.signedUrl;
          else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
        } catch (error) {
          previewWindow?.close();
          notify(
            "error",
            "Gagal Membuka Bukti",
            error instanceof Error ? error.message : "Terjadi kesalahan.",
          );
        }
        return;
      }
      if (entry.receipt_url) {
        window.open(entry.receipt_url, "_blank", "noopener,noreferrer");
      }
    },
    [notify],
  );

  const handleExport = async (format: ExportFormat) => {
    setExportOpen(false);
    if (displayedEntries.length === 0) {
      notify("error", "Tidak Ada Data", "Tidak ada baris pada filter saat ini untuk diekspor.");
      return;
    }
    try {
      const period =
        filters.startDate || filters.endDate
          ? `${filters.startDate || "awal"}_${filters.endDate || "akhir"}`
          : "semua-periode";
      const base = `Petty-Cash_Buku-Kas_${period}_${localDateStr()}`;
      await exportLedger(format, displayedEntries, totals, base);
      notify(
        "success",
        "Ekspor Berhasil",
        `${displayedEntries.length} baris diekspor ke ${format.toUpperCase()} sesuai filter.`,
      );
    } catch (error) {
      notify(
        "error",
        "Gagal Ekspor",
        error instanceof Error ? error.message : "Terjadi kesalahan saat mengekspor.",
      );
    }
  };

  return (
    <RouteGuard permission="petty-cash">
      <div className="animate-fade-in space-y-3">
        <PageHeader
          title="Petty Cash"
          description="Buku kas kecil — catat transaksi langsung di lembar kerja."
          icon={Wallet}
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                icon={Settings}
                onClick={() => setSettingsOpen(true)}
                disabled={loading}
              >
                Pengaturan
              </Button>
              {activeSheet === "buku-kas" && canInput && (
                <Button
                  size="sm"
                  icon={Plus}
                  onClick={() => gridRef.current?.startCreate()}
                  disabled={loading || Boolean(loadError)}
                >
                  Baris Baru
                </Button>
              )}
            </>
          }
        />

        {loadError && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-lg border border-danger/25 bg-danger/[0.06] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              <div>
                <p className="text-sm font-semibold text-danger">Gagal memuat data Petty Cash</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{loadError}</p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              icon={RefreshCw}
              onClick={() => {
                setLoading(true);
                setLoadError(null);
                void loadAll()
                  .catch((error) =>
                    setLoadError(
                      error instanceof Error ? error.message : "Gagal memuat data Petty Cash.",
                    ),
                  )
                  .finally(() => setLoading(false));
              }}
            >
              Coba Lagi
            </Button>
          </div>
        )}

        <section className="overflow-hidden rounded-lg border border-slate-300 bg-card shadow-sm dark:border-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-card px-3 py-2 dark:border-slate-700">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <FileSpreadsheet className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-foreground">
                  Petty Cash — {SHEET_TITLES[activeSheet]}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {activeSheet === "buku-kas"
                    ? `Lembar kerja keuangan · ${ledger.length} baris`
                    : activeSheet === "kategori"
                      ? "Master kategori pengeluaran & top-up"
                      : activeSheet === "divisi"
                        ? "Master divisi pengeluaran"
                        : "Master unit Petty Cash"}
                </p>
              </div>
            </div>

            {activeSheet === "buku-kas" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  className="flex items-center gap-2 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 dark:border-slate-700 dark:bg-slate-900/50"
                  title={`Saldo awal ${formatCurrency(initialBalance)}`}
                >
                  <span className="text-[9px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                    Saldo kas
                  </span>
                  <span
                    className={cn(
                      "font-mono text-[12px] font-bold tabular-nums",
                      currentBalance < 0 ? "text-danger" : "text-foreground",
                    )}
                  >
                    {formatCurrency(currentBalance)}
                  </span>
                  {lowBalance && (
                    <span
                      className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 text-[9px] font-semibold text-warning"
                      title={`Di bawah batas ${formatCurrency(lowThreshold)}`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      Rendah
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  disabled={refreshing || controlsLocked}
                  title="Muat ulang data"
                  aria-label="Muat ulang data Petty Cash"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-card text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-45 dark:border-slate-700"
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
                </button>

                <div ref={exportRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setExportOpen((previous) => !previous)}
                    disabled={loading || displayedEntries.length === 0}
                    aria-haspopup="menu"
                    aria-expanded={exportOpen}
                    aria-controls={exportOpen ? "petty-cash-export-menu" : undefined}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-card px-2.5 text-[11px] font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-45 dark:border-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Ekspor
                    <ChevronDown className="h-3 w-3 text-muted-foreground" />
                  </button>
                  {exportOpen && (
                    <div
                      id="petty-cash-export-menu"
                      role="menu"
                      aria-label="Format ekspor Buku Kas"
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          event.preventDefault();
                          setExportOpen(false);
                          exportRef.current?.querySelector<HTMLButtonElement>(
                            '[aria-haspopup="menu"]',
                          )?.focus({ preventScroll: true });
                        }
                      }}
                      className="absolute right-0 z-40 mt-1.5 w-48 animate-scale-in overflow-hidden rounded-xl border border-slate-300 bg-card p-1 shadow-2xl shadow-slate-950/20 dark:border-slate-700"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleExport("xlsx")}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-primary/[0.07] hover:text-primary focus-visible:bg-primary/[0.07] focus-visible:outline-none"
                      >
                        <FileSpreadsheet className="h-4 w-4 text-success" />
                        Excel (.xlsx)
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleExport("csv")}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-primary/[0.07] hover:text-primary focus-visible:bg-primary/[0.07] focus-visible:outline-none"
                      >
                        <FileText className="h-4 w-4 text-primary" />
                        CSV (.csv)
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {activeSheet === "buku-kas" && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-300 bg-slate-50/70 px-3 py-2 dark:border-slate-700 dark:bg-slate-900/30">
              <span className="mr-0.5 inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                <Filter className="h-3 w-3" />
                Filter
              </span>
              <SheetDatePicker
                value={filters.startDate}
                onChange={(value) => applyFilters({ ...filters, startDate: value })}
                placeholder="Dari tanggal"
                clearable
                disabled={controlsLocked}
                className="w-[134px]"
                ariaLabel="Filter dari tanggal"
              />
              <SheetDatePicker
                value={filters.endDate}
                onChange={(value) => applyFilters({ ...filters, endDate: value })}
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
                onChange={(value) => applyFilters({ ...filters, group: value })}
                options={[
                  { value: PETTY_CASH_ALL_GROUP, label: "Semua Kategori" },
                  ...groupOptions.map((group) => ({
                    value: group,
                    label: groupDisplayName(group),
                  })),
                ]}
                className="w-[142px]"
              />
              <SheetSelect
                ariaLabel="Filter divisi"
                value={filters.divisionId}
                disabled={controlsLocked}
                onChange={(value) => applyFilters({ ...filters, divisionId: value })}
                options={[
                  { value: PETTY_CASH_ALL_DIVISION, label: "Semua Divisi" },
                  ...divisionOptions.map((division) => ({
                    value: String(division.id),
                    label: division.nama,
                  })),
                  { value: "__NONE__", label: "Tanpa Divisi (Top-up)" },
                ]}
                className="w-[142px]"
              />
              <div className="relative min-w-[180px] flex-1 sm:flex-none">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={filters.search}
                  disabled={controlsLocked}
                  onChange={(event) =>
                    applyFilters({ ...filters, search: event.target.value })
                  }
                  placeholder="Cari keterangan, kategori, divisi…"
                  aria-label="Cari transaksi"
                  className="h-8 w-full rounded-md border border-border/80 bg-card pl-8 pr-2.5 text-[11px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 hover:border-primary/40 focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-55 sm:w-[220px]"
                />
              </div>
              <label className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 text-[10.5px] font-medium text-foreground transition-colors hover:border-primary/40 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55">
                <input
                  type="checkbox"
                  checked={filters.showVoided}
                  disabled={controlsLocked}
                  onChange={(event) =>
                    applyFilters({ ...filters, showVoided: event.target.checked })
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
                onClick={handleSortToggle}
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
                  onClick={resetFilters}
                  disabled={controlsLocked}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[10.5px] font-semibold text-primary transition-colors hover:bg-primary/[0.07] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <FilterX className="h-3.5 w-3.5" />
                  Reset filter
                </button>
              )}
            </div>
          )}

          {loading ? (
            <LoadingGrid />
          ) : activeSheet === "kategori" ? (
            <CategorySheet
              categories={categories}
              canEdit={canEdit}
              onRefresh={fetchCategories}
              notify={notify}
            />
          ) : activeSheet === "divisi" ? (
            <DivisionSheet
              divisions={divisions}
              canEdit={canEdit}
              onRefresh={fetchDivisions}
              notify={notify}
            />
          ) : activeSheet === "unit" ? (
            <UnitSheet
              units={units}
              canEdit={canEdit}
              onRefresh={fetchUnits}
              notify={notify}
            />
          ) : (
            <CashBookGrid
              ref={gridRef}
              entries={displayedEntries}
              ledgerCount={ledger.length}
              categories={categories}
              divisions={divisions}
              units={units}
              filters={filters}
              totals={totals}
              currentBalance={currentBalance}
              canInput={canInput}
              canEdit={canEdit}
              hasActiveFilter={hasActiveFilter}
              onSaved={fetchTransactions}
              onResetFilters={resetFilters}
              onOpenReceipt={(entry) => void openReceipt(entry)}
              onOpenDetail={setDetailEntry}
              onVoid={setVoidEntry}
              notify={notify}
              onEditingChange={setGridEditing}
            />
          )}

          <div className="flex flex-col border-t border-slate-300 bg-slate-100 sm:flex-row sm:items-stretch dark:border-slate-700 dark:bg-slate-800/90">
            <div
              role="tablist"
              aria-label="Lembar Petty Cash"
              className="flex items-stretch overflow-x-auto"
            >
              {SHEET_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeSheet === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSheetChange(tab.key)}
                    className={cn(
                      "relative inline-flex shrink-0 items-center gap-1.5 border-r border-slate-300 px-3.5 py-2 text-[11px] font-semibold transition-colors dark:border-slate-700",
                      active
                        ? "bg-card text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-primary"
                        : "text-muted-foreground hover:bg-card/60 hover:text-foreground",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-3 py-2 text-[10px] text-muted-foreground">
              {activeSheet === "buku-kas" ? (
                <>
                  <span>
                    Menampilkan{" "}
                    <span className="font-semibold text-foreground">{displayedEntries.length}</span>{" "}
                    dari{" "}
                    <span className="font-semibold text-foreground">{ledger.length}</span>{" "}
                    baris
                    {hasActiveFilter ? " (sesuai filter)" : ""}
                  </span>
                  <span className="hidden truncate lg:inline">
                    {gridEditing
                      ? "Enter = sel berikutnya · Ctrl+Enter = simpan · ✓ / ✕ di kolom Aksi"
                      : "Saldo berjalan otomatis · tidak berubah karena filter"}
                  </span>
                </>
              ) : activeSheet === "kategori" ? (
                <span>Master kategori Petty Cash</span>
              ) : activeSheet === "divisi" ? (
                <span>Master divisi Petty Cash</span>
              ) : (
                <span>Master unit Petty Cash</span>
              )}
            </div>
          </div>
        </section>

        <p className="px-1 text-[10.5px] leading-relaxed text-muted-foreground">
          Saldo berjalan dihitung dari saldo awal dan seluruh transaksi aktif secara kronologis,
          tidak berubah mengikuti filter. Transaksi yang dibatalkan tetap tersimpan sebagai jejak
          audit dan tidak memengaruhi saldo.
        </p>

        {detailEntry && (
          <TransactionDetailModal
            entry={detailEntry}
            onClose={() => setDetailEntry(null)}
            onOpenReceipt={(entry) => void openReceipt(entry)}
          />
        )}

        {voidEntry && (
          <VoidModal
            entry={voidEntry}
            onClose={() => setVoidEntry(null)}
            onVoided={fetchTransactions}
            notify={notify}
          />
        )}

        {settingsOpen && (
          <SettingsModal
            settings={settings}
            canEdit={canEdit}
            onClose={() => setSettingsOpen(false)}
            onSaved={fetchSettings}
            notify={notify}
          />
        )}

        {toast && (
          <Portal>
            <div
              role={toast.type === "error" ? "alert" : "status"}
              className="fixed right-4 top-4 z-[500] w-[min(380px,calc(100vw-2rem))] animate-fade-in"
            >
              <div
                className={cn(
                  "flex items-start gap-3 rounded-xl border bg-card px-4 py-3 shadow-2xl",
                  toast.type === "error" ? "border-danger/25" : "border-success/25",
                )}
              >
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                    toast.type === "error" ? "bg-danger/10" : "bg-success/10",
                  )}
                >
                  {toast.type === "error" ? (
                    <AlertTriangle className="h-4 w-4 text-danger" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-success" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-foreground">{toast.title}</p>
                  {toast.message && (
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {toast.message}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  aria-label="Tutup notifikasi"
                  className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </Portal>
        )}

        {loading && (
          <div className="pointer-events-none sr-only" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuat buku kas...
          </div>
        )}
      </div>
    </RouteGuard>
  );
}
