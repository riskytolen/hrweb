"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Landmark, Plus, Search, Pencil, Trash2, X, RefreshCw, FileDown, ChevronDown,
  AlertTriangle, ArrowUpRight, ArrowDownRight, ArrowUpDown, Wallet, Scale, Receipt, PiggyBank,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import Portal from "@/components/ui/Portal";
import DatePicker from "@/components/ui/DatePicker";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import RouteGuard from "@/components/RouteGuard";
import { cn, formatCurrency, localDateStr } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import type { DbFinanceCashAdjustment, DbFinanceCompanySettings } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { useAuth } from "@/components/AuthProvider";
import { downloadCsv, fmtDate, summarizeOutstandingReceivables } from "@/lib/finance";
import {
  computeCashFlowPeriod, buildCashFlowFilename, exportCashFlowPdf, formatCashPeriodLabel,
} from "@/lib/finance-cash-flow-report";
import { monthStartOf, parseFinanceDbError } from "@/lib/finance-closing";

interface Toast { id: number; type: "success" | "error"; msg: string }

const inputClass = "w-full px-3 py-2.5 rounded-xl border border-border bg-muted/30 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 placeholder:text-muted-foreground/50 text-foreground";

export default function FinanceArusKasPage() {
  const { getPermissionLevel } = useAuth();
  const permLevel = getPermissionLevel("finance");
  const canInput = permLevel === "input" || permLevel === "edit";
  const canEdit = permLevel === "edit";

  const [loading, setLoading] = useState(true);
  const [initialBalance, setInitialBalance] = useState(0);
  const [invoices, setInvoices] = useState<{ id: number; invoice_date: string; total_amount: number }[]>([]);
  const [payments, setPayments] = useState<{ id: number; invoice_id: number; payment_date: string; amount: number; method: string | null; invoice_no: string; client_name: string | null }[]>([]);
  const [expenses, setExpenses] = useState<{ id: number; expense_date: string; amount: number; method: string | null; description: string; category_name: string | null }[]>([]);
  const [adjustments, setAdjustments] = useState<DbFinanceCashAdjustment[]>([]);
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState("Semua");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [company, setCompany] = useState<DbFinanceCompanySettings | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((type: "success" | "error", msg: string) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, type, msg }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);

  // ─── Adjustment form ───
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<DbFinanceCashAdjustment | null>(null);
  const [form, setForm] = useState({ adjustment_date: localDateStr(), type: "Masuk" as "Masuk" | "Keluar", amount: 0, description: "", notes: "" });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const [deleteConfirm, setDeleteConfirm] = useState<{ id: number; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [closedMonths, setClosedMonths] = useState<Set<string>>(new Set());
  const isClosedDate = (dateStr: string) => closedMonths.has(monthStartOf(dateStr));

  useEffect(() => {
    const handler = (e: MouseEvent) => { if (exportRef.current && !exportRef.current.contains(e.target as Node)) setShowExportMenu(false); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const PAGE = 1000;
      async function fetchPaged(table: string, select: string, orders: { col: string; asc: boolean }[]) {
        const all: Record<string, unknown>[] = [];
        let offset = 0;
        for (;;) {
          let q = (supabase.from(table as never).select(select) as unknown as {
            order(col: string, opts: { ascending: boolean }): unknown;
            range(from: number, to: number): Promise<{ data: Record<string, unknown>[] | null; error: unknown }>;
          });
          for (const o of orders) q = q.order(o.col, { ascending: o.asc }) as typeof q;
          const { data, error } = await q.range(offset, offset + PAGE - 1);
          if (error) throw error;
          const rows = (data ?? []) as Record<string, unknown>[];
          all.push(...rows);
          if (rows.length < PAGE) break;
          offset += PAGE;
          if (offset > 20000) break;
        }
        return all;
      }
      const [settingsRes, invRaw, payRaw, expRaw, adjRaw] = await Promise.all([
        supabase.from("finance_company_settings").select("*").eq("id", 1).maybeSingle(),
        fetchPaged("finance_invoices", "id, invoice_date, total_amount", [{ col: "invoice_date", asc: true }, { col: "id", asc: true }]),
        fetchPaged("finance_invoice_payments", "id, invoice_id, payment_date, amount, method, invoice:finance_invoices(invoice_no, client:finance_clients(contact_name, company_name))", [{ col: "payment_date", asc: true }, { col: "id", asc: true }]),
        fetchPaged("finance_expenses", "id, expense_date, amount, method, description, category:finance_expense_categories(name)", [{ col: "expense_date", asc: true }, { col: "id", asc: true }]),
        fetchPaged("finance_cash_adjustments", "*", [{ col: "adjustment_date", asc: true }, { col: "id", asc: true }]),
      ]);
      if (settingsRes.error) throw settingsRes.error;
      const settingsData = settingsRes.data as DbFinanceCompanySettings | null;
      if (settingsData) {
        setInitialBalance(Number(settingsData.initial_cash_balance) || 0);
        setCompany(settingsData);
      }
      setInvoices(invRaw as unknown as { id: number; invoice_date: string; total_amount: number }[]);
      setPayments((payRaw as unknown as { id: number; invoice_id: number; payment_date: string; amount: number; method: string | null; invoice: { invoice_no: string; client: { contact_name: string; company_name: string | null } | null } | null }[]).map((p) => ({
        id: p.id,
        invoice_id: p.invoice_id,
        payment_date: p.payment_date,
        amount: p.amount,
        method: p.method,
        invoice_no: p.invoice?.invoice_no ?? "Invoice",
        client_name: p.invoice?.client ? (p.invoice.client.company_name || p.invoice.client.contact_name) : null,
      })));
      setExpenses((expRaw as unknown as { id: number; expense_date: string; amount: number; method: string | null; description: string; category: { name: string } | null }[]).map((e) => ({
        id: e.id,
        expense_date: e.expense_date,
        amount: e.amount,
        method: e.method,
        description: e.description,
        category_name: e.category?.name ?? null,
      })));
      setAdjustments(adjRaw as unknown as DbFinanceCashAdjustment[]);
      try {
        const { data: stData } = await (supabase.from("finance_month_status" as never).select("period_start, state") as unknown as Promise<{ data: { period_start: string; state: string }[] | null }>);
        if (stData) setClosedMonths(new Set(stData.filter((s) => s.state === "close").map((s) => s.period_start)));
      } catch {
        /* opsional */
      }
    } catch {
      addToast("error", "Gagal memuat data arus kas.");
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    (async () => { await fetchAll(); })();
  }, [fetchAll]);

  // Periode akuntansi: tanggal menentukan saldo awal/akhir; search/jenis hanya filter tampilan.
  const period = useMemo(
    () => computeCashFlowPeriod(initialBalance, payments, expenses, adjustments, dateFrom, dateTo),
    [initialBalance, payments, expenses, adjustments, dateFrom, dateTo],
  );
  const stats = period.summary;
  const periodLabel = useMemo(() => formatCashPeriodLabel(dateFrom, dateTo), [dateFrom, dateTo]);
  // Piutang dihitung per akhir periode filter (atau hari ini bila tanpa batas akhir).
  const receivablesAsOf = useMemo(
    () => summarizeOutstandingReceivables(invoices, payments, dateTo || localDateStr()),
    [invoices, payments, dateTo],
  );
  const netPlusReceivables = stats.net + receivablesAsOf.total;
  const receivablesRefLabel = dateTo ? fmtDate(dateTo) : "hari ini";

  const filtered = useMemo(() => {
    const s = search.toLowerCase();
    return period.entries.filter((e) => {
      const matchSearch = !s || e.label.toLowerCase().includes(s) || e.detail.toLowerCase().includes(s) || (e.method || "").toLowerCase().includes(s);
      const matchType = filterType === "Semua" || (filterType === "Masuk" ? e.masuk > 0 : filterType === "Keluar" ? e.keluar > 0 : true);
      return matchSearch && matchType;
    });
  }, [period, search, filterType]);

  // Urutan tampilan saja: entri, saldo berjalan, dan ekspor tetap kronologis.
  const displayedEntries = useMemo(
    () => (sortOrder === "desc" ? [...filtered].reverse() : filtered),
    [filtered, sortOrder],
  );

  const companyInfo = useMemo(() => ({
    company_name: company?.company_name || "Perusahaan",
    address: company?.address ?? null,
    phone: company?.phone ?? null,
    email: company?.email ?? null,
    npwp: company?.npwp ?? null,
    logo_url: company?.logo_url ?? null,
  }), [company]);

  const openNew = () => {
    setEditing(null);
    setFormError("");
    setForm({ adjustment_date: localDateStr(), type: "Masuk", amount: 0, description: "", notes: "" });
    setShowForm(true);
  };

  const openEdit = (a: DbFinanceCashAdjustment) => {
    setEditing(a);
    setFormError("");
    setForm({ adjustment_date: a.adjustment_date, type: a.type, amount: a.amount, description: a.description, notes: a.notes || "" });
    setShowForm(true);
  };

  const save = async () => {
    if (!form.adjustment_date || !form.description.trim() || form.amount <= 0) {
      setFormError("Lengkapi field wajib (tanggal, deskripsi, nominal > 0).");
      return;
    }
    if ((editing && isClosedDate(editing.adjustment_date)) || isClosedDate(form.adjustment_date)) {
      setFormError(`Periode ${form.adjustment_date.slice(0, 7)} sudah ditutup. Transaksi bertanggal periode tersebut dikunci.`);
      return;
    }
    setSaving(true);
    setFormError("");
    const payload = { adjustment_date: form.adjustment_date, type: form.type, amount: form.amount, description: form.description.trim(), notes: form.notes || null };
    try {
      if (editing) {
        const { error } = await supabase.from("finance_cash_adjustments").update(payload).eq("id", editing.id);
        if (error) throw error;
        await logAudit({ supabase, action: "update", entityType: "finance_cash_adjustments", entityId: editing.id, entityLabel: payload.description, newData: payload });
        addToast("success", "Penyesuaian diperbarui.");
      } else {
        const { error } = await supabase.from("finance_cash_adjustments").insert(payload);
        if (error) throw error;
        await logAudit({ supabase, action: "create", entityType: "finance_cash_adjustments", entityLabel: payload.description, newData: payload });
        addToast("success", "Penyesuaian kas dicatat.");
      }
      setShowForm(false);
      fetchAll();
    } catch (err) {
      setFormError(parseFinanceDbError(err));
    } finally {
      setSaving(false);
    }
  };

  const del = async (id: number) => {
    const target = adjustments.find((a) => a.id === id);
    if (target && isClosedDate(target.adjustment_date)) {
      addToast("error", `Periode ${target.adjustment_date.slice(0, 7)} sudah ditutup.`);
      setDeleteConfirm(null);
      return;
    }
    setDeleting(true);
    try {
      const { error } = await supabase.from("finance_cash_adjustments").delete().eq("id", id);
      if (error) throw error;
      await logAudit({ supabase, action: "delete", entityType: "finance_cash_adjustments", entityId: id, entityLabel: "Penyesuaian kas" });
      addToast("success", "Penyesuaian dihapus.");
      fetchAll();
    } catch (err) {
      addToast("error", parseFinanceDbError(err));
    } finally {
      setDeleting(false);
      setDeleteConfirm(null);
    }
  };

  const exportCsv = () => {
    const shownIn = filtered.reduce((s, e) => s + e.masuk, 0);
    const shownOut = filtered.reduce((s, e) => s + e.keluar, 0);
    const rows: (string | number | null | undefined)[][] = [
      ["Arus Kas", periodLabel],
      ["Saldo Awal Periode", stats.openingBalance],
      ["No", "Tanggal", "Jenis", "Keterangan", "Detail", "Metode", "Masuk (Rp)", "Keluar (Rp)", "Saldo (Rp)"],
      ...filtered.map((e, i) => [i + 1, e.tanggal, e.type === "payment" ? "Pembayaran" : e.type === "expense" ? "Pengeluaran" : "Penyesuaian", e.label, e.detail, e.method || "", e.masuk, e.keluar, e.balance]),
      ["", "", "", `Total (${filtered.length} baris tampil)`, "", "", shownIn, shownOut, ""],
      ["Saldo Akhir Periode", stats.endingBalance],
      ["Total Piutang", receivablesAsOf.total],
      ["Invoice Belum Lunas", receivablesAsOf.count],
      ["Selisih Bersih + Piutang", netPlusReceivables],
      ["Catatan", "Selisih + piutang bukan saldo kas; piutang belum tentu tertagih."],
    ];
    downloadCsv(buildCashFlowFilename("csv", dateFrom, dateTo), rows);
    setShowExportMenu(false);
  };

  const exportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportCashFlowPdf({
        entries: period.entries,
        summary: stats,
        receivables: { total: receivablesAsOf.total, count: receivablesAsOf.count },
        netPlusReceivables,
        from: dateFrom,
        to: dateTo,
        company: companyInfo,
      });
      setShowExportMenu(false);
      addToast("success", "PDF Buku Kas diunduh.");
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Gagal membuat PDF arus kas.");
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <RouteGuard permission="finance">
      <PageHeader
        title="Arus Kas"
        description="Mutasi kas masuk & keluar dengan saldo berjalan"
        icon={Landmark}
        actions={
          <div className="relative" ref={exportRef}>
            <button
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-semibold border border-border hover:bg-muted"
            >
              <FileDown className="w-4 h-4" />
              Export
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {showExportMenu && (
              <div className="absolute right-0 top-full mt-2 w-56 bg-card border border-border rounded-xl shadow-xl overflow-hidden z-20">
                <button onClick={exportCsv} className="w-full text-left px-4 py-2.5 text-sm hover:bg-muted">
                  Export CSV
                </button>
                <button onClick={() => { void exportPdf(); }} disabled={exportingPdf} className="w-full text-left px-4 py-2.5 text-sm hover:bg-muted disabled:opacity-50">
                  {exportingPdf ? "Membuat PDF..." : "Export PDF"}
                </button>
              </div>
            )}
          </div>
        }
      />

      {/* KPI */}
      <div className="grid gap-3 sm:gap-4 grid-cols-2 xl:grid-cols-3 mb-4">
        <div className="bg-card rounded-2xl border border-border p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground">Saldo Kas</p>
            <div className="w-8 h-8 rounded-lg bg-primary-light flex items-center justify-center"><Wallet className="w-4 h-4 text-primary" /></div>
          </div>
          <p className={cn("text-xl sm:text-2xl font-bold mt-1.5 tabular-nums", stats.endingBalance < 0 ? "text-danger" : "text-foreground")}>{formatCurrency(stats.endingBalance)}</p>
          <p className="text-[11px] text-muted-foreground mt-1">Saldo awal periode {formatCurrency(stats.openingBalance)}</p>
        </div>
        <div className="bg-card rounded-2xl border border-border p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground">Total Kas Masuk</p>
            <div className="w-8 h-8 rounded-lg bg-success-light flex items-center justify-center"><ArrowUpRight className="w-4 h-4 text-success" /></div>
          </div>
          <p className="text-xl sm:text-2xl font-bold text-success mt-1.5 tabular-nums">{formatCurrency(stats.totalIn)}</p>
          <p className="text-[11px] text-muted-foreground mt-1">{stats.countIn} transaksi</p>
        </div>
        <div className="bg-card rounded-2xl border border-border p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground">Total Kas Keluar</p>
            <div className="w-8 h-8 rounded-lg bg-danger-light flex items-center justify-center"><ArrowDownRight className="w-4 h-4 text-danger" /></div>
          </div>
          <p className="text-xl sm:text-2xl font-bold text-danger mt-1.5 tabular-nums">{formatCurrency(stats.totalOut)}</p>
          <p className="text-[11px] text-muted-foreground mt-1">{stats.countOut} transaksi</p>
        </div>
        <div className="bg-card rounded-2xl border border-border p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground">Selisih Bersih</p>
            <div className="w-8 h-8 rounded-lg bg-warning-light flex items-center justify-center"><Scale className="w-4 h-4 text-warning" /></div>
          </div>
          <p className={cn("text-xl sm:text-2xl font-bold mt-1.5 tabular-nums", stats.net >= 0 ? "text-success" : "text-danger")}>
            {stats.net >= 0 ? "+" : "−"}{formatCurrency(Math.abs(stats.net))}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">Kas masuk − kas keluar</p>
        </div>
        <div className="bg-card rounded-2xl border border-border p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground">Total Piutang</p>
            <div className="w-8 h-8 rounded-lg bg-warning-light flex items-center justify-center"><Receipt className="w-4 h-4 text-warning" /></div>
          </div>
          <p className="text-xl sm:text-2xl font-bold text-warning mt-1.5 tabular-nums">{formatCurrency(receivablesAsOf.total)}</p>
          <p className="text-[11px] text-muted-foreground mt-1">{receivablesAsOf.count} invoice belum lunas • posisi {receivablesRefLabel}</p>
        </div>
        <div className="bg-card rounded-2xl border border-border p-4 sm:p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground">Selisih Bersih + Piutang</p>
            <div className="w-8 h-8 rounded-lg bg-primary-light flex items-center justify-center"><PiggyBank className="w-4 h-4 text-primary" /></div>
          </div>
          <p className="text-xl sm:text-2xl font-bold text-primary mt-1.5 tabular-nums">{formatCurrency(netPlusReceivables)}</p>
          <p className="text-[11px] text-muted-foreground mt-1">Termasuk tagihan belum tertagih • bukan saldo kas</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="p-4 border-b border-border flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-2 bg-muted rounded-xl px-3 py-2 flex-1 max-w-sm">
              <Search className="w-4 h-4 text-muted-foreground" />
              <input type="text" placeholder="Cari keterangan, invoice, metode..." value={search} onChange={(e) => setSearch(e.target.value)} className="bg-transparent text-sm outline-none w-full text-foreground placeholder:text-muted-foreground/60" />
            </div>
            <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="px-3 py-2 rounded-xl border border-border bg-muted/30 text-sm text-foreground outline-none">
              {["Semua", "Masuk", "Keluar"].map((s) => <option key={s}>{s}</option>)}
            </select>
            <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/30 p-0.5" role="group" aria-label="Urutan transaksi">
              <button
                type="button"
                onClick={() => setSortOrder("desc")}
                aria-pressed={sortOrder === "desc"}
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors",
                  sortOrder === "desc" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ArrowUpDown className="w-3.5 h-3.5" /> Terbaru
              </button>
              <button
                type="button"
                onClick={() => setSortOrder("asc")}
                aria-pressed={sortOrder === "asc"}
                className={cn(
                  "px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors",
                  sortOrder === "asc" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                Terlama
              </button>
            </div>
            <div className="flex items-center gap-2 sm:ml-auto">
              <button onClick={fetchAll} className="p-2 rounded-lg hover:bg-muted text-muted-foreground" title="Refresh"><RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} /></button>
              {canInput && (
                <button onClick={openNew} className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-xl text-sm font-semibold hover:opacity-90 shadow-sm">
                  <Plus className="w-4 h-4" /> Penyesuaian Kas
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground">Periode kas:</span>
            <div className="flex flex-col sm:flex-row gap-2 flex-1">
              <DatePicker value={dateFrom} onChange={setDateFrom} placeholder="Dari tanggal" maxDate={dateTo || undefined} className="w-full sm:w-48" />
              <DatePicker value={dateTo} onChange={setDateTo} placeholder="Sampai tanggal" minDate={dateFrom || undefined} className="w-full sm:w-48" />
              {(dateFrom || dateTo) && (
                <button onClick={() => { setDateFrom(""); setDateTo(""); }} className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:bg-muted">
                  <X className="w-3.5 h-3.5" /> Reset
                </button>
              )}
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Periode: {periodLabel} • Saldo awal {formatCurrency(stats.openingBalance)} • Menampilkan {filtered.length} dari {stats.count} mutasi
          </p>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="flex items-center justify-center py-20"><div className="w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full animate-spin" /></div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-20 text-muted-foreground text-sm">
              {stats.count === 0
                ? `Tidak ada mutasi pada periode ini. Saldo awal ${formatCurrency(stats.openingBalance)}.`
                : "Tidak ada mutasi yang cocok dengan pencarian/filter."}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Tanggal</th>
                  <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Jenis</th>
                  <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Keterangan</th>
                  <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Metode</th>
                  <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Masuk</th>
                  <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Keluar</th>
                  <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Saldo</th>
                  {canEdit && <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {displayedEntries.map((e) => (
                  <tr key={e.key} className="border-b border-border/50 hover:bg-muted/20">
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{fmtDate(e.tanggal)}</td>
                    <td className="px-4 py-3">
                      <span className={cn(
                        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold",
                        e.type === "payment" ? "bg-success-light text-success" : e.type === "expense" ? "bg-danger-light text-danger" : "bg-warning-light text-warning"
                      )}>
                        {e.type === "payment" ? <ArrowUpRight className="w-3 h-3" /> : e.type === "expense" ? <ArrowDownRight className="w-3 h-3" /> : <Scale className="w-3 h-3" />}
                        {e.type === "payment" ? "Pembayaran" : e.type === "expense" ? "Pengeluaran" : "Penyesuaian"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-foreground">{e.label}</p>
                      <p className="text-[11px] text-muted-foreground">{e.detail}</p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground text-xs">{e.method || "—"}</td>
                    <td className="px-4 py-3 text-right font-semibold text-success tabular-nums">{e.masuk > 0 ? formatCurrency(e.masuk) : "—"}</td>
                    <td className="px-4 py-3 text-right font-semibold text-danger tabular-nums">{e.keluar > 0 ? formatCurrency(e.keluar) : "—"}</td>
                    <td className={cn("px-4 py-3 text-right font-bold tabular-nums", e.balance < 0 ? "text-danger" : "text-foreground")}>{formatCurrency(e.balance)}</td>
                    {canEdit && (
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {e.type === "adjustment" && e.id != null && !isClosedDate(e.tanggal) && (
                            <>
                              <button onClick={() => { const a = adjustments.find((x) => x.id === e.id); if (a) openEdit(a); }} className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground" title="Edit"><Pencil className="w-4 h-4" /></button>
                              <button onClick={() => { const a = adjustments.find((x) => x.id === e.id); if (a) setDeleteConfirm({ id: a.id, label: a.description }); }} className="p-2 rounded-lg hover:bg-danger-light text-muted-foreground hover:text-danger" title="Hapus"><Trash2 className="w-4 h-4" /></button>
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* ─── MODAL: ADJUSTMENT ─── */}
      {showForm && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !saving && setShowForm(false)} />
            <div className="relative w-full max-w-md bg-card rounded-2xl shadow-2xl animate-scale-in overflow-hidden flex flex-col" style={{ maxHeight: "calc(100vh - 2rem)" }}>
              <div className="relative px-6 pt-6 pb-4 bg-gradient-to-br from-warning/[0.08] via-transparent to-transparent flex-shrink-0">
                <button onClick={() => !saving && setShowForm(false)} className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-lg shadow-amber-500/20">
                    <Scale className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-foreground">{editing ? "Edit Penyesuaian" : "Penyesuaian Kas"}</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Koreksi saldo kas manual</p>
                  </div>
                </div>
              </div>
              <div className="px-6 py-5 space-y-4 flex-1 overflow-y-auto">
                {formError && <div className="p-3 rounded-xl bg-danger-light text-danger text-xs font-medium">{formError}</div>}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Tanggal <span className="text-danger">*</span></label>
                    <DatePicker value={form.adjustment_date} onChange={(v) => setForm({ ...form, adjustment_date: v })} className="w-full" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Tipe <span className="text-danger">*</span></label>
                    <div className="flex gap-1.5">
                      {(["Masuk", "Keluar"] as const).map((t) => (
                        <button key={t} type="button" onClick={() => setForm({ ...form, type: t })} className={cn(
                          "flex-1 py-2.5 rounded-xl text-xs font-semibold border transition-all",
                          form.type === t ? (t === "Masuk" ? "bg-success/10 border-success/30 text-success" : "bg-danger/10 border-danger/30 text-danger") : "border-border text-muted-foreground hover:bg-muted"
                        )}>
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Deskripsi <span className="text-danger">*</span></label>
                  <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Mis. Koreksi saldo bank" className={inputClass} autoFocus />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Nominal (Rp) <span className="text-danger">*</span></label>
                  <CurrencyInput value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Catatan</label>
                  <input type="text" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Opsional" className={inputClass} />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border bg-muted/20 flex-shrink-0">
                <Button variant="outline" size="sm" onClick={() => setShowForm(false)} disabled={saving}>Batal</Button>
                <Button size="sm" onClick={save} disabled={saving || !form.description.trim() || form.amount <= 0}>
                  {saving ? "Menyimpan..." : editing ? "Simpan" : "Simpan"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ─── CONFIRM DELETE ─── */}
      {deleteConfirm && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !deleting && setDeleteConfirm(null)} />
            <div className="relative w-full max-w-sm bg-card rounded-2xl shadow-2xl animate-scale-in p-6 text-center">
              <div className="w-12 h-12 rounded-xl bg-danger-light flex items-center justify-center mx-auto">
                <AlertTriangle className="w-6 h-6 text-danger" />
              </div>
              <h3 className="text-base font-bold text-foreground mt-4">Hapus Penyesuaian?</h3>
              <p className="text-sm text-muted-foreground mt-1.5">&quot;{deleteConfirm.label}&quot; akan dihapus permanen.</p>
              <div className="flex gap-2 mt-6">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setDeleteConfirm(null)} disabled={deleting}>Batal</Button>
                <Button size="sm" variant="danger" className="flex-1" onClick={() => del(deleteConfirm.id)} disabled={deleting}>
                  {deleting ? "Menghapus..." : "Hapus"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      <div className="fixed bottom-4 right-4 z-[60] space-y-2">
        {toasts.map((t) => (
          <div key={t.id} className={cn("px-4 py-3 rounded-xl shadow-lg text-sm font-medium text-white animate-fade-in", t.type === "success" ? "bg-success" : "bg-danger")}>
            {t.msg}
          </div>
        ))}
      </div>
    </RouteGuard>
  );
}
