"use client";

import { useState } from "react";
import { Ban, Loader2 } from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalHeader from "@/components/ui/ModalHeader";
import ModalBody from "@/components/ui/ModalBody";
import ModalFooter from "@/components/ui/ModalFooter";
import Button from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { supabase } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { useAuth } from "@/components/AuthProvider";
import { formatAmount, formatLedgerDate, type LedgerEntry } from "@/lib/petty-cash";

interface VoidModalProps {
  entry: LedgerEntry;
  onClose: () => void;
  onVoided: () => Promise<void> | void;
  notify: (type: "success" | "error", title: string, message?: string) => void;
}

export default function VoidModal({
  entry,
  onClose,
  onVoided,
  notify,
}: VoidModalProps) {
  const { user } = useAuth();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const titleId = "petty-cash-void-title";

  const handleVoid = async () => {
    if (saving) return;
    const cleaned = reason.trim();
    if (cleaned.length < 3) {
      setError("Tuliskan alasan pembatalan minimal 3 karakter.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const { data, error: updateError } = await supabase
        .from("petty_cash_transactions")
        .update({
          status: "Dibatalkan",
          void_reason: cleaned,
          voided_at: new Date().toISOString(),
          voided_by: user?.id ?? null,
          updated_by: user?.id ?? null,
        })
        .eq("id", entry.id)
        .eq("status", "Aktif")
        .select("*")
        .single();

      if (updateError) throw new Error(updateError.message);
      if (!data) throw new Error("Transaksi tidak ditemukan atau sudah dibatalkan.");

      await logAudit({
        supabase,
        action: "status_change",
        entityType: "petty_cash_transactions",
        entityId: entry.id,
        entityLabel: `Batalkan ${formatAmount(entry.cash_in || entry.cash_out)}${
          entry.keterangan.trim()
            ? ` — ${entry.keterangan.trim().slice(0, 60)}`
            : ""
        }`,
        oldData: {
          status: entry.status,
          tanggal: entry.tanggal,
          category_id: entry.category_id,
          bagian_id: entry.bagian_id,
          cash_in: entry.cash_in,
          cash_out: entry.cash_out,
        },
        newData: {
          status: "Dibatalkan",
          void_reason: cleaned,
        },
        metadata: { alasan: cleaned },
      });

      notify(
        "success",
        "Transaksi Dibatalkan",
        "Baris tetap tersimpan, tetapi tidak lagi memengaruhi saldo.",
      );
      await onVoided();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal membatalkan transaksi.";
      setError(message);
      notify("error", "Gagal Membatalkan", message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      onClose={onClose}
      closeDisabled={saving}
      labelledBy={titleId}
      panelClassName="sm:max-w-lg"
    >
      <ModalHeader
        titleId={titleId}
        eyebrow="Buku Kas · Pembatalan"
        title="Batalkan transaksi ini?"
        description="Transaksi tidak dihapus. Barisnya tetap ada di Buku Kas dengan status Dibatalkan."
        icon={
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger">
            <Ban className="h-5 w-5" />
          </span>
        }
        onClose={onClose}
        closeDisabled={saving}
      />

      <ModalBody className="space-y-4">
        <div className="rounded-xl border border-border/70 bg-muted/30 px-3.5 py-3 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <span className="font-semibold text-foreground">
              {entry.kategori} · {entry.subkategori}
            </span>
            <span className="font-mono font-bold text-danger">
              {entry.cash_in > 0 ? "+" : "−"}Rp {formatAmount(entry.cash_in || entry.cash_out)}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatLedgerDate(entry.tanggal)} · {entry.divisiNama}
          </p>
          <p className="mt-1 text-xs text-foreground">{entry.keterangan || "—"}</p>
        </div>

        <div>
          <label
            htmlFor="petty-cash-void-reason"
            className="mb-1.5 block text-xs font-semibold text-foreground"
          >
            Alasan pembatalan <span className="text-danger">*</span>
          </label>
          <Textarea
            id="petty-cash-void-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Contoh: Salah input nominal, sudah diganti transaksi baru."
            maxLength={300}
            disabled={saving}
            className="min-h-[82px] text-base sm:text-sm"
          />
          <p className="mt-1 text-right text-[10px] text-muted-foreground">
            {reason.length}/300
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-danger/25 bg-danger/[0.06] px-3.5 py-3 text-xs font-medium text-danger"
          >
            {error}
          </div>
        )}
      </ModalBody>

      <ModalFooter align="end">
        <Button
          variant="outline"
          onClick={onClose}
          disabled={saving}
          className="h-11 w-full sm:h-auto sm:w-auto"
        >
          Kembali
        </Button>
        <Button
          variant="danger"
          onClick={handleVoid}
          disabled={saving || reason.trim().length < 3}
          className="h-11 w-full sm:h-auto sm:w-auto sm:min-w-[180px]"
        >
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Membatalkan...
            </>
          ) : (
            "Batalkan Transaksi"
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
