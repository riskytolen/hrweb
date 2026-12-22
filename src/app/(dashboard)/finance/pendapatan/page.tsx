"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  AlertCircle, Banknote, CheckCircle2, ChevronDown, Eye, FileDown, FileSearch,
  FileSpreadsheet, FileText, HandCoins, History, Lock, Pencil, PieChart, Plus,
  ReceiptText, RefreshCw, RotateCcw, Trash2, TrendingUp, Users, Wallet,
  type LucideIcon,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import DatePicker from "@/components/ui/DatePicker";
import FormField from "@/components/ui/FormField";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { Input, Textarea } from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Badge from "@/components/ui/Badge";
import RouteGuard from "@/components/RouteGuard";
import { cn, formatCurrency, localDateStr } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import type { DbFinanceInvoice, DbFinanceInvoicePayment, DbFinanceClient, DbFinanceCompanySettings } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { useAuth } from "@/components/AuthProvider";
import {
  totalPaid, invoiceStatus, generateInvoiceNo, PAYMENT_METHODS,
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
import DeliveryStatusBadge, { DELIVERY_STATUS_META } from "@/components/finance/DeliveryStatusBadge";
import { DELIVERY_STATUSES, fetchDeliveries, latestDeliveries, type InvoiceDelivery } from "@/lib/finance-delivery";
import RevenueModal from "./_components/RevenueModal";
import ConfirmDialog from "./_components/ConfirmDialog";
import InvoiceStatusBadge from "./_components/InvoiceStatusBadge";
import {
  AmountRow, EmptyState, FilterField, FilterToolbar, FormSection, KpiCard,
  RowActionButton, SearchField, TableHeaderCell, TableLoading,
} from "./_components/RevenueUi";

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

const INVOICE_STATUS_FILTER_OPTIONS = ["Semua", "Lunas", "Sebagian", "Belum Lunas"].map(
  (value) => ({ value, label: value }),
);
const DUE_DATE_SELECT_OPTIONS = DUE_DATE_FILTER_OPTIONS.map((option) => ({
  value: option.value,
  label: option.label,
}));
const PAYMENT_METHOD_OPTIONS = PAYMENT_METHODS.map((method) => ({
  value: method,
  label: method,
}));
const DELIVERY_SELECT_OPTIONS = DELIVERY_STATUSES.map((status) => ({
  value: status,
  label: status,
  color: DELIVERY_STATUS_META[status].color,
}));
const EXPORT_ITEM_CLASS =
  "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50";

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
  const activeInvoiceFilterCount = [
    search.trim(),
    filterStatus !== "Semua",
    dueFilter !== "all",
    Boolean(invoiceFrom || invoiceTo),
  ].filter(Boolean).length;
  const resetInvoiceFilters = () => {
    setSearch("");
    setFilterStatus("Semua");
    resetDueFilter();
    setInvoiceFrom("");
    setInvoiceTo("");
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
  const hasActivePaymentFilters = Boolean(search.trim() || paymentFrom || paymentTo);
  const activePaymentFilterCount = [
    search.trim(),
    Boolean(paymentFrom || paymentTo),
  ].filter(Boolean).length;
  const resetPaymentFilters = () => {
    setSearch("");
    setPaymentFrom("");
    setPaymentTo("");
  };

  const filteredClients = useMemo(() => {
    const s = search.toLowerCase();
    return clients.filter((c) => !s || c.contact_name.toLowerCase().includes(s) || (c.company_name || "").toLowerCase().includes(s) || (c.email || "").toLowerCase().includes(s));
  }, [clients, search]);
  const hasActiveClientFilters = Boolean(search.trim());
  const activeClientFilterCount = hasActiveClientFilters ? 1 : 0;
  const resetClientFilters = () => setSearch("");

  const clientSelectOptions = useMemo(() => {
    const active = clients
      .filter((c) => c.status === "Aktif")
      .map((c) => ({ value: String(c.id), label: c.company_name || c.contact_name }));
    const options = [{ value: "0", label: "— Tanpa klien —" }, ...active];
    if (invForm.client_id) {
      const selected = clients.find((c) => c.id === invForm.client_id);
      if (selected && selected.status !== "Aktif") {
        options.push({
          value: String(selected.id),
          label: `${selected.company_name || selected.contact_name} (nonaktif)`,
        });
      }
    }
    return options;
  }, [clients, invForm.client_id]);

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

  const exportActions: {
    label: string;
    icon: LucideIcon;
    onClick: () => void;
    disabled?: boolean;
  }[] = tab === "payments"
    ? [
        {
          label: "Export Pembayaran (CSV)",
          icon: FileSpreadsheet,
          onClick: () => {
            exportPaymentsCsv();
            setShowExportMenu(false);
          },
        },
        {
          label: exporting === "payment-pdf" ? "Membuat PDF..." : "Export Pembayaran (PDF)",
          icon: FileText,
          disabled: exporting === "payment-pdf",
          onClick: () => {
            void exportPaymentsPdf();
          },
        },
      ]
    : tab === "clients"
      ? [
          {
            label: "Export Invoices (CSV)",
            icon: FileSpreadsheet,
            onClick: () => {
              exportInvoicesCsv();
              setShowExportMenu(false);
            },
          },
          {
            label: "Export Pembayaran (CSV)",
            icon: FileSpreadsheet,
            onClick: () => {
              exportPaymentsCsv();
              setShowExportMenu(false);
            },
          },
        ]
      : [
          {
            label: "Export Invoices (CSV)",
            icon: FileSpreadsheet,
            onClick: () => {
              exportInvoicesCsv();
              setShowExportMenu(false);
            },
          },
          {
            label: exporting === "invoice-pdf" ? "Membuat PDF..." : "Export Invoices (PDF)",
            icon: FileText,
            disabled: exporting === "invoice-pdf",
            onClick: () => {
              void exportInvoicesPdf();
            },
          },
        ];

  const tabItems: { key: Tab; label: string; icon: LucideIcon; count: number }[] = [
    { key: "invoices", label: "Invoices", icon: ReceiptText, count: invoices.length },
    { key: "payments", label: "Pembayaran", icon: Banknote, count: payments.length },
    { key: "clients", label: "Klien", icon: Users, count: clients.length },
  ];

  return (
    <RouteGuard permission="finance">
      <PageHeader
        title="Pendapatan"
        description="Kelola invoice, pembayaran, dan klien"
        icon={ReceiptText}
        actions={
          <div className="relative" ref={exportRef}>
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => setShowExportMenu((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={showExportMenu}
              className="w-full sm:w-auto"
            >
              <FileDown className="h-4 w-4" />
              Export
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform",
                  showExportMenu && "rotate-180",
                )}
              />
            </Button>
            {showExportMenu && (
              <div
                role="menu"
                aria-label="Menu export"
                className="absolute right-0 top-full z-30 mt-2 w-64 overflow-hidden rounded-2xl border border-border/70 bg-card p-1.5 shadow-2xl shadow-slate-950/15"
              >
                {exportActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.label}
                      type="button"
                      role="menuitem"
                      disabled={action.disabled}
                      onClick={action.onClick}
                      className={EXPORT_ITEM_CLASS}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span>{action.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        }
      />

      {deliveryError && (
        <div
          role="alert"
          className="mb-4 flex flex-col gap-3 rounded-2xl border border-danger/25 bg-danger-light/70 px-4 py-3 text-sm text-danger sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="font-medium leading-relaxed">{deliveryError}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadDeliveries()}
            className="shrink-0 self-start sm:self-auto"
          >
            Refresh pengiriman
          </Button>
        </div>
      )}
      {deliveryTarget && (
        <InvoiceDeliveryModal
          invoiceId={deliveryTarget.invoice.id}
          invoiceNo={deliveryTarget.invoice.invoice_no}
          current={deliveryMap.get(deliveryTarget.invoice.id)}
          initialStatus={deliveryTarget.status}
          onClose={() => setDeliveryTarget(null)}
          onSaved={() => void loadDeliveries()}
        />
      )}

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="tablist"
          aria-label="Bagian pendapatan"
          className="flex w-full gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-muted/40 p-1 sm:w-fit"
        >
          {tabItems.map((item) => {
            const Icon = item.icon;
            const selected = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setTab(item.key);
                  setSearch("");
                }}
                className={cn(
                  "flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium transition-all sm:flex-none",
                  selected
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                    selected
                      ? "bg-primary/10 text-primary"
                      : "bg-muted-foreground/10 text-muted-foreground",
                  )}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={() => void fetchAll()}
            disabled={loading}
            title="Muat ulang data"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            Muat ulang
          </Button>
          {tab === "invoices" && canInput && (
            <Button type="button" size="md" icon={Plus} onClick={openNewInvoice}>
              Buat Invoice
            </Button>
          )}
          {tab === "clients" && canInput && (
            <Button type="button" size="md" icon={Plus} onClick={openNewClient}>
              Tambah Klien
            </Button>
          )}
        </div>
      </div>

      {tab === "invoices" && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
          <KpiCard
            label="Total Invoice"
            value={formatCurrency(invoiceCohort.totalInv)}
            hint={`${invoiceCohort.count} invoice${(invoiceFrom || invoiceTo) ? " • periode terfilter" : ""}`}
            icon={ReceiptText}
            tone="primary"
          />
          <KpiCard
            label="Terkumpul"
            value={formatCurrency(invoiceCohort.totalPaid)}
            hint="Seluruh bayar milik invoice periode"
            icon={Banknote}
            tone="success"
          />
          <KpiCard
            label="Piutang"
            value={formatCurrency(invoiceCohort.piutang)}
            hint="Sisa tagihan invoice dalam periode"
            icon={HandCoins}
            tone="warning"
          />
          <KpiCard
            label="Status Invoice"
            hint="Distribusi status pada periode invoice"
            icon={PieChart}
            tone="accent"
          >
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="rounded-full bg-success-light px-2 py-0.5 text-[10px] font-semibold text-success">
                Lunas {invoiceCohort.lunas}
              </span>
              <span className="rounded-full bg-warning-light px-2 py-0.5 text-[10px] font-semibold text-warning">
                Sebagian {invoiceCohort.sebagian}
              </span>
              <span className="rounded-full bg-danger-light px-2 py-0.5 text-[10px] font-semibold text-danger">
                Belum {invoiceCohort.belum}
              </span>
            </div>
          </KpiCard>
        </div>
      )}
      {tab === "payments" && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
          <KpiCard
            label="Transaksi"
            value={paymentSummary.count}
            hint={(paymentFrom || paymentTo) ? "Periode terfilter" : "Semua periode"}
            icon={ReceiptText}
            tone="primary"
          />
          <KpiCard
            label="Total Diterima"
            value={formatCurrency(paymentSummary.total)}
            hint="Pembayaran pada periode terpilih"
            icon={Banknote}
            tone="success"
          />
          <KpiCard
            label="Rata-rata"
            value={formatCurrency(paymentSummary.average)}
            hint="Rata-rata per transaksi"
            icon={TrendingUp}
            tone="accent"
          />
          <KpiCard
            label="Metode Dominan"
            value={paymentSummary.dominantMethod}
            valueSize="sm"
            hint={paymentSummary.byMethod.slice(0, 2).map((m) => `${m.method} (${m.count})`).join(" • ") || "—"}
            icon={Wallet}
            tone="warning"
          />
        </div>
      )}

      {/* ══════════ INVOICES ══════════ */}
      {tab === "invoices" && (
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          <FilterToolbar
            activeCount={activeInvoiceFilterCount}
            summary={
              <>
                Menampilkan{" "}
                <span className="font-semibold text-foreground">{filteredInvoices.length}</span> dari{" "}
                {invoicePeriodInvoices.length} invoice pada periode ini
              </>
            }
            onReset={resetInvoiceFilters}
            resetDisabled={!hasActiveInvoiceFilters}
            footer="Ringkasan di atas mengikuti periode invoice; filter jatuh tempo, status, dan pencarian hanya memengaruhi daftar dan ekspor."
          >
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
              <SearchField
                label="Cari invoice"
                value={search}
                onChange={setSearch}
                placeholder="No. invoice atau nama klien..."
                className="md:col-span-2 xl:col-span-2"
              />
              <FilterField label="Status pembayaran">
                <Select
                  value={filterStatus}
                  onChange={setFilterStatus}
                  options={INVOICE_STATUS_FILTER_OPTIONS}
                  portal
                  portalMinWidth={190}
                  ariaLabel="Filter status pembayaran"
                  className="w-full"
                />
              </FilterField>
              <FilterField label="Jatuh tempo">
                <Select
                  value={dueFilter}
                  onChange={handleDueFilterChange}
                  options={DUE_DATE_SELECT_OPTIONS}
                  portal
                  portalMinWidth={230}
                  ariaLabel="Filter jatuh tempo"
                  className="w-full"
                />
              </FilterField>
              <FilterField label="Periode dari">
                <DatePicker
                  value={invoiceFrom}
                  onChange={setInvoiceFrom}
                  placeholder="Dari tanggal"
                  maxDate={invoiceTo || undefined}
                  clearable
                  ariaLabel="Periode invoice dari tanggal"
                  className="w-full"
                />
              </FilterField>
              <FilterField label="Periode sampai">
                <DatePicker
                  value={invoiceTo}
                  onChange={setInvoiceTo}
                  placeholder="Sampai tanggal"
                  minDate={invoiceFrom || undefined}
                  clearable
                  ariaLabel="Periode invoice sampai tanggal"
                  className="w-full"
                />
              </FilterField>
              {dueFilter === "range" && (
                <>
                  <FilterField label="Dari jatuh tempo" className="xl:col-span-2">
                    <DatePicker
                      value={dueFrom}
                      onChange={setDueFrom}
                      placeholder="Dari tanggal jatuh tempo"
                      maxDate={dueTo || undefined}
                      clearable
                      ariaLabel="Jatuh tempo dari tanggal"
                      className="w-full"
                    />
                  </FilterField>
                  <FilterField label="Sampai jatuh tempo" className="xl:col-span-2">
                    <DatePicker
                      value={dueTo}
                      onChange={setDueTo}
                      placeholder="Sampai tanggal jatuh tempo"
                      minDate={dueFrom || undefined}
                      clearable
                      ariaLabel="Jatuh tempo sampai tanggal"
                      className="w-full"
                    />
                  </FilterField>
                </>
              )}
            </div>
          </FilterToolbar>
          <div className="overflow-x-auto">
            {loading ? (
              <TableLoading label="Memuat invoice..." />
            ) : filteredInvoices.length === 0 ? (
              hasActiveInvoiceFilters ? (
                <EmptyState
                  icon={FileSearch}
                  title="Tidak ada invoice sesuai filter"
                  description="Coba ubah kata kunci, status, jatuh tempo, atau periode yang dipilih."
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={resetInvoiceFilters}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset filter
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={ReceiptText}
                  title="Belum ada invoice"
                  description={
                    canInput
                      ? "Klik \"Buat Invoice\" untuk mencatat pendapatan pertama."
                      : "Invoice yang dibuat akan tampil di sini."
                  }
                />
              )
            ) : (
              <table className="w-full min-w-[1120px] text-sm">
                <caption className="sr-only">
                  Daftar invoice pendapatan beserta status pembayaran dan pengiriman
                </caption>
                <thead>
                  <tr className="border-b border-border/70 bg-muted/40">
                    <TableHeaderCell>No. Invoice</TableHeaderCell>
                    <TableHeaderCell>Tanggal</TableHeaderCell>
                    <TableHeaderCell>Klien</TableHeaderCell>
                    <TableHeaderCell align="right">Total</TableHeaderCell>
                    <TableHeaderCell align="right">Dibayar</TableHeaderCell>
                    <TableHeaderCell align="right">Sisa</TableHeaderCell>
                    <TableHeaderCell>Status Bayar</TableHeaderCell>
                    <TableHeaderCell>Pengiriman</TableHeaderCell>
                    <TableHeaderCell align="right">Aksi</TableHeaderCell>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map((inv) => {
                    const remaining = inv.total_amount - (inv.paid ?? 0);
                    const status = inv.status || "Belum Lunas";
                    const isOverdue =
                      status === "Belum Lunas" &&
                      Boolean(inv.due_date) &&
                      (inv.due_date as string) < today &&
                      inv.paid === 0;
                    const delivery = deliveryMap.get(inv.id);
                    return (
                      <tr
                        key={inv.id}
                        className="border-b border-border/50 last:border-b-0 hover:bg-muted/20"
                      >
                        <td className="px-4 py-3.5">
                          <p className="font-semibold text-foreground">{inv.invoice_no}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {inv.description || "—"}
                          </p>
                          {(() => {
                            const bits: string[] = [];
                            if ((inv.toll_amount ?? 0) > 0) bits.push(`Toll ${formatCurrency(inv.toll_amount ?? 0)}`);
                            if ((inv.parking_amount ?? 0) > 0) bits.push(`Parkir ${formatCurrency(inv.parking_amount ?? 0)}`);
                            if ((inv.other_amount ?? 0) > 0) bits.push(`Lain ${formatCurrency(inv.other_amount ?? 0)}`);
                            if ((inv.pph_amount ?? 0) > 0) bits.push(`PPh ${formatCurrency(inv.pph_amount ?? 0)}`);
                            return bits.length > 0 ? (
                              <p className="text-[11px] text-muted-foreground">{bits.join(" • ")}</p>
                            ) : null;
                          })()}
                          {inv.notes && (
                            <p className="break-words text-[11px] italic text-muted-foreground">
                              Catatan: {inv.notes}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            {fmtDate(inv.invoice_date)}
                            {isClosedDate(inv.invoice_date) && <Lock className="h-3 w-3 text-success" />}
                          </span>
                          {inv.due_date && (
                            <p className="text-[11px]">Jth tempo {fmtDate(inv.due_date)}</p>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {inv.client ? (
                            <div>
                              <p className="font-medium text-foreground">
                                {inv.client.company_name || inv.client.contact_name}
                              </p>
                              {inv.client.company_name && (
                                <p className="text-[11px] text-muted-foreground">
                                  {inv.client.contact_name}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs italic text-muted-foreground/60">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-foreground tabular-nums">
                          {formatCurrency(inv.total_amount)}
                        </td>
                        <td className="px-4 py-3.5 text-right text-success tabular-nums">
                          {formatCurrency(inv.paid ?? 0)}
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums">
                          {remaining > 0 ? (
                            <span className="font-semibold text-warning">
                              {formatCurrency(remaining)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <InvoiceStatusBadge status={status} overdue={isOverdue} />
                        </td>
                        <td className="px-4 py-3.5">
                          {deliveryError ? (
                            <span className="text-xs font-medium text-danger">Tidak tersedia</span>
                          ) : (
                            <div className="flex flex-col items-start gap-1">
                              {canInput && (canEdit || delivery?.status !== "Terkirim") ? (
                                <Select
                                  compact
                                  portal
                                  portalMinWidth={170}
                                  value={delivery?.status ?? ""}
                                  onChange={(value) =>
                                    setDeliveryTarget({
                                      invoice: inv,
                                      status: value as InvoiceDelivery["status"],
                                    })
                                  }
                                  options={DELIVERY_SELECT_OPTIONS}
                                  placeholder="Belum Dicatat"
                                  ariaLabel={`Pengiriman ${inv.invoice_no}`}
                                  className="w-[142px]"
                                />
                              ) : (
                                <DeliveryStatusBadge status={delivery?.status ?? "Belum Dicatat"} />
                              )}
                              <button
                                type="button"
                                onClick={() => setDeliveryTarget({ invoice: inv })}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                              >
                                <History className="h-3 w-3" />
                                {delivery
                                  ? `Ke-${delivery.attempt} • Riwayat`
                                  : "Catat / Detail"}
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-0.5">
                            <RowActionButton
                              icon={Eye}
                              label="Detail Invoice"
                              onClick={() => openInvDetail(inv)}
                            />
                            {canInput && (
                              <RowActionButton
                                icon={Banknote}
                                label="Catat Pembayaran"
                                tone="success"
                                onClick={() => openPaymentModal(inv)}
                              />
                            )}
                            <RowActionButton
                              icon={Wallet}
                              label="Riwayat Pembayaran"
                              onClick={() => openPayList(inv)}
                            />
                            <RowActionButton
                              icon={FileDown}
                              label="Download PDF Invoice"
                              disabled={printingInvoiceId === inv.id}
                              onClick={() => {
                                void downloadInvoicePdf(inv);
                              }}
                            />
                            {canEdit && !isClosedDate(inv.invoice_date) && (
                              <>
                                <RowActionButton
                                  icon={Pencil}
                                  label="Edit Invoice"
                                  onClick={() => openEditInvoice(inv)}
                                />
                                <RowActionButton
                                  icon={Trash2}
                                  label="Hapus Invoice"
                                  tone="danger"
                                  onClick={() =>
                                    setDeleteConfirm({
                                      kind: "invoice",
                                      id: inv.id,
                                      label: inv.invoice_no,
                                    })
                                  }
                                />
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
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          <FilterToolbar
            activeCount={activePaymentFilterCount}
            summary={
              <>
                Menampilkan{" "}
                <span className="font-semibold text-foreground">{filteredPayments.length}</span> dari{" "}
                {payments.length} pembayaran
              </>
            }
            onReset={resetPaymentFilters}
            resetDisabled={!hasActivePaymentFilters}
            footer="Ringkasan di atas mengikuti periode pembayaran; pencarian hanya memengaruhi daftar dan ekspor."
          >
            <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-4">
              <SearchField
                label="Cari pembayaran"
                value={search}
                onChange={setSearch}
                placeholder="No. invoice atau catatan..."
                className="md:col-span-3 xl:col-span-2"
              />
              <FilterField label="Periode dari">
                <DatePicker
                  value={paymentFrom}
                  onChange={setPaymentFrom}
                  placeholder="Dari tanggal"
                  maxDate={paymentTo || undefined}
                  clearable
                  ariaLabel="Periode pembayaran dari tanggal"
                  className="w-full"
                />
              </FilterField>
              <FilterField label="Periode sampai">
                <DatePicker
                  value={paymentTo}
                  onChange={setPaymentTo}
                  placeholder="Sampai tanggal"
                  minDate={paymentFrom || undefined}
                  clearable
                  ariaLabel="Periode pembayaran sampai tanggal"
                  className="w-full"
                />
              </FilterField>
            </div>
          </FilterToolbar>
          <div className="overflow-x-auto">
            {loading ? (
              <TableLoading label="Memuat pembayaran..." />
            ) : filteredPayments.length === 0 ? (
              hasActivePaymentFilters ? (
                <EmptyState
                  icon={FileSearch}
                  title="Tidak ada pembayaran sesuai filter"
                  description="Coba ubah kata kunci atau periode pembayaran yang dipilih."
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={resetPaymentFilters}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset filter
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Banknote}
                  title="Belum ada pembayaran"
                  description="Pembayaran invoice yang dicatat akan tampil di sini."
                />
              )
            ) : (
              <table className="w-full min-w-[820px] text-sm">
                <caption className="sr-only">
                  Riwayat pembayaran invoice pendapatan
                </caption>
                <thead>
                  <tr className="border-b border-border/70 bg-muted/40">
                    <TableHeaderCell>Tanggal</TableHeaderCell>
                    <TableHeaderCell>No. Invoice</TableHeaderCell>
                    <TableHeaderCell>Metode</TableHeaderCell>
                    <TableHeaderCell align="right">Nominal</TableHeaderCell>
                    <TableHeaderCell>Catatan</TableHeaderCell>
                    {canEdit && <TableHeaderCell align="right">Aksi</TableHeaderCell>}
                  </tr>
                </thead>
                <tbody>
                  {filteredPayments.map((p) => (
                    <tr
                      key={p.id}
                      className="border-b border-border/50 last:border-b-0 hover:bg-muted/20"
                    >
                      <td className="px-4 py-3.5 text-muted-foreground">
                        {fmtDate(p.payment_date)}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-foreground">
                        {p.invoice?.invoice_no || `Invoice #${p.invoice_id}`}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                          {p.method || "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold text-success tabular-nums">
                        {formatCurrency(p.amount)}
                      </td>
                      <td className="max-w-[320px] px-4 py-3.5 text-xs text-muted-foreground">
                        <span className="line-clamp-2 break-words">{p.notes || "—"}</span>
                      </td>
                      {canEdit && (
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-0.5">
                            <RowActionButton
                              icon={Pencil}
                              label="Edit tanggal pembayaran"
                              onClick={() => openEditPayment(p)}
                            />
                            <RowActionButton
                              icon={Trash2}
                              label="Hapus pembayaran"
                              tone="danger"
                              onClick={() =>
                                setDeleteConfirm({
                                  kind: "payment",
                                  id: p.id,
                                  label: `Pembayaran ${formatCurrency(p.amount)}`,
                                })
                              }
                            />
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

      {/* ══════════ CLIENTS ══════════ */}
      {tab === "clients" && (
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
          <FilterToolbar
            activeCount={activeClientFilterCount}
            summary={
              <>
                Menampilkan{" "}
                <span className="font-semibold text-foreground">{filteredClients.length}</span> dari{" "}
                {clients.length} klien
              </>
            }
            onReset={resetClientFilters}
            resetDisabled={!hasActiveClientFilters}
          >
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              <SearchField
                label="Cari klien"
                value={search}
                onChange={setSearch}
                placeholder="Nama kontak, perusahaan, atau email..."
                className="md:col-span-2 xl:col-span-1"
              />
            </div>
          </FilterToolbar>
          <div className="overflow-x-auto">
            {loading ? (
              <TableLoading label="Memuat klien..." />
            ) : filteredClients.length === 0 ? (
              hasActiveClientFilters ? (
                <EmptyState
                  icon={FileSearch}
                  title="Klien tidak ditemukan"
                  description="Coba ubah kata kunci pencarian."
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={resetClientFilters}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset pencarian
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Users}
                  title="Belum ada klien"
                  description={
                    canInput
                      ? "Klik \"Tambah Klien\" untuk menyimpan data pelanggan."
                      : "Data klien yang tersimpan akan tampil di sini."
                  }
                />
              )
            ) : (
              <table className="w-full min-w-[860px] text-sm">
                <caption className="sr-only">Daftar klien pendapatan</caption>
                <thead>
                  <tr className="border-b border-border/70 bg-muted/40">
                    <TableHeaderCell>Kontak</TableHeaderCell>
                    <TableHeaderCell>Perusahaan</TableHeaderCell>
                    <TableHeaderCell>Email / Telepon</TableHeaderCell>
                    <TableHeaderCell>Alamat</TableHeaderCell>
                    <TableHeaderCell>Status</TableHeaderCell>
                    {canEdit && <TableHeaderCell align="right">Aksi</TableHeaderCell>}
                  </tr>
                </thead>
                <tbody>
                  {filteredClients.map((c) => (
                    <tr
                      key={c.id}
                      className="border-b border-border/50 last:border-b-0 hover:bg-muted/20"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-accent text-xs font-bold text-white">
                            {(c.company_name || c.contact_name).charAt(0).toUpperCase()}
                          </div>
                          <span className="font-semibold text-foreground">{c.contact_name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-foreground">
                        {c.company_name || (
                          <span className="text-xs italic text-muted-foreground/60">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground">
                        {c.email && <p>{c.email}</p>}
                        {c.phone && <p>{c.phone}</p>}
                        {!c.email && !c.phone && "—"}
                      </td>
                      <td className="max-w-[240px] truncate px-4 py-3.5 text-xs text-muted-foreground">
                        {c.address || "—"}
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge
                          variant={c.status === "Aktif" ? "success" : "danger"}
                          shape="pill"
                        >
                          {c.status}
                        </Badge>
                      </td>
                      {canEdit && (
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-0.5">
                            <RowActionButton
                              icon={Pencil}
                              label="Edit Klien"
                              onClick={() => openEditClient(c)}
                            />
                            <RowActionButton
                              icon={Trash2}
                              label="Hapus Klien"
                              tone="danger"
                              onClick={() =>
                                setDeleteConfirm({
                                  kind: "client",
                                  id: c.id,
                                  label: c.contact_name,
                                })
                              }
                            />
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
        <RevenueModal
          eyebrow="Pendapatan • Invoice"
          title={editingInv ? "Edit Invoice" : "Buat Invoice"}
          description="Catat pendapatan yang ditagih ke klien"
          icon={ReceiptText}
          iconClassName="from-emerald-500 to-teal-600 shadow-emerald-500/25"
          error={invError}
          onClose={() => {
            if (!invSaving) setShowInvForm(false);
          }}
          closeDisabled={invSaving}
          panelClassName="max-w-2xl"
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowInvForm(false)}
                disabled={invSaving}
              >
                Batal
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={saveInvoice}
                disabled={invSaving || !invForm.invoice_no || !invForm.invoice_date}
              >
                {invSaving ? "Menyimpan..." : editingInv ? "Simpan" : "Buat Invoice"}
              </Button>
            </>
          }
        >
          <FormSection title="Informasi Invoice" icon={ReceiptText}>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="No. Invoice" htmlFor="inv-no" required>
                <Input
                  id="inv-no"
                  type="text"
                  value={invForm.invoice_no}
                  onChange={(event) =>
                    setInvForm({ ...invForm, invoice_no: event.target.value })
                  }
                />
              </FormField>
              <FormField label="Tanggal" htmlFor="inv-date" required>
                <DatePicker
                  id="inv-date"
                  value={invForm.invoice_date}
                  onChange={(value) => setInvForm({ ...invForm, invoice_date: value })}
                  className="w-full"
                />
              </FormField>
              <FormField label="Jatuh Tempo" htmlFor="inv-due">
                <DatePicker
                  id="inv-due"
                  value={invForm.due_date}
                  onChange={(value) => setInvForm({ ...invForm, due_date: value })}
                  clearable
                  className="w-full"
                />
              </FormField>
              <FormField label="Klien">
                <Select
                  value={String(invForm.client_id)}
                  onChange={(value) =>
                    setInvForm({ ...invForm, client_id: Number(value) })
                  }
                  options={clientSelectOptions}
                  portal
                  portalMinWidth={260}
                  placeholder="Pilih klien"
                  ariaLabel="Klien invoice"
                  className="w-full"
                />
              </FormField>
            </div>
            <FormField label="Deskripsi" htmlFor="inv-desc" className="mt-3">
              <Input
                id="inv-desc"
                type="text"
                value={invForm.description}
                onChange={(event) =>
                  setInvForm({ ...invForm, description: event.target.value })
                }
              />
            </FormField>
          </FormSection>

          <FormSection title="Komponen Biaya (Rp)" icon={Banknote}>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Biaya Perjalanan" htmlFor="inv-trip" required>
                <CurrencyInput
                  id="inv-trip"
                  value={invForm.trip_amount}
                  onChange={(value) => setInvForm({ ...invForm, trip_amount: value })}
                />
              </FormField>
              <FormField label="Toll" htmlFor="inv-toll">
                <CurrencyInput
                  id="inv-toll"
                  value={invForm.toll_amount}
                  onChange={(value) => setInvForm({ ...invForm, toll_amount: value })}
                />
              </FormField>
              <FormField label="Parkir" htmlFor="inv-park">
                <CurrencyInput
                  id="inv-park"
                  value={invForm.parking_amount}
                  onChange={(value) =>
                    setInvForm({ ...invForm, parking_amount: value })
                  }
                />
              </FormField>
              <FormField label="Biaya Lain" htmlFor="inv-other">
                <CurrencyInput
                  id="inv-other"
                  value={invForm.other_amount}
                  onChange={(value) =>
                    setInvForm({ ...invForm, other_amount: value })
                  }
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection title="Pajak & Total" icon={PieChart}>
            <FormField label="Skema Perhitungan Pajak">
              <div
                role="radiogroup"
                aria-label="Skema perhitungan pajak"
                className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1"
              >
                {INVOICE_TAX_SCHEMES.map((scheme) => {
                  const selected = invForm.tax_scheme === scheme.value;
                  return (
                    <button
                      key={scheme.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setInvForm({ ...invForm, tax_scheme: scheme.value })}
                      title={scheme.hint}
                      className={cn(
                        "rounded-lg px-3 py-2 text-xs font-semibold transition-all",
                        selected
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {scheme.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                {invForm.tax_scheme === "all_components"
                  ? "PPN & PPh dihitung dari Perjalanan + Toll + Parkir + Biaya Lain."
                  : "PPN & PPh hanya dihitung dari Biaya Perjalanan."}
              </p>
            </FormField>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <FormField label="PPN (%)" htmlFor="inv-ppn">
                <Input
                  id="inv-ppn"
                  type="number"
                  min={0}
                  max={100}
                  step={0.01}
                  value={invForm.ppn_percent}
                  onChange={(event) =>
                    setInvForm({ ...invForm, ppn_percent: Number(event.target.value) })
                  }
                />
              </FormField>
              <FormField label="PPh (%)" htmlFor="inv-pph">
                <Input
                  id="inv-pph"
                  type="number"
                  min={0}
                  max={100}
                  step={0.01}
                  value={invForm.pph_percent}
                  onChange={(event) =>
                    setInvForm({ ...invForm, pph_percent: Number(event.target.value) })
                  }
                />
              </FormField>
            </div>

            <div className="mt-4 space-y-1.5 rounded-2xl border border-border/70 bg-muted/30 p-4">
              <AmountRow
                label="Biaya Perjalanan"
                value={formatCurrency(invTotals.trip_amount)}
              />
              {invTotals.toll_amount > 0 && (
                <AmountRow
                  label={<span className="pl-3">Toll</span>}
                  value={formatCurrency(invTotals.toll_amount)}
                />
              )}
              {invTotals.parking_amount > 0 && (
                <AmountRow
                  label={<span className="pl-3">Parkir</span>}
                  value={formatCurrency(invTotals.parking_amount)}
                />
              )}
              {invTotals.other_amount > 0 && (
                <AmountRow
                  label={<span className="pl-3">Biaya Lain</span>}
                  value={formatCurrency(invTotals.other_amount)}
                />
              )}
              <AmountRow
                label="Total Biaya"
                value={formatCurrency(invTotals.base_amount)}
              />
              <AmountRow
                label={`Dasar Pajak (${invoiceTaxSchemeLabel(invTotals.tax_scheme)})`}
                value={formatCurrency(invTotals.tax_base_amount)}
              />
              <AmountRow
                label={`PPN (${invTotals.ppn_percent}%)`}
                value={`+${formatCurrency(invTotals.ppn_amount)}`}
                tone="success"
              />
              <AmountRow
                label={`PPh (${invTotals.pph_percent}%)`}
                value={`−${formatCurrency(invTotals.pph_amount)}`}
                tone="danger"
              />
              <AmountRow
                label="Total Tagihan"
                value={formatCurrency(invTotals.total_amount)}
                emphasis
                className="mt-1"
              />
            </div>
          </FormSection>

          <FormSection title="Catatan & Tanda Tangan" icon={FileText}>
            <FormField label="Catatan" htmlFor="inv-notes">
              <Textarea
                id="inv-notes"
                value={invForm.notes}
                onChange={(event) => setInvForm({ ...invForm, notes: event.target.value })}
                rows={2}
              />
            </FormField>
            <FormField label="Tanda Tangan pada PDF" className="mt-3">
              <div
                className="grid gap-2 sm:grid-cols-2"
                role="radiogroup"
                aria-label="Tanda tangan pada PDF"
              >
                {([
                  { value: true, title: "TTD Sistem", desc: "Pakai TTD dari Pengaturan" },
                  { value: false, title: "Dikosongkan", desc: "Tanda tangan manual" },
                ] as const).map((option) => {
                  const selected = invForm.use_signature === option.value;
                  return (
                    <button
                      key={option.title}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setInvForm({ ...invForm, use_signature: option.value })}
                      className={cn(
                        "rounded-xl border p-3 text-left transition-all",
                        selected
                          ? "border-primary/40 bg-primary/5 ring-2 ring-primary/10"
                          : "border-border hover:bg-muted/40",
                      )}
                    >
                      <p className="text-xs font-bold text-foreground">{option.title}</p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">{option.desc}</p>
                    </button>
                  );
                })}
              </div>
              {invForm.use_signature && !company?.signer_signature_path && (
                <p className="mt-1.5 text-[10px] leading-relaxed text-warning">
                  TTD sistem belum diunggah — PDF akan memakai area kosong. Atur di{" "}
                  <a href="/finance/pengaturan" className="font-semibold underline">
                    Pengaturan Finance
                  </a>
                  .
                </p>
              )}
            </FormField>
          </FormSection>
        </RevenueModal>
      )}

      {/* ─── MODAL: DETAIL INVOICE ─── */}
      {showInvDetail && detailInvoice && (
        <RevenueModal
          eyebrow="Detail Invoice"
          title={detailInvoice.invoice_no}
          description="Detail invoice & rincian tagihan"
          icon={Eye}
          iconClassName="from-primary to-accent shadow-primary/25"
          badge={
            <InvoiceStatusBadge status={detailInvoice.status || "Belum Lunas"} />
          }
          onClose={() => setShowInvDetail(false)}
          panelClassName="max-w-2xl"
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void downloadInvoicePdf(detailInvoice);
                }}
                disabled={printingInvoiceId === detailInvoice.id}
              >
                {printingInvoiceId === detailInvoice.id ? "Membuat PDF..." : "Download PDF"}
              </Button>
              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setShowInvDetail(false);
                    openEditInvoice(detailInvoice);
                  }}
                >
                  Edit Invoice
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowInvDetail(false)}
              >
                Tutup
              </Button>
            </>
          }
        >
          <button
            type="button"
            className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-4 text-left shadow-sm transition-colors hover:border-primary/30 hover:bg-primary/[0.02]"
            onClick={() => {
              setShowInvDetail(false);
              setDeliveryTarget({ invoice: detailInvoice });
            }}
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <History className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-muted-foreground">Pengiriman Invoice</p>
                <p className="mt-0.5 text-sm font-bold text-foreground">
                  {deliveryError
                    ? "Gagal dimuat"
                    : deliveryMap.get(detailInvoice.id)?.status ?? "Belum Dicatat"}
                </p>
              </div>
            </div>
            <span className="shrink-0 text-xs font-semibold text-primary group-hover:underline">
              Lihat detail
            </span>
          </button>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Klien
              </p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {detailInvoice.client
                  ? detailInvoice.client.company_name || detailInvoice.client.contact_name
                  : "—"}
              </p>
            </div>
            <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Tanggal
              </p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {fmtDate(detailInvoice.invoice_date)}
              </p>
              {detailInvoice.due_date && (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Jatuh tempo {fmtDate(detailInvoice.due_date)}
                </p>
              )}
            </div>
          </div>

          {(detailInvoice.description || detailInvoice.notes) && (
            <div className="rounded-2xl border border-border/70 bg-card p-4 text-sm shadow-sm">
              {detailInvoice.description && (
                <p className="text-foreground">{detailInvoice.description}</p>
              )}
              {detailInvoice.notes && (
                <p className="mt-1 text-xs italic text-muted-foreground">
                  Catatan: {detailInvoice.notes}
                </p>
              )}
            </div>
          )}

          <FormSection title="Rincian Tagihan" icon={ReceiptText}>
            <div className="space-y-1.5">
              <AmountRow
                label="Biaya Perjalanan"
                value={formatCurrency(detailInvoice.trip_amount ?? detailInvoice.subtotal)}
              />
              {(detailInvoice.toll_amount ?? 0) > 0 && (
                <AmountRow
                  label={<span className="pl-3">Toll</span>}
                  value={formatCurrency(detailInvoice.toll_amount ?? 0)}
                />
              )}
              {(detailInvoice.parking_amount ?? 0) > 0 && (
                <AmountRow
                  label={<span className="pl-3">Parkir</span>}
                  value={formatCurrency(detailInvoice.parking_amount ?? 0)}
                />
              )}
              {(detailInvoice.other_amount ?? 0) > 0 && (
                <AmountRow
                  label={<span className="pl-3">Biaya Lain</span>}
                  value={formatCurrency(detailInvoice.other_amount ?? 0)}
                />
              )}
              <AmountRow
                label="Total Biaya"
                value={formatCurrency(detailInvoice.subtotal)}
              />
              <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                <span>Skema Pajak</span>
                <Badge shape="pill">
                  {invoiceTaxSchemeLabel(detailInvoice.tax_scheme)}
                </Badge>
              </div>
              <AmountRow
                label="Dasar Pajak"
                value={formatCurrency(detailInvoice.tax_base_amount ?? detailInvoice.subtotal)}
              />
              <AmountRow
                label={`PPN (${Number(detailInvoice.ppn_percent ?? 0)}%)`}
                value={`+${formatCurrency(detailInvoice.ppn_amount ?? 0)}`}
                tone="success"
              />
              <AmountRow
                label={`PPh (${Number(detailInvoice.pph_percent ?? 0)}%)`}
                value={`−${formatCurrency(detailInvoice.pph_amount ?? 0)}`}
                tone="danger"
              />
              <AmountRow
                label="Total Tagihan"
                value={formatCurrency(detailInvoice.total_amount)}
                emphasis
                className="mt-1"
              />
            </div>
          </FormSection>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Dibayar
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-success">
                {formatCurrency(detailInvoice.paid ?? 0)}
              </p>
            </div>
            <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Sisa Tagihan
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-warning">
                {formatCurrency(detailInvoice.total_amount - (detailInvoice.paid ?? 0))}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-4 text-xs shadow-sm">
            <span className="text-muted-foreground">Tanda tangan PDF</span>
            <span className="font-semibold text-foreground">
              {detailInvoice.use_system_signature !== false
                ? "TTD sistem"
                : "Dikosongkan (manual)"}
            </span>
          </div>

          <FormSection
            title={`Riwayat Pembayaran (${(detailInvoice.payments || []).length})`}
            icon={Wallet}
          >
            {(detailInvoice.payments?.length || 0) === 0 ? (
              <EmptyState
                icon={Wallet}
                title="Belum ada pembayaran"
                description="Pembayaran untuk invoice ini belum tercatat."
                compact
                className="py-6"
              />
            ) : (
              <div className="space-y-2">
                {(detailInvoice.payments || []).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-3 rounded-xl border border-border/60 bg-muted/30 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold tabular-nums text-foreground">
                        {formatCurrency(p.amount)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {fmtDate(p.payment_date)} · {p.method || "—"}
                        {p.notes ? ` · ${p.notes}` : ""}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </FormSection>
        </RevenueModal>
      )}

      {/* ─── MODAL: CATAT PEMBAYARAN ─── */}
      {showPayModal && payInvoice && (
        <RevenueModal
          eyebrow="Pembayaran"
          title="Catat Pembayaran"
          description={`${payInvoice.invoice_no} · Total ${formatCurrency(payInvoice.total_amount)}`}
          icon={Banknote}
          iconClassName="from-success to-emerald-600 shadow-success/25"
          error={payError}
          onClose={() => {
            if (!paySaving) setShowPayModal(false);
          }}
          closeDisabled={paySaving}
          panelClassName="max-w-lg"
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowPayModal(false)}
                disabled={paySaving}
              >
                Batal
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={savePayment}
                disabled={paySaving || payForm.amount <= 0}
              >
                {paySaving ? "Menyimpan..." : "Simpan Pembayaran"}
              </Button>
            </>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Sudah dibayar
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-success">
                {formatCurrency(payInvoice.paid ?? 0)}
              </p>
            </div>
            <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Sisa tagihan
              </p>
              <p className="mt-1 text-lg font-bold tabular-nums text-warning">
                {formatCurrency(payInvoice.total_amount - (payInvoice.paid ?? 0))}
              </p>
            </div>
          </div>
          <FormSection title="Detail Pembayaran" icon={Banknote}>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Tanggal" htmlFor="pay-date" required>
                <DatePicker
                  id="pay-date"
                  value={payForm.payment_date}
                  onChange={(value) => setPayForm({ ...payForm, payment_date: value })}
                  className="w-full"
                />
              </FormField>
              <FormField label="Metode">
                <Select
                  value={payForm.method}
                  onChange={(value) => setPayForm({ ...payForm, method: value })}
                  options={PAYMENT_METHOD_OPTIONS}
                  portal
                  portalMinWidth={200}
                  ariaLabel="Metode pembayaran"
                  className="w-full"
                />
              </FormField>
            </div>
            <FormField label="Nominal (Rp)" htmlFor="pay-amount" required className="mt-3">
              <CurrencyInput
                id="pay-amount"
                value={payForm.amount}
                onChange={(value) => setPayForm({ ...payForm, amount: value })}
              />
            </FormField>
            <FormField label="Catatan" htmlFor="pay-notes" className="mt-3">
              <Input
                id="pay-notes"
                type="text"
                value={payForm.notes}
                onChange={(event) => setPayForm({ ...payForm, notes: event.target.value })}
                placeholder="Opsional"
              />
            </FormField>
          </FormSection>
        </RevenueModal>
      )}

      {/* ─── MODAL: RIWAYAT PEMBAYARAN ─── */}
      {showPayList && payListInvoice && (
        <RevenueModal
          eyebrow="Riwayat Pembayaran"
          title={payListInvoice.invoice_no}
          description="Daftar pembayaran yang tercatat pada invoice ini"
          icon={Wallet}
          iconClassName="from-emerald-500 to-teal-600 shadow-emerald-500/25"
          onClose={() => setShowPayList(false)}
          panelClassName="max-w-lg"
        >
          {(payListInvoice.payments?.length || 0) === 0 ? (
            <EmptyState
              icon={Wallet}
              title="Belum ada pembayaran"
              description="Pembayaran untuk invoice ini belum tercatat."
              compact
              className="py-8"
            />
          ) : (
            <div className="space-y-3">
              {(payListInvoice.payments || []).map((p) => {
                const paidSoFar = totalPaid(
                  (payListInvoice.payments || []).slice(
                    0,
                    (payListInvoice.payments || []).indexOf(p) + 1,
                  ),
                );
                const isPaid = Boolean(
                  payListInvoice.payments && paidSoFar >= payListInvoice.total_amount,
                );
                return (
                  <div
                    key={p.id}
                    className="flex items-start gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-success-light text-success">
                      <Banknote className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold tabular-nums text-foreground">
                          {formatCurrency(p.amount)}
                        </p>
                        <Badge
                          variant={isPaid ? "success" : "warning"}
                          shape="pill"
                        >
                          {isPaid ? "Lunas" : "Parsial"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                        {fmtDate(p.payment_date)} · {p.method || "—"}
                        {p.notes ? ` · ${p.notes}` : ""}
                      </p>
                    </div>
                    {canEdit && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        <RowActionButton
                          size="sm"
                          icon={Pencil}
                          label="Edit tanggal pembayaran"
                          onClick={() => openEditPayment(p)}
                        />
                        <RowActionButton
                          size="sm"
                          icon={Trash2}
                          label="Hapus pembayaran"
                          tone="danger"
                          onClick={() =>
                            setDeleteConfirm({
                              kind: "payment",
                              id: p.id,
                              label: `Pembayaran ${formatCurrency(p.amount)}`,
                            })
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
            <AmountRow
              emphasis
              label="Total dibayar"
              value={formatCurrency(totalPaid(payListInvoice.payments || []))}
              tone="success"
            />
          </div>
        </RevenueModal>
      )}

      {/* ─── MODAL: EDIT TANGGAL PEMBAYARAN ─── */}
      {editingPayment && (
        <RevenueModal
          eyebrow="Koreksi Pembayaran"
          title="Edit Tanggal Pembayaran"
          description={`${editingPayment.invoice?.invoice_no || `Invoice #${editingPayment.invoice_id}`} · ${formatCurrency(editingPayment.amount)}`}
          icon={Pencil}
          iconClassName="from-primary to-blue-600 shadow-primary/25"
          error={editPayError}
          onClose={() => {
            if (!editPaySaving) setEditingPayment(null);
          }}
          closeDisabled={editPaySaving}
          panelClassName="max-w-md"
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingPayment(null)}
                disabled={editPaySaving}
              >
                Batal
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={savePaymentDate}
                disabled={editPaySaving || !editPayDate}
              >
                {editPaySaving ? "Menyimpan..." : "Simpan Tanggal"}
              </Button>
            </>
          }
        >
          <FormSection title="Tanggal Pembayaran" icon={Pencil}>
            <FormField
              label="Tanggal Pembayaran"
              htmlFor="edit-pay-date"
              required
              hint={`Tanggal lama: ${fmtDate(editingPayment.payment_date)}. Periode yang sudah ditutup tidak bisa dipakai.`}
            >
              <DatePicker
                id="edit-pay-date"
                value={editPayDate}
                onChange={setEditPayDate}
                className="w-full"
              />
            </FormField>
          </FormSection>
        </RevenueModal>
      )}

      {/* ─── MODAL: KLIEN ─── */}
      {showClientForm && (
        <RevenueModal
          eyebrow="Data Pelanggan"
          title={editingClient ? "Edit Klien" : "Tambah Klien"}
          description="Data pelanggan yang ditagih"
          icon={Users}
          iconClassName="from-violet-500 to-purple-600 shadow-violet-500/25"
          onClose={() => {
            if (!clientSaving) setShowClientForm(false);
          }}
          closeDisabled={clientSaving}
          panelClassName="max-w-lg"
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowClientForm(false)}
                disabled={clientSaving}
              >
                Batal
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={saveClient}
                disabled={clientSaving || !clientForm.contact_name.trim()}
              >
                {clientSaving ? "Menyimpan..." : editingClient ? "Simpan" : "Tambah"}
              </Button>
            </>
          }
        >
          <FormSection title="Informasi Klien" icon={Users}>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Nama Kontak" htmlFor="client-contact" required>
                <Input
                  id="client-contact"
                  type="text"
                  value={clientForm.contact_name}
                  onChange={(event) =>
                    setClientForm({ ...clientForm, contact_name: event.target.value })
                  }
                  autoFocus
                />
              </FormField>
              <FormField label="Nama Perusahaan" htmlFor="client-company">
                <Input
                  id="client-company"
                  type="text"
                  value={clientForm.company_name}
                  onChange={(event) =>
                    setClientForm({ ...clientForm, company_name: event.target.value })
                  }
                />
              </FormField>
              <FormField label="Email" htmlFor="client-email">
                <Input
                  id="client-email"
                  type="email"
                  value={clientForm.email}
                  onChange={(event) =>
                    setClientForm({ ...clientForm, email: event.target.value })
                  }
                />
              </FormField>
              <FormField label="Telepon" htmlFor="client-phone">
                <Input
                  id="client-phone"
                  type="text"
                  value={clientForm.phone}
                  onChange={(event) =>
                    setClientForm({ ...clientForm, phone: event.target.value })
                  }
                />
              </FormField>
            </div>
            <FormField label="Alamat" htmlFor="client-address" className="mt-3">
              <Textarea
                id="client-address"
                value={clientForm.address}
                onChange={(event) =>
                  setClientForm({ ...clientForm, address: event.target.value })
                }
                rows={2}
              />
            </FormField>
            <FormField label="Status" className="mt-3">
              <div className="flex gap-2">
                {(["Aktif", "Tidak Aktif"] as const).map((status) => {
                  const selected = clientForm.status === status;
                  return (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setClientForm({ ...clientForm, status })}
                      className={cn(
                        "flex-1 rounded-xl border py-2.5 text-xs font-semibold transition-all",
                        selected
                          ? status === "Aktif"
                            ? "border-success/30 bg-success/10 text-success"
                            : "border-danger/30 bg-danger/10 text-danger"
                          : "border-border text-muted-foreground hover:bg-muted",
                      )}
                    >
                      {status}
                    </button>
                  );
                })}
              </div>
            </FormField>
          </FormSection>
        </RevenueModal>
      )}

      {/* ─── CONFIRM DELETE ─── */}
      {deleteConfirm && (
        <ConfirmDialog
          title={`Hapus ${deleteConfirm.kind === "invoice" ? "Invoice" : deleteConfirm.kind === "payment" ? "Pembayaran" : "Klien"}?`}
          description={
            <>
              &quot;{deleteConfirm.label}&quot; akan dihapus permanen.
              {deleteConfirm.kind === "invoice" && " Pembayaran terkait ikut terhapus."}
              {deleteConfirm.kind === "client" &&
                " Invoice lama tidak terhapus, klien jadi tidak tertaut."}
            </>
          }
          busy={deleting}
          onCancel={() => setDeleteConfirm(null)}
          onConfirm={() => {
            void (
              deleteConfirm.kind === "invoice"
                ? deleteInvoice(deleteConfirm.id)
                : deleteConfirm.kind === "payment"
                  ? deletePayment(deleteConfirm.id)
                  : deleteClient(deleteConfirm.id)
            );
          }}
        />
      )}

      {/* Toasts */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cn(
              "pointer-events-auto flex items-start gap-2.5 rounded-2xl border bg-card px-4 py-3 text-sm font-medium text-foreground shadow-xl animate-fade-in",
              t.type === "success" ? "border-success/25" : "border-danger/25",
            )}
          >
            {t.type === "success" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            )}
            <span className="leading-relaxed">{t.msg}</span>
          </div>
        ))}
      </div>
    </RouteGuard>
  );
}
