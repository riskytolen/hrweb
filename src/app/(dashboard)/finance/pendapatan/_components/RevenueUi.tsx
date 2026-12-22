"use client";

import { useId, type ReactNode } from "react";
import {
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from "lucide-react";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/utils";

const KPI_TONES = {
  primary: {
    icon: "bg-primary/10 text-primary",
    value: "text-foreground",
  },
  success: {
    icon: "bg-success-light text-success",
    value: "text-success",
  },
  warning: {
    icon: "bg-warning-light text-warning",
    value: "text-warning",
  },
  accent: {
    icon: "bg-accent-light text-accent",
    value: "text-foreground",
  },
} as const;

export type KpiTone = keyof typeof KPI_TONES;

interface KpiCardProps {
  label: string;
  value?: ReactNode;
  hint?: ReactNode;
  icon: LucideIcon;
  tone?: KpiTone;
  valueSize?: "sm" | "lg";
  children?: ReactNode;
  className?: string;
}

export function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "primary",
  valueSize = "lg",
  children,
  className,
}: KpiCardProps) {
  const palette = KPI_TONES[tone];

  return (
    <div
      className={cn(
        "rounded-2xl border border-border/70 bg-card p-4 shadow-sm",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          {value !== undefined && (
            <p
              className={cn(
                "mt-1 break-words font-bold tabular-nums tracking-tight",
                valueSize === "sm" ? "text-lg" : "text-xl sm:text-2xl",
                palette.value,
              )}
            >
              {value}
            </p>
          )}
          {children}
          {hint && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
          )}
        </div>
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
            palette.icon,
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
      </div>
    </div>
  );
}

interface FilterFieldProps {
  label: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}

export function FilterField({ label, htmlFor, children, className }: FilterFieldProps) {
  const labelClass = "mb-1.5 block text-[11px] font-semibold text-muted-foreground";

  return (
    <div className={cn("min-w-0", className)}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className={labelClass}>
          {label}
        </label>
      ) : (
        <p className={labelClass}>{label}</p>
      )}
      {children}
    </div>
  );
}

interface FilterToolbarProps {
  activeCount?: number;
  summary?: ReactNode;
  onReset?: () => void;
  resetDisabled?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}

export function FilterToolbar({
  activeCount = 0,
  summary,
  onReset,
  resetDisabled = false,
  children,
  footer,
}: FilterToolbarProps) {
  return (
    <div className="border-b border-border/70 p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <SlidersHorizontal className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-foreground">Filter &amp; Pencarian</h2>
              {activeCount > 0 && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                  {activeCount} aktif
                </span>
              )}
            </div>
            {summary && (
              <div className="mt-0.5 text-[11px] text-muted-foreground">{summary}</div>
            )}
          </div>
        </div>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            disabled={resetDisabled}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset filter
          </button>
        )}
      </div>
      {children}
      {footer && (
        <div className="mt-3 text-[11px] leading-relaxed text-muted-foreground">{footer}</div>
      )}
    </div>
  );
}

interface SearchFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

export function SearchField({
  label,
  value,
  onChange,
  placeholder,
  className,
}: SearchFieldProps) {
  const id = useId();

  return (
    <FilterField label={label} htmlFor={id} className={className}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="pl-9 pr-9"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Hapus pencarian"
            className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </FilterField>
  );
}

type ActionTone = "default" | "success" | "danger" | "primary";

const ACTION_TONES: Record<ActionTone, string> = {
  default: "text-muted-foreground hover:bg-muted hover:text-foreground",
  success: "text-muted-foreground hover:bg-success-light hover:text-success",
  danger: "text-muted-foreground hover:bg-danger-light hover:text-danger",
  primary: "text-muted-foreground hover:bg-primary/10 hover:text-primary",
};

interface RowActionButtonProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  tone?: ActionTone;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
}

export function RowActionButton({
  icon: Icon,
  label,
  onClick,
  tone = "default",
  size = "md",
  disabled = false,
  className,
}: RowActionButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:pointer-events-none disabled:opacity-40",
        size === "sm" ? "h-7 w-7" : "h-8 w-8",
        ACTION_TONES[tone],
        className,
      )}
    >
      <Icon className={size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4"} />
    </button>
  );
}

interface TableHeaderCellProps {
  children: ReactNode;
  align?: "left" | "right" | "center";
  className?: string;
}

export function TableHeaderCell({
  children,
  align = "left",
  className,
}: TableHeaderCellProps) {
  return (
    <th
      scope="col"
      className={cn(
        "px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground",
        align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left",
        className,
      )}
    >
      {children}
    </th>
  );
}

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center text-center",
        compact ? "px-4 py-8" : "px-4 py-16",
        className,
      )}
    >
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <Icon className="h-6 w-6" />
      </span>
      <h3 className="mt-3 text-sm font-bold text-foreground">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function TableLoading({ label = "Memuat data..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-2 py-20 text-xs text-muted-foreground"
    >
      <span className="h-6 w-6 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
      {label}
    </div>
  );
}

interface FormSectionProps {
  title?: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}

export function FormSection({
  title,
  description,
  icon: Icon,
  children,
  className,
}: FormSectionProps) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-5",
        className,
      )}
    >
      {(title || description) && (
        <div className="mb-3 flex items-start gap-2.5">
          {Icon && (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0">
            {title && <h3 className="text-sm font-bold text-foreground">{title}</h3>}
            {description && (
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                {description}
              </p>
            )}
          </div>
        </div>
      )}
      {children}
    </section>
  );
}

type AmountTone = "default" | "success" | "warning" | "danger";

const AMOUNT_TONES: Record<AmountTone, string> = {
  default: "",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

interface AmountRowProps {
  label: ReactNode;
  value: ReactNode;
  emphasis?: boolean;
  tone?: AmountTone;
  className?: string;
}

export function AmountRow({
  label,
  value,
  emphasis = false,
  tone = "default",
  className,
}: AmountRowProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 text-sm",
        emphasis
          ? "border-t border-border/70 pt-2 font-bold text-foreground"
          : "text-muted-foreground",
        className,
      )}
    >
      <span>{label}</span>
      <span className={cn("shrink-0 tabular-nums", AMOUNT_TONES[tone])}>{value}</span>
    </div>
  );
}
