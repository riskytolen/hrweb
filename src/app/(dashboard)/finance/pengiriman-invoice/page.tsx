"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Camera,
  Eye,
  FileSearch,
  FileText,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import RouteGuard from "@/components/RouteGuard";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Select from "@/components/ui/Select";
import DatePicker from "@/components/ui/DatePicker";
import Pagination from "@/components/ui/Pagination";
import { Input } from "@/components/ui/Input";
import DeliveryStatusBadge, {
  DELIVERY_STATUS_META,
  type DeliveryDisplayStatus,
} from "@/components/finance/DeliveryStatusBadge";
import InvoiceDeliveryModal from "@/components/finance/InvoiceDeliveryModal";
import { useAuth } from "@/components/AuthProvider";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import {
  DELIVERY_METHODS,
  DELIVERY_STATUSES,
  fetchDeliveries,
  latestDeliveries,
  type InvoiceDelivery,
} from "@/lib/finance-delivery";
import { invoiceStatus, type InvoiceStatus } from "@/lib/finance";

interface Invoice {
  id: number;
  invoice_no: string;
  total_amount: number;
  client: { company_name: string | null; contact_name: string } | null;
}

const PAGE_SIZE = 25;

const STATUS_CARDS: {
  status: DeliveryDisplayStatus;
  description: string;
}[] = [
  { status: "Belum Dicatat", description: "Belum ada catatan pengiriman" },
  { status: "Pending", description: "Sedang menunggu pengiriman" },
  { status: "Terkirim", description: "Bukti penerimaan lengkap" },
  { status: "Ditolak", description: "Ditolak oleh penerima" },
  { status: "Revisi", description: "Perlu perbaikan data" },
];

const STATUS_CARD_STYLE: Record<
  DeliveryDisplayStatus,
  { activeRing: string; bar: string }
> = {
  "Belum Dicatat": {
    activeRing: "border-slate-400 ring-slate-400/15",
    bar: "bg-slate-400",
  },
  Pending: {
    activeRing: "border-warning ring-warning/15",
    bar: "bg-warning",
  },
  Terkirim: {
    activeRing: "border-success ring-success/15",
    bar: "bg-success",
  },
  Ditolak: {
    activeRing: "border-danger ring-danger/15",
    bar: "bg-danger",
  },
  Revisi: {
    activeRing: "border-accent ring-accent/15",
    bar: "bg-accent",
  },
};

const PAYMENT_BADGE_VARIANT: Record<
  InvoiceStatus,
  "success" | "warning" | "danger"
> = {
  Lunas: "success",
  Sebagian: "warning",
  "Belum Lunas": "danger",
};

function formatDeliveryDate(value: string): string {
  return new Date(value).toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function InvoiceDeliveryPage() {
  return (
    <RouteGuard permission="finance">
      <DeliveryRegister />
    </RouteGuard>
  );
}

function DeliveryRegister() {
  const { getPermissionLevel } = useAuth();
  const level = getPermissionLevel("finance");
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [deliveries, setDeliveries] = useState<InvoiceDelivery[]>([]);
  const [paid, setPaid] = useState<Map<number, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [attempt, setAttempt] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<{
    invoice: Invoice;
    status?: InvoiceDelivery["status"];
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const inv: Invoice[] = [];
      const payments = new Map<number, number>();
      const [rows] = await Promise.all([
        fetchDeliveries(),
        (async () => {
          for (let start = 0; ; start += 1000) {
            const { data, error: loadError } = await supabase
              .from("finance_invoices")
              .select(
                "id,invoice_no,total_amount,client:finance_clients(company_name,contact_name)",
              )
              .order("id", { ascending: false })
              .range(start, start + 999);
            if (loadError) throw loadError;
            inv.push(...(data as unknown as Invoice[]));
            if (data.length < 1000) break;
          }
        })(),
        (async () => {
          for (let start = 0; ; start += 1000) {
            const { data, error: loadError } = await supabase
              .from("finance_invoice_payments")
              .select("invoice_id,amount")
              .order("id")
              .range(start, start + 999);
            if (loadError) throw loadError;
            data.forEach((payment) =>
              payments.set(
                payment.invoice_id,
                (payments.get(payment.invoice_id) ?? 0) + Number(payment.amount),
              ),
            );
            if (data.length < 1000) break;
          }
        })(),
      ]);
      setInvoices(inv);
      setDeliveries(rows);
      setPaid(payments);
    } catch (loadError) {
      setError(
        (loadError as { message?: string }).message ?? "Gagal memuat pengiriman.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const latest = useMemo(() => latestDeliveries(deliveries), [deliveries]);

  const statusCounts = useMemo(() => {
    const counts: Record<DeliveryDisplayStatus, number> = {
      "Belum Dicatat": 0,
      Pending: 0,
      Terkirim: 0,
      Ditolak: 0,
      Revisi: 0,
    };
    for (const invoice of invoices) {
      const delivery = latest.get(invoice.id);
      counts[delivery?.status ?? "Belum Dicatat"] += 1;
    }
    return counts;
  }, [invoices, latest]);

  const maxAttempt = useMemo(
    () => deliveries.reduce((max, delivery) => Math.max(max, delivery.attempt), 0),
    [deliveries],
  );

  const filtered = useMemo(
    () =>
      invoices.filter((invoice) => {
        const delivery = latest.get(invoice.id);
        const text = [
          invoice.invoice_no,
          invoice.client?.company_name,
          invoice.client?.contact_name,
          delivery?.sender,
          delivery?.recipient,
        ]
          .join(" ")
          .toLowerCase();
        const date = delivery
          ? new Date(delivery.sent_at).toLocaleDateString("en-CA", {
              timeZone: "Asia/Jakarta",
            })
          : "";
        return (
          text.includes(search.toLowerCase()) &&
          (!status || (delivery?.status ?? "Belum Dicatat") === status) &&
          (!method || delivery?.method === method) &&
          (!attempt || delivery?.attempt === Number(attempt)) &&
          (!from || date >= from) &&
          (!to || (Boolean(date) && date <= to))
        );
      }),
    [invoices, latest, search, status, method, attempt, from, to],
  );

  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1),
  );
  const visibleInvoices = filtered.slice(
    currentPage * PAGE_SIZE,
    currentPage * PAGE_SIZE + PAGE_SIZE,
  );

  const activeFilterCount = [search, status, method, attempt, from, to].filter(
    Boolean,
  ).length;
  const hasActiveFilters = activeFilterCount > 0;

  const resetFilters = () => {
    setSearch("");
    setStatus("");
    setMethod("");
    setFrom("");
    setTo("");
    setAttempt("");
    setPage(0);
  };

  const statusFilterOptions = [
    { value: "", label: "Semua status" },
    ...DELIVERY_STATUSES.map((value) => ({
      value,
      label: DELIVERY_STATUS_META[value].label,
      color: DELIVERY_STATUS_META[value].color,
    })),
  ];

  const methodFilterOptions = [
    { value: "", label: "Semua metode" },
    ...DELIVERY_METHODS.map((value) => ({ value, label: value })),
  ];

  const attemptFilterOptions = [
    { value: "", label: "Semua pengiriman" },
    ...Array.from({ length: maxAttempt }, (_, index) => ({
      value: String(index + 1),
      label: `Pengiriman ke-${index + 1}`,
    })),
  ];

  const deliveryStatusOptions = DELIVERY_STATUSES.map((value) => ({
    value,
    label: DELIVERY_STATUS_META[value].label,
    color: DELIVERY_STATUS_META[value].color,
  }));

  const detailButtonLabel = (writable: boolean, hasDelivery: boolean) =>
    writable ? (hasDelivery ? "Kelola" : "Catat") : "Detail";

  return (
    <>
      <PageHeader
        title="Pengiriman Invoice"
        description="Pencatatan pengiriman, penerima, dan bukti penerimaan tagihan"
        icon={Truck}
        actions={
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-sm transition-colors hover:border-primary/30 hover:bg-muted focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15 disabled:pointer-events-none disabled:opacity-50"
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            Muat ulang
          </button>
        }
      />

      {/* Ringkasan status */}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {STATUS_CARDS.map((card) => {
          const meta = DELIVERY_STATUS_META[card.status];
          const cardStyle = STATUS_CARD_STYLE[card.status];
          const Icon = meta.icon;
          const active = status === card.status;
          return (
            <button
              type="button"
              key={card.status}
              onClick={() => {
                setStatus(card.status);
                setPage(0);
              }}
              aria-pressed={active}
              className={cn(
                "group relative overflow-hidden rounded-2xl border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15",
                active
                  ? cn("ring-4", cardStyle.activeRing)
                  : "border-border/70 hover:border-primary/30",
              )}
            >
              <span
                className={cn(
                  "absolute inset-x-0 top-0 h-1 transition-colors",
                  active ? cardStyle.bar : "bg-transparent",
                )}
              />
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-semibold text-muted-foreground sm:text-xs">
                    {card.status}
                  </p>
                  <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight text-foreground">
                    {statusCounts[card.status]}
                  </p>
                  <p className="mt-1 hidden text-[10px] leading-snug text-muted-foreground sm:block">
                    {card.description}
                  </p>
                </div>
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105",
                    meta.iconWrapClass,
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 flex flex-col gap-3 rounded-2xl border border-danger/25 bg-danger-light/70 px-4 py-3 text-sm text-danger sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="font-medium leading-relaxed">{error}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            className="shrink-0 self-start sm:self-auto"
          >
            Coba lagi
          </Button>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
        {/* Toolbar filter */}
        <div className="border-b border-border/70 p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <SlidersHorizontal className="h-4 w-4" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-foreground">
                    Filter & Pencarian
                  </h2>
                  {activeFilterCount > 0 && (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                      {activeFilterCount} aktif
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {filtered.length} dari {invoices.length} invoice ditampilkan
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={resetFilters}
              disabled={!hasActiveFilters}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset filter
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <div className="min-w-0 md:col-span-2 xl:col-span-1">
              <label
                htmlFor="delivery-search"
                className="mb-1.5 block text-[11px] font-semibold text-muted-foreground"
              >
                Cari pengiriman
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="delivery-search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(0);
                  }}
                  placeholder="Invoice, klien, pengirim, penerima…"
                  aria-label="Cari pengiriman"
                  className="pl-9 pr-9"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setPage(0);
                    }}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="min-w-0">
              <label className="mb-1.5 block text-[11px] font-semibold text-muted-foreground">
                Status pengiriman
              </label>
              <Select
                value={status}
                onChange={(value) => {
                  setStatus(value);
                  setPage(0);
                }}
                options={statusFilterOptions}
                portal
                portalMinWidth={220}
                ariaLabel="Filter status"
                className="w-full"
              />
            </div>

            <div className="min-w-0">
              <label className="mb-1.5 block text-[11px] font-semibold text-muted-foreground">
                Metode
              </label>
              <Select
                value={method}
                onChange={(value) => {
                  setMethod(value);
                  setPage(0);
                }}
                options={methodFilterOptions}
                portal
                portalMinWidth={200}
                ariaLabel="Filter metode"
                className="w-full"
              />
            </div>

            <div className="min-w-0">
              <label className="mb-1.5 block text-[11px] font-semibold text-muted-foreground">
                Pengiriman ke
              </label>
              <Select
                value={attempt}
                onChange={(value) => {
                  setAttempt(value);
                  setPage(0);
                }}
                options={attemptFilterOptions}
                portal
                portalMinWidth={200}
                ariaLabel="Filter pengiriman ke"
                className="w-full"
              />
            </div>

            <div className="min-w-0">
              <label className="mb-1.5 block text-[11px] font-semibold text-muted-foreground">
                Dari (WIB)
              </label>
              <DatePicker
                value={from}
                onChange={(value) => {
                  setFrom(value);
                  setPage(0);
                }}
                placeholder="Dari tanggal"
                maxDate={to || undefined}
                clearable
                ariaLabel="Dari tanggal (WIB)"
                className="w-full"
              />
            </div>

            <div className="min-w-0">
              <label className="mb-1.5 block text-[11px] font-semibold text-muted-foreground">
                Sampai (WIB)
              </label>
              <DatePicker
                value={to}
                onChange={(value) => {
                  setTo(value);
                  setPage(0);
                }}
                placeholder="Sampai tanggal"
                minDate={from || undefined}
                clearable
                ariaLabel="Sampai tanggal (WIB)"
                className="w-full"
              />
            </div>
          </div>
          <p className="mt-2.5 text-[11px] text-muted-foreground">
            Filter tanggal pengiriman mengikuti zona waktu WIB.
          </p>
        </div>

        {loading ? (
          <div className="space-y-3 p-4 sm:p-5">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className="flex items-center gap-4 rounded-2xl border border-border/60 p-4"
              >
                <div className="h-10 w-10 shrink-0 animate-pulse rounded-xl bg-muted" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-36 animate-pulse rounded bg-muted" />
                  <div className="h-2.5 w-24 animate-pulse rounded bg-muted/80" />
                </div>
                <div className="hidden h-6 w-24 animate-pulse rounded-full bg-muted sm:block" />
                <div className="hidden h-6 w-20 animate-pulse rounded-full bg-muted md:block" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-16 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <FileSearch className="h-6 w-6" />
            </span>
            <h3 className="mt-3 text-sm font-bold text-foreground">
              Tidak ada invoice sesuai filter
            </h3>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
              Coba ubah kata kunci, status, metode, atau rentang tanggal yang dipilih.
            </p>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetFilters}
                className="mt-4"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset filter
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* Tabel desktop */}
            <div className="hidden overflow-x-auto xl:block">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  Daftar pengiriman invoice beserta status, penerima, dan bukti
                </caption>
                <thead>
                  <tr className="border-b border-border/70 bg-muted/30 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-3">Invoice / Klien</th>
                    <th className="px-4 py-3">Status Bayar</th>
                    <th className="px-4 py-3">Status Pengiriman</th>
                    <th className="px-4 py-3">Pengiriman</th>
                    <th className="px-4 py-3">Penerima & Input</th>
                    <th className="px-4 py-3">Bukti</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleInvoices.map((invoice) => {
                    const delivery = latest.get(invoice.id);
                    const writable =
                      level === "edit" ||
                      (level === "input" && delivery?.status !== "Terkirim");
                    const paymentStatus = invoiceStatus(
                      invoice.total_amount,
                      paid.get(invoice.id) ?? 0,
                    );
                    const clientName =
                      invoice.client?.company_name ||
                      invoice.client?.contact_name ||
                      "—";
                    return (
                      <tr
                        key={invoice.id}
                        className="border-b border-border/50 transition-colors last:border-0 hover:bg-muted/20"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                              <FileText className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold text-foreground">
                                {invoice.invoice_no}
                              </p>
                              <p
                                className="mt-0.5 max-w-[190px] truncate text-xs text-muted-foreground"
                                title={clientName}
                              >
                                {clientName}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge variant={PAYMENT_BADGE_VARIANT[paymentStatus]}>
                            {paymentStatus}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5">
                          {writable ? (
                            <Select
                              compact
                              portal
                              portalMinWidth={190}
                              value={delivery?.status ?? ""}
                              onChange={(value) =>
                                setSelected({
                                  invoice,
                                  status: value as InvoiceDelivery["status"],
                                })
                              }
                              options={deliveryStatusOptions}
                              placeholder="Belum Dicatat"
                              ariaLabel={`Status pengiriman ${invoice.invoice_no}`}
                              className="w-[164px]"
                            />
                          ) : (
                            <DeliveryStatusBadge
                              status={delivery?.status ?? "Belum Dicatat"}
                            />
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {delivery ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                                  Ke-{delivery.attempt}
                                </span>
                                <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                                  {formatDeliveryDate(delivery.sent_at)}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-foreground">
                                {delivery.method}
                              </p>
                              <p
                                className="max-w-[180px] truncate text-[11px] text-muted-foreground"
                                title={delivery.sender}
                              >
                                {delivery.sender}
                              </p>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground/60">
                              Belum ada pengiriman
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {delivery ? (
                            <div className="space-y-1">
                              <p className="text-xs font-semibold text-foreground">
                                {delivery.recipient || "—"}
                              </p>
                              <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                <UserRound className="h-3 w-3 shrink-0" />
                                <span className="max-w-[130px] truncate">
                                  {delivery.actor_name || "—"}
                                </span>
                              </p>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground/50">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {delivery?.proof_path ? (
                            <button
                              type="button"
                              onClick={() => setSelected({ invoice })}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-success/20 bg-success-light/60 px-2.5 py-1.5 text-[11px] font-semibold text-success transition-colors hover:bg-success-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success/30"
                            >
                              <Camera className="h-3.5 w-3.5" />
                              Foto
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground/50">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex justify-end">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setSelected({ invoice })}
                              icon={writable ? Pencil : Eye}
                            >
                              {detailButtonLabel(writable, Boolean(delivery))}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Kartu ponsel & tablet */}
            <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 xl:hidden">
              {visibleInvoices.map((invoice) => {
                const delivery = latest.get(invoice.id);
                const writable =
                  level === "edit" ||
                  (level === "input" && delivery?.status !== "Terkirim");
                const paymentStatus = invoiceStatus(
                  invoice.total_amount,
                  paid.get(invoice.id) ?? 0,
                );
                const clientName =
                  invoice.client?.company_name ||
                  invoice.client?.contact_name ||
                  "—";
                return (
                  <article
                    key={invoice.id}
                    className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <FileText className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="font-bold text-foreground">
                            {invoice.invoice_no}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {clientName}
                          </p>
                        </div>
                      </div>
                      <Badge variant={PAYMENT_BADGE_VARIANT[paymentStatus]}>
                        {paymentStatus}
                      </Badge>
                    </div>

                    {delivery ? (
                      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                        <div>
                          <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Pengiriman
                          </dt>
                          <dd className="mt-0.5 font-semibold text-foreground">
                            Ke-{delivery.attempt} • {delivery.method}
                          </dd>
                          <dd className="mt-0.5 text-[11px] text-muted-foreground">
                            {formatDeliveryDate(delivery.sent_at)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Pengirim
                          </dt>
                          <dd className="mt-0.5 break-words font-medium text-foreground">
                            {delivery.sender}
                          </dd>
                          <dd className="mt-0.5 text-[11px] text-muted-foreground">
                            Penerima: {delivery.recipient || "—"}
                          </dd>
                        </div>
                        <div className="col-span-2 flex items-center gap-1 text-[11px] text-muted-foreground">
                          <UserRound className="h-3 w-3 shrink-0" />
                          Diinput oleh {delivery.actor_name || "—"}
                        </div>
                      </dl>
                    ) : (
                      <p className="mt-3 text-xs text-muted-foreground/70">
                        Belum ada catatan pengiriman.
                      </p>
                    )}

                    {writable && (
                      <div className="mt-3">
                        <label className="mb-1.5 block text-[11px] font-semibold text-muted-foreground">
                          Status pengiriman
                        </label>
                        <Select
                          portal
                          portalMinWidth={220}
                          value={delivery?.status ?? ""}
                          onChange={(value) =>
                            setSelected({
                              invoice,
                              status: value as InvoiceDelivery["status"],
                            })
                          }
                          options={deliveryStatusOptions}
                          placeholder="Belum Dicatat"
                          ariaLabel={`Status pengiriman ${invoice.invoice_no}`}
                          className="w-full"
                        />
                      </div>
                    )}

                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                      {!writable && (
                        <DeliveryStatusBadge
                          status={delivery?.status ?? "Belum Dicatat"}
                        />
                      )}
                      {delivery?.proof_path && (
                        <button
                          type="button"
                          onClick={() => setSelected({ invoice })}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-success/20 bg-success-light/60 px-2.5 py-1.5 text-[11px] font-semibold text-success transition-colors hover:bg-success-light"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          Foto bukti
                        </button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSelected({ invoice })}
                        icon={writable ? Pencil : Eye}
                        className="ml-auto"
                      >
                        {detailButtonLabel(writable, Boolean(delivery))}
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>

            <Pagination
              currentPage={currentPage + 1}
              totalItems={filtered.length}
              pageSize={PAGE_SIZE}
              onPageChange={(nextPage) => setPage(nextPage - 1)}
            />
          </>
        )}
      </div>

      {selected && (
        <InvoiceDeliveryModal
          invoiceId={selected.invoice.id}
          invoiceNo={selected.invoice.invoice_no}
          current={latest.get(selected.invoice.id)}
          initialStatus={selected.status}
          onClose={() => setSelected(null)}
          onSaved={() => void load()}
        />
      )}
    </>
  );
}
