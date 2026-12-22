import {
  CheckCircle2,
  Clock3,
  FileClock,
  RotateCcw,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { InvoiceDelivery } from "@/lib/finance-delivery";

export type DeliveryDisplayStatus = InvoiceDelivery["status"] | "Belum Dicatat";

export interface DeliveryStatusMeta {
  label: DeliveryDisplayStatus;
  color: string;
  badgeClass: string;
  iconWrapClass: string;
  icon: LucideIcon;
}

export const DELIVERY_STATUS_META: Record<DeliveryDisplayStatus, DeliveryStatusMeta> = {
  "Belum Dicatat": {
    label: "Belum Dicatat",
    color: "#64748b",
    badgeClass:
      "border-slate-200/80 bg-slate-100/80 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300",
    iconWrapClass: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    icon: FileClock,
  },
  Pending: {
    label: "Pending",
    color: "#f59e0b",
    badgeClass: "border-warning/20 bg-warning-light text-warning",
    iconWrapClass: "bg-warning-light text-warning",
    icon: Clock3,
  },
  Terkirim: {
    label: "Terkirim",
    color: "#10b981",
    badgeClass: "border-success/20 bg-success-light text-success",
    iconWrapClass: "bg-success-light text-success",
    icon: CheckCircle2,
  },
  Ditolak: {
    label: "Ditolak",
    color: "#ef4444",
    badgeClass: "border-danger/20 bg-danger-light text-danger",
    iconWrapClass: "bg-danger-light text-danger",
    icon: XCircle,
  },
  Revisi: {
    label: "Revisi",
    color: "#8b5cf6",
    badgeClass: "border-accent/20 bg-accent-light text-accent",
    iconWrapClass: "bg-accent-light text-accent",
    icon: RotateCcw,
  },
};

export default function DeliveryStatusBadge({
  status,
  className,
}: {
  status: DeliveryDisplayStatus;
  className?: string;
}) {
  const meta = DELIVERY_STATUS_META[status];
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none",
        meta.badgeClass,
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {meta.label}
    </span>
  );
}
