"use client";

import { Ban, FileText, Paperclip, ReceiptText } from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalHeader from "@/components/ui/ModalHeader";
import ModalBody from "@/components/ui/ModalBody";
import ModalFooter from "@/components/ui/ModalFooter";
import Button from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import {
  formatAmount,
  formatLedgerDate,
  type LedgerEntry,
} from "@/lib/petty-cash";

interface TransactionDetailModalProps {
  entry: LedgerEntry;
  onClose: () => void;
  onOpenReceipt: (entry: LedgerEntry) => void;
}

function DetailCell({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("border-b border-r border-border/60 px-3 py-2.5", className)}>
      <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 text-sm font-medium text-foreground">{children}</dd>
    </div>
  );
}

export default function TransactionDetailModal({
  entry,
  onClose,
  onOpenReceipt,
}: TransactionDetailModalProps) {
  const titleId = "petty-cash-detail-title";
  const isIncome = entry.cash_in > 0;
  const isVoid = entry.status === "Dibatalkan";
  const hasReceipt = Boolean(entry.receipt_path || entry.receipt_url);

  return (
    <Modal onClose={onClose} labelledBy={titleId} panelClassName="sm:max-w-xl">
      <ModalHeader
        titleId={titleId}
        eyebrow={`Buku Kas · ${isVoid ? "Transaksi Dibatalkan" : "Detail Transaksi"}`}
        title={`${isIncome ? "Top-up" : "Pengeluaran"} ${formatAmount(entry.cash_in || entry.cash_out)}`}
        description={`${formatLedgerDate(entry.tanggal)} · ${entry.kategori} · ${entry.subkategori}`}
        icon={
          <span
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
              isVoid
                ? "bg-muted text-muted-foreground"
                : isIncome
                  ? "bg-success/10 text-success"
                  : "bg-danger/10 text-danger",
            )}
          >
            {isVoid ? <Ban className="h-5 w-5" /> : <ReceiptText className="h-5 w-5" />}
          </span>
        }
        onClose={onClose}
      />

      <ModalBody className="space-y-4">
        {isVoid && (
          <div className="rounded-xl border border-danger/20 bg-danger/[0.05] px-3.5 py-3">
            <p className="text-xs font-bold text-danger">Transaksi dibatalkan</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Alasan: {entry.void_reason || "Tidak dicatat"}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Baris ini tidak memengaruhi saldo dan tetap tersimpan sebagai jejak audit.
            </p>
          </div>
        )}

        <dl className="grid grid-cols-2 overflow-hidden rounded-xl border-l border-t border-border/60 bg-card">
          <DetailCell label="Tanggal">{formatLedgerDate(entry.tanggal)}</DetailCell>
          <DetailCell
            label="Status"
            className={isVoid ? "text-danger" : "text-success"}
          >
            {entry.status}
          </DetailCell>
          <DetailCell label="Kategori">{entry.kategori}</DetailCell>
          <DetailCell label="Subkategori">{entry.subkategori}</DetailCell>
          <DetailCell label="Divisi">{entry.divisiNama}</DetailCell>
          <DetailCell label="UNIT">{entry.unit || "—"}</DetailCell>
          <DetailCell label="Keterangan" className="col-span-2">
            <span className="whitespace-pre-wrap break-words font-normal">
              {entry.keterangan || "—"}
            </span>
          </DetailCell>
          <DetailCell label="Uang Masuk" className="font-mono">
            {entry.cash_in > 0 ? formatAmount(entry.cash_in) : "—"}
          </DetailCell>
          <DetailCell label="Uang Keluar" className="font-mono">
            {entry.cash_out > 0 ? formatAmount(entry.cash_out) : "—"}
          </DetailCell>
          <DetailCell label="Saldo Setelah Transaksi" className="col-span-2 font-mono">
            {entry.saldoSetelah == null ? "—" : formatAmount(entry.saldoSetelah)}
          </DetailCell>
          <DetailCell label="Bukti" className="col-span-2">
            {hasReceipt ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 font-normal">
                  <FileText className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate">{entry.receipt_name || "Bukti transaksi"}</span>
                </span>
                <button
                  type="button"
                  onClick={() => onOpenReceipt(entry)}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-primary sm:min-h-0 sm:px-2.5 sm:py-1.5"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  Lihat Bukti
                </button>
              </div>
            ) : (
              <span className="font-normal text-muted-foreground">Tidak ada bukti terlampir</span>
            )}
          </DetailCell>
        </dl>
      </ModalBody>

      <ModalFooter align="end">
        <Button
          variant="outline"
          onClick={onClose}
          className="h-11 w-full sm:h-auto sm:w-auto"
        >
          Tutup
        </Button>
      </ModalFooter>
    </Modal>
  );
}
