"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Check,
  Eye,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  X,
} from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalHeader from "@/components/ui/ModalHeader";
import ModalBody from "@/components/ui/ModalBody";
import ModalFooter from "@/components/ui/ModalFooter";
import Button from "@/components/ui/Button";
import SheetDatePicker from "@/components/petty-cash/SheetDatePicker";
import SheetSelect from "@/components/petty-cash/SheetSelect";
import { cn, formatCurrency } from "@/lib/utils";
import {
  PETTY_CASH_TOPUP_GROUP,
  categoryGroupLabel,
  formatAmount,
  formatLedgerDate,
  formatSignedAmount,
  type LedgerEntry,
  type LedgerTotals,
  type UnitSelectOption,
} from "@/lib/petty-cash";
import type {
  DbPettyCashBagian,
  DbPettyCashCategory,
} from "@/lib/supabase";
import type {
  EntryDraft,
  GridFieldErrors,
} from "@/components/petty-cash/cash-book-types";

interface MobileCashBookListProps {
  entries: LedgerEntry[];
  ledgerCount: number;
  totals: LedgerTotals;
  currentBalance: number;
  lowBalance: boolean;
  canInput: boolean;
  canEdit: boolean;
  hasActiveFilter: boolean;
  onStartCreate: () => void;
  onResetFilters: () => void;
  onOpenReceipt: (entry: LedgerEntry) => void;
  onOpenDetail: (entry: LedgerEntry) => void;
  onEdit: (entry: LedgerEntry) => void;
  onVoid: (entry: LedgerEntry) => void;
}

function MobileActionButton({
  icon: Icon,
  label,
  onClick,
  tone = "default",
  ariaLabel,
}: {
  icon: typeof Eye;
  label: string;
  onClick: () => void;
  tone?: "default" | "primary" | "danger";
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel ?? label}
      className={cn(
        "inline-flex h-10 min-w-[76px] flex-1 items-center justify-center gap-1.5 rounded-lg border bg-card px-2.5 text-[11px] font-semibold transition-colors active:bg-muted",
        tone === "primary"
          ? "border-primary/30 text-primary hover:bg-primary/[0.06]"
          : tone === "danger"
            ? "border-danger/25 text-danger hover:bg-danger/[0.06]"
            : "border-border/80 text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  );
}

export function MobileCashBookList({
  entries,
  ledgerCount,
  totals,
  currentBalance,
  lowBalance,
  canInput,
  canEdit,
  hasActiveFilter,
  onStartCreate,
  onResetFilters,
  onOpenReceipt,
  onOpenDetail,
  onEdit,
  onVoid,
}: MobileCashBookListProps) {
  return (
    <div className="space-y-3 bg-slate-50/60 p-3 dark:bg-slate-900/20">
      {canInput && (
        <button
          type="button"
          onClick={onStartCreate}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/[0.08] px-3 text-sm font-semibold text-primary transition-colors active:bg-primary/[0.14]"
        >
          <Plus className="h-4 w-4 shrink-0" />
          Tambah transaksi
        </button>
      )}

      <div className="rounded-xl border border-slate-300/90 bg-card p-3 shadow-sm dark:border-slate-700">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
              Saldo kas
            </p>
            <p
              className={cn(
                "mt-1 break-words font-mono text-lg font-bold leading-tight tabular-nums",
                currentBalance < 0 ? "text-danger" : "text-foreground",
              )}
            >
              {formatCurrency(currentBalance)}
            </p>
          </div>
          {lowBalance && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-warning/15 px-2 py-1 text-[10px] font-semibold text-warning">
              <AlertTriangle className="h-3.5 w-3.5" />
              Rendah
            </span>
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/60 pt-2.5">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Masuk
            </p>
            <p className="mt-0.5 break-words font-mono text-xs font-semibold tabular-nums text-success">
              {formatAmount(totals.totalIn)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Keluar
            </p>
            <p className="mt-0.5 break-words font-mono text-xs font-semibold tabular-nums text-danger">
              {formatAmount(totals.totalOut)}
            </p>
          </div>
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
          Total sesuai filter · {totals.activeCount} aktif
          {totals.voidCount > 0 ? ` · ${totals.voidCount} dibatalkan` : ""}
        </p>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-card px-4 py-7 text-center dark:border-slate-700">
          {ledgerCount === 0 ? (
            <>
              <p className="text-sm font-semibold text-foreground">Buku Kas masih kosong.</p>
              {canInput && (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Tekan Tambah transaksi untuk mulai mencatat.
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-foreground">
                Tidak ada transaksi yang cocok dengan filter.
              </p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="mt-3 inline-flex h-10 items-center justify-center rounded-lg border border-primary/30 px-4 text-xs font-semibold text-primary active:bg-primary/10"
                >
                  Reset filter
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <ul className="space-y-2">
          {entries.map((entry) => {
            const isVoid = entry.status === "Dibatalkan";
            const isIncome = entry.cash_in > 0;
            const hasReceipt = Boolean(entry.receipt_path || entry.receipt_url);
            const entryLabel =
              entry.keterangan.trim() ||
              `${entry.subkategori} ${formatLedgerDate(entry.tanggal)}`;
            const hasMeta =
              (entry.divisiNama && entry.divisiNama !== "—") ||
              Boolean(entry.unit);

            return (
              <li
                key={entry.id}
                className={cn(
                  "rounded-xl border border-slate-300/90 bg-card p-3 shadow-sm dark:border-slate-700",
                  isVoid && "border-border/60 bg-muted/20",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10.5px] text-muted-foreground">
                        {formatLedgerDate(entry.tanggal)}
                      </span>
                      {isVoid && (
                        <span className="inline-flex rounded-sm bg-danger/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-danger">
                          Dibatalkan
                        </span>
                      )}
                    </div>
                    <p
                      className={cn(
                        "mt-1 break-words text-[13px] font-bold leading-snug text-foreground",
                        isVoid && "text-muted-foreground line-through",
                      )}
                    >
                      {entry.subkategori}
                    </p>
                    <p className="mt-0.5 break-words text-[11px] text-muted-foreground">
                      {entry.kategori}
                    </p>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={cn(
                        "whitespace-nowrap font-mono text-[13px] font-bold tabular-nums",
                        isVoid
                          ? "text-muted-foreground line-through"
                          : isIncome
                            ? "text-success"
                            : "text-danger",
                      )}
                    >
                      {isIncome ? "+" : "−"}Rp{" "}
                      {formatAmount(entry.cash_in || entry.cash_out)}
                    </p>
                    <p className="mt-1 whitespace-nowrap font-mono text-[10px] text-muted-foreground">
                      {entry.saldoSetelah == null
                        ? "Saldo —"
                        : `Saldo Rp ${formatSignedAmount(entry.saldoSetelah)}`}
                    </p>
                  </div>
                </div>

                {(hasMeta || entry.keterangan || (isVoid && entry.void_reason)) && (
                  <div className="mt-2.5 space-y-1.5">
                    {hasMeta && (
                      <div className="flex flex-wrap gap-1.5">
                        {entry.divisiNama && entry.divisiNama !== "—" && (
                          <span className="inline-flex max-w-full rounded-md bg-muted/70 px-2 py-1 text-[10px] font-medium text-muted-foreground">
                            <span className="min-w-0 truncate">
                              Divisi: {entry.divisiNama}
                            </span>
                          </span>
                        )}
                        {entry.unit && (
                          <span className="inline-flex max-w-full rounded-md bg-muted/70 px-2 py-1 text-[10px] font-medium text-muted-foreground">
                            <span className="min-w-0 truncate">UNIT: {entry.unit}</span>
                          </span>
                        )}
                      </div>
                    )}
                    {entry.keterangan && (
                      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/85">
                        {entry.keterangan}
                      </p>
                    )}
                    {isVoid && entry.void_reason && (
                      <p className="break-words text-[11px] leading-relaxed text-danger/85">
                        Alasan batal: {entry.void_reason}
                      </p>
                    )}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/60 pt-2.5">
                  <MobileActionButton
                    icon={Eye}
                    label="Detail"
                    onClick={() => onOpenDetail(entry)}
                    ariaLabel={`Detail transaksi ${entryLabel}`}
                  />
                  {hasReceipt && (
                    <MobileActionButton
                      icon={Paperclip}
                      label="Bukti"
                      onClick={() => onOpenReceipt(entry)}
                      ariaLabel={`Lihat bukti transaksi ${entryLabel}`}
                    />
                  )}
                  {canEdit && !isVoid && (
                    <>
                      <MobileActionButton
                        icon={Pencil}
                        label="Ubah"
                        tone="primary"
                        onClick={() => onEdit(entry)}
                        ariaLabel={`Ubah transaksi ${entryLabel}`}
                      />
                      <MobileActionButton
                        icon={Ban}
                        label="Batalkan"
                        tone="danger"
                        onClick={() => onVoid(entry)}
                        ariaLabel={`Batalkan transaksi ${entryLabel}`}
                      />
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

interface MobileCashBookEditorProps {
  mode: "create" | "edit";
  draft: EntryDraft;
  original?: LedgerEntry;
  errors: GridFieldErrors;
  formError: string | null;
  saving: boolean;
  resolvedTopUpCategory: DbPettyCashCategory | null;
  expenseCategories: DbPettyCashCategory[];
  divisionOptions: DbPettyCashBagian[];
  unitOptions: UnitSelectOption[];
  onClose: () => void;
  onSave: () => void;
  onDateChange: (value: string) => void;
  onDirectionChange: (direction: "expense" | "income") => void;
  onCategoryChange: (value: string) => void;
  onDivisionChange: (value: string) => void;
  onUnitChange: (value: string) => void;
  onKeteranganChange: (value: string) => void;
  onAmountChange: (value: number) => void;
  onPickReceipt: () => void;
  onRemoveReceipt: () => void;
  formRef: RefObject<HTMLDivElement | null>;
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1.5 text-[11px] font-medium leading-relaxed text-danger">
      {message}
    </p>
  );
}

export function MobileCashBookEditor({
  mode,
  draft,
  original,
  errors,
  formError,
  saving,
  resolvedTopUpCategory,
  expenseCategories,
  divisionOptions,
  unitOptions,
  onClose,
  onSave,
  onDateChange,
  onDirectionChange,
  onCategoryChange,
  onDivisionChange,
  onUnitChange,
  onKeteranganChange,
  onAmountChange,
  onPickReceipt,
  onRemoveReceipt,
  formRef,
}: MobileCashBookEditorProps) {
  const titleId = "petty-cash-mobile-editor-title";
  const isIncome = draft.direction === "income";
  const summaryError =
    formError ??
    errors.tanggal ??
    errors.amount ??
    errors.category ??
    errors.division ??
    errors.keterangan ??
    errors.receipt ??
    null;
  const receiptLabel = draft.file
    ? draft.file.name
    : original?.receipt_name ?? original?.receipt_path ?? null;
  const mobileUnitOptions: UnitSelectOption[] = [
    { value: "", label: "Tanpa unit" },
    ...unitOptions.filter((option) => option.value !== ""),
  ];
  const mobileDivisionOptions = [
    { value: "", label: "Tanpa divisi" },
    ...divisionOptions.map((division) => ({
      value: String(division.id),
      label: division.nama,
    })),
  ];
  const mobileCategoryOptions = [
    { value: "", label: "Pilih kategori…" },
    ...expenseCategories.map((category) => ({
      value: String(category.id),
      label: category.nama,
      description:
        category.grup === PETTY_CASH_TOPUP_GROUP
          ? "TOP-UP"
          : categoryGroupLabel(category),
      color: category.color,
    })),
  ];

  return (
    <Modal
      onClose={onClose}
      closeDisabled={saving}
      labelledBy={titleId}
      panelClassName="max-w-lg"
    >
      <div
        ref={formRef}
        className="flex min-h-0 flex-1 flex-col"
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            (event.ctrlKey || event.metaKey) &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            onSave();
          }
        }}
      >
        <ModalHeader
          titleId={titleId}
          eyebrow={mode === "edit" ? "Buku Kas · Koreksi" : "Buku Kas · Baru"}
          title={mode === "edit" ? "Ubah Transaksi" : "Tambah Transaksi"}
          description="Kolom bertanda * wajib diisi."
          icon={
            <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary min-[360px]:flex">
              {mode === "edit" ? (
                <Pencil className="h-4 w-4" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
            </span>
          }
          onClose={onClose}
          closeDisabled={saving}
        />

        <ModalBody className="space-y-4">
          {summaryError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger/[0.06] px-3.5 py-3 text-xs font-medium leading-relaxed text-danger"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{summaryError}</span>
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs font-semibold text-foreground">
              Jenis transaksi <span className="text-danger">*</span>
            </p>
            <div
              role="group"
              aria-label="Jenis transaksi"
              className="grid grid-cols-2 gap-1 rounded-xl border border-border/70 bg-muted/50 p-1"
            >
              <button
                type="button"
                disabled={saving}
                aria-pressed={!isIncome}
                onClick={() => onDirectionChange("expense")}
                className={cn(
                  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-all disabled:opacity-60",
                  !isIncome
                    ? "bg-card text-danger shadow-sm ring-1 ring-border/70"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ArrowUpRight className="h-4 w-4 shrink-0" />
                Pengeluaran
              </button>
              <button
                type="button"
                disabled={saving || !resolvedTopUpCategory}
                aria-pressed={isIncome}
                onClick={() => onDirectionChange("income")}
                className={cn(
                  "inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-all disabled:opacity-45",
                  isIncome
                    ? "bg-card text-success shadow-sm ring-1 ring-border/70"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <ArrowDownLeft className="h-4 w-4 shrink-0" />
                TOP-UP
              </button>
            </div>
            {isIncome ? (
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                TOP-UP dicatat sebagai uang masuk. Divisi tidak dipakai.
              </p>
            ) : !resolvedTopUpCategory ? (
              <p className="mt-1.5 text-[11px] leading-relaxed text-warning">
                Kategori TOP-UP belum aktif. Aktifkan di lembar Kategori bila perlu.
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="petty-cash-mobile-date"
              className="mb-1.5 block text-xs font-semibold text-foreground"
            >
              Tanggal <span className="text-danger">*</span>
            </label>
            <SheetDatePicker
              id="petty-cash-mobile-date"
              variant="form"
              dataGridField="tanggal"
              value={draft.tanggal}
              maxDate="2099-12-31"
              disabled={saving}
              hasError={Boolean(errors.tanggal)}
              placeholder="Pilih tanggal transaksi"
              ariaLabel="Tanggal transaksi"
              onChange={onDateChange}
              className={cn(errors.tanggal && "text-danger")}
            />
            <FieldError message={errors.tanggal} />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-foreground">
              Kategori <span className="text-danger">*</span>
            </p>
            {isIncome ? (
              <div className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-success/30 bg-success/[0.06] px-3 py-2.5 text-sm">
                <span className="font-semibold text-success">
                  {resolvedTopUpCategory?.nama ?? "TOP-UP"}
                </span>
                <span className="text-[11px] font-medium text-muted-foreground">
                  Uang masuk
                </span>
              </div>
            ) : (
              <SheetSelect
                variant="form"
                dataGridField="kategori"
                value={draft.categoryId}
                disabled={saving}
                hasError={Boolean(errors.category)}
                ariaLabel="Kategori"
                placeholder="Pilih kategori…"
                onChange={onCategoryChange}
                options={mobileCategoryOptions}
              />
            )}
            <FieldError message={errors.category} />
          </div>

          {!isIncome && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-foreground">
                Divisi <span className="font-normal text-muted-foreground">(opsional)</span>
              </p>
              <SheetSelect
                variant="form"
                dataGridField="divisi"
                value={draft.divisionId}
                disabled={saving}
                hasError={Boolean(errors.division)}
                ariaLabel="Divisi"
                placeholder="Tanpa divisi"
                onChange={onDivisionChange}
                options={mobileDivisionOptions}
              />
              <FieldError message={errors.division} />
            </div>
          )}

          <div>
            <p className="mb-1.5 text-xs font-semibold text-foreground">
              UNIT <span className="font-normal text-muted-foreground">(opsional)</span>
            </p>
            <SheetSelect
              variant="form"
              dataGridField="unit"
              value={draft.unit}
              disabled={saving}
              ariaLabel="UNIT"
              placeholder="Pilih unit (opsional)…"
              onChange={onUnitChange}
              options={mobileUnitOptions}
            />
          </div>

          <div>
            <label
              htmlFor="petty-cash-mobile-keterangan"
              className="mb-1.5 block text-xs font-semibold text-foreground"
            >
              Keterangan <span className="font-normal text-muted-foreground">(opsional)</span>
            </label>
            <input
              id="petty-cash-mobile-keterangan"
              type="text"
              data-grid-field="keterangan"
              value={draft.keterangan}
              disabled={saving}
              maxLength={500}
              placeholder="Tulis keterangan transaksi…"
              aria-label="Keterangan"
              aria-invalid={Boolean(errors.keterangan)}
              onChange={(event) => onKeteranganChange(event.target.value)}
              className={cn(
                "h-11 w-full rounded-xl border border-border/80 bg-card px-3 text-base text-foreground shadow-sm outline-none transition-all placeholder:text-muted-foreground/50 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground/55 sm:text-sm",
                errors.keterangan &&
                  "border-danger/70 bg-danger/[0.03] focus:border-danger focus:ring-danger/10",
              )}
            />
            <div className="mt-1 flex items-start justify-between gap-2">
              <FieldError message={errors.keterangan} />
              <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                {draft.keterangan.length}/500
              </span>
            </div>
          </div>

          <div>
            <label
              htmlFor="petty-cash-mobile-amount"
              className="mb-1.5 block text-xs font-semibold text-foreground"
            >
              {isIncome ? "Uang Masuk (Top-up)" : "Uang Keluar"}{" "}
              <span className="text-danger">*</span>
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-muted-foreground">
                Rp
              </span>
              <MobileAmountInput
                id="petty-cash-mobile-amount"
                data-grid-field={isIncome ? "masuk" : "keluar"}
                aria-label={isIncome ? "Uang masuk (top-up)" : "Uang keluar (pengeluaran)"}
                aria-invalid={Boolean(errors.amount)}
                value={isIncome ? draft.amountIn : draft.amountOut}
                disabled={saving}
                placeholder="0"
                onValueChange={onAmountChange}
                hasError={Boolean(errors.amount)}
              />
            </div>
            <FieldError message={errors.amount} />
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-foreground">
              Bukti <span className="font-normal text-muted-foreground">(opsional)</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-grid-field="bukti"
                disabled={saving}
                onClick={onPickReceipt}
                className={cn(
                  "inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card px-3 text-sm font-semibold text-foreground transition-colors active:bg-muted disabled:opacity-50",
                  receiptLabel && "border-primary/40 bg-primary/[0.04] text-primary",
                  errors.receipt && "border-danger/70 bg-danger/[0.04] text-danger",
                )}
              >
                <Paperclip className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {receiptLabel ? "Ganti bukti" : "Lampirkan bukti"}
                </span>
              </button>
              {draft.file && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={onRemoveReceipt}
                  aria-label="Batalkan lampiran bukti baru"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border/80 text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <p className="mt-1.5 break-all text-[11px] leading-relaxed text-muted-foreground">
              {receiptLabel
                ? receiptLabel
                : "JPG, PNG, WEBP, atau PDF · maksimal 5 MB."}
            </p>
            <FieldError message={errors.receipt} />
          </div>
        </ModalBody>

        <ModalFooter align="end">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
            className="h-11 w-full sm:h-auto sm:w-auto"
          >
            Batal
          </Button>
          <Button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="h-11 w-full sm:h-auto sm:w-auto"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Menyimpan...
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                Simpan Transaksi
              </>
            )}
          </Button>
        </ModalFooter>
      </div>
    </Modal>
  );
}

interface MobileAmountInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange" | "size"
  > {
  value: number;
  onValueChange: (value: number) => void;
  hasError?: boolean;
}

function formatAmountInput(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return "";
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(amount);
}

function MobileAmountInput({
  value,
  onValueChange,
  hasError = false,
  className,
  ...props
}: MobileAmountInputProps) {
  const [display, setDisplay] = useState(() => formatAmountInput(value));
  const lastValueRef = useRef(value);

  useEffect(() => {
    if (value !== lastValueRef.current) {
      lastValueRef.current = value;
      setDisplay(formatAmountInput(value));
    }
  }, [value]);

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value.replace(/[^\d]/g, "");
    const next = raw === "" ? 0 : Number(raw);
    lastValueRef.current = next;
    setDisplay(formatAmountInput(next));
    onValueChange(next);
  };

  return (
    <input
      {...props}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={display}
      onChange={handleChange}
      onFocus={(event) => event.currentTarget.select()}
      className={cn(
        "h-11 w-full rounded-xl border border-border/80 bg-card pl-10 pr-3 text-right font-mono text-base font-semibold tabular-nums text-foreground shadow-sm outline-none transition-all placeholder:text-muted-foreground/50 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground/55 sm:text-sm",
        hasError &&
          "border-danger/70 bg-danger/[0.03] focus:border-danger focus:ring-danger/10",
        className,
      )}
    />
  );
}
