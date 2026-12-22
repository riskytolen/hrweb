import { cn } from "@/lib/utils";
import { statusColor, type InvoiceStatus } from "@/lib/finance";

interface InvoiceStatusBadgeProps {
  status: InvoiceStatus;
  overdue?: boolean;
  className?: string;
}

export default function InvoiceStatusBadge({
  status,
  overdue = false,
  className,
}: InvoiceStatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none",
        statusColor(status),
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {overdue ? "Overdue" : status}
    </span>
  );
}
