"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  Loader2,
  UploadCloud,
  Wallet,
  X,
} from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalHeader from "@/components/ui/ModalHeader";
import ModalBody from "@/components/ui/ModalBody";
import ModalFooter from "@/components/ui/ModalFooter";
import DatePicker from "@/components/ui/DatePicker";
import Select from "@/components/ui/Select";
import Button from "@/components/ui/Button";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { Textarea } from "@/components/ui/Input";
import { cn, localDateStr } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import type {
  DbPettyCashBagian,
  DbPettyCashCategory,
} from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { useAuth } from "@/components/AuthProvider";
import {
  PETTY_CASH_RECEIPT_ACCEPT,
  PETTY_CASH_RECEIPT_BUCKET,
  buildReceiptPath,
  categorySelectLabel,
  findTopUpCategory,
  formatAmount,
  validateReceiptFile,
  validateTransactionDraft,
  type LedgerEntry,
  type TransactionDraft,
} from "@/lib/petty-cash";

interface TransactionModalProps {
  mode: "create" | "edit";
  transaction?: LedgerEntry | null;
  categories: DbPettyCashCategory[];
  divisions: DbPettyCashBagian[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  notify: (type: "success" | "error", title: string, message?: string) => void;
}

function fileSizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function TransactionModal({
  mode,
  transaction,
  categories,
  divisions,
  onClose,
  onSaved,
  notify,
}: TransactionModalProps) {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const topUpCategory = useMemo(() => findTopUpCategory(categories), [categories]);

  const [type, setType] = useState<"expense" | "income">(
    transaction && Number(transaction.cash_in) > 0 ? "income" : "expense",
  );
  const [tanggal, setTanggal] = useState(transaction?.tanggal ?? localDateStr());
  const [categoryId, setCategoryId] = useState<number | null>(
    transaction?.category_id ?? null,
  );
  const [divisionId, setDivisionId] = useState<number | null>(
    transaction?.bagian_id ?? null,
  );
  const [amount, setAmount] = useState<number>(
    transaction ? Number(transaction.cash_in) || Number(transaction.cash_out) || 0 : 0,
  );
  const [keterangan, setKeterangan] = useState(transaction?.keterangan ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const previewUrl = useMemo(
    () => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null),
    [file],
  );
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  const expenseCategories = useMemo(
    () =>
      [...categories]
        .filter(
          (category) =>
            category.type !== "income" &&
            (category.status === "Aktif" || category.id === transaction?.category_id),
        )
        .sort((a, b) => a.urutan - b.urutan),
    [categories, transaction?.category_id],
  );

  const categoryOptions = useMemo(
    () =>
      expenseCategories.map((category) => ({
        value: String(category.id),
        label: categorySelectLabel(category),
        color: category.color || undefined,
      })),
    [expenseCategories],
  );

  const divisionOptions = useMemo(
    () =>
      [...divisions]
        .filter(
          (division) =>
            division.status === "Aktif" || division.id === transaction?.bagian_id,
        )
        .sort((a, b) => a.urutan - b.urutan)
        .map((division) => ({
          value: String(division.id),
          label: division.nama,
        })),
    [divisions, transaction?.bagian_id],
  );

  const selectType = (next: "expense" | "income") => {
    if (saving || next === type) return;
    setType(next);
    setFormError(null);
    if (next === "income") {
      setCategoryId(topUpCategory?.id ?? null);
      setDivisionId(null);
    } else if (topUpCategory && categoryId === topUpCategory.id) {
      setCategoryId(null);
    }
  };

  const pickFile = (candidate: File | null) => {
    if (!candidate) return;
    const error = validateReceiptFile(candidate);
    if (error) {
      setFileError(error);
      return;
    }
    setFileError(null);
    setFile(candidate);
  };

  const handleSave = async () => {
    if (saving) return;
    setFormError(null);

    const resolvedCategoryId =
      type === "income" ? topUpCategory?.id ?? null : categoryId;
    const draft: TransactionDraft = {
      type,
      tanggal,
      categoryId: resolvedCategoryId,
      divisionId: type === "expense" ? divisionId : null,
      amount,
      keterangan,
    };
    if (type === "income" && !topUpCategory) {
      setFormError("Kategori TOP-UP belum tersedia. Hubungi admin untuk mengaktifkannya.");
      return;
    }
    const validationError = validateTransactionDraft(draft);
    if (validationError) {
      setFormError(validationError);
      return;
    }
    if (file) {
      const receiptError = validateReceiptFile(file);
      if (receiptError) {
        setFileError(receiptError);
        return;
      }
    }

    setSaving(true);
    let uploadedPath: string | null = null;
    try {
      let receiptPath = transaction?.receipt_path ?? null;
      let receiptName = transaction?.receipt_name ?? null;

      if (file) {
        uploadedPath = buildReceiptPath(file);
        const { error: uploadError } = await supabase.storage
          .from(PETTY_CASH_RECEIPT_BUCKET)
          .upload(uploadedPath, file, { upsert: false, contentType: file.type });
        if (uploadError) throw new Error(`Gagal mengunggah bukti: ${uploadError.message}`);
        receiptPath = uploadedPath;
        receiptName = file.name;
      }

      const cleanedKeterangan = keterangan.trim();
      const basePayload = {
        tanggal,
        category_id: resolvedCategoryId as number,
        bagian_id: type === "expense" ? divisionId : null,
        unit: null,
        keterangan: cleanedKeterangan,
        cash_in: type === "income" ? amount : 0,
        cash_out: type === "expense" ? amount : 0,
        receipt_path: receiptPath,
        receipt_name: receiptName,
        updated_by: user?.id ?? null,
      };

      if (mode === "edit" && transaction) {
        const { data, error } = await supabase
          .from("petty_cash_transactions")
          .update(basePayload)
          .eq("id", transaction.id)
          .eq("status", "Aktif")
          .select("*")
          .single();
        if (error) throw new Error(error.message);
        if (!data) throw new Error("Transaksi sudah berubah atau dibatalkan.");

        await logAudit({
          supabase,
          action: "update",
          entityType: "petty_cash_transactions",
          entityId: transaction.id,
          entityLabel: `${formatAmount(amount)} — ${cleanedKeterangan.slice(0, 60)}`,
          oldData: {
            tanggal: transaction.tanggal,
            category_id: transaction.category_id,
            bagian_id: transaction.bagian_id,
            keterangan: transaction.keterangan,
            cash_in: transaction.cash_in,
            cash_out: transaction.cash_out,
            receipt_path: transaction.receipt_path,
          },
          newData: basePayload,
        });
        notify("success", "Transaksi Diperbarui", "Perubahan sudah tercatat di Buku Kas.");
      } else {
        const { data, error } = await supabase
          .from("petty_cash_transactions")
          .insert({
            ...basePayload,
            created_by: user?.id ?? null,
            status: "Aktif",
          })
          .select("*")
          .single();
        if (error) throw new Error(error.message);

        await logAudit({
          supabase,
          action: "create",
          entityType: "petty_cash_transactions",
          entityId: data?.id ?? null,
          entityLabel: `${type === "income" ? "Top-up" : "Pengeluaran"} ${formatAmount(amount)} — ${cleanedKeterangan.slice(0, 60)}`,
          newData: {
            ...basePayload,
            status: "Aktif",
          },
        });
        notify("success", "Transaksi Tersimpan", "Transaksi baru sudah masuk ke Buku Kas.");
      }

      await onSaved();
      onClose();
    } catch (error) {
      if (uploadedPath) {
        await supabase.storage.from(PETTY_CASH_RECEIPT_BUCKET).remove([uploadedPath]);
      }
      const message = error instanceof Error ? error.message : "Gagal menyimpan transaksi.";
      setFormError(message);
      notify("error", "Gagal Menyimpan", message);
    } finally {
      setSaving(false);
    }
  };

  const title = mode === "edit" ? "Ubah Transaksi" : "Catat Transaksi";
  const titleId = "petty-cash-transaction-title";

  return (
    <Modal
      onClose={onClose}
      closeDisabled={saving}
      labelledBy={titleId}
      panelClassName="sm:max-w-2xl"
    >
      <ModalHeader
        titleId={titleId}
        eyebrow={mode === "edit" ? "Buku Kas · Koreksi" : "Buku Kas · Entri Baru"}
        title={title}
        description="Isi data transaksi. Kolom bertanda * wajib diisi."
        icon={
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Wallet className="h-5 w-5" />
          </span>
        }
        onClose={onClose}
        closeDisabled={saving}
      />

      <ModalBody className="space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted/60 p-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => selectType("expense")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-all disabled:opacity-60",
              type === "expense"
                ? "bg-card text-danger shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            aria-pressed={type === "expense"}
          >
            <ArrowUpRight className="h-4 w-4" />
            Pengeluaran
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => selectType("income")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-all disabled:opacity-60",
              type === "income"
                ? "bg-card text-success shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            aria-pressed={type === "income"}
          >
            <ArrowDownLeft className="h-4 w-4" />
            Top-up
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-foreground">
              Tanggal <span className="text-danger">*</span>
            </label>
            <DatePicker
              value={tanggal}
              onChange={(value) => setTanggal(value)}
              disabled={saving}
              maxDate="2099-12-31"
              ariaLabel="Tanggal transaksi"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-foreground">
              Nominal (Rp) <span className="text-danger">*</span>
            </label>
            <CurrencyInput
              value={amount}
              onChange={setAmount}
              disabled={saving}
              placeholder="0"
              aria-label="Nominal transaksi"
              className="h-[42px]"
            />
          </div>
        </div>

        {type === "expense" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-foreground">
                Divisi <span className="text-danger">*</span>
              </label>
              <Select
                value={divisionId ? String(divisionId) : ""}
                onChange={(value) => setDivisionId(value ? Number(value) : null)}
                options={divisionOptions}
                placeholder="Pilih divisi"
                searchable
                portal
                disabled={saving}
                ariaLabel="Divisi"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-foreground">
                Kategori <span className="text-danger">*</span>
              </label>
              <Select
                value={categoryId ? String(categoryId) : ""}
                onChange={(value) => setCategoryId(value ? Number(value) : null)}
                options={categoryOptions}
                placeholder="Pilih kategori"
                searchable
                portal
                disabled={saving}
                ariaLabel="Kategori pengeluaran"
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-success/25 bg-success/[0.06] px-3.5 py-3">
            <div>
              <p className="text-xs font-semibold text-success">Kategori pemasukan</p>
              <p className="mt-0.5 text-sm font-bold text-foreground">TOP-UP</p>
            </div>
            <p className="text-right text-[11px] text-muted-foreground">
              Menambah saldo kas.
              <br />
              Divisi tidak diperlukan.
            </p>
          </div>
        )}

        <div>
          <label
            htmlFor="petty-cash-keterangan"
            className="mb-1.5 block text-xs font-semibold text-foreground"
          >
            Keterangan <span className="text-danger">*</span>
          </label>
          <Textarea
            id="petty-cash-keterangan"
            value={keterangan}
            onChange={(event) => setKeterangan(event.target.value)}
            placeholder="Contoh: Pembelian BBM operasional kendaraan B 1234 ABC"
            maxLength={500}
            disabled={saving}
            className="min-h-[82px]"
          />
          <p className="mt-1 text-right text-[10px] text-muted-foreground">
            {keterangan.length}/500
          </p>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-foreground">
              Bukti transaksi <span className="font-normal text-muted-foreground">(opsional)</span>
            </label>
            <span className="text-[10px] text-muted-foreground">JPG, PNG, WEBP, PDF · maks. 5 MB</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept={PETTY_CASH_RECEIPT_ACCEPT}
            disabled={saving}
            className="sr-only"
            onChange={(event) => {
              pickFile(event.target.files?.[0] ?? null);
              event.target.value = "";
            }}
          />

          {file ? (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-2.5">
              {previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewUrl}
                  alt="Pratinjau bukti transaksi"
                  className="h-14 w-14 shrink-0 rounded-lg object-cover ring-1 ring-border"
                />
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <FileText className="h-6 w-6" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{file.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  {fileSizeLabel(file.size)} · siap diunggah
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg border border-border px-2 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                >
                  Ganti
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setFile(null);
                    setFileError(null);
                  }}
                  aria-label="Hapus file bukti yang dipilih"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-danger-light hover:text-danger disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <div
              onDragEnter={(event) => {
                event.preventDefault();
                if (!saving) setDragging(true);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                if (!saving) event.dataTransfer.dropEffect = "copy";
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setDragging(false);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (!saving) pickFile(event.dataTransfer.files?.[0] ?? null);
              }}
              className={cn(
                "rounded-xl border border-dashed px-4 py-4 transition-colors",
                dragging
                  ? "border-primary bg-primary/[0.06]"
                  : "border-border bg-muted/20 hover:border-primary/40 hover:bg-primary/[0.03]",
              )}
            >
              <button
                type="button"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2.5 text-left disabled:opacity-50"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <UploadCloud className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-foreground">
                    Pilih bukti atau seret ke sini
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    {transaction?.receipt_path
                      ? `Bukti tersimpan: ${transaction.receipt_name ?? "Lihat di Buku Kas"}. Pilih file untuk mengganti.`
                      : "Opsional — nota, foto, atau PDF bukti transaksi."}
                  </span>
                </span>
              </button>
            </div>
          )}
          {fileError && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-danger">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {fileError}
            </p>
          )}
        </div>

        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/[0.06] px-3.5 py-3 text-xs font-medium text-danger"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}
      </ModalBody>

      <ModalFooter align="end">
        <Button variant="outline" onClick={onClose} disabled={saving}>
          Batal
        </Button>
        <Button
          onClick={handleSave}
          disabled={saving || !amount || !keterangan.trim()}
          className="min-w-[150px]"
        >
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Menyimpan...
            </>
          ) : mode === "edit" ? (
            "Simpan Perubahan"
          ) : (
            "Simpan Transaksi"
          )}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
