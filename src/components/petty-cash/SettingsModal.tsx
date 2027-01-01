"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, Settings } from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalHeader from "@/components/ui/ModalHeader";
import ModalBody from "@/components/ui/ModalBody";
import ModalFooter from "@/components/ui/ModalFooter";
import Button from "@/components/ui/Button";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { Input } from "@/components/ui/Input";
import { supabase, type DbPettyCashSettings } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { useAuth } from "@/components/AuthProvider";
import { formatAmount } from "@/lib/petty-cash";

interface SettingsModalProps {
  settings: DbPettyCashSettings | null;
  canEdit: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  notify: (type: "success" | "error", title: string, message?: string) => void;
}

export default function SettingsModal({
  settings,
  canEdit,
  onClose,
  onSaved,
  notify,
}: SettingsModalProps) {
  const { user } = useAuth();
  const [initialBalance, setInitialBalance] = useState(
    Number(settings?.initial_balance ?? 0),
  );
  const [threshold, setThreshold] = useState(
    Number(settings?.low_balance_threshold ?? 1_000_000),
  );
  const [catatan, setCatatan] = useState(settings?.catatan ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const titleId = "petty-cash-settings-title";

  const handleSave = async () => {
    if (saving || !canEdit) return;
    if (!Number.isFinite(initialBalance) || initialBalance < 0) {
      setError("Saldo awal tidak boleh negatif.");
      return;
    }
    if (!Number.isFinite(threshold) || threshold < 0) {
      setError("Batas saldo rendah tidak boleh negatif.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const payload = {
        id: 1,
        initial_balance: initialBalance,
        low_balance_threshold: threshold,
        catatan: catatan.trim() || null,
        updated_by: user?.id ?? null,
      };
      const { data, error: upsertError } = await supabase
        .from("petty_cash_settings")
        .upsert(payload, { onConflict: "id" })
        .select("*")
        .single();
      if (upsertError) throw new Error(upsertError.message);

      await logAudit({
        supabase,
        action: "update",
        entityType: "petty_cash_settings",
        entityId: data?.id ?? 1,
        entityLabel: "Pengaturan Petty Cash",
        oldData: settings
          ? {
              initial_balance: settings.initial_balance,
              low_balance_threshold: settings.low_balance_threshold,
              catatan: settings.catatan,
            }
          : null,
        newData: {
          initial_balance: initialBalance,
          low_balance_threshold: threshold,
          catatan: payload.catatan,
        },
      });

      notify("success", "Pengaturan Disimpan", "Saldo awal dan batas saldo sudah diperbarui.");
      await onSaved();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal menyimpan pengaturan.";
      setError(message);
      notify("error", "Gagal Menyimpan", message);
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
        eyebrow="Petty Cash · Pengaturan"
        title="Pengaturan Buku Kas"
        description="Saldo awal menjadi titik mulai perhitungan saldo seluruh transaksi."
        icon={
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Settings className="h-5 w-5" />
          </span>
        }
        onClose={onClose}
        closeDisabled={saving}
      />

      <ModalBody className="space-y-4">
        {!canEdit && (
          <div className="flex items-start gap-2 rounded-xl border border-warning/25 bg-warning/[0.07] px-3.5 py-3 text-xs text-foreground">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            Anda hanya dapat melihat pengaturan ini. Perubahan memerlukan izin edit Petty Cash.
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-foreground">
            Saldo awal (Rp)
          </label>
          <CurrencyInput
            value={initialBalance}
            onChange={setInitialBalance}
            disabled={!canEdit || saving}
            className="h-[42px]"
          />
          <p className="mt-1 text-[11px] text-muted-foreground">
            Mengubah saldo awal akan menyesuaikan saldo berjalan semua transaksi.
          </p>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-foreground">
            Batas saldo rendah (Rp)
          </label>
          <CurrencyInput
            value={threshold}
            onChange={setThreshold}
            disabled={!canEdit || saving}
            className="h-[42px]"
          />
          <p className="mt-1 text-[11px] text-muted-foreground">
            Peringatan tampil jika saldo kas berada di bawah {`Rp ${formatAmount(threshold)}`}.
          </p>
        </div>

        <div>
          <label
            htmlFor="petty-cash-settings-catatan"
            className="mb-1.5 block text-xs font-semibold text-foreground"
          >
            Catatan
          </label>
          <Input
            id="petty-cash-settings-catatan"
            value={catatan}
            onChange={(event) => setCatatan(event.target.value)}
            placeholder="Catatan internal pengelolaan kas kecil"
            maxLength={200}
            disabled={!canEdit || saving}
          />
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
        <Button variant="outline" onClick={onClose} disabled={saving}>
          {canEdit ? "Batal" : "Tutup"}
        </Button>
        {canEdit && (
          <Button onClick={handleSave} disabled={saving} className="min-w-[140px]">
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Menyimpan...
              </>
            ) : (
              "Simpan Pengaturan"
            )}
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
}
