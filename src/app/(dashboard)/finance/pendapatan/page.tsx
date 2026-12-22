"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ReceiptText, Plus, Search, Pencil, Trash2, X, RefreshCw, ChevronDown, Banknote,
  Users, FileDown, AlertTriangle, Wallet, Eye, Lock,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import Portal from "@/components/ui/Portal";
import DatePicker from "@/components/ui/DatePicker";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import RouteGuard from "@/components/RouteGuard";
import { cn, formatCurrency, localDateStr } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import type { DbFinanceInvoice, DbFinanceInvoicePayment, DbFinanceClient, DbFinanceCompanySettings } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { useAuth } from "@/components/AuthProvider";
import {
  totalPaid, invoiceStatus, statusColor, generateInvoiceNo, PAYMENT_METHODS,
  downloadCsv, fmtDate, calculateInvoiceTotals, invoiceTaxSchemeLabel,
  INVOICE_TAX_SCHEMES, DEFAULT_PPN_PERCENT, DEFAULT_PPH_PERCENT,
} from "@/lib/finance";
import type { InvoiceTaxScheme } from "@/lib/finance";
import {
  DUE_DATE_FILTER_OPTIONS, describeDueDateFilter, filterInvoicesByDate, filterInvoicesByDueDate,
  filterPaymentsByDate, summarizeInvoiceCohort, summarizePayments,
  exportRevenueInvoicesPdf, exportRevenuePaymentsPdf,
} from "@/lib/finance-revenue-report";
import type { DueDateFilterMode } from "@/lib/finance-revenue-report";
import { monthStartOf, parseFinanceDbError } from "@/lib/finance-closing";
import { SIGNATURE_BUCKET } from "@/lib/finance-signature";
import InvoiceDeliveryModal from "@/components/finance/InvoiceDeliveryModal";
import { DELIVERY_STATUSES, fetchDeliveries, latestDeliveries, type InvoiceDelivery } from "@/lib/finance-delivery";

type Tab = "invoices" | "payments" | "clients";
type InvStatus = "Lunas" | "Sebagian" | "Belum Lunas";

interface InvoiceRow extends DbFinanceInvoice {
  paid?: number;
  status?: InvStatus;
  client?: DbFinanceClient | null;
  payments?: DbFinanceInvoicePayment[];
}

interface PaymentRow extends DbFinanceInvoicePayment {
  invoice?: Pick<DbFinanceInvoice, "id" | "invoice_no" | "total_amount"> | null;
}

interface Toast { id: number; type: "success" | "error"; msg: string }

const inputClass = "w-full px-3 py-2.5 rounded-xl border border-border bg-muted/30 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 placeholder:text-muted-foreground/50 text-foreground";

export default function FinancePendapatanPage() {
  const { getPermissionLevel } = useAuth();
  const permLevel = getPermissionLevel("finance");
  const canInput = permLevel === "input" || permLevel === "edit";
  const canEdit = permLevel === "edit";
  const [deliveryMap, setDeliveryMap] = useState<Map<number, InvoiceDelivery>>(new Map());
  const [deliveryError, setDeliveryError] = useState("");
  const [deliveryTarget, setDeliveryTarget] = useState<{ invoice: InvoiceRow; status?: InvoiceDelivery["status"] } | null>(null);
  const loadDeliveries = useCallback(async () => {
    try { setDeliveryMap(latestDeliveries(await fetchDeliveries())); setDeliveryError(""); }
    catch { setDeliveryError("Gagal memuat status pengiriman. Coba refresh."); }
  }, []);
  useEffect(() => { void (async () => { await loadDeliveries(); })(); }, [loadDeliveries]);

  const [tab, setTab] = useState<Tab>("invoices");
  const [loading, setLoading] = useState(true);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [clients, setClients] = useState<DbFinanceClient[]>([]);
  const [ppnDefault, setPpnDefault] = useState(0);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("Semua");
  const [invoiceFrom, setInvoiceFrom] = useState("");
  const [invoiceTo, setInvoiceTo] = useState("");
  const [dueFilter, setDueFilter] = useState<DueDateFilterMode>("all");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [paymentFrom, setPaymentFrom] = useState("");
  const [paymentTo, setPaymentTo] = useState("");
  const [company, setCompany] = useState<DbFinanceCompanySettings | null>(null);
  const [closedMonths, setClosedMonths] = useState<Set<string>>(new Set());
  const isClosedDate = useCallback((dateStr: string) => closedMonths.has(monthStartOf(dateStr)), [closedMonths]);
  const [exporting, setExporting] = useState<null | "invoice-pdf" | "payment-pdf">(null);
  const [printingInvoiceId, setPrintingInvoiceId] = useState<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((type: "success" | "error", msg: string) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, type, msg }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);

  // ─── Invoice form ───
  const [showInvForm, setShowInvForm] = useState(false);
  const [editingInv, setEditingInv] = useState<InvoiceRow | null>(null);
  const [invForm, setInvForm] = useState({
    invoice_no: "", invoice_date: localDateStr(), due_date: "", client_id: 0,
    description: "", trip_amount: 0, toll_amount: 0, parking_amount: 0, other_amount: 0,
    tax_scheme: "trip_only" as InvoiceTaxScheme, ppn_percent: 0, pph_percent: DEFAULT_PPH_PERCENT,
    notes: "", use_signature: true,
  });
  const [invSaving, setInvSaving] = useState(false);
  const [invError, setInvError] = useState("");

  // ─── Invoice detail modal ───
  const [showInvDetail, setShowInvDetail] = useState(false);
  const [detailInvoice, setDetailInvoice] = useState<InvoiceRow | null>(null);

  const openInvDetail = (inv: InvoiceRow) => {
    setDetailInvoice(inv);
    setShowInvDetail(true);
  };

  // ─── Payment modal ───
  const [showPayModal, setShowPayModal] = useState(false);
  const [payInvoice, setPayInvoice] = useState<InvoiceRow | null>(null);
  const [payForm, setPayForm] = useState({ payment_date: localDateStr(), amount: 0, method: "Transfer Bank", notes: "" });
  const [paySaving, setPaySaving] = useState(false);
  const [payError, setPayError] = useState("");

  // ─── Payment list modal ───
  const [showPayList, setShowPayList] = useState(false);
  const [payListInvoice, setPayListInvoice] = useState<InvoiceRow | null>(null);

  // ─── Edit payment date ───
  const [editingPayment, setEditingPayment] = useState<PaymentRow | null>(null);
  const [editPayDate, setEditPayDate] = useState("");
  const [editPaySaving, setEditPaySaving] = useState(false);
  const [editPayError, setEditPayError] = useState("");

  // ─── Client form ───
  const [showClientForm, setShowClientForm] = useState(false);
  const [editingClient, setEditingClient] = useState<DbFinanceClient | null>(null);
  const [clientForm, setClientForm] = useState({ contact_name: "", company_name: "", email: "", phone: "", address: "", status: "Aktif" as "Aktif" | "Tidak Aktif" });
  const [clientSaving, setClientSaving] = useState(false);

  // ─── Delete confirms ───
  const [deleteConfirm, setDeleteConfirm] = useState<{ kind: "invoice" | "payment" | "client"; id: number; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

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
      const [invRaw, payRaw, clRaw, settingsRes] = await Promise.all([
        fetchPaged("finance_invoices", "*, client:finance_clients(*)", [{ col: "invoice_date", asc: false }, { col: "id", asc: false }]),
        fetchPaged("finance_invoice_payments", "*, invoice:finance_invoices(id, invoice_no, total_amount)", [{ col: "payment_date", asc: false }, { col: "id", asc: false }]),
        fetchPaged("finance_clients", "*", [{ col: "company_name", asc: true }]),
        supabase.from("finance_company_settings").select("*").eq("id", 1).maybeSingle(),
      ]);
      const invData = invRaw as unknown as InvoiceRow[];
      const payData = payRaw as unknown as PaymentRow[];
      const clData = clRaw as unknown as DbFinanceClient[];
      const settingsData = settingsRes.data as DbFinanceCompanySettings | null;
      if (invData) {
        const payMap = new Map<number, DbFinanceInvoicePayment[]>();
        (payData ?? []).forEach((p) => {
          const list = payMap.get(p.invoice_id) || [];
          list.push(p);
          payMap.set(p.invoice_id, list);
        });
        setInvoices(invData.map((inv) => {
          const paid = totalPaid(payMap.get(inv.id) || []);
          return { ...inv, paid, status: invoiceStatus(inv.total_amount, paid), payments: payMap.get(inv.id) || [] };
        }));
      }
      if (payData) setPayments(payData);
      if (clData) setClients(clData);
      if (settingsData) {
        setPpnDefault(Number(settingsData.ppn_default) || 0);
        setCompany(settingsData);
      }
      try {
        const { data: stData } = await (supabase.from("finance_month_status" as never).select("period_start, state") as unknown as Promise<{ data: { period_start: string; state: string }[] | null }>);
        if (stData) setClosedMonths(new Set(stData.filter((s) => s.state === "close").map((s) => s.period_start)));
      } catch {
        /* status closing opsional */
      }
    } catch {
      addToast("error", "Gagal memuat data pendapatan.");
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    (async () => { await fetchAll(); })();
  }, [fetchAll]);

  // ─── Invoice number auto-suggestion ───
  const openNewInvoice = () => {
    setEditingInv(null);
    setInvError("");
    const monthPrefix = localDateStr().slice(0, 7).replace("-", "");
    const last = invoices
      .map((i) => i.invoice_no)
      .filter((n) => n.startsWith(`INV-${monthPrefix}`))
      .map((n) => parseInt(n.split("-").pop() || "0", 10))
      .reduce((a, b) => Math.max(a, b), 0);
    setInvForm({
      invoice_no: generateInvoiceNo(localDateStr(), last), invoice_date: localDateStr(),
      due_date: "", client_id: clients[0]?.id || 0, description: "",
      trip_amount: 0, toll_amount: 0, parking_amount: 0, other_amount: 0,
      tax_scheme: "trip_only", ppn_percent: ppnDefault > 0 ? ppnDefault : DEFAULT_PPN_PERCENT,
      pph_percent: DEFAULT_PPH_PERCENT, notes: "", use_signature: true,
    });
    setShowInvForm(true);
  };

  const openEditInvoice = (inv: InvoiceRow) => {
    setEditingInv(inv);
    setInvError("");
    setInvForm({
      invoice_no: inv.invoice_no, invoice_date: inv.invoice_date, due_date: inv.due_date || "",
      client_id: inv.client_id || 0, description: inv.description || "",
      trip_amount: inv.trip_amount ?? inv.subtotal ?? 0,
      toll_amount: inv.toll_amount ?? 0, parking_amount: inv.parking_amount ?? 0,
      other_amount: inv.other_amount ?? 0,
      tax_scheme: (inv.tax_scheme === "all_components" ? "all_components" : "trip_only") as InvoiceTaxScheme,
      ppn_percent: Number(inv.ppn_percent ?? 0), pph_percent: Number(inv.pph_percent ?? 0),
      notes: inv.notes || "", use_signature: inv.use_system_signature ?? true,
    });
    setShowInvForm(true);
  };

  const invTotals = useMemo(() => calculateInvoiceTotals({
    trip_amount: invForm.trip_amount, toll_amount: invForm.toll_amount,
    parking_amount: invForm.parking_amount, other_amount: invForm.other_amount,
    tax_scheme: invForm.tax_scheme, ppn_percent: invForm.ppn_percent, pph_percent: invForm.pph_percent,
  }), [invForm.trip_amount, invForm.toll_amount, invForm.parking_amount, invForm.other_amount, invForm.tax_scheme, invForm.ppn_percent, invForm.pph_percent]);

  const saveInvoice = async () => {
    if (!invForm.invoice_no.trim() || !invForm.invoice_date) {
      setInvError("Lengkapi field wajib (nomor, tanggal).");
      return;
    }
    if ((editingInv && isClosedDate(editingInv.invoice_date)) || isClosedDate(invForm.invoice_date)) {
      setInvError(`Periode ${invForm.invoice_date.slice(0, 7)} sudah ditutup. Transaksi bertanggal periode tersebut dikunci.`);
      return;
    }
    setInvSaving(true);
    setInvError("");
    const t = invTotals;
    const payload = {
      invoice_no: invForm.invoice_no.trim(),
      invoice_date: invForm.invoice_date,
      due_date: invForm.due_date || null,
      client_id: invForm.client_id || null,
      description: invForm.description || null,
      subtotal: t.base_amount,
      trip_amount: t.trip_amount,
      toll_amount: t.toll_amount,
      parking_amount: t.parking_amount,
      other_amount: t.other_amount,
      tax_scheme: t.tax_scheme,
      tax_base_amount: t.tax_base_amount,
      ppn_percent: t.ppn_percent,
      ppn_amount: t.ppn_amount,
      pph_percent: t.pph_percent,
      pph_amount: t.pph_amount,
      total_amount: t.total_amount,
      notes: invForm.notes || null,
      use_system_signature: invForm.use_signature,
    };
    try {
      if (editingInv) {
        const { error } = await supabase.from("finance_invoices").update(payload).eq("id", editingInv.id);
        if (error) throw error;
        await logAudit({ supabase, action: "update", entityType: "finance_invoices", entityId: editingInv.id, entityLabel: payload.invoice_no, newData: payload });
        addToast("success", `Invoice ${payload.invoice_no} diperbarui.`);
      } else {
        const { error } = await supabase.from("finance_invoices").insert(payload);
        if (error) throw error;
        await logAudit({ supabase, action: "create", entityType: "finance_invoices", entityLabel: payload.invoice_no, newData: payload });
        addToast("success", `Invoice ${payload.invoice_no} dibuat.`);
      }
      setShowInvForm(false);
      fetchAll();
    } catch (err) {
      setInvError(parseFinanceDbError(err));
    } finally {
      setInvSaving(false);
    }
  };

  // ─── Payments ───
  const openPaymentModal = (inv: InvoiceRow) => {
    setPayInvoice(inv);
    setPayError("");
    const remaining = inv.total_amount - (inv.paid ?? 0);
    setPayForm({ payment_date: localDateStr(), amount: remaining > 0 ? remaining : 0, method: "Transfer Bank", notes: "" });
    setShowPayModal(true);
  };

  const openPayList = (inv: InvoiceRow) => {
    setPayListInvoice(inv);
    setShowPayList(true);
  };

  const savePayment = async () => {
    if (!payInvoice || !payForm.payment_date || payForm.amount <= 0) {
      setPayError("Tanggal dan nominal wajib diisi.");
      return;
    }
    if (isClosedDate(payForm.payment_date)) {
      setPayError(`Periode ${payForm.payment_date.slice(0, 7)} sudah ditutup. Pilih tanggal pada bulan terbuka.`);
      return;
    }
    setPaySaving(true);
    setPayError("");
    const remaining = payInvoice.total_amount - (payInvoice.paid ?? 0);
    if (payForm.amount > remaining) {
      setPayError(`Nominal melebihi sisa tagihan (${formatCurrency(remaining)}).`);
      setPaySaving(false);
      return;
    }
    const payload = { invoice_id: payInvoice.id, payment_date: payForm.payment_date, amount: payForm.amount, method: payForm.method, notes: payForm.notes || null };
    try {
      const { error } = await supabase.from("finance_invoice_payments").insert(payload);
      if (error) throw error;
      await logAudit({ supabase, action: "create", entityType: "finance_invoice_payments", entityId: payInvoice.id, entityLabel: `${payInvoice.invoice_no} — ${formatCurrency(payForm.amount)}`, newData: payload });
      addToast("success", `Pembayaran ${formatCurrency(payForm.amount)} untuk ${payInvoice.invoice_no} dicatat.`);
      setShowPayModal(false);
      fetchAll();
    } catch (err) {
      setPayError(parseFinanceDbError(err));
    } finally {
      setPaySaving(false);
    }
  };

  const openEditPayment = (p: PaymentRow) => {
    setEditingPayment(p);
    setEditPayDate(p.payment_date);
    setEditPayError("");
  };

  const savePaymentDate = async () => {
    if (!editingPayment || !editPayDate) {
      setEditPayError("Tanggal wajib diisi.");
      return;
    }
    if (editPayDate === editingPayment.payment_date) {
      setEditingPayment(null);
      return;
    }
    if (isClosedDate(editingPayment.payment_date)) {
      setEditPayError(`Periode ${editingPayment.payment_date.slice(0, 7)} sudah ditutup.`);
      return;
    }
    if (isClosedDate(editPayDate)) {
      setEditPayError(`Periode ${editPayDate.slice(0, 7)} sudah ditutup. Pilih tanggal pada bulan terbuka.`);
      return;
    }
    const inv = invoices.find((i) => i.id === editingPayment.invoice_id);
    if (inv && editPayDate < inv.invoice_date) {
      setEditPayError(`Tanggal tidak boleh sebelum tanggal invoice (${fmtDate(inv.invoice_date)}).`);
      return;
    }
    setEditPaySaving(true);
    setEditPayError("");
    const target = editingPayment;
    try {
      const { error } = await supabase.from("finance_invoice_payments").update({ payment_date: editPayDate }).eq("id", target.id);
      if (error) throw error;
      await logAudit({ supabase, action: "update", entityType: "finance_invoice_payments", entityId: target.id, entityLabel: `${target.invoice?.invoice_no || `Invoice #${target.invoice_id}`} — ${fmtDate(target.payment_date)} → ${fmtDate(editPayDate)}`, oldData: { payment_date: target.payment_date }, newData: { payment_date: editPayDate } });
      if (payListInvoice && payListInvoice.id === target.invoice_id) {
        const newDate = editPayDate;
        setPayListInvoice({ ...payListInvoice, payments: (payListInvoice.payments || []).map((x) => (x.id === target.id ? { ...x, payment_date: newDate } : x)) });
      }
      addToast("success", `Tanggal pembayaran diubah ke ${fmtDate(editPayDate)}.`);
      setEditingPayment(null);
      fetchAll();
    } catch (err) {
      setEditPayError(parseFinanceDbError(err));
    } finally {
      setEditPaySaving(false);
    }
  };

  const deletePayment = async (id: number) => {
    setDeleting(true);
    try {
      const { error } = await supabase.from("finance_invoice_payments").delete().eq("id", id);
      if (error) throw error;
      await logAudit({ supabase, action: "delete", entityType: "finance_invoice_payments", entityId: id, entityLabel: `Pembayaran #${id}` });
      addToast("success", "Pembayaran dihapus.");
      fetchAll();
    } catch {
      addToast("error", "Gagal menghapus pembayaran.");
    } finally {
      setDeleting(false);
      setDeleteConfirm(null);
    }
  };

  // ─── Clients ───
  const openNewClient = () => {
    setEditingClient(null);
    setClientForm({ contact_name: "", company_name: "", email: "", phone: "", address: "", status: "Aktif" });
    setShowClientForm(true);
  };
  const openEditClient = (c: DbFinanceClient) => {
    setEditingClient(c);
    setClientForm({ contact_name: c.contact_name, company_name: c.company_name || "", email: c.email || "", phone: c.phone || "", address: c.address || "", status: c.status });
    setShowClientForm(true);
  };
  const saveClient = async () => {
    if (!clientForm.contact_name.trim()) return;
    setClientSaving(true);
    const payload = { contact_name: clientForm.contact_name.trim(), company_name: clientForm.company_name || null, email: clientForm.email || null, phone: clientForm.phone || null, address: clientForm.address || null, status: clientForm.status };
    try {
      if (editingClient) {
        const { error } = await supabase.from("finance_clients").update(payload).eq("id", editingClient.id);
        if (error) throw error;
        await logAudit({ supabase, action: "update", entityType: "finance_clients", entityId: editingClient.id, entityLabel: payload.contact_name, newData: payload });
        addToast("success", "Klien diperbarui.");
      } else {
        const { error } = await supabase.from("finance_clients").insert(payload);
        if (error) throw error;
        await logAudit({ supabase, action: "create", entityType: "finance_clients", entityLabel: payload.contact_name, newData: payload });
        addToast("success", "Klien ditambahkan.");
      }
      setShowClientForm(false);
      fetchAll();
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Gagal menyimpan klien.");
    } finally {
      setClientSaving(false);
    }
  };

  const deleteClient = async (id: number) => {
    setDeleting(true);
    try {
      const { error } = await supabase.from("finance_clients").delete().eq("id", id);
      if (error) throw error;
      await logAudit({ supabase, action: "delete", entityType: "finance_clients", entityId: id, entityLabel: "Klien" });
      addToast("success", "Klien dihapus.");
      fetchAll();
    } catch {
      addToast("error", "Gagal menghapus klien.");
    } finally {
      setDeleting(false);
      setDeleteConfirm(null);
    }
  };

  const deleteInvoice = async (id: number) => {
    const target = invoices.find((i) => i.id === id);
    if (target && isClosedDate(target.invoice_date)) {
      addToast("error", `Periode ${target.invoice_date.slice(0, 7)} sudah ditutup.`);
      setDeleteConfirm(null);
      return;
    }
    setDeleting(true);
    try {
      const { error } = await supabase.from("finance_invoices").delete().eq("id", id);
      if (error) throw error;
      await logAudit({ supabase, action: "delete", entityType: "finance_invoices", entityId: id, entityLabel: `Invoice #${id}` });
      addToast("success", "Invoice dihapus.");
      fetchAll();
    } catch (err) {
      addToast("error", parseFinanceDbError(err));
    } finally {
      setDeleting(false);
      setDeleteConfirm(null);
    }
  };

  // ─── Filters (periode terpisah per tab; jatuh tempo/status/search hanya untuk daftar+export) ───
  const invoicePeriodInvoices = useMemo(
    () => filterInvoicesByDate(invoices, invoiceFrom, invoiceTo),
    [invoices, invoiceFrom, invoiceTo],
  );
  const invoiceCohort = useMemo(
    () => summarizeInvoiceCohort(invoicePeriodInvoices.map((i) => ({ total_amount: i.total_amount, paid: i.paid ?? 0, status: i.status, pph_amount: i.pph_amount ?? 0 }))),
    [invoicePeriodInvoices],
  );
  const today = localDateStr();
  const dueFilteredInvoices = useMemo(
    () => filterInvoicesByDueDate(invoicePeriodInvoices, { mode: dueFilter, from: dueFrom, to: dueTo }, today),
    [invoicePeriodInvoices, dueFilter, dueFrom, dueTo, today],
  );
  const filteredInvoices = useMemo(() => {
    return dueFilteredInvoices.filter((inv) => {
      const s = search.toLowerCase();
      const matchSearch = !s || inv.invoice_no.toLowerCase().includes(s) || (inv.client?.company_name || inv.client?.contact_name || "").toLowerCase().includes(s);
      const matchStatus = filterStatus === "Semua" || inv.status === filterStatus;
      return matchSearch && matchStatus;
    });
  }, [dueFilteredInvoices, search, filterStatus]);
  const dueDateFilterLabel = describeDueDateFilter({ mode: dueFilter, from: dueFrom, to: dueTo }, fmtDate);
  const hasActiveInvoiceFilters = Boolean(
    search.trim() || filterStatus !== "Semua" || dueFilter !== "all" || invoiceFrom || invoiceTo,
  );
  const handleDueFilterChange = (value: string) => {
    const mode = value as DueDateFilterMode;
    setDueFilter(mode);
    if (mode !== "range") {
      setDueFrom("");
      setDueTo("");
    }
  };
  const resetDueFilter = () => {
    setDueFilter("all");
    setDueFrom("");
    setDueTo("");
  };

  const paymentPeriodPayments = useMemo(
    () => filterPaymentsByDate(payments, paymentFrom, paymentTo),
    [payments, paymentFrom, paymentTo],
  );
  const paymentSummary = useMemo(
    () => summarizePayments(paymentPeriodPayments.map((p) => ({ amount: p.amount, method: p.method }))),
    [paymentPeriodPayments],
  );
  const invoiceClientMap = useMemo(() => {
    const m = new Map<number, string>();
    invoices.forEach((inv) => {
      m.set(inv.id, inv.client ? (inv.client.company_name || inv.client.contact_name) : "—");
    });
    return m;
  }, [invoices]);

  const filteredPayments = useMemo(() => {
    const s = search.toLowerCase();
    return paymentPeriodPayments.filter((p) => !s || (p.invoice?.invoice_no || "").toLowerCase().includes(s) || (p.notes || "").toLowerCase().includes(s));
  }, [paymentPeriodPayments, search]);

  const filteredClients = useMemo(() => {
    const s = search.toLowerCase();
    return clients.filter((c) => !s || c.contact_name.toLowerCase().includes(s) || (c.company_name || "").toLowerCase().includes(s) || (c.email || "").toLowerCase().includes(s));
  }, [clients, search]);

  const companyInfo = useMemo(() => ({
    company_name: company?.company_name || "Perusahaan",
    address: company?.address ?? null,
    phone: company?.phone ?? null,
    email: company?.email ?? null,
    npwp: company?.npwp ?? null,
    logo_url: company?.logo_url ?? null,
  }), [company]);

  const exportInvoicesCsv = () => {
    const rows: (string | number | null | undefined)[][] = [
      ["No", "No. Invoice", "Tanggal", "Jatuh Tempo", "Klien", "Biaya Perjalanan", "Toll", "Parkir", "Biaya Lain", "Total Biaya", "Skema Pajak", "Dasar Pajak", "PPN %", "PPN", "PPh %", "PPh", "Total Tagihan", "Dibayar", "Status", "Deskripsi", "Catatan"],
      ...filteredInvoices.map((inv, i) => [
        i + 1, inv.invoice_no, inv.invoice_date, inv.due_date || "",
        inv.client ? (inv.client.company_name || inv.client.contact_name) : "",
        inv.trip_amount ?? inv.subtotal, inv.toll_amount ?? 0, inv.parking_amount ?? 0, inv.other_amount ?? 0,
        inv.subtotal, invoiceTaxSchemeLabel(inv.tax_scheme), inv.tax_base_amount ?? inv.subtotal,
        inv.ppn_percent, inv.ppn_amount, Number(inv.pph_percent ?? 0), inv.pph_amount ?? 0,
        inv.total_amount, inv.paid ?? 0, inv.status, inv.description || "", inv.notes || "",
      ]),
    ];
    downloadCsv("pendapatan-invoices.csv", rows);
  };

  const exportPaymentsCsv = () => {
    const rows: (string | number | null | undefined)[][] = [
      ["No", "No. Invoice", "Tanggal", "Metode", "Nominal", "Catatan"],
      ...filteredPayments.map((p, i) => [i + 1, p.invoice?.invoice_no || "", p.payment_date, p.method || "", p.amount, p.notes || ""]),
    ];
    downloadCsv("pendapatan-pembayaran.csv", rows);
  };

  const exportInvoicesPdf = async () => {
    if (filteredInvoices.length === 0) {
      addToast("error", "Tidak ada invoice pada filter aktif.");
      return;
    }
    setExporting("invoice-pdf");
    try {
      const rows = filteredInvoices.map((inv) => ({
        invoice_no: inv.invoice_no,
        invoice_date: inv.invoice_date,
        due_date: inv.due_date,
        clientName: inv.client ? (inv.client.company_name || inv.client.contact_name) : "—",
        description: inv.description,
        subtotal: inv.subtotal,
        trip_amount: inv.trip_amount ?? inv.subtotal,
        toll_amount: inv.toll_amount ?? 0,
        parking_amount: inv.parking_amount ?? 0,
        other_amount: inv.other_amount ?? 0,
        tax_scheme: inv.tax_scheme || "trip_only",
        tax_base_amount: inv.tax_base_amount ?? inv.subtotal,
        ppn_percent: Number(inv.ppn_percent),
        ppn_amount: inv.ppn_amount,
        pph_percent: Number(inv.pph_percent ?? 0),
        pph_amount: inv.pph_amount ?? 0,
        total_amount: inv.total_amount,
        paid: inv.paid ?? 0,
        remaining: inv.total_amount - (inv.paid ?? 0),
        status: inv.status || "Belum Lunas",
      }));
      const summary = summarizeInvoiceCohort(filteredInvoices.map((i) => ({ total_amount: i.total_amount, paid: i.paid ?? 0, status: i.status, pph_amount: i.pph_amount ?? 0 })));
      await exportRevenueInvoicesPdf({
        rows, from: invoiceFrom, to: invoiceTo, statusFilter: filterStatus,
        dueDateFilter: dueFilter === "all" ? "" : dueDateFilterLabel,
        search, company: companyInfo, summary,
      });
      setShowExportMenu(false);
      addToast("success", "PDF Register Invoice diunduh.");
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Gagal membuat PDF invoice.");
    } finally {
      setExporting(null);
    }
  };

  const exportPaymentsPdf = async () => {
    if (filteredPayments.length === 0) {
      addToast("error", "Tidak ada pembayaran pada filter aktif.");
      return;
    }
    setExporting("payment-pdf");
    try {
      const rows = filteredPayments.map((p) => ({
        payment_date: p.payment_date,
        invoice_no: p.invoice?.invoice_no || `Invoice #${p.invoice_id}`,
        clientName: invoiceClientMap.get(p.invoice_id) || "—",
        method: p.method || "—",
        amount: p.amount,
        notes: p.notes,
      }));
      const summary = summarizePayments(filteredPayments.map((p) => ({ amount: p.amount, method: p.method })));
      await exportRevenuePaymentsPdf({ rows, from: paymentFrom, to: paymentTo, search, company: companyInfo, summary });
      setShowExportMenu(false);
      addToast("success", "PDF Register Pembayaran diunduh.");
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Gagal membuat PDF pembayaran.");
    } finally {
      setExporting(null);
    }
  };

  const invoicePdfCompany = useMemo(() => ({
    company_name: company?.company_name || "Perusahaan",
    address: company?.address ?? null,
    phone: company?.phone ?? null,
    email: company?.email ?? null,
    npwp: company?.npwp ?? null,
    logo_url: company?.logo_url ?? null,
    bank_name: company?.bank_name ?? null,
    bank_account_number: company?.bank_account_number ?? null,
    bank_account_name: company?.bank_account_name ?? null,
    signer_city: company?.signer_city ?? null,
    signer_name: company?.signer_name ?? null,
    signer_title: company?.signer_title ?? null,
    signer_signature_url: null as string | null,
  }), [company]);

  // PDF invoice fisik per invoice — tersedia untuk semua viewer Finance,
  // mengikuti izin export register yang sudah ada.
  const downloadInvoicePdf = async (inv: InvoiceRow) => {
    setPrintingInvoiceId(inv.id);
    try {
      const { exportInvoicePdf } = await import("@/lib/finance-invoice-pdf");
      // TTD digital dari bucket privat: buat signed URL berumur pendek khusus unduhan ini.
      // Hanya bila invoice memilih TTD sistem. Gagal memuat = fallback
      // tanda tangan manual, bukan gagal cetak.
      let signatureUrl: string | null = null;
      if (inv.use_system_signature !== false && company?.signer_signature_path) {
        try {
          const { data, error } = await supabase.storage.from(SIGNATURE_BUCKET).createSignedUrl(company.signer_signature_path, 180);
          if (!error && data?.signedUrl) signatureUrl = data.signedUrl;
        } catch {
          signatureUrl = null;
        }
      }
      await exportInvoicePdf({
        invoice: {
          invoice_no: inv.invoice_no,
          invoice_date: inv.invoice_date,
          due_date: inv.due_date,
          description: inv.description,
          trip_amount: inv.trip_amount,
          toll_amount: inv.toll_amount,
          parking_amount: inv.parking_amount,
          other_amount: inv.other_amount,
          subtotal: inv.subtotal,
          tax_scheme: inv.tax_scheme,
          tax_base_amount: inv.tax_base_amount,
          ppn_percent: inv.ppn_percent,
          ppn_amount: inv.ppn_amount,
          pph_percent: inv.pph_percent,
          pph_amount: inv.pph_amount,
          total_amount: inv.total_amount,
          notes: inv.notes,
        },
        client: inv.client ? {
          company_name: inv.client.company_name,
          contact_name: inv.client.contact_name,
          address: inv.client.address,
          phone: inv.client.phone,
          email: inv.client.email,
        } : null,
        company: { ...invoicePdfCompany, signer_signature_url: signatureUrl },
      });
      addToast("success", `PDF ${inv.invoice_no} diunduh.`);
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Gagal membuat PDF invoice.");
    } finally {
      setPrintingInvoiceId(null);
    }
  };

  return (
    <RouteGuard permission="finance">
      <PageHeader
        title="Pendapatan"
        description="Kelola invoice, pembayaran, dan klien"
        icon={ReceiptText}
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
                {tab === "payments" ? (
                  <>
                    <button onClick={() => { exportPaymentsCsv(); setShowExportMenu(false); }} className="w-full text-left px-4 py-2.5 text-sm hover:bg-muted">
                      Export Pembayaran (CSV)
                    </button>
                    <button onClick={() => { void exportPaymentsPdf(); }} disabled={exporting === "payment-pdf"} className="w-full text-left px-4 py-2.5 text-sm hover:bg-muted disabled:opacity-50">
                      {exporting === "payment-pdf" ? "Membuat PDF..." : "Export Pembayaran (PDF)"}
                    </button>
                  </>
                ) : tab === "clients" ? (
                  <>
                    <button onClick={() => { exportInvoicesCsv(); setShowExportMenu(false); }} className="w-full text-left px-4 py-2.5 text-sm hover:bg-muted">
                      Export Invoices (CSV)
                    </button>
                    <button onClick={() => { exportPaymentsCsv(); setShowExportMenu(false); }} className="w-full text-left px-4 py-2.5 text-sm hover:bg-muted">
                      Export Pembayaran (CSV)
                    </button>
                  </>
                ) : (
                  <>
                    <button onClick={() => { exportInvoicesCsv(); setShowExportMenu(false); }} className="w-full text-left px-4 py-2.5 text-sm hover:bg-muted">
                      Export Invoices (CSV)
                    </button>
                    <button onClick={() => { void exportInvoicesPdf(); }} disabled={exporting === "invoice-pdf"} className="w-full text-left px-4 py-2.5 text-sm hover:bg-muted disabled:opacity-50">
                      {exporting === "invoice-pdf" ? "Membuat PDF..." : "Export Invoices (PDF)"}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        }
      />

      {/* Tabs */}
      {deliveryError && <p role="alert" className="text-danger text-sm mb-3">{deliveryError} <button className="underline" onClick={() => void loadDeliveries()}>Refresh pengiriman</button></p>}
      {deliveryTarget && <InvoiceDeliveryModal invoiceId={deliveryTarget.invoice.id} invoiceNo={deliveryTarget.invoice.invoice_no} current={deliveryMap.get(deliveryTarget.invoice.id)} initialStatus={deliveryTarget.status} onClose={() => setDeliveryTarget(null)} onSaved={() => void loadDeliveries()} />}
      <div className="flex items-center gap-1 p-1 bg-muted rounded-xl w-fit mb-4">
        {([
          { key: "invoices" as Tab, label: "Invoices", icon: ReceiptText, count: invoices.length },
          { key: "payments" as Tab, label: "Pembayaran", icon: Banknote, count: payments.length },
          { key: "clients" as Tab, label: "Klien", icon: Users, count: clients.length },
        ]).map((t) => (
          <button
            key={t.key}
            onClick={() => { setTab(t.key); setSearch(""); }}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
              tab === t.key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
            <span className={cn("text-xs px-1.5 py-0.5 rounded-full font-semibold", tab === t.key ? "bg-primary/10 text-primary" : "bg-muted-foreground/10 text-muted-foreground")}>
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {/* KPI kontekstual per tab */}
      {tab === "invoices" && (
        <div className="grid gap-3 sm:gap-4 grid-cols-2 xl:grid-cols-4 mb-4">
          <div className="bg-card rounded-2xl border border-border p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Total Invoice</p>
            <p className="text-lg font-bold text-foreground mt-1 tabular-nums">{formatCurrency(invoiceCohort.totalInv)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">{invoiceCohort.count} invoice{(invoiceFrom || invoiceTo) ? " • periode terfilter" : ""}</p>
          </div>
          <div className="bg-card rounded-2xl border border-border p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Terkumpul</p>
            <p className="text-lg font-bold text-success mt-1 tabular-nums">{formatCurrency(invoiceCohort.totalPaid)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">Seluruh bayar milik invoice periode</p>
          </div>
          <div className="bg-card rounded-2xl border border-border p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Piutang</p>
            <p className="text-lg font-bold text-warning mt-1 tabular-nums">{formatCurrency(invoiceCohort.piutang)}</p>
          </div>
          <div className="bg-card rounded-2xl border border-border p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Status</p>
            <div className="flex flex-wrap gap-1.5 mt-2">
              <span className="px-2 py-0.5 rounded-full bg-success-light text-success text-[10px] font-semibold">Lunas {invoiceCohort.lunas}</span>
              <span className="px-2 py-0.5 rounded-full bg-warning-light text-warning text-[10px] font-semibold">Sebagian {invoiceCohort.sebagian}</span>
              <span className="px-2 py-0.5 rounded-full bg-danger-light text-danger text-[10px] font-semibold">Belum {invoiceCohort.belum}</span>
            </div>
          </div>
        </div>
      )}
      {tab === "payments" && (
        <div className="grid gap-3 sm:gap-4 grid-cols-2 xl:grid-cols-4 mb-4">
          <div className="bg-card rounded-2xl border border-border p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Transaksi</p>
            <p className="text-lg font-bold text-foreground mt-1 tabular-nums">{paymentSummary.count}</p>
            <p className="text-[11px] text-muted-foreground mt-1">{(paymentFrom || paymentTo) ? "Periode terfilter" : "Semua periode"}</p>
          </div>
          <div className="bg-card rounded-2xl border border-border p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Total Diterima</p>
            <p className="text-lg font-bold text-success mt-1 tabular-nums">{formatCurrency(paymentSummary.total)}</p>
          </div>
          <div className="bg-card rounded-2xl border border-border p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Rata-rata</p>
            <p className="text-lg font-bold text-foreground mt-1 tabular-nums">{formatCurrency(paymentSummary.average)}</p>
          </div>
          <div className="bg-card rounded-2xl border border-border p-4 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">Metode Dominan</p>
            <p className="text-lg font-bold text-foreground mt-1">{paymentSummary.dominantMethod}</p>
            <p className="text-[11px] text-muted-foreground mt-1">{paymentSummary.byMethod.slice(0, 2).map((m) => `${m.method} (${m.count})`).join(" • ") || "—"}</p>
          </div>
        </div>
      )}

      {/* ══════════ INVOICES ══════════ */}
      {tab === "invoices" && (
        <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="p-4 border-b border-border flex flex-col gap-3">
            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
              <div className="flex items-center gap-2 bg-muted rounded-xl px-3 py-2 flex-1 max-w-sm">
                <Search className="w-4 h-4 text-muted-foreground" />
                <input type="text" placeholder="Cari no. invoice atau klien..." value={search} onChange={(e) => setSearch(e.target.value)} className="bg-transparent text-sm outline-none w-full text-foreground placeholder:text-muted-foreground/60" />
              </div>
              <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="px-3 py-2 rounded-xl border border-border bg-muted/30 text-sm text-foreground outline-none">
                {["Semua", "Lunas", "Sebagian", "Belum Lunas"].map((s) => <option key={s}>{s}</option>)}
              </select>
              <div className="flex items-center gap-2 sm:ml-auto">
                <button onClick={fetchAll} className="p-2 rounded-lg hover:bg-muted text-muted-foreground" title="Refresh"><RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} /></button>
                {canInput && (
                  <button onClick={openNewInvoice} className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-xl text-sm font-semibold hover:opacity-90 shadow-sm">
                    <Plus className="w-4 h-4" /> Buat Invoice
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">Periode invoice:</span>
              <div className="flex flex-col sm:flex-row gap-2 flex-1">
                <DatePicker value={invoiceFrom} onChange={setInvoiceFrom} placeholder="Dari tanggal" maxDate={invoiceTo || undefined} className="w-full sm:w-48" />
                <DatePicker value={invoiceTo} onChange={setInvoiceTo} placeholder="Sampai tanggal" minDate={invoiceFrom || undefined} className="w-full sm:w-48" />
                {(invoiceFrom || invoiceTo) && (
                  <button onClick={() => { setInvoiceFrom(""); setInvoiceTo(""); }} className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:bg-muted">
                    <X className="w-3.5 h-3.5" /> Reset
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">Jatuh tempo:</span>
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 flex-1">
                <select
                  aria-label="Filter jatuh tempo"
                  value={dueFilter}
                  onChange={(e) => handleDueFilterChange(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-border bg-muted/30 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
                >
                  {DUE_DATE_FILTER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                {dueFilter === "range" && (
                  <>
                    <DatePicker
                      value={dueFrom}
                      onChange={setDueFrom}
                      placeholder="Dari tanggal"
                      maxDate={dueTo || undefined}
                      ariaLabel="Jatuh tempo dari tanggal"
                      className="w-full sm:w-48"
                    />
                    <DatePicker
                      value={dueTo}
                      onChange={setDueTo}
                      placeholder="Sampai tanggal"
                      minDate={dueFrom || undefined}
                      ariaLabel="Jatuh tempo sampai tanggal"
                      className="w-full sm:w-48"
                    />
                  </>
                )}
                {dueFilter !== "all" && (
                  <button onClick={resetDueFilter} className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:bg-muted">
                    <X className="w-3.5 h-3.5" /> Reset jatuh tempo
                  </button>
                )}
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Menampilkan <span className="font-semibold text-foreground">{filteredInvoices.length}</span> dari {invoicePeriodInvoices.length} invoice pada periode ini.
              Ringkasan di atas mengikuti periode invoice; filter jatuh tempo, status, dan pencarian hanya memengaruhi daftar dan ekspor.
            </p>
          </div>
          <div className="overflow-x-auto">
            {loading ? (
              <div className="flex items-center justify-center py-20"><div className="w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full animate-spin" /></div>
            ) : filteredInvoices.length === 0 ? (
              <div className="text-center py-20 text-muted-foreground text-sm">
                {hasActiveInvoiceFilters ? "Tidak ada invoice yang cocok dengan filter aktif." : "Belum ada invoice. Klik \"Buat Invoice\"."}
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">No. Invoice</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Tanggal</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Klien</th>
                    <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Total</th>
                    <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Dibayar</th>
                    <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Sisa</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Status Bayar</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Pengiriman</th>
                    <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map((inv) => {
                    const remaining = inv.total_amount - (inv.paid ?? 0);
                    return (
                      <tr key={inv.id} className="border-b border-border/50 hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-foreground">{inv.invoice_no}</p>
                          <p className="text-[11px] text-muted-foreground">{inv.description || "—"}</p>
                          {(() => {
                            const bits: string[] = [];
                            if ((inv.toll_amount ?? 0) > 0) bits.push(`Toll ${formatCurrency(inv.toll_amount ?? 0)}`);
                            if ((inv.parking_amount ?? 0) > 0) bits.push(`Parkir ${formatCurrency(inv.parking_amount ?? 0)}`);
                            if ((inv.other_amount ?? 0) > 0) bits.push(`Lain ${formatCurrency(inv.other_amount ?? 0)}`);
                            if ((inv.pph_amount ?? 0) > 0) bits.push(`PPh ${formatCurrency(inv.pph_amount ?? 0)}`);
                            return bits.length > 0 ? <p className="text-[11px] text-muted-foreground">{bits.join(" • ")}</p> : null;
                          })()}
                          {inv.notes && <p className="text-[11px] text-muted-foreground italic break-words">Catatan: {inv.notes}</p>}
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            {fmtDate(inv.invoice_date)}
                            {isClosedDate(inv.invoice_date) && <Lock className="w-3 h-3 text-success" />}
                          </span>
                          {inv.due_date && <p className="text-[11px]">Jth tempo {fmtDate(inv.due_date)}</p>}
                        </td>
                        <td className="px-4 py-3">
                          {inv.client ? (
                            <div>
                              <p className="font-medium text-foreground">{inv.client.company_name || inv.client.contact_name}</p>
                              {inv.client.company_name && <p className="text-[11px] text-muted-foreground">{inv.client.contact_name}</p>}
                            </div>
                          ) : <span className="text-xs text-muted-foreground/60 italic">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-foreground tabular-nums">{formatCurrency(inv.total_amount)}</td>
                        <td className="px-4 py-3 text-right text-success tabular-nums">{formatCurrency(inv.paid ?? 0)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {remaining > 0 ? <span className="font-semibold text-warning">{formatCurrency(remaining)}</span> : <span className="text-muted-foreground">—</span>}
                        </td>
                        <td className="px-4 py-3">
                          <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold", statusColor(inv.status || "Belum Lunas"))}>
                            {inv.status === "Belum Lunas" && inv.due_date && inv.due_date < localDateStr() && inv.paid === 0 ? "Overdue" : inv.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {deliveryError ? <span className="text-danger text-xs">Tidak tersedia</span> : <>
                            {canInput && (canEdit || deliveryMap.get(inv.id)?.status !== "Terkirim") ? <select aria-label={`Pengiriman ${inv.invoice_no}`} className="border border-border rounded-lg bg-card p-2 text-xs" value={deliveryMap.get(inv.id)?.status ?? ""} onChange={e => setDeliveryTarget({ invoice: inv, status: e.target.value as InvoiceDelivery["status"] })}><option value="" disabled>Belum Dicatat</option>{DELIVERY_STATUSES.map(s => <option key={s}>{s}</option>)}</select> : <span className="text-xs">{deliveryMap.get(inv.id)?.status ?? "Belum Dicatat"}</span>}
                            <button className="block text-xs text-primary mt-1" onClick={() => setDeliveryTarget({ invoice: inv })}>{deliveryMap.has(inv.id) ? `Ke-${deliveryMap.get(inv.id)!.attempt} • Riwayat` : "Catat / Detail"}</button>
                          </>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button onClick={() => openInvDetail(inv)} className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground" title="Detail Invoice">
                              <Eye className="w-4 h-4" />
                            </button>
                            {canInput && (
                              <button onClick={() => openPaymentModal(inv)} className="p-2 rounded-lg hover:bg-muted text-success hover:text-success" title="Catat Pembayaran">
                                <Banknote className="w-4 h-4" />
                              </button>
                            )}
                            <button onClick={() => openPayList(inv)} className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground" title="Riwayat Pembayaran">
                              <Wallet className="w-4 h-4" />
                            </button>
                            <button onClick={() => { void downloadInvoicePdf(inv); }} disabled={printingInvoiceId === inv.id} className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-50" title="Download PDF Invoice">
                              <FileDown className="w-4 h-4" />
                            </button>
                            {canEdit && !isClosedDate(inv.invoice_date) && (
                              <>
                                <button onClick={() => openEditInvoice(inv)} className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground" title="Edit">
                                  <Pencil className="w-4 h-4" />
                                </button>
                                <button onClick={() => setDeleteConfirm({ kind: "invoice", id: inv.id, label: inv.invoice_no })} className="p-2 rounded-lg hover:bg-danger-light text-muted-foreground hover:text-danger" title="Hapus">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ══════════ PAYMENTS ══════════ */}
      {tab === "payments" && (
        <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="p-4 border-b border-border flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex items-center gap-2 bg-muted rounded-xl px-3 py-2 flex-1 max-w-sm">
                <Search className="w-4 h-4 text-muted-foreground" />
                <input type="text" placeholder="Cari no. invoice..." value={search} onChange={(e) => setSearch(e.target.value)} className="bg-transparent text-sm outline-none w-full text-foreground placeholder:text-muted-foreground/60" />
              </div>
              <div className="flex items-center gap-2 sm:ml-auto">
                <button onClick={fetchAll} className="p-2 rounded-lg hover:bg-muted text-muted-foreground" title="Refresh"><RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} /></button>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground">Periode pembayaran:</span>
              <div className="flex flex-col sm:flex-row gap-2 flex-1">
                <DatePicker value={paymentFrom} onChange={setPaymentFrom} placeholder="Dari tanggal" maxDate={paymentTo || undefined} className="w-full sm:w-48" />
                <DatePicker value={paymentTo} onChange={setPaymentTo} placeholder="Sampai tanggal" minDate={paymentFrom || undefined} className="w-full sm:w-48" />
                {(paymentFrom || paymentTo) && (
                  <button onClick={() => { setPaymentFrom(""); setPaymentTo(""); }} className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-border text-xs font-semibold text-muted-foreground hover:bg-muted">
                    <X className="w-3.5 h-3.5" /> Reset
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="overflow-x-auto">
            {loading ? (
              <div className="flex items-center justify-center py-20"><div className="w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full animate-spin" /></div>
            ) : filteredPayments.length === 0 ? (
              <div className="text-center py-20 text-muted-foreground text-sm">Belum ada pembayaran tercatat.</div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Tanggal</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">No. Invoice</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Metode</th>
                    <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Nominal</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Catatan</th>
                    {canEdit && <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredPayments.map((p) => (
                    <tr key={p.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-4 py-3 text-muted-foreground">{fmtDate(p.payment_date)}</td>
                      <td className="px-4 py-3 font-semibold text-foreground">{p.invoice?.invoice_no || `Invoice #${p.invoice_id}`}</td>
                      <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full bg-muted text-xs font-medium">{p.method || "—"}</span></td>
                      <td className="px-4 py-3 text-right font-bold text-success tabular-nums">{formatCurrency(p.amount)}</td>
                      <td className="px-4 py-3 text-muted-foreground text-xs">{p.notes || "—"}</td>
                      {canEdit && (
                        <td className="px-4 py-3 text-right">
                          <button onClick={() => openEditPayment(p)} className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground" title="Edit tanggal">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button onClick={() => setDeleteConfirm({ kind: "payment", id: p.id, label: `Pembayaran ${formatCurrency(p.amount)}` })} className="p-2 rounded-lg hover:bg-danger-light text-muted-foreground hover:text-danger" title="Hapus">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ══════════ CLIENTS ══════════ */}
      {tab === "clients" && (
        <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="p-4 border-b border-border flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-2 bg-muted rounded-xl px-3 py-2 flex-1 max-w-sm">
              <Search className="w-4 h-4 text-muted-foreground" />
              <input type="text" placeholder="Cari nama kontak / perusahaan..." value={search} onChange={(e) => setSearch(e.target.value)} className="bg-transparent text-sm outline-none w-full text-foreground placeholder:text-muted-foreground/60" />
            </div>
            <div className="flex items-center gap-2 sm:ml-auto">
              <button onClick={fetchAll} className="p-2 rounded-lg hover:bg-muted text-muted-foreground" title="Refresh"><RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} /></button>
              {canInput && (
                <button onClick={openNewClient} className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-xl text-sm font-semibold hover:opacity-90 shadow-sm">
                  <Plus className="w-4 h-4" /> Tambah Klien
                </button>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            {loading ? (
              <div className="flex items-center justify-center py-20"><div className="w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full animate-spin" /></div>
            ) : filteredClients.length === 0 ? (
              <div className="text-center py-20 text-muted-foreground text-sm">Belum ada klien.</div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Kontak</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Perusahaan</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Email / Telepon</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Alamat</th>
                    <th className="text-left px-4 py-3 font-semibold text-muted-foreground">Status</th>
                    {canEdit && <th className="text-right px-4 py-3 font-semibold text-muted-foreground">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredClients.map((c) => (
                    <tr key={c.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary to-accent flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                            {(c.company_name || c.contact_name).charAt(0).toUpperCase()}
                          </div>
                          <span className="font-semibold text-foreground">{c.contact_name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-foreground">{c.company_name || <span className="text-xs text-muted-foreground/60 italic">—</span>}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {c.email && <p>{c.email}</p>}
                        {c.phone && <p>{c.phone}</p>}
                        {!c.email && !c.phone && "—"}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground max-w-[220px] truncate">{c.address || "—"}</td>
                      <td className="px-4 py-3">
                        <span className={cn("px-2.5 py-1 rounded-full text-xs font-semibold", c.status === "Aktif" ? "bg-success-light text-success" : "bg-danger-light text-danger")}>
                          {c.status}
                        </span>
                      </td>
                      {canEdit && (
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button onClick={() => openEditClient(c)} className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground" title="Edit"><Pencil className="w-4 h-4" /></button>
                            <button onClick={() => setDeleteConfirm({ kind: "client", id: c.id, label: c.contact_name })} className="p-2 rounded-lg hover:bg-danger-light text-muted-foreground hover:text-danger" title="Hapus"><Trash2 className="w-4 h-4" /></button>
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
      )}

      {/* ─── MODAL: INVOICE ─── */}
      {showInvForm && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !invSaving && setShowInvForm(false)} />
            <div className="relative w-full max-w-lg bg-card rounded-2xl shadow-2xl animate-scale-in overflow-hidden flex flex-col" style={{ maxHeight: "calc(100vh - 2rem)" }}>
              <div className="relative px-6 pt-6 pb-4 bg-gradient-to-br from-primary/[0.08] via-transparent to-transparent flex-shrink-0">
                <button onClick={() => !invSaving && setShowInvForm(false)} className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/20">
                    <ReceiptText className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-foreground">{editingInv ? "Edit Invoice" : "Buat Invoice"}</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Catat pendapatan yang ditagih ke klien</p>
                  </div>
                </div>
              </div>
              <div className="px-6 py-5 space-y-4 flex-1 overflow-y-auto">
                {invError && <div className="p-3 rounded-xl bg-danger-light text-danger text-xs font-medium">{invError}</div>}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">No. Invoice <span className="text-danger">*</span></label>
                    <input type="text" value={invForm.invoice_no} onChange={(e) => setInvForm({ ...invForm, invoice_no: e.target.value })} className={inputClass} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Tanggal <span className="text-danger">*</span></label>
                    <DatePicker value={invForm.invoice_date} onChange={(v) => setInvForm({ ...invForm, invoice_date: v })} className="w-full" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Jatuh Tempo</label>
                    <DatePicker value={invForm.due_date} onChange={(v) => setInvForm({ ...invForm, due_date: v })} className="w-full" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Klien</label>
                    <div className="relative">
                      <select value={invForm.client_id} onChange={(e) => setInvForm({ ...invForm, client_id: Number(e.target.value) })} className={inputClass + " appearance-none pr-8"}>
                        <option value={0}>— Tanpa klien —</option>
                        {clients.filter((c) => c.status === "Aktif").map((c) => (
                          <option key={c.id} value={c.id}>{c.company_name || c.contact_name}</option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                    </div>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Deskripsi</label>
                  <input type="text" value={invForm.description} onChange={(e) => setInvForm({ ...invForm, description: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Komponen Biaya (Rp)</label>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-muted-foreground mb-1 block">Biaya Perjalanan <span className="text-danger">*</span></label>
                      <CurrencyInput value={invForm.trip_amount} onChange={(v) => setInvForm({ ...invForm, trip_amount: v })} />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground mb-1 block">Toll</label>
                      <CurrencyInput value={invForm.toll_amount} onChange={(v) => setInvForm({ ...invForm, toll_amount: v })} />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground mb-1 block">Parkir</label>
                      <CurrencyInput value={invForm.parking_amount} onChange={(v) => setInvForm({ ...invForm, parking_amount: v })} />
                    </div>
                    <div>
                      <label className="text-[11px] text-muted-foreground mb-1 block">Biaya Lain</label>
                      <CurrencyInput value={invForm.other_amount} onChange={(v) => setInvForm({ ...invForm, other_amount: v })} />
                    </div>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Skema Perhitungan Pajak</label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-muted rounded-xl">
                    {INVOICE_TAX_SCHEMES.map((s) => (
                      <button
                        key={s.value}
                        type="button"
                        onClick={() => setInvForm({ ...invForm, tax_scheme: s.value })}
                        title={s.hint}
                        className={cn(
                          "px-3 py-2 rounded-lg text-xs font-semibold transition-all",
                          invForm.tax_scheme === s.value
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1.5">
                    {invForm.tax_scheme === "all_components"
                      ? "PPN & PPh dihitung dari Perjalanan + Toll + Parkir + Biaya Lain."
                      : "PPN & PPh hanya dihitung dari Biaya Perjalanan."}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">PPN (%)</label>
                    <input type="number" min={0} max={100} step={0.01} value={invForm.ppn_percent} onChange={(e) => setInvForm({ ...invForm, ppn_percent: Number(e.target.value) })} className={inputClass} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">PPh (%)</label>
                    <input type="number" min={0} max={100} step={0.01} value={invForm.pph_percent} onChange={(e) => setInvForm({ ...invForm, pph_percent: Number(e.target.value) })} className={inputClass} />
                  </div>
                </div>
                <div className="rounded-xl bg-muted/40 border border-border p-3.5 space-y-1.5 text-sm">
                  <div className="flex justify-between text-muted-foreground"><span>Biaya Perjalanan</span><span className="tabular-nums">{formatCurrency(invTotals.trip_amount)}</span></div>
                  {(invTotals.toll_amount > 0 || invTotals.parking_amount > 0 || invTotals.other_amount > 0) && (
                    <>
                      {invTotals.toll_amount > 0 && <div className="flex justify-between text-muted-foreground"><span className="pl-3">Toll</span><span className="tabular-nums">{formatCurrency(invTotals.toll_amount)}</span></div>}
                      {invTotals.parking_amount > 0 && <div className="flex justify-between text-muted-foreground"><span className="pl-3">Parkir</span><span className="tabular-nums">{formatCurrency(invTotals.parking_amount)}</span></div>}
                      {invTotals.other_amount > 0 && <div className="flex justify-between text-muted-foreground"><span className="pl-3">Biaya Lain</span><span className="tabular-nums">{formatCurrency(invTotals.other_amount)}</span></div>}
                    </>
                  )}
                  <div className="flex justify-between text-muted-foreground font-medium"><span>Total Biaya</span><span className="tabular-nums">{formatCurrency(invTotals.base_amount)}</span></div>
                  <div className="flex justify-between text-muted-foreground"><span>Dasar Pajak ({invoiceTaxSchemeLabel(invTotals.tax_scheme)})</span><span className="tabular-nums">{formatCurrency(invTotals.tax_base_amount)}</span></div>
                  <div className="flex justify-between text-muted-foreground"><span>PPN ({invTotals.ppn_percent}%)</span><span className="tabular-nums text-success">+{formatCurrency(invTotals.ppn_amount)}</span></div>
                  <div className="flex justify-between text-muted-foreground"><span>PPh ({invTotals.pph_percent}%)</span><span className="tabular-nums text-danger">−{formatCurrency(invTotals.pph_amount)}</span></div>
                  <div className="flex justify-between font-bold text-foreground pt-1.5 border-t border-border"><span>Total Tagihan</span><span className="tabular-nums">{formatCurrency(invTotals.total_amount)}</span></div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Catatan</label>
                  <textarea value={invForm.notes} onChange={(e) => setInvForm({ ...invForm, notes: e.target.value })} rows={2} className={inputClass} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Tanda Tangan pada PDF</label>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tanda tangan pada PDF">
                    {([
                      { value: true, title: "TTD Sistem", desc: "Pakai TTD dari Pengaturan" },
                      { value: false, title: "Dikosongkan", desc: "Tanda tangan manual" },
                    ] as const).map((opt) => (
                      <button
                        key={opt.title}
                        type="button"
                        role="radio"
                        aria-checked={invForm.use_signature === opt.value}
                        onClick={() => setInvForm({ ...invForm, use_signature: opt.value })}
                        className={cn(
                          "rounded-xl border p-3 text-left transition-all",
                          invForm.use_signature === opt.value
                            ? "border-primary/40 bg-primary/5"
                            : "border-border hover:bg-muted/40",
                        )}
                      >
                        <p className="text-xs font-bold text-foreground">{opt.title}</p>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">{opt.desc}</p>
                      </button>
                    ))}
                  </div>
                  {invForm.use_signature && !company?.signer_signature_path && (
                    <p className="text-[10px] text-warning mt-1">
                      TTD sistem belum diunggah — PDF akan memakai area kosong. Atur di{" "}
                      <a href="/finance/pengaturan" className="underline font-semibold">Pengaturan Finance</a>.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border bg-muted/20 flex-shrink-0">
                <Button variant="outline" size="sm" onClick={() => setShowInvForm(false)} disabled={invSaving}>Batal</Button>
                <Button size="sm" onClick={saveInvoice} disabled={invSaving || !invForm.invoice_no || !invForm.invoice_date}>
                  {invSaving ? "Menyimpan..." : editingInv ? "Simpan" : "Buat Invoice"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ─── MODAL: DETAIL INVOICE ─── */}
      {showInvDetail && detailInvoice && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowInvDetail(false)} />
            <div className="relative w-full max-w-lg bg-card rounded-2xl shadow-2xl animate-scale-in overflow-hidden flex flex-col" style={{ maxHeight: "calc(100vh - 2rem)" }}>
              <div className="relative px-6 pt-6 pb-4 bg-gradient-to-br from-primary/[0.08] via-transparent to-transparent flex-shrink-0">
                <button onClick={() => setShowInvDetail(false)} className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-primary to-accent flex items-center justify-center shadow-lg">
                    <Eye className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-foreground truncate">{detailInvoice.invoice_no}</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Detail invoice & rincian tagihan</p>
                  </div>
                  <span className={cn("ml-auto px-2.5 py-1 rounded-full text-xs font-semibold flex-shrink-0", statusColor(detailInvoice.status || "Belum Lunas"))}>
                    {detailInvoice.status}
                  </span>
                </div>
              </div>
              <div className="px-6 py-5 space-y-4 flex-1 overflow-y-auto text-sm">
                <button className="w-full text-left rounded-xl border border-border p-3 hover:bg-muted" onClick={() => { setShowInvDetail(false); setDeliveryTarget({ invoice: detailInvoice }); }}>
                  <span className="font-semibold">Pengiriman: {deliveryError ? "Gagal dimuat" : deliveryMap.get(detailInvoice.id)?.status ?? "Belum Dicatat"}</span>
                  <span className="block text-xs text-primary mt-1">Lihat penerima, bukti foto, dan riwayat pengiriman</span>
                </button>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-muted/40 border border-border p-3">
                    <p className="text-[11px] font-semibold text-muted-foreground">Klien</p>
                    <p className="font-semibold text-foreground mt-0.5">{detailInvoice.client ? (detailInvoice.client.company_name || detailInvoice.client.contact_name) : "—"}</p>
                  </div>
                  <div className="rounded-xl bg-muted/40 border border-border p-3">
                    <p className="text-[11px] font-semibold text-muted-foreground">Tanggal</p>
                    <p className="font-semibold text-foreground mt-0.5">{fmtDate(detailInvoice.invoice_date)}</p>
                    {detailInvoice.due_date && <p className="text-[11px] text-muted-foreground">Jth tempo {fmtDate(detailInvoice.due_date)}</p>}
                  </div>
                </div>
                {(detailInvoice.description || detailInvoice.notes) && (
                  <div className="rounded-xl bg-muted/40 border border-border p-3">
                    {detailInvoice.description && <p className="text-foreground">{detailInvoice.description}</p>}
                    {detailInvoice.notes && <p className="text-xs text-muted-foreground italic mt-1">Catatan: {detailInvoice.notes}</p>}
                  </div>
                )}
                <div className="rounded-xl bg-muted/40 border border-border p-3.5 space-y-1.5">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">Rincian Tagihan</p>
                  <div className="flex justify-between text-muted-foreground"><span>Biaya Perjalanan</span><span className="tabular-nums">{formatCurrency(detailInvoice.trip_amount ?? detailInvoice.subtotal)}</span></div>
                  {(detailInvoice.toll_amount ?? 0) > 0 && <div className="flex justify-between text-muted-foreground"><span className="pl-3">Toll</span><span className="tabular-nums">{formatCurrency(detailInvoice.toll_amount ?? 0)}</span></div>}
                  {(detailInvoice.parking_amount ?? 0) > 0 && <div className="flex justify-between text-muted-foreground"><span className="pl-3">Parkir</span><span className="tabular-nums">{formatCurrency(detailInvoice.parking_amount ?? 0)}</span></div>}
                  {(detailInvoice.other_amount ?? 0) > 0 && <div className="flex justify-between text-muted-foreground"><span className="pl-3">Biaya Lain</span><span className="tabular-nums">{formatCurrency(detailInvoice.other_amount ?? 0)}</span></div>}
                  <div className="flex justify-between text-muted-foreground font-medium"><span>Total Biaya</span><span className="tabular-nums">{formatCurrency(detailInvoice.subtotal)}</span></div>
                  <div className="flex justify-between items-center text-muted-foreground">
                    <span>Skema Pajak</span>
                    <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-semibold">{invoiceTaxSchemeLabel(detailInvoice.tax_scheme)}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground"><span>Dasar Pajak</span><span className="tabular-nums">{formatCurrency(detailInvoice.tax_base_amount ?? detailInvoice.subtotal)}</span></div>
                  <div className="flex justify-between text-muted-foreground"><span>PPN ({Number(detailInvoice.ppn_percent ?? 0)}%)</span><span className="tabular-nums text-success">+{formatCurrency(detailInvoice.ppn_amount ?? 0)}</span></div>
                  <div className="flex justify-between text-muted-foreground"><span>PPh ({Number(detailInvoice.pph_percent ?? 0)}%)</span><span className="tabular-nums text-danger">−{formatCurrency(detailInvoice.pph_amount ?? 0)}</span></div>
                  <div className="flex justify-between font-bold text-foreground pt-1.5 border-t border-border"><span>Total Tagihan</span><span className="tabular-nums">{formatCurrency(detailInvoice.total_amount)}</span></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex items-center justify-between rounded-xl bg-muted/40 border border-border p-3">
                    <span className="text-muted-foreground text-xs">Dibayar</span>
                    <span className="font-semibold text-success tabular-nums">{formatCurrency(detailInvoice.paid ?? 0)}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl bg-muted/40 border border-border p-3">
                    <span className="text-muted-foreground text-xs">Sisa</span>
                    <span className="font-semibold text-warning tabular-nums">{formatCurrency(detailInvoice.total_amount - (detailInvoice.paid ?? 0))}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-muted/40 border border-border p-3">
                  <span className="text-muted-foreground text-xs">Tanda tangan PDF</span>
                  <span className="text-xs font-semibold text-foreground">{detailInvoice.use_system_signature !== false ? "TTD sistem" : "Dikosongkan (manual)"}</span>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">Riwayat Pembayaran ({(detailInvoice.payments || []).length})</p>
                  {(detailInvoice.payments?.length || 0) === 0 ? (
                    <p className="text-xs text-muted-foreground">Belum ada pembayaran untuk invoice ini.</p>
                  ) : (
                    <div className="space-y-2">
                      {(detailInvoice.payments || []).map((p) => (
                        <div key={p.id} className="flex items-center gap-3 p-2.5 rounded-xl bg-muted/40 border border-border/50">
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold text-foreground tabular-nums">{formatCurrency(p.amount)}</p>
                            <p className="text-[11px] text-muted-foreground">{fmtDate(p.payment_date)} · {p.method || "—"}{p.notes ? ` · ${p.notes}` : ""}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border bg-muted/20 flex-shrink-0">
                <Button variant="outline" size="sm" onClick={() => { void downloadInvoicePdf(detailInvoice); }} disabled={printingInvoiceId === detailInvoice.id}>
                  {printingInvoiceId === detailInvoice.id ? "Membuat PDF..." : "Download PDF"}
                </Button>
                {canEdit && (
                  <Button size="sm" onClick={() => { setShowInvDetail(false); openEditInvoice(detailInvoice); }}>Edit Invoice</Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setShowInvDetail(false)}>Tutup</Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ─── MODAL: CATAT PEMBAYARAN ─── */}
      {showPayModal && payInvoice && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !paySaving && setShowPayModal(false)} />
            <div className="relative w-full max-w-md bg-card rounded-2xl shadow-2xl animate-scale-in overflow-hidden flex flex-col" style={{ maxHeight: "calc(100vh - 2rem)" }}>
              <div className="relative px-6 pt-6 pb-4 bg-gradient-to-br from-success/[0.08] via-transparent to-transparent flex-shrink-0">
                <button onClick={() => !paySaving && setShowPayModal(false)} className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-success to-emerald-600 flex items-center justify-center shadow-lg shadow-success/20">
                    <Banknote className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-foreground">Catat Pembayaran</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">{payInvoice.invoice_no} · Total {formatCurrency(payInvoice.total_amount)}</p>
                  </div>
                </div>
              </div>
              <div className="px-6 py-5 space-y-4 flex-1 overflow-y-auto">
                {payError && <div className="p-3 rounded-xl bg-danger-light text-danger text-xs font-medium">{payError}</div>}
                <div className="flex items-center justify-between rounded-xl bg-muted/40 border border-border p-3.5 text-sm">
                  <span className="text-muted-foreground">Sudah dibayar</span>
                  <span className="font-semibold text-success tabular-nums">{formatCurrency(payInvoice.paid ?? 0)}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-muted/40 border border-border p-3.5 text-sm">
                  <span className="text-muted-foreground">Sisa tagihan</span>
                  <span className="font-semibold text-warning tabular-nums">{formatCurrency(payInvoice.total_amount - (payInvoice.paid ?? 0))}</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Tanggal <span className="text-danger">*</span></label>
                    <DatePicker value={payForm.payment_date} onChange={(v) => setPayForm({ ...payForm, payment_date: v })} className="w-full" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Metode</label>
                    <div className="relative">
                      <select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })} className={inputClass + " appearance-none pr-8"}>
                        {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                    </div>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Nominal (Rp) <span className="text-danger">*</span></label>
                  <CurrencyInput value={payForm.amount} onChange={(v) => setPayForm({ ...payForm, amount: v })} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Catatan</label>
                  <input type="text" value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} placeholder="Opsional" className={inputClass} />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border bg-muted/20 flex-shrink-0">
                <Button variant="outline" size="sm" onClick={() => setShowPayModal(false)} disabled={paySaving}>Batal</Button>
                <Button size="sm" onClick={savePayment} disabled={paySaving || payForm.amount <= 0}>
                  {paySaving ? "Menyimpan..." : "Simpan Pembayaran"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ─── MODAL: RIWAYAT PEMBAYARAN ─── */}
      {showPayList && payListInvoice && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowPayList(false)} />
            <div className="relative w-full max-w-md bg-card rounded-2xl shadow-2xl animate-scale-in overflow-hidden flex flex-col" style={{ maxHeight: "calc(100vh - 2rem)" }}>
              <div className="flex items-center justify-between px-5 py-4 bg-muted/30 flex-shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-success-light flex items-center justify-center"><Wallet className="w-4 h-4 text-success" /></div>
                  <div>
                    <h2 className="text-sm font-bold text-foreground">{payListInvoice.invoice_no}</h2>
                    <p className="text-[11px] text-muted-foreground">Riwayat pembayaran</p>
                  </div>
                </div>
                <button onClick={() => setShowPayList(false)} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
              </div>
              <div className="p-5 space-y-3 flex-1 overflow-y-auto">
                {(payListInvoice.payments?.length || 0) === 0 ? (
                  <div className="text-center py-8 text-sm text-muted-foreground">Belum ada pembayaran untuk invoice ini.</div>
                ) : (
                  (payListInvoice.payments || []).map((p) => (
                    <div key={p.id} className="flex items-center gap-3 p-3 rounded-xl bg-muted/40 border border-border/50">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground">{formatCurrency(p.amount)}</p>
                        <p className="text-[11px] text-muted-foreground">{fmtDate(p.payment_date)} · {p.method || "—"}{p.notes ? ` · ${p.notes}` : ""}</p>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold", payListInvoice.payments && totalPaid(payListInvoice.payments.slice(0, (payListInvoice.payments || []).indexOf(p) + 1)) >= payListInvoice.total_amount ? "bg-success-light text-success" : "bg-warning-light text-warning")}>
                          {payListInvoice.payments && totalPaid(payListInvoice.payments.slice(0, (payListInvoice.payments || []).indexOf(p) + 1)) >= payListInvoice.total_amount ? "Lunas" : "Parsial"}
                        </span>
                        {canEdit && (
                          <button onClick={() => openEditPayment(p)} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground" title="Edit tanggal"><Pencil className="w-3.5 h-3.5" /></button>
                        )}
                        {canEdit && (
                          <button onClick={() => setDeleteConfirm({ kind: "payment", id: p.id, label: `Pembayaran ${formatCurrency(p.amount)}` })} className="p-1.5 rounded-lg hover:bg-danger-light text-muted-foreground hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button>
                        )}
                      </div>
                    </div>
                  ))
                )}
                <div className="flex items-center justify-between pt-3 border-t border-border text-sm">
                  <span className="text-muted-foreground">Total dibayar</span>
                  <span className="font-bold text-success tabular-nums">{formatCurrency(totalPaid(payListInvoice.payments || []))}</span>
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ─── MODAL: EDIT TANGGAL PEMBAYARAN ─── */}
      {editingPayment && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !editPaySaving && setEditingPayment(null)} />
            <div className="relative w-full max-w-md bg-card rounded-2xl shadow-2xl animate-scale-in overflow-hidden flex flex-col" style={{ maxHeight: "calc(100vh - 2rem)" }}>
              <div className="relative px-6 pt-6 pb-4 bg-gradient-to-br from-primary/[0.08] via-transparent to-transparent flex-shrink-0">
                <button onClick={() => !editPaySaving && setEditingPayment(null)} className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-primary to-blue-600 flex items-center justify-center shadow-lg shadow-primary/20">
                    <Pencil className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-foreground">Edit Tanggal Pembayaran</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">{editingPayment.invoice?.invoice_no || `Invoice #${editingPayment.invoice_id}`} · {formatCurrency(editingPayment.amount)}</p>
                  </div>
                </div>
              </div>
              <div className="px-6 py-5 space-y-4 flex-1 overflow-y-auto">
                {editPayError && <div className="p-3 rounded-xl bg-danger-light text-danger text-xs font-medium">{editPayError}</div>}
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Tanggal Pembayaran <span className="text-danger">*</span></label>
                  <DatePicker value={editPayDate} onChange={setEditPayDate} className="w-full" />
                  <p className="text-[10px] text-muted-foreground mt-1">Tanggal lama: {fmtDate(editingPayment.payment_date)}. Periode yang sudah ditutup tidak bisa dipakai.</p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border bg-muted/20 flex-shrink-0">
                <Button variant="outline" size="sm" onClick={() => setEditingPayment(null)} disabled={editPaySaving}>Batal</Button>
                <Button size="sm" onClick={savePaymentDate} disabled={editPaySaving || !editPayDate}>
                  {editPaySaving ? "Menyimpan..." : "Simpan Tanggal"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ─── MODAL: KLIEN ─── */}
      {showClientForm && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !clientSaving && setShowClientForm(false)} />
            <div className="relative w-full max-w-md bg-card rounded-2xl shadow-2xl animate-scale-in overflow-hidden flex flex-col" style={{ maxHeight: "calc(100vh - 2rem)" }}>
              <div className="relative px-6 pt-6 pb-4 bg-gradient-to-br from-primary/[0.08] via-transparent to-transparent flex-shrink-0">
                <button onClick={() => !clientSaving && setShowClientForm(false)} className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shadow-lg shadow-violet-500/20">
                    <Users className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-foreground">{editingClient ? "Edit Klien" : "Tambah Klien"}</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Data pelanggan yang ditagih</p>
                  </div>
                </div>
              </div>
              <div className="px-6 py-5 space-y-4 flex-1 overflow-y-auto">
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Nama Kontak <span className="text-danger">*</span></label>
                  <input type="text" value={clientForm.contact_name} onChange={(e) => setClientForm({ ...clientForm, contact_name: e.target.value })} className={inputClass} autoFocus />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Nama Perusahaan</label>
                  <input type="text" value={clientForm.company_name} onChange={(e) => setClientForm({ ...clientForm, company_name: e.target.value })} className={inputClass} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Email</label>
                    <input type="email" value={clientForm.email} onChange={(e) => setClientForm({ ...clientForm, email: e.target.value })} className={inputClass} />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Telepon</label>
                    <input type="text" value={clientForm.phone} onChange={(e) => setClientForm({ ...clientForm, phone: e.target.value })} className={inputClass} />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Alamat</label>
                  <textarea value={clientForm.address} onChange={(e) => setClientForm({ ...clientForm, address: e.target.value })} rows={2} className={inputClass} />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Status</label>
                  <div className="flex gap-1.5">
                    {(["Aktif", "Tidak Aktif"] as const).map((s) => (
                      <button key={s} type="button" onClick={() => setClientForm({ ...clientForm, status: s })} className={cn(
                        "flex-1 py-2.5 rounded-xl text-xs font-semibold border transition-all",
                        clientForm.status === s ? (s === "Aktif" ? "bg-success/10 border-success/30 text-success" : "bg-danger/10 border-danger/30 text-danger") : "border-border text-muted-foreground hover:bg-muted"
                      )}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border bg-muted/20 flex-shrink-0">
                <Button variant="outline" size="sm" onClick={() => setShowClientForm(false)} disabled={clientSaving}>Batal</Button>
                <Button size="sm" onClick={saveClient} disabled={clientSaving || !clientForm.contact_name.trim()}>
                  {clientSaving ? "Menyimpan..." : editingClient ? "Simpan" : "Tambah"}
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
              <h3 className="text-base font-bold text-foreground mt-4">Hapus {deleteConfirm.kind === "invoice" ? "Invoice" : deleteConfirm.kind === "payment" ? "Pembayaran" : "Klien"}?</h3>
              <p className="text-sm text-muted-foreground mt-1.5">
                &quot;{deleteConfirm.label}&quot; akan dihapus permanen.
                {deleteConfirm.kind === "invoice" && " Pembayaran terkait ikut terhapus."}
                {deleteConfirm.kind === "client" && " Invoice lama tidak terhapus, klien jadi tidak tertaut."}
              </p>
              <div className="flex gap-2 mt-6">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setDeleteConfirm(null)} disabled={deleting}>Batal</Button>
                <Button size="sm" variant="danger" className="flex-1" onClick={() => deleteConfirm.kind === "invoice" ? deleteInvoice(deleteConfirm.id) : deleteConfirm.kind === "payment" ? deletePayment(deleteConfirm.id) : deleteClient(deleteConfirm.id)} disabled={deleting}>
                  {deleting ? "Menghapus..." : "Hapus"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* Toasts */}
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
