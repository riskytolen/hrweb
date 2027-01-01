"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  Ban,
  Building2,
  CheckCircle2,
  ChevronDown,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FilterX,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Table2,
  Tags,
  Wallet,
  X,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import DatePicker from "@/components/ui/DatePicker";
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
} from "@/lib/supabase";
import { fetchAllSupabaseRows } from "@/lib/supabase-pagination";
import {
  PETTY_CASH_ALL_DIVISION,
  PETTY_CASH_ALL_GROUP,
  PETTY_CASH_RECEIPT_BUCKET,
  buildLedger,
  filterLedger,
  formatAmount,
  formatLedgerDate,
  formatSignedAmount,
  getCurrentBalance,
  sortLedger,
  summarizeEntries,
  type LedgerEntry,
  type LedgerFilters,
  type LedgerTransaction,
  type SortDirection,
} from "@/lib/petty-cash";
import { exportLedger, type ExportFormat } from "@/lib/petty-cash-export";
import TransactionModal from "@/components/petty-cash/TransactionModal";
import TransactionDetailModal from "@/components/petty-cash/TransactionDetailModal";
import VoidModal from "@/components/petty-cash/VoidModal";
import SettingsModal from "@/components/petty-cash/SettingsModal";
import { CategorySheet, DivisionSheet } from "@/components/petty-cash/MasterSheets";

type ActiveSheet = "buku-kas" | "kategori" | "divisi";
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
];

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
    <div className="min-h-[430px] p-3">
      <div className="mb-3 h-8 w-full animate-pulse rounded-md bg-muted" />
      {Array.from({ length: 7 }).map((_, index) => (
        <div
          key={index}
          className="flex items-center gap-4 border-b border-border/50 px-2 py-3.5"
          style={{ opacity: 1 - index * 0.1 }}
        >
          <div className="h-3 w-6 animate-pulse rounded bg-muted" />
          <div className="h-3 w-20 animate-pulse rounded bg-muted" />
          <div className="h-3 w-24 animate-pulse rounded bg-muted" />
          <div className="h-3 w-36 animate-pulse rounded bg-muted" />
          <div className="h-3 flex-1 animate-pulse rounded bg-muted" />
          <div className="h-3 w-20 animate-pulse rounded bg-muted" />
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
  const [settings, setSettings] = useState<DbPettyCashSettings | null>(null);

  const [activeSheet, setActiveSheet] = useState<ActiveSheet>("buku-kas");
  const [filters, setFilters] = useState<LedgerFilters>({ ...DEFAULT_FILTERS });
  const [sortDir, setSortDir] = useState<SortDirection>("desc");

  const [transactionModal, setTransactionModal] = useState<{
    mode: "create" | "edit";
    entry?: LedgerEntry;
  } | null>(null);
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
    await Promise.all([fetchTransactions(), fetchCategories(), fetchDivisions(), fetchSettings()]);
  }, [fetchTransactions, fetchCategories, fetchDivisions, fetchSettings]);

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

  const handleRefresh = async () => {
    if (refreshing) return;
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

  const openRow = (entry: LedgerEntry) => {
    if (canEdit && entry.status === "Aktif") {
      setTransactionModal({ mode: "edit", entry });
    } else {
      setDetailEntry(entry);
    }
  };

  return (
    <RouteGuard permission="petty-cash">
      <div className="space-y-4 animate-fade-in">
        <PageHeader
          title="Petty Cash"
          description="Buku kas kecil — catat, telusuri, dan ekspor transaksi."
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
              {canInput && (
                <Button
                  size="sm"
                  icon={Plus}
                  onClick={() => setTransactionModal({ mode: "create" })}
                  disabled={loading || Boolean(loadError)}
                >
                  Tambah Transaksi
                </Button>
              )}
            </>
          }
        />

        <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm lg:grid-cols-4">
          <div className="border-b border-r border-border/70 p-3.5 lg:border-b-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Saldo kas saat ini
            </p>
            <p
              className={cn(
                "mt-1 font-mono text-xl font-bold tabular-nums sm:text-2xl",
                currentBalance < 0 ? "text-danger" : "text-foreground",
              )}
            >
              {formatCurrency(currentBalance)}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
              <span>Saldo awal {formatCurrency(initialBalance)}</span>
              {lowBalance && (
                <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 font-semibold text-warning">
                  <AlertTriangle className="h-3 w-3" />
                  Di bawah batas
                </span>
              )}
            </div>
          </div>
          <div className="border-b border-border/70 p-3.5 lg:border-b-0 lg:border-r">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Uang masuk <span className="font-medium normal-case tracking-normal">(filter)</span>
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-success sm:text-2xl">
              {formatCurrency(totals.totalIn)}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground">Top-up &amp; pemasukan aktif</p>
          </div>
          <div className="border-r border-border/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Uang keluar <span className="font-medium normal-case tracking-normal">(filter)</span>
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-danger sm:text-2xl">
              {formatCurrency(totals.totalOut)}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground">Pengeluaran aktif</p>
          </div>
          <div className="p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              Baris tampil
            </p>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              {totals.totalCount}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground">
              {totals.activeCount} aktif
              {totals.voidCount > 0 ? ` · ${totals.voidCount} dibatalkan` : ""}
            </p>
          </div>
        </div>

        {loadError && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-danger/25 bg-danger/[0.06] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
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

        <section className="overflow-hidden rounded-xl border border-border/80 bg-card shadow-sm">
          <div className="flex flex-col gap-3 border-b border-border/70 bg-card px-3 py-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="tablist"
              aria-label="Lembar Petty Cash"
              className="flex items-center gap-1 overflow-x-auto"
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
                    onClick={() => setActiveSheet(tab.key)}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-all",
                      active
                        ? "border-primary/30 bg-primary/[0.08] text-primary shadow-sm"
                        : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {activeSheet === "buku-kas" && (
                <>
                  <button
                    type="button"
                    onClick={handleRefresh}
                    disabled={refreshing || loading}
                    title="Muat ulang data"
                    aria-label="Muat ulang data Petty Cash"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-50"
                  >
                    <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
                  </button>
                  <div ref={exportRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setExportOpen((prev) => !prev)}
                      disabled={loading || displayedEntries.length === 0}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Ekspor
                      <ChevronDown className="h-3 w-3 text-muted-foreground" />
                    </button>
                    {exportOpen && (
                      <div className="absolute right-0 z-40 mt-1.5 w-48 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-xl">
                        <button
                          type="button"
                          onClick={() => void handleExport("xlsx")}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-primary/[0.07] hover:text-primary"
                        >
                          <FileSpreadsheet className="h-4 w-4 text-success" />
                          Excel (.xlsx)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExport("csv")}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-primary/[0.07] hover:text-primary"
                        >
                          <FileText className="h-4 w-4 text-primary" />
                          CSV (.csv)
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {activeSheet === "buku-kas" && (
            <div className="flex flex-wrap items-end gap-2 border-b border-border/70 bg-muted/20 px-3 py-2.5">
              <DatePicker
                value={filters.startDate}
                onChange={(value) => setFilters((prev) => ({ ...prev, startDate: value }))}
                placeholder="Dari tanggal"
                clearable
                className="w-[146px]"
                ariaLabel="Filter dari tanggal"
              />
              <DatePicker
                value={filters.endDate}
                onChange={(value) => setFilters((prev) => ({ ...prev, endDate: value }))}
                placeholder="Sampai tanggal"
                clearable
                className="w-[146px]"
                ariaLabel="Filter sampai tanggal"
              />
              <select
                aria-label="Filter kategori"
                value={filters.group}
                onChange={(event) =>
                  setFilters((prev) => ({ ...prev, group: event.target.value }))
                }
                className="h-[42px] rounded-xl border border-border/80 bg-card px-2.5 text-xs font-medium text-foreground outline-none transition-colors hover:border-primary/40 focus:border-primary focus:ring-4 focus:ring-primary/10"
              >
                <option value={PETTY_CASH_ALL_GROUP}>Semua Kategori</option>
                {groupOptions.map((group) => (
                  <option key={group} value={group}>
                    {groupDisplayName(group)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter divisi"
                value={filters.divisionId}
                onChange={(event) =>
                  setFilters((prev) => ({ ...prev, divisionId: event.target.value }))
                }
                className="h-[42px] rounded-xl border border-border/80 bg-card px-2.5 text-xs font-medium text-foreground outline-none transition-colors hover:border-primary/40 focus:border-primary focus:ring-4 focus:ring-primary/10"
              >
                <option value={PETTY_CASH_ALL_DIVISION}>Semua Divisi</option>
                {divisionOptions.map((division) => (
                  <option key={division.id} value={String(division.id)}>
                    {division.nama}
                  </option>
                ))}
                <option value="__NONE__">Tanpa Divisi (Top-up)</option>
              </select>
              <div className="relative min-w-[190px] flex-1 sm:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={filters.search}
                  onChange={(event) =>
                    setFilters((prev) => ({ ...prev, search: event.target.value }))
                  }
                  placeholder="Cari keterangan, kategori, divisi..."
                  aria-label="Cari transaksi"
                  className="h-[42px] w-full rounded-xl border border-border/80 bg-card pl-9 pr-3 text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 hover:border-primary/40 focus:border-primary focus:ring-4 focus:ring-primary/10 sm:w-[240px]"
                />
              </div>
              <label className="flex h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-border/80 bg-card px-2.5 text-[11px] font-medium text-muted-foreground">
                <input
                  type="checkbox"
                  checked={filters.showVoided}
                  onChange={(event) =>
                    setFilters((prev) => ({ ...prev, showVoided: event.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-[var(--primary)]"
                />
                Tampilkan batal
              </label>
              <button
                type="button"
                onClick={() => setSortDir((prev) => (prev === "desc" ? "asc" : "desc"))}
                title="Ubah urutan tanggal"
                className="inline-flex h-[42px] items-center gap-1.5 rounded-xl border border-border/80 bg-card px-2.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
              >
                <ArrowDownUp className="h-3.5 w-3.5" />
                {sortDir === "desc" ? "Terbaru dulu" : "Terlama dulu"}
              </button>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => setFilters({ ...DEFAULT_FILTERS })}
                  className="inline-flex h-[42px] items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/[0.07]"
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
          ) : (
            <>
              <div className="max-h-[calc(100dvh-21rem)] min-h-[430px] overflow-auto">
                <table className="w-full min-w-[1296px] table-fixed border-collapse text-left">
                  <colgroup>
                    <col className="w-[46px]" />
                    <col className="w-[92px]" />
                    <col className="w-[112px]" />
                    <col className="w-[134px]" />
                    <col className="w-[176px]" />
                    <col />
                    <col className="w-[116px]" />
                    <col className="w-[116px]" />
                    <col className="w-[124px]" />
                    <col className="w-[64px]" />
                    <col className="w-[102px]" />
                  </colgroup>
                  <thead className="sticky top-0 z-20">
                    <tr className="bg-muted text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
                      <th className="border-b border-r border-border/80 px-2 py-2.5 text-center font-bold">
                        No.
                      </th>
                      <th className="border-b border-r border-border/80 px-2.5 py-2.5 font-bold">
                        Tanggal
                      </th>
                      <th className="border-b border-r border-border/80 px-2.5 py-2.5 font-bold">
                        Divisi
                      </th>
                      <th className="border-b border-r border-border/80 px-2.5 py-2.5 font-bold">
                        Kategori
                      </th>
                      <th className="border-b border-r border-border/80 px-2.5 py-2.5 font-bold">
                        Subkategori
                      </th>
                      <th className="border-b border-r border-border/80 px-2.5 py-2.5 font-bold">
                        Keterangan
                      </th>
                      <th className="border-b border-r border-border/80 px-2.5 py-2.5 text-right font-bold">
                        Uang Masuk (Rp)
                      </th>
                      <th className="border-b border-r border-border/80 px-2.5 py-2.5 text-right font-bold">
                        Uang Keluar (Rp)
                      </th>
                      <th className="border-b border-r border-border/80 px-2.5 py-2.5 text-right font-bold">
                        Saldo (Rp)
                      </th>
                      <th className="border-b border-r border-border/80 px-1.5 py-2.5 text-center font-bold">
                        Bukti
                      </th>
                      <th className="border-b border-border/80 px-1.5 py-2.5 text-center font-bold">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedEntries.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="h-[330px] px-6 text-center align-middle">
                          {transactions.length === 0 ? (
                            <div className="mx-auto max-w-md space-y-3">
                              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-muted">
                                <Table2 className="h-5 w-5 text-muted-foreground" />
                              </span>
                              <div>
                                <p className="text-sm font-bold text-foreground">
                                  Buku Kas masih kosong
                                </p>
                                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                  Mulai catat pengeluaran atau top-up. Kategori dan divisi sudah
                                  mengikuti sheet DATA BARU PATTY CASH.
                                </p>
                              </div>
                              {canInput && (
                                <Button
                                  size="sm"
                                  icon={Plus}
                                  onClick={() => setTransactionModal({ mode: "create" })}
                                >
                                  Catat Transaksi Pertama
                                </Button>
                              )}
                            </div>
                          ) : (
                            <div className="mx-auto max-w-md space-y-3">
                              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-muted">
                                <Search className="h-5 w-5 text-muted-foreground" />
                              </span>
                              <div>
                                <p className="text-sm font-bold text-foreground">
                                  Tidak ada transaksi yang cocok
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                  Ubah periode, kategori, divisi, atau kata pencarian.
                                </p>
                              </div>
                              {hasActiveFilter && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  icon={FilterX}
                                  onClick={() => setFilters({ ...DEFAULT_FILTERS })}
                                >
                                  Reset Filter
                                </Button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ) : (
                      displayedEntries.map((entry, index) => {
                        const isVoid = entry.status === "Dibatalkan";
                        const isIncome = entry.cash_in > 0;
                        const hasReceipt = Boolean(entry.receipt_path || entry.receipt_url);
                        return (
                          <tr
                            key={entry.id}
                            onDoubleClick={(event) => {
                              if ((event.target as HTMLElement).closest("button")) return;
                              openRow(entry);
                            }}
                            className={cn(
                              "border-b border-border/50 align-middle text-[11.5px]",
                              isVoid
                                ? "bg-muted/25 text-muted-foreground"
                                : "text-foreground hover:bg-primary/[0.035]",
                            )}
                          >
                            <td className="border-r border-border/50 px-2 py-2 text-center font-mono text-[10.5px] text-muted-foreground">
                              {index + 1}
                            </td>
                            <td className="whitespace-nowrap border-r border-border/50 px-2.5 py-2 font-mono text-[10.5px] text-muted-foreground">
                              {formatLedgerDate(entry.tanggal)}
                            </td>
                            <td
                              className="truncate border-r border-border/50 px-2.5 py-2 text-[11px] font-medium"
                              title={entry.divisiNama}
                            >
                              {entry.divisiNama}
                            </td>
                            <td
                              className="truncate border-r border-border/50 px-2.5 py-2 text-[10.5px] font-semibold"
                              title={entry.kategori}
                            >
                              {entry.kategori}
                            </td>
                            <td
                              className={cn(
                                "truncate border-r border-border/50 px-2.5 py-2 text-[11px]",
                                isVoid && "line-through",
                              )}
                              title={entry.subkategori}
                            >
                              {entry.subkategori}
                            </td>
                            <td className="border-r border-border/50 px-2.5 py-2">
                              {isVoid && (
                                <span className="mr-1.5 inline-flex rounded bg-danger/10 px-1 py-0.5 align-middle text-[8.5px] font-bold uppercase tracking-wide text-danger">
                                  Dibatalkan
                                </span>
                              )}
                              <span
                                className={cn(
                                  "break-words",
                                  isVoid && "line-through",
                                )}
                              >
                                {entry.keterangan}
                              </span>
                            </td>
                            <td
                              className={cn(
                                "border-r border-border/50 px-2.5 py-2 text-right font-mono tabular-nums",
                                isIncome && !isVoid ? "font-semibold text-success" : "text-muted-foreground",
                                isVoid && "line-through",
                              )}
                            >
                              {isIncome ? formatAmount(entry.cash_in) : "—"}
                            </td>
                            <td
                              className={cn(
                                "border-r border-border/50 px-2.5 py-2 text-right font-mono tabular-nums",
                                !isIncome && !isVoid ? "font-semibold text-danger" : "text-muted-foreground",
                                isVoid && "line-through",
                              )}
                            >
                              {!isIncome ? formatAmount(entry.cash_out) : "—"}
                            </td>
                            <td
                              className={cn(
                                "border-r border-border/50 px-2.5 py-2 text-right font-mono font-semibold tabular-nums",
                                entry.saldoSetelah != null && entry.saldoSetelah < 0
                                  ? "text-danger"
                                  : "text-foreground",
                                isVoid && "text-muted-foreground",
                              )}
                            >
                              {entry.saldoSetelah == null
                                ? "—"
                                : formatSignedAmount(entry.saldoSetelah)}
                            </td>
                            <td className="border-r border-border/50 px-1.5 py-2 text-center">
                              {hasReceipt ? (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void openReceipt(entry);
                                  }}
                                  title={`Lihat bukti${entry.receipt_name ? `: ${entry.receipt_name}` : ""}`}
                                  aria-label={`Lihat bukti transaksi ${entry.keterangan}`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-primary transition-colors hover:bg-primary/10"
                                >
                                  <Paperclip className="h-3.5 w-3.5" />
                                </button>
                              ) : (
                                <span className="text-muted-foreground/60">—</span>
                              )}
                            </td>
                            <td className="px-1.5 py-2">
                              <div className="flex items-center justify-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setDetailEntry(entry);
                                  }}
                                  title="Detail transaksi"
                                  aria-label={`Detail transaksi ${entry.keterangan}`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </button>
                                {canEdit && !isVoid && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setTransactionModal({ mode: "edit", entry });
                                      }}
                                      title="Ubah transaksi"
                                      aria-label={`Ubah transaksi ${entry.keterangan}`}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setVoidEntry(entry);
                                      }}
                                      title="Batalkan transaksi"
                                      aria-label={`Batalkan transaksi ${entry.keterangan}`}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger"
                                    >
                                      <Ban className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  {displayedEntries.length > 0 && (
                    <tfoot className="sticky bottom-0 z-10 bg-muted/95 backdrop-blur">
                      <tr className="border-t border-border bg-muted/90 text-[10.5px] font-bold">
                        <td
                          colSpan={5}
                          className="border-r border-border/70 px-3 py-2.5 text-right uppercase tracking-[0.1em] text-muted-foreground"
                        >
                          Total sesuai filter
                        </td>
                        <td className="border-r border-border/70 px-2.5 py-2.5 text-muted-foreground">
                          {totals.activeCount} transaksi aktif
                          {totals.voidCount > 0 ? ` · ${totals.voidCount} dibatalkan` : ""}
                        </td>
                        <td className="border-r border-border/70 px-2.5 py-2.5 text-right font-mono tabular-nums text-success">
                          {formatAmount(totals.totalIn)}
                        </td>
                        <td className="border-r border-border/70 px-2.5 py-2.5 text-right font-mono tabular-nums text-danger">
                          {formatAmount(totals.totalOut)}
                        </td>
                        <td className="border-r border-border/70 px-2.5 py-2.5" />
                        <td colSpan={2} className="px-2.5 py-2.5" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card px-3 py-2 text-[10.5px] text-muted-foreground">
                <span>
                  Menampilkan <span className="font-semibold text-foreground">{displayedEntries.length}</span> dari{" "}
                  <span className="font-semibold text-foreground">{ledger.length}</span> baris Buku Kas
                  {hasActiveFilter ? " (sesuai filter)" : ""}
                </span>
                <span className="hidden sm:inline">
                  {canEdit
                    ? "Klik dua kali baris untuk mengubah · Geser tabel untuk kolom lain"
                    : "Klik ikon mata untuk detail · Geser tabel untuk kolom lain"}
                </span>
              </div>
            </>
          )}
        </section>

        <p className="px-1 text-[10.5px] leading-relaxed text-muted-foreground">
          Saldo berjalan dihitung dari saldo awal dan seluruh transaksi aktif secara kronologis,
          tidak berubah mengikuti filter. Transaksi yang dibatalkan tetap tersimpan sebagai jejak
          audit dan tidak memengaruhi saldo.
        </p>

        {transactionModal && (
          <TransactionModal
            mode={transactionModal.mode}
            transaction={transactionModal.entry ?? null}
            categories={categories}
            divisions={divisions}
            onClose={() => setTransactionModal(null)}
            onSaved={fetchTransactions}
            notify={notify}
          />
        )}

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
