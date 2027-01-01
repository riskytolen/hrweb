"use client";

import {
  Fragment,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  Eye,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Search,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { cn, localDateStr } from "@/lib/utils";
import { useMediaQuery } from "@/lib/use-media-query";
import type {
  DbPettyCashBagian,
  DbPettyCashCategory,
  DbPettyCashUnit,
} from "@/lib/supabase";
import {
  PETTY_CASH_RECEIPT_ACCEPT,
  PETTY_CASH_TOPUP_GROUP,
  buildUnitSelectOptions,
  categoryGroupLabel,
  entryMatchesFilters,
  findTopUpCategory,
  formatAmount,
  formatLedgerDate,
  formatSignedAmount,
  getTransactionDraftErrors,
  validateReceiptFile,
  type LedgerEntry,
  type LedgerFilters,
  type LedgerTotals,
  type TransactionDraft,
} from "@/lib/petty-cash";
import { savePettyCashTransaction } from "@/lib/petty-cash-transactions";
import SheetDatePicker from "@/components/petty-cash/SheetDatePicker";
import SheetSelect from "@/components/petty-cash/SheetSelect";
import {
  MobileCashBookEditor,
  MobileCashBookList,
} from "@/components/petty-cash/MobileCashBook";
import type {
  EditingState,
  EntryDraft,
  GridField,
  GridFieldErrors,
} from "@/components/petty-cash/cash-book-types";

type NotifyFn = (type: "success" | "error", title: string, message?: string) => void;

export interface CashBookGridHandle {
  startCreate: () => void;
  isEditing: () => boolean;
}

interface CashBookGridProps {
  entries: LedgerEntry[];
  ledgerCount: number;
  categories: DbPettyCashCategory[];
  divisions: DbPettyCashBagian[];
  units: DbPettyCashUnit[];
  filters: LedgerFilters;
  totals: LedgerTotals;
  currentBalance: number;
  lowBalance: boolean;
  canInput: boolean;
  canEdit: boolean;
  hasActiveFilter: boolean;
  onSaved: () => Promise<void>;
  onResetFilters: () => void;
  onOpenReceipt: (entry: LedgerEntry) => void;
  onOpenDetail: (entry: LedgerEntry) => void;
  onVoid: (entry: LedgerEntry) => void;
  onEditingChange?: (editing: boolean) => void;
  notify: NotifyFn;
}

const COLUMNS = [
  { key: "tanggal", letter: "A", label: "Tanggal", widthClass: "w-[116px]", align: "left" },
  { key: "kategori", letter: "B", label: "Kategori", widthClass: "w-[120px]", align: "left" },
  { key: "subkategori", letter: "C", label: "Subkategori", widthClass: "w-[108px]", align: "left" },
  { key: "divisi", letter: "D", label: "Divisi", widthClass: "w-[100px]", align: "left" },
  { key: "unit", letter: "E", label: "UNIT", widthClass: "w-[100px]", align: "left" },
  { key: "keterangan", letter: "F", label: "Keterangan", widthClass: "", align: "left" },
  { key: "masuk", letter: "G", label: "Uang Masuk (Rp)", widthClass: "w-[106px]", align: "right" },
  { key: "keluar", letter: "H", label: "Uang Keluar (Rp)", widthClass: "w-[106px]", align: "right" },
  { key: "saldo", letter: "I", label: "Saldo (Rp)", widthClass: "w-[110px]", align: "right" },
  { key: "bukti", letter: "J", label: "Bukti", widthClass: "w-[52px]", align: "center" },
  { key: "aksi", letter: "K", label: "Aksi", widthClass: "w-[84px]", align: "center" },
] as const;

type ColumnKey = (typeof COLUMNS)[number]["key"];

const GRID_LINE = "border-b border-r border-slate-300/90 dark:border-slate-700";
const HEADER_CELL =
  "border-b border-r border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300";
const ROW_GUTTER =
  "sticky left-0 z-10 border-b border-r border-slate-300 bg-slate-50 text-center font-mono text-[10px] text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400";
const EDIT_INPUT =
  "h-9 w-full bg-transparent px-2.5 text-[11.5px] text-foreground outline-none focus:ring-2 focus:ring-inset focus:ring-primary disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground/55";
const ERROR_CELL = "bg-danger/[0.055] ring-2 ring-inset ring-danger/65";

interface ActiveCell {
  rowKey: string;
  column: ColumnKey;
}

function emptyDraft(): EntryDraft {
  return {
    tanggal: localDateStr(),
    divisionId: "",
    categoryId: "",
    unit: "",
    keterangan: "",
    amountIn: 0,
    amountOut: 0,
    direction: null,
    file: null,
  };
}

function formatCellAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return "";
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(amount);
}

interface AmountCellInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange" | "size"
  > {
  value: number;
  onValueChange: (value: number) => void;
}

/** Input nominal di dalam sel: format ribuan langsung, tanpa bingkai kartu. */
function AmountCellInput({
  value,
  onValueChange,
  className,
  onFocus,
  onBlur,
  ...props
}: AmountCellInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cursorRef = useRef<number | null>(null);
  const lastValueRef = useRef(value);
  const [display, setDisplay] = useState(() => formatCellAmount(value));

  useEffect(() => {
    if (value !== lastValueRef.current) {
      lastValueRef.current = value;
      // Sinkronkan tampilan saat nilai direset dari luar (mis. pindah arah kas).
      setDisplay(formatCellAmount(value));
    }
  }, [value]);

  useLayoutEffect(() => {
    if (cursorRef.current !== null && inputRef.current) {
      inputRef.current.setSelectionRange(cursorRef.current, cursorRef.current);
      cursorRef.current = null;
    }
  });

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const element = event.target;
    const caretBefore = element.selectionStart ?? 0;
    const oldValue = element.value;
    const digitsBeforeCaret = oldValue.slice(0, caretBefore).replace(/[^\d]/g, "").length;
    const raw = oldValue.replace(/[^\d]/g, "");
    const next = raw === "" ? 0 : Number(raw);
    const formatted = formatCellAmount(next);

    let nextCaret = 0;
    let counted = 0;
    for (let index = 0; index < formatted.length; index += 1) {
      if (counted >= digitsBeforeCaret) break;
      if (/\d/.test(formatted[index])) counted += 1;
      nextCaret = index + 1;
    }
    cursorRef.current = nextCaret;
    lastValueRef.current = next;
    setDisplay(formatted);
    onValueChange(next);
  };

  return (
    <input
      {...props}
      ref={inputRef}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={display}
      onChange={handleChange}
      onFocus={(event) => {
        event.currentTarget.select();
        onFocus?.(event);
      }}
      onBlur={onBlur}
      className={cn(
        "h-9 w-full bg-transparent px-2.5 text-right font-mono text-[11.5px] tabular-nums text-foreground outline-none focus:ring-2 focus:ring-inset focus:ring-primary disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground/55",
        className,
      )}
    />
  );
}

function cellTextForEntry(entry: LedgerEntry, column: ColumnKey): string {
  switch (column) {
    case "tanggal":
      return formatLedgerDate(entry.tanggal);
    case "divisi":
      return entry.divisiNama;
    case "kategori":
      return entry.kategori;
    case "subkategori":
      return entry.subkategori;
    case "unit":
      return entry.unit ?? "—";
    case "keterangan":
      return entry.keterangan || "—";
    case "masuk":
      return entry.cash_in > 0 ? formatAmount(entry.cash_in) : "—";
    case "keluar":
      return entry.cash_out > 0 ? formatAmount(entry.cash_out) : "—";
    case "saldo":
      return entry.saldoSetelah == null ? "—" : formatSignedAmount(entry.saldoSetelah);
    case "bukti":
      return entry.receipt_name ?? entry.receipt_path ?? entry.receipt_url ?? "Tidak ada bukti";
    case "aksi":
      return entry.status === "Dibatalkan" ? "Dibatalkan" : "Detail / ubah / batalkan";
  }
}

const CashBookGrid = forwardRef<CashBookGridHandle, CashBookGridProps>(function CashBookGrid(
  {
    entries,
    ledgerCount,
    categories,
    divisions,
    units,
    filters,
    totals,
    currentBalance,
    lowBalance,
    canInput,
    canEdit,
    hasActiveFilter,
    onSaved,
    onResetFilters,
    onOpenReceipt,
    onOpenDetail,
    onVoid,
    onEditingChange,
    notify,
  },
  ref,
) {
  const { user } = useAuth();
  const isMobile = useMediaQuery("(max-width: 1023px)");
  const rootRef = useRef<HTMLDivElement>(null);
  const mobileFormRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const newRowRef = useRef<HTMLTableRowElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingFocusRef = useRef<GridField | null>(null);

  const [editing, setEditing] = useState<EditingState | null>(null);
  const [fieldErrors, setFieldErrors] = useState<GridFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeCell, setActiveCell] = useState<ActiveCell | null>(null);

  const topUpCategory = useMemo(() => findTopUpCategory(categories), [categories]);
  const resolvedTopUpCategory = useMemo(() => {
    if (topUpCategory) return topUpCategory;
    if (
      editing?.mode === "edit" &&
      editing.original &&
      Number(editing.original.cash_in) > 0
    ) {
      return (
        categories.find(
          (category) => category.id === editing.original?.category_id,
        ) ?? null
      );
    }
    return null;
  }, [categories, editing, topUpCategory]);
  const incomeCategoryId = resolvedTopUpCategory?.id ?? null;

  const expenseCategories = useMemo(() => {
    const editingCategoryId =
      editing?.mode === "edit" ? editing.original?.category_id : undefined;
    return [...categories]
      .filter(
        (category) =>
          category.type !== "income" &&
          category.grup !== PETTY_CASH_TOPUP_GROUP &&
          (category.status === "Aktif" || category.id === editingCategoryId),
      )
      .sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama, "id"));
  }, [categories, editing]);

  const divisionOptions = useMemo(() => {
    const editingDivisionId = editing?.original?.bagian_id;
    return [...divisions]
      .filter(
        (division) =>
          division.status === "Aktif" || division.id === editingDivisionId,
      )
      .sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama, "id"));
  }, [divisions, editing]);

  const unitOptions = useMemo(() => {
    const editingUnit =
      editing?.mode === "edit" ? editing.original?.unit?.trim() ?? "" : "";
    return buildUnitSelectOptions(units, editingUnit);
  }, [editing, units]);

  const editingKey = editing
    ? editing.mode === "edit" && editing.entryId != null
      ? String(editing.entryId)
      : "new"
    : null;
  const editingIdentity = editing
    ? editing.mode === "edit"
      ? `edit:${editing.entryId}`
      : "create"
    : null;

  const focusField = useCallback((field: GridField, reveal = false) => {
    const target =
      rootRef.current?.querySelector<HTMLElement>(`[data-grid-field="${field}"]`) ??
      mobileFormRef.current?.querySelector<HTMLElement>(
        `[data-grid-field="${field}"]`,
      );
    if (!target) return;
    target.focus({ preventScroll: true });

    if (mobileFormRef.current?.contains(target)) {
      if (reveal) target.scrollIntoView({ block: "center", inline: "nearest" });
      return;
    }

    if (!reveal) return;
    const scroller = scrollRef.current;
    const cell = target.closest("td");
    if (!scroller || !cell) return;

    const cellRect = cell.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    const stickyLeft = 42;
    const stickyHeader = 52;
    const stickyFooter = 36;

    if (cellRect.left < scrollerRect.left + stickyLeft) {
      scroller.scrollLeft -= scrollerRect.left + stickyLeft - cellRect.left;
    } else if (cellRect.right > scrollerRect.right) {
      scroller.scrollLeft += cellRect.right - scrollerRect.right;
    }

    if (cellRect.top < scrollerRect.top + stickyHeader) {
      scroller.scrollTop -= scrollerRect.top + stickyHeader - cellRect.top;
    } else if (cellRect.bottom > scrollerRect.bottom - stickyFooter) {
      scroller.scrollTop += cellRect.bottom - (scrollerRect.bottom - stickyFooter);
    }
  }, []);

  useEffect(() => {
    if (!editingIdentity) return;
    const frame = window.requestAnimationFrame(() => {
      const field = pendingFocusRef.current ?? "tanggal";
      pendingFocusRef.current = null;

      if (editingIdentity === "create" && scrollRef.current) {
        scrollRef.current.scrollTop = 0;
        scrollRef.current.scrollLeft = 0;
        focusField(field);
        return;
      }

      if (editingIdentity.startsWith("edit:") && scrollRef.current) {
        scrollRef.current.scrollLeft = 0;
      }
      focusField(field, true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editingIdentity, focusField]);

  const clearErrors = useCallback((...keys: (keyof GridFieldErrors)[]) => {
    if (keys.length === 0) return;
    setFieldErrors((previous) => {
      if (!keys.some((key) => previous[key])) return previous;
      const next = { ...previous };
      for (const key of keys) delete next[key];
      return next;
    });
    setFormError(null);
  }, []);

  const startCreate = useCallback(() => {
    if (!canInput || saving) return;
    if (editing) {
      if (editing.mode === "create") {
        pendingFocusRef.current = "tanggal";
        focusField("tanggal", true);
      } else {
        notify(
          "error",
          "Masih Ada Baris Diedit",
          "Simpan atau batalkan koreksi transaksi sebelum menambah baris baru.",
        );
      }
      return;
    }
    pendingFocusRef.current = "tanggal";
    setFieldErrors({});
    setFormError(null);
    setActiveCell({ rowKey: "new", column: "tanggal" });
    setEditing({
      mode: "create",
      draft: isMobile ? { ...emptyDraft(), direction: "expense" } : emptyDraft(),
    });
    onEditingChange?.(true);
  }, [canInput, editing, focusField, isMobile, notify, onEditingChange, saving]);

  const startEdit = useCallback(
    (entry: LedgerEntry) => {
      if (!canEdit || saving || entry.status !== "Aktif") return;
      if (editing) {
        if (editing.mode === "edit" && editing.entryId === entry.id) {
          pendingFocusRef.current = "tanggal";
          focusField("tanggal", true);
        } else {
          notify(
            "error",
            "Masih Ada Baris Diedit",
            "Simpan atau batalkan baris yang sedang diedit terlebih dahulu.",
          );
        }
        return;
      }
      pendingFocusRef.current = "tanggal";
      setFieldErrors({});
      setFormError(null);
      setActiveCell({ rowKey: String(entry.id), column: "tanggal" });
      setEditing({
        mode: "edit",
        entryId: entry.id,
        original: entry,
        draft: {
          tanggal: entry.tanggal,
          divisionId: entry.bagian_id ? String(entry.bagian_id) : "",
          categoryId: String(entry.category_id),
          unit: entry.unit?.trim() ?? "",
          keterangan: entry.keterangan,
          amountIn: Number(entry.cash_in) || 0,
          amountOut: Number(entry.cash_out) || 0,
          direction: Number(entry.cash_in) > 0 ? "income" : "expense",
          file: null,
        },
      });
      onEditingChange?.(true);
    },
    [canEdit, editing, focusField, notify, onEditingChange, saving],
  );

  useImperativeHandle(
    ref,
    () => ({
      startCreate,
      isEditing: () => editing !== null,
    }),
    [editing, startCreate],
  );

  const cancelEdit = useCallback(() => {
    if (saving) return;
    setEditing(null);
    setFieldErrors({});
    setFormError(null);
    setActiveCell(null);
    onEditingChange?.(false);
  }, [onEditingChange, saving]);

  const updateDraft = useCallback(
    (updater: (draft: EntryDraft) => EntryDraft, clear?: (keyof GridFieldErrors)[]) => {
      setEditing((current) => {
        if (!current) return current;
        return { ...current, draft: updater(current.draft) };
      });
      if (clear && clear.length > 0) clearErrors(...clear);
      else setFormError(null);
    },
    [clearErrors],
  );

  const handleAmountIn = useCallback(
    (next: number) => {
      updateDraft((draft) => {
        if (next > 0) {
          return {
            ...draft,
            amountIn: next,
            amountOut: 0,
            direction: "income",
            categoryId: incomeCategoryId != null ? String(incomeCategoryId) : "",
            divisionId: "",
          };
        }
        if (draft.direction === "income") {
          return {
            ...draft,
            amountIn: 0,
            direction: null,
            categoryId: "",
          };
        }
        return { ...draft, amountIn: 0 };
      }, ["amount", "category", "division"]);
    },
    [incomeCategoryId, updateDraft],
  );

  const handleAmountOut = useCallback(
    (next: number) => {
      updateDraft((draft) => {
        if (next > 0) {
          return {
            ...draft,
            amountOut: next,
            amountIn: 0,
            direction: "expense",
            categoryId:
              draft.categoryId === String(incomeCategoryId)
                ? ""
                : draft.categoryId,
          };
        }
        if (draft.direction === "expense") {
          return { ...draft, amountOut: 0, direction: null };
        }
        return { ...draft, amountOut: 0 };
      }, ["amount"]);
    },
    [incomeCategoryId, updateDraft],
  );

  const handleCategoryChange = useCallback(
    (value: string) => {
      const isTopUp =
        incomeCategoryId != null && value === String(incomeCategoryId);
      updateDraft(
        (draft) => {
          if (!value) {
            return {
              ...draft,
              categoryId: "",
              direction: draft.amountOut > 0 ? "expense" : null,
            };
          }
          if (isTopUp) {
            return {
              ...draft,
              categoryId: value,
              direction: "income",
              divisionId: "",
              amountOut: 0,
            };
          }
          return {
            ...draft,
            categoryId: value,
            direction: "expense",
            amountIn: 0,
            amountOut: draft.direction === "income" ? 0 : draft.amountOut,
          };
        },
        isTopUp ? ["category", "division", "amount"] : ["category", "amount"],
      );
    },
    [incomeCategoryId, updateDraft],
  );

  const handleDivisionChange = useCallback(
    (value: string) => {
      updateDraft(
        (draft) => ({
          ...draft,
          divisionId: value,
          direction: value ? "expense" : draft.amountOut > 0 ? "expense" : null,
        }),
        ["division"],
      );
    },
    [updateDraft],
  );

  const handleUnitChange = useCallback(
    (value: string) => {
      updateDraft((draft) => ({ ...draft, unit: value }));
    },
    [updateDraft],
  );

  const handleMobileDateChange = useCallback(
    (value: string) => {
      updateDraft((draft) => ({ ...draft, tanggal: value }), ["tanggal"]);
    },
    [updateDraft],
  );

  const handleMobileCategoryChange = useCallback(
    (value: string) => {
      updateDraft(
        (draft) => ({
          ...draft,
          categoryId: value,
          direction: draft.direction ?? "expense",
        }),
        ["category"],
      );
    },
    [updateDraft],
  );

  const handleMobileDivisionChange = useCallback(
    (value: string) => {
      updateDraft(
        (draft) => ({
          ...draft,
          divisionId: value,
          direction: "expense",
        }),
        ["division"],
      );
    },
    [updateDraft],
  );

  const handleMobileKeteranganChange = useCallback(
    (value: string) => {
      updateDraft((draft) => ({ ...draft, keterangan: value }), ["keterangan"]);
    },
    [updateDraft],
  );

  const handleMobileDirectionChange = useCallback(
    (direction: "expense" | "income") => {
      updateDraft(
        (draft) => {
          if (direction === "income") {
            return {
              ...draft,
              direction: "income",
              categoryId:
                incomeCategoryId != null ? String(incomeCategoryId) : "",
              amountIn: draft.amountIn > 0 ? draft.amountIn : draft.amountOut,
              amountOut: 0,
              divisionId: "",
            };
          }
          return {
            ...draft,
            direction: "expense",
            categoryId:
              draft.categoryId === String(incomeCategoryId)
                ? ""
                : draft.categoryId,
            amountOut: draft.amountOut > 0 ? draft.amountOut : draft.amountIn,
            amountIn: 0,
          };
        },
        direction === "income"
          ? ["amount", "category", "division"]
          : ["amount"],
      );
    },
    [incomeCategoryId, updateDraft],
  );

  const handleMobileAmountChange = useCallback(
    (next: number) => {
      updateDraft((draft) => {
        if (draft.direction === "income") {
          return { ...draft, amountIn: next, amountOut: 0 };
        }
        return {
          ...draft,
          direction: "expense",
          amountOut: next,
          amountIn: 0,
        };
      }, ["amount"]);
    },
    [updateDraft],
  );

  const handleMobileRemoveReceipt = useCallback(() => {
    updateDraft((draft) => ({ ...draft, file: null }), ["receipt"]);
  }, [updateDraft]);

  const pickReceipt = (file: File | null) => {
    if (!file) return;
    const receiptError = validateReceiptFile(file);
    if (receiptError) {
      setFieldErrors((previous) => ({ ...previous, receipt: receiptError }));
      setFormError(receiptError);
      return;
    }
    updateDraft((draft) => ({ ...draft, file }), ["receipt"]);
  };

  const editingErrorText = useMemo(() => {
    if (formError) return formError;
    return (
      fieldErrors.tanggal ??
      fieldErrors.amount ??
      fieldErrors.category ??
      fieldErrors.division ??
      fieldErrors.keterangan ??
      fieldErrors.receipt ??
      null
    );
  }, [fieldErrors, formError]);

  const handleSave = async () => {
    if (!editing || saving) return;
    setFormError(null);

    const draft = editing.draft;
    const isIncome = draft.direction === "income";

    if (isIncome && !resolvedTopUpCategory) {
      const message = "Kategori TOP-UP belum tersedia. Aktifkan di sheet Kategori.";
      setFieldErrors({ category: message });
      setFormError(message);
      return;
    }

    if (draft.file) {
      const receiptError = validateReceiptFile(draft.file);
      if (receiptError) {
        setFieldErrors((previous) => ({ ...previous, receipt: receiptError }));
        setFormError(receiptError);
        return;
      }
    }

    const transactionDraft: TransactionDraft = {
      type: isIncome ? "income" : "expense",
      tanggal: draft.tanggal,
      categoryId: isIncome
        ? resolvedTopUpCategory?.id ?? null
        : draft.categoryId
          ? Number(draft.categoryId)
          : null,
      divisionId:
        isIncome || !draft.divisionId ? null : Number(draft.divisionId),
      amount: isIncome ? draft.amountIn : draft.amountOut,
      keterangan: draft.keterangan,
      unit: draft.unit,
    };

    const nextErrors = getTransactionDraftErrors(transactionDraft);
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError("Lengkapi sel yang ditandai sebelum menyimpan.");
      const firstField: GridField | null = nextErrors.tanggal
        ? "tanggal"
        : nextErrors.amount
          ? draft.direction === "income"
            ? "masuk"
            : draft.direction === "expense"
              ? "keluar"
              : isMobile
                ? "keluar"
                : "masuk"
          : nextErrors.category
            ? "kategori"
            : nextErrors.division
              ? "divisi"
              : nextErrors.keterangan
                ? "keterangan"
                : null;
      if (firstField) {
        window.requestAnimationFrame(() => focusField(firstField, true));
      }
      return;
    }

    setSaving(true);
    setFieldErrors({});
    try {
      const wasEdit = editing.mode === "edit";
      const { data: saved } = await savePettyCashTransaction({
        transaction: wasEdit && editing.original ? editing.original : null,
        draft: transactionDraft,
        file: draft.file,
        userId: user?.id ?? null,
      });

      const category = categories.find((item) => item.id === saved.category_id);
      const division = saved.bagian_id
        ? divisions.find((item) => item.id === saved.bagian_id)
        : undefined;
      const entryForFilter: LedgerEntry = {
        ...saved,
        cash_in: Number(saved.cash_in) || 0,
        cash_out: Number(saved.cash_out) || 0,
        kategori: category ? categoryGroupLabel(category) : "Kategori tidak ditemukan",
        grupKategori: category?.grup ?? "",
        subkategori: category?.nama ?? "—",
        divisiNama: division?.nama ?? "—",
        saldoSetelah: null,
      };
      const hiddenByFilter = !entryMatchesFilters(entryForFilter, filters);

      let refreshFailed = false;
      try {
        await onSaved();
      } catch {
        refreshFailed = true;
      }

      setEditing(null);
      setActiveCell(null);
      setFormError(null);
      onEditingChange?.(false);

      if (refreshFailed) {
        notify(
          "error",
          "Tersimpan, Gagal Memuat Ulang",
          "Transaksi sudah tersimpan, tetapi daftar terbaru gagal dimuat. Muat ulang halaman.",
        );
      } else {
        notify(
          "success",
          wasEdit ? "Transaksi Diperbarui" : "Transaksi Tersimpan",
          hiddenByFilter
            ? "Baris tersimpan, tetapi tidak tampil karena filter yang aktif."
            : wasEdit
              ? "Perubahan sudah tercatat di Buku Kas."
              : "Baris baru sudah masuk ke Buku Kas.",
        );
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Gagal menyimpan transaksi.";
      setFormError(message);
      notify("error", "Gagal Menyimpan", message);
    } finally {
      setSaving(false);
    }
  };

  const handleEditingKeyDown = (event: React.KeyboardEvent<HTMLTableRowElement>) => {
    if (
      event.key === "Enter" &&
      (event.ctrlKey || event.metaKey) &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void handleSave();
      return;
    }

    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    ) {
      return;
    }

    const target = event.target as HTMLElement;
    if (
      (target.tagName !== "INPUT" && target.tagName !== "BUTTON") ||
      (target as HTMLInputElement).type === "file"
    ) {
      return;
    }
    if (!target.hasAttribute("data-grid-field")) return;
    if (target.getAttribute("aria-expanded") === "true") return;

    event.preventDefault();
    const fields = Array.from(
      rootRef.current?.querySelectorAll<HTMLElement>(
        "input[data-grid-field], button[data-grid-field]",
      ) ?? [],
    ).filter(
      (element) =>
        !(element as HTMLInputElement | HTMLButtonElement).disabled &&
        element.offsetParent !== null,
    );
    const currentIndex = fields.indexOf(target);
    const next = fields[currentIndex + 1];
    if (next) {
      focusField(next.dataset.gridField as GridField, true);
    } else {
      rootRef.current
        ?.querySelector<HTMLButtonElement>("[data-save-action]")
        ?.focus();
    }
  };

  const activeColumn = activeCell
    ? COLUMNS.find((column) => column.key === activeCell.column) ?? null
    : null;
  const activeRowIndex = activeCell
    ? entries.findIndex((entry) => String(entry.id) === activeCell.rowKey)
    : -1;
  const cellReference = activeCell
    ? activeCell.rowKey === "new"
      ? "Baris baru"
      : activeColumn && activeRowIndex >= 0
        ? `${activeColumn.letter}${activeRowIndex + 2}`
        : "A1"
    : "A1";

  let activeValue = "";
  if (activeCell && editing) {
    const isEditingRow =
      activeCell.rowKey === "new" ||
      (editing.mode === "edit" && activeCell.rowKey === editingKey);
    if (isEditingRow) {
      const draft = editing.draft;
      const isIncome = draft.direction === "income";
      const selectedCategory = categories.find(
        (category) => String(category.id) === draft.categoryId,
      );
      const selectedDivision = divisions.find(
        (division) => String(division.id) === draft.divisionId,
      );
      switch (activeCell.column) {
        case "tanggal":
          activeValue = draft.tanggal ? formatLedgerDate(draft.tanggal) : "";
          break;
        case "divisi":
          activeValue = isIncome ? "—" : selectedDivision?.nama ?? "";
          break;
        case "kategori":
          activeValue = isIncome
            ? "TOP-UP"
            : selectedCategory
              ? categoryGroupLabel(selectedCategory)
              : "";
          break;
        case "subkategori":
          activeValue = isIncome
            ? "TOP-UP"
            : selectedCategory?.nama ?? "";
          break;
        case "unit":
          activeValue = draft.unit;
          break;
        case "keterangan":
          activeValue = draft.keterangan || "—";
          break;
        case "masuk":
          activeValue =
            draft.direction === "expense" ? "—" : formatCellAmount(draft.amountIn);
          break;
        case "keluar":
          activeValue =
            draft.direction === "income" ? "—" : formatCellAmount(draft.amountOut);
          break;
        case "saldo":
          activeValue = "= Saldo sebelumnya + Uang Masuk − Uang Keluar";
          break;
        case "bukti":
          activeValue =
            draft.file?.name ??
            editing.original?.receipt_name ??
            editing.original?.receipt_path ??
            "Belum ada bukti";
          break;
        case "aksi":
          activeValue = editing.mode === "edit" ? "Koreksi transaksi" : "Baris baru";
          break;
      }
    }
  }
  if (!activeValue && activeCell && !editing) {
    const entry = entries.find((item) => String(item.id) === activeCell.rowKey);
    if (entry) activeValue = cellTextForEntry(entry, activeCell.column);
  }

  const setCellActive = (rowKey: string, column: ColumnKey) => {
    setActiveCell({ rowKey, column });
  };

  const selectCell = (entry: LedgerEntry, column: ColumnKey) => {
    setCellActive(String(entry.id), column);
  };

  const showEmptyNotice =
    entries.length === 0 &&
    editing?.mode !== "create" &&
    (ledgerCount > 0 || !canInput);
  const fillerCount = Math.max(
    0,
    24 -
      entries.length -
      (editing?.mode === "create" ? 1 : 0) -
      (showEmptyNotice ? 1 : 0),
  );
  const fillerStart = showEmptyNotice ? 3 : entries.length + 2;

  const renderEditingRow = (displayIndex: number | null) => {
    if (!editing) return null;
    const draft = editing.draft;
    const isIncome = draft.direction === "income";
    const isExpense = draft.direction === "expense";
    const categoryLocked = isIncome && draft.amountIn > 0;
    const rowKey = editingKey ?? "new";
    const selectedCategory = categories.find(
      (category) => String(category.id) === draft.categoryId,
    );
    const receiptLabel = draft.file
      ? draft.file.name
      : editing.original?.receipt_name ??
        editing.original?.receipt_path ??
        null;

    return (
      <Fragment key={`editing-wrap-${rowKey}`}>
        <tr
          ref={editing.mode === "create" ? newRowRef : undefined}
          onKeyDown={handleEditingKeyDown}
          className="h-9 bg-primary/[0.025]"
        >
          <th className={cn(ROW_GUTTER, "text-primary")}>
            {displayIndex == null ? (
              <Plus className="mx-auto h-3 w-3" />
            ) : (
              displayIndex + 2
            )}
          </th>

          <td className={cn(GRID_LINE, "p-0", activeCell?.rowKey === rowKey && activeCell.column === "tanggal" && "ring-2 ring-inset ring-primary")}>
            <SheetDatePicker
              variant="cell"
              dataGridField="tanggal"
              value={draft.tanggal}
              maxDate="2099-12-31"
              disabled={saving}
              hasError={Boolean(fieldErrors.tanggal)}
              ariaLabel="Tanggal transaksi"
              onFocus={() => setCellActive(rowKey, "tanggal")}
              onChange={(value) =>
                updateDraft(
                  (current) => ({ ...current, tanggal: value }),
                  ["tanggal"],
                )
              }
              className={cn(fieldErrors.tanggal && ERROR_CELL)}
            />
          </td>

          <td
            className={cn(
              GRID_LINE,
              "relative p-0",
              categoryLocked && "bg-success/[0.04]",
              fieldErrors.category && "bg-danger/[0.055]",
              activeCell?.rowKey === rowKey && activeCell.column === "kategori" && "ring-2 ring-inset ring-primary",
            )}
            onClick={() => setCellActive(rowKey, "kategori")}
          >
            {categoryLocked ? (
              <span className="flex h-9 items-center px-2.5 text-[10.5px] font-bold text-success">
                TOP-UP
              </span>
            ) : (
              <SheetSelect
                variant="cell"
                dataGridField="kategori"
                value={draft.categoryId}
                disabled={saving}
                hasError={Boolean(fieldErrors.category)}
                ariaLabel="Kategori"
                placeholder="Pilih kategori…"
                triggerTextClassName={cn(
                  "font-semibold text-foreground",
                  isIncome && "text-success",
                )}
                onFocus={() => setCellActive(rowKey, "kategori")}
                onChange={handleCategoryChange}
                options={[
                  { value: "", label: "Pilih kategori…" },
                  ...(resolvedTopUpCategory
                    ? [{
                        value: String(resolvedTopUpCategory.id),
                        label: "TOP-UP (Uang Masuk)",
                        shortLabel: "TOP-UP",
                      }]
                    : []),
                  ...expenseCategories.map((category) => ({
                    value: String(category.id),
                    label: category.nama,
                    shortLabel:
                      category.grup === "KATEGORI 1"
                        ? `KAT. ${category.subgrup ?? "1"}`
                        : categoryGroupLabel(category),
                    description: categoryGroupLabel(category),
                    color: category.color,
                  })),
                ]}
              />
            )}
          </td>

          <td
            className={cn(
              GRID_LINE,
              "px-2.5 text-[10.5px] text-foreground/75",
              activeCell?.rowKey === rowKey && activeCell.column === "subkategori" && "ring-2 ring-inset ring-primary",
            )}
            title={
              isIncome
                ? resolvedTopUpCategory?.nama ?? "TOP-UP"
                : selectedCategory?.nama ?? undefined
            }
            onClick={() => setCellActive(rowKey, "subkategori")}
          >
            <span className="line-clamp-2 leading-tight">
              {isIncome
                ? resolvedTopUpCategory?.nama ?? "TOP-UP"
                : selectedCategory?.nama ?? "—"}
            </span>
          </td>

          <td
            className={cn(
              GRID_LINE,
              "relative p-0",
              isIncome && "bg-muted/20",
              fieldErrors.division && "bg-danger/[0.055]",
              activeCell?.rowKey === rowKey && activeCell.column === "divisi" && "ring-2 ring-inset ring-primary",
            )}
            onClick={() => setCellActive(rowKey, "divisi")}
          >
            {isIncome ? (
              <span className="flex h-9 items-center px-2.5 text-[11px] text-muted-foreground">
                —
              </span>
            ) : (
              <SheetSelect
                variant="cell"
                dataGridField="divisi"
                value={draft.divisionId}
                disabled={saving}
                hasError={Boolean(fieldErrors.division)}
                ariaLabel="Divisi"
                placeholder="Pilih divisi…"
                onFocus={() => setCellActive(rowKey, "divisi")}
                onChange={handleDivisionChange}
                options={[
                  { value: "", label: "Pilih divisi…" },
                  ...divisionOptions.map((division) => ({
                    value: String(division.id),
                    label: division.nama,
                  })),
                ]}
              />
            )}
          </td>

          <td
            className={cn(
              GRID_LINE,
              "relative p-0",
              activeCell?.rowKey === rowKey && activeCell.column === "unit" && "ring-2 ring-inset ring-primary",
            )}
            onClick={() => setCellActive(rowKey, "unit")}
          >
            <SheetSelect
              variant="cell"
              dataGridField="unit"
              value={draft.unit}
              disabled={saving}
              ariaLabel="UNIT"
              placeholder="Pilih unit…"
              onFocus={() => setCellActive(rowKey, "unit")}
              onChange={handleUnitChange}
              options={unitOptions}
            />
          </td>

          <td
            className={cn(
              GRID_LINE,
              "p-0",
              fieldErrors.keterangan && "bg-danger/[0.055]",
              activeCell?.rowKey === rowKey && activeCell.column === "keterangan" && "ring-2 ring-inset ring-primary",
            )}
          >
            <input
              type="text"
              data-grid-field="keterangan"
              value={draft.keterangan}
              disabled={saving}
              maxLength={500}
              placeholder="Keterangan (opsional)…"
              aria-label="Keterangan"
              aria-invalid={Boolean(fieldErrors.keterangan)}
              onFocus={() => setCellActive(rowKey, "keterangan")}
              onClick={() => setCellActive(rowKey, "keterangan")}
              onChange={(event) =>
                updateDraft(
                  (current) => ({ ...current, keterangan: event.target.value }),
                  ["keterangan"],
                )
              }
              className={cn(
                EDIT_INPUT,
                "placeholder:text-muted-foreground/55",
                fieldErrors.keterangan && ERROR_CELL,
              )}
            />
          </td>

          <td
            className={cn(
              GRID_LINE,
              "p-0",
              isExpense && "bg-muted/30",
              fieldErrors.amount && !isExpense && "bg-danger/[0.055]",
              activeCell?.rowKey === rowKey && activeCell.column === "masuk" && "ring-2 ring-inset ring-primary",
            )}
            onClick={() => setCellActive(rowKey, "masuk")}
          >
            {isExpense ? (
              <span className="flex h-9 items-center justify-end px-2.5 font-mono text-[11px] text-muted-foreground">
                —
              </span>
            ) : (
              <AmountCellInput
                data-grid-field="masuk"
                value={draft.amountIn}
                disabled={saving}
                placeholder="0"
                aria-label="Uang masuk (top-up)"
                aria-invalid={Boolean(fieldErrors.amount)}
                onValueChange={handleAmountIn}
                onFocus={() => setCellActive(rowKey, "masuk")}
                className={cn(fieldErrors.amount && ERROR_CELL)}
              />
            )}
          </td>

          <td
            className={cn(
              GRID_LINE,
              "p-0",
              isIncome && "bg-muted/30",
              fieldErrors.amount && !isIncome && "bg-danger/[0.055]",
              activeCell?.rowKey === rowKey && activeCell.column === "keluar" && "ring-2 ring-inset ring-primary",
            )}
            onClick={() => setCellActive(rowKey, "keluar")}
          >
            {isIncome ? (
              <span className="flex h-9 items-center justify-end px-2.5 font-mono text-[11px] text-muted-foreground">
                —
              </span>
            ) : (
              <AmountCellInput
                data-grid-field="keluar"
                value={draft.amountOut}
                disabled={saving}
                placeholder="0"
                aria-label="Uang keluar (pengeluaran)"
                aria-invalid={Boolean(fieldErrors.amount)}
                onValueChange={handleAmountOut}
                onFocus={() => setCellActive(rowKey, "keluar")}
                className={cn(fieldErrors.amount && ERROR_CELL)}
              />
            )}
          </td>

          <td
            className={cn(
              GRID_LINE,
              "px-2.5 text-right font-mono text-[10px] italic text-muted-foreground",
              activeCell?.rowKey === rowKey && activeCell.column === "saldo" && "ring-2 ring-inset ring-primary",
            )}
            title="Saldo dihitung otomatis setelah transaksi disimpan"
            onClick={() => setCellActive(rowKey, "saldo")}
          >
            otomatis
          </td>

          <td
            className={cn(
              GRID_LINE,
              "p-0 text-center",
              fieldErrors.receipt && "bg-danger/[0.055]",
              activeCell?.rowKey === rowKey && activeCell.column === "bukti" && "ring-2 ring-inset ring-primary",
            )}
            onClick={() => setCellActive(rowKey, "bukti")}
          >
            <div className="flex h-9 items-center justify-center gap-0.5">
              <button
                type="button"
                data-grid-field="bukti"
                disabled={saving}
                onClick={(event) => {
                  event.stopPropagation();
                  fileInputRef.current?.click();
                }}
                title={
                  receiptLabel
                    ? `Bukti: ${receiptLabel}. Klik untuk ${draft.file ? "mengganti" : editing.original?.receipt_path ? "mengganti bukti tersimpan" : "memilih bukti"}.`
                    : "Lampirkan bukti (JPG, PNG, WEBP, PDF · maks. 5 MB)"
                }
                aria-label="Pilih bukti transaksi"
                className={cn(
                  "inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-primary/10",
                  fieldErrors.receipt
                    ? "text-danger"
                    : receiptLabel
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-primary",
                )}
              >
                <Paperclip className="h-3.5 w-3.5" />
              </button>
              {draft.file && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={(event) => {
                    event.stopPropagation();
                    updateDraft((current) => ({ ...current, file: null }), ["receipt"]);
                  }}
                  title={`Batalkan lampiran ${draft.file.name}`}
                  aria-label="Batalkan lampiran bukti baru"
                  className="inline-flex h-6 w-5 items-center justify-center rounded text-muted-foreground hover:bg-danger/10 hover:text-danger"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </td>

          <td className="border-b border-slate-300 p-0 dark:border-slate-700">
            <div className="flex h-9 items-center justify-center gap-0.5 px-1">
              <button
                type="button"
                data-save-action
                disabled={saving}
                onClick={(event) => {
                  event.stopPropagation();
                  void handleSave();
                }}
                title="Simpan transaksi (Ctrl+Enter)"
                aria-label="Simpan transaksi"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-success/10 text-success transition-colors hover:bg-success/20 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={(event) => {
                  event.stopPropagation();
                  cancelEdit();
                }}
                title="Batalkan pengisian baris"
                aria-label="Batalkan pengisian baris"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </td>
        </tr>
      </Fragment>
    );
  };

  return (
    <div ref={rootRef} className="bg-card text-foreground">
      <input
        ref={fileInputRef}
        type="file"
        accept={PETTY_CASH_RECEIPT_ACCEPT}
        className="sr-only"
        onChange={(event) => {
          pickReceipt(event.target.files?.[0] ?? null);
          event.target.value = "";
        }}
      />

      {isMobile ? (
        <>
          <MobileCashBookList
            entries={entries}
            ledgerCount={ledgerCount}
            totals={totals}
            currentBalance={currentBalance}
            lowBalance={lowBalance}
            canInput={canInput}
            canEdit={canEdit}
            hasActiveFilter={hasActiveFilter}
            onStartCreate={startCreate}
            onResetFilters={onResetFilters}
            onOpenReceipt={onOpenReceipt}
            onOpenDetail={onOpenDetail}
            onEdit={startEdit}
            onVoid={onVoid}
          />
          {editing && (
            <MobileCashBookEditor
              mode={editing.mode}
              draft={editing.draft}
              original={editing.original}
              errors={fieldErrors}
              formError={formError}
              saving={saving}
              resolvedTopUpCategory={resolvedTopUpCategory}
              expenseCategories={expenseCategories}
              divisionOptions={divisionOptions}
              unitOptions={unitOptions}
              onClose={cancelEdit}
              onSave={() => void handleSave()}
              onDateChange={handleMobileDateChange}
              onDirectionChange={handleMobileDirectionChange}
              onCategoryChange={handleMobileCategoryChange}
              onDivisionChange={handleMobileDivisionChange}
              onUnitChange={handleUnitChange}
              onKeteranganChange={handleMobileKeteranganChange}
              onAmountChange={handleMobileAmountChange}
              onPickReceipt={() => fileInputRef.current?.click()}
              onRemoveReceipt={handleMobileRemoveReceipt}
              formRef={mobileFormRef}
            />
          )}
        </>
      ) : (
        <>
      {/* Formula bar */}
      <div className="flex items-stretch border-b border-slate-300 bg-slate-50/80 text-[11px] dark:border-slate-700 dark:bg-slate-900/50">
        <div
          className="flex w-[88px] shrink-0 items-center justify-center border-r border-slate-300 bg-card px-2 font-mono text-[10.5px] font-semibold text-foreground dark:border-slate-700"
          aria-label="Nama sel aktif"
        >
          {cellReference}
        </div>
        <div className="flex w-8 shrink-0 items-center justify-center border-r border-slate-300 font-serif text-xs italic text-muted-foreground dark:border-slate-700">
          fx
        </div>
        <div
          className="min-w-0 flex-1 truncate px-2.5 py-1.5 font-mono text-[10.5px] text-muted-foreground"
          title={activeValue || undefined}
        >
          {activeValue ||
            (editing
              ? "Enter = pindah sel berikutnya · Ctrl+Enter = simpan · tombol ✓ / ✕ di kolom Aksi"
              : "Klik sel untuk melihat nilainya. Pilih + Baris baru untuk mulai mencatat.")}
        </div>
        {editing && (
          <div className="hidden shrink-0 items-center border-l border-slate-300 px-2 text-[10px] font-medium text-primary sm:flex dark:border-slate-700">
            {saving ? "Menyimpan…" : "Sedang mengisi"}
          </div>
        )}
      </div>

      {editingErrorText && (
        <div
          role="alert"
          className="flex items-center gap-1.5 border-b border-danger/30 bg-danger/[0.08] px-3 py-1.5 text-[11px] font-medium text-danger"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{editingErrorText}</span>
        </div>
      )}

      <div
        ref={scrollRef}
        className="h-[calc(100dvh-11rem)] max-h-[920px] min-h-[640px] overflow-auto overscroll-contain bg-card"
      >
        <table className="w-full min-w-[1240px] table-fixed border-separate border-spacing-0 text-left">
          <colgroup>
            <col className="w-[42px]" />
            {COLUMNS.map((column) => (
              <col key={column.key} className={column.widthClass || undefined} />
            ))}
          </colgroup>

          <thead className="sticky top-0 z-30">
            <tr className="h-[21px] text-[9px] font-semibold text-slate-500 dark:text-slate-400">
              <th
                className={cn(
                  "sticky left-0 z-40 border-b border-r border-slate-300 bg-slate-200/90 p-0 dark:border-slate-700 dark:bg-slate-800",
                )}
                aria-label="Sudut lembar kerja"
              >
                <span className="mx-auto block h-0 w-0 border-l-[6px] border-t-[6px] border-l-transparent border-t-slate-400 dark:border-t-slate-500" />
              </th>
              {COLUMNS.map((column) => {
                const isActive = activeCell?.column === column.key;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      HEADER_CELL,
                      "text-center font-mono text-[9px] font-semibold",
                      isActive && "bg-primary/10 text-primary dark:bg-primary/15",
                    )}
                  >
                    {column.letter}
                  </th>
                );
              })}
            </tr>
            <tr className="h-[31px] text-[10px] font-bold uppercase tracking-[0.06em]">
              <th
                className={cn(
                  "sticky left-0 z-40 border-b border-r border-slate-300 bg-slate-100 text-center font-mono text-[10px] font-normal text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400",
                )}
              >
                1
              </th>
              {COLUMNS.map((column) => {
                const isActive = activeCell?.column === column.key;
                const alignClass =
                  column.align === "right"
                    ? "text-right"
                    : column.align === "center"
                      ? "text-center"
                      : "text-left";
                return (
                  <th
                    key={column.key}
                    scope="col"
                    title={column.label}
                    className={cn(
                      HEADER_CELL,
                      "px-2.5 py-1 text-[9.5px] font-bold leading-tight",
                      alignClass,
                      isActive && "bg-primary/[0.08] text-primary dark:bg-primary/15",
                    )}
                  >
                    {column.label}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {editing?.mode === "create" && renderEditingRow(null)}

            {!editing && canInput && (
              <tr className="h-9">
                <th className={cn(ROW_GUTTER, "text-primary")}>
                  <Plus className="mx-auto h-3 w-3" />
                </th>
                <td
                  colSpan={COLUMNS.length}
                  className="border-b border-r border-slate-300 bg-card p-0 dark:border-slate-700"
                >
                  <button
                    type="button"
                    onClick={startCreate}
                    className="group flex h-9 w-full items-center gap-2 px-3 text-left text-[11px] text-muted-foreground transition-colors hover:bg-primary/[0.035] hover:text-primary focus-visible:bg-primary/[0.05] focus-visible:outline-none"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="font-medium">Tambah transaksi di baris ini</span>
                    <span className="ml-auto hidden text-[10px] text-muted-foreground/80 group-hover:text-primary/75 sm:inline">
                      Klik untuk mulai mengetik
                    </span>
                  </button>
                </td>
              </tr>
            )}

            {entries.map((entry, index) => {
              if (
                editing?.mode === "edit" &&
                editing.entryId === entry.id
              ) {
                return renderEditingRow(index);
              }

              const isVoid = entry.status === "Dibatalkan";
              const isIncome = entry.cash_in > 0;
              const hasReceipt = Boolean(entry.receipt_path || entry.receipt_url);
              const rowKey = String(entry.id);
              const isRowActive = activeCell?.rowKey === rowKey;
              const rowDisabledWhileEditing = editing !== null && !isRowActive;
              const entryLabel =
                entry.keterangan.trim() ||
                `${entry.subkategori} ${formatLedgerDate(entry.tanggal)}`;

              const selectableCell = (column: ColumnKey) => ({
                onClick: () => selectCell(entry, column),
                className: cn(
                  GRID_LINE,
                  "cursor-cell",
                  isRowActive && activeCell?.column === column && "ring-2 ring-inset ring-primary",
                ),
              });

              return (
                <tr
                  key={entry.id}
                  onDoubleClick={(event) => {
                    if ((event.target as HTMLElement).closest("button")) return;
                    if (canEdit && !isVoid) startEdit(entry);
                    else onOpenDetail(entry);
                  }}
                  className={cn(
                    "h-9 align-middle text-[11px]",
                    isVoid
                      ? "bg-muted/25 text-muted-foreground"
                      : "bg-card text-foreground hover:bg-primary/[0.025]",
                  )}
                >
                  <th
                    className={cn(
                      ROW_GUTTER,
                      "font-normal",
                      isRowActive && "bg-primary/10 text-primary",
                    )}
                  >
                    {index + 2}
                  </th>

                  <td
                    {...selectableCell("tanggal")}
                    className={cn(
                      selectableCell("tanggal").className,
                      "whitespace-nowrap px-2.5 font-mono text-[10.5px] text-muted-foreground",
                    )}
                  >
                    {formatLedgerDate(entry.tanggal)}
                  </td>

                  <td
                    {...selectableCell("kategori")}
                    className={cn(
                      selectableCell("kategori").className,
                      "truncate px-2.5 text-[10px] font-semibold",
                    )}
                    title={entry.kategori}
                  >
                    {entry.kategori}
                  </td>

                  <td
                    {...selectableCell("subkategori")}
                    className={cn(
                      selectableCell("subkategori").className,
                      "truncate px-2.5 text-[10.5px]",
                      isVoid && "line-through",
                    )}
                    title={entry.subkategori}
                  >
                    {entry.subkategori}
                  </td>

                  <td
                    {...selectableCell("divisi")}
                    className={cn(
                      selectableCell("divisi").className,
                      "truncate px-2.5 text-[10.5px] font-medium",
                    )}
                    title={entry.divisiNama}
                  >
                    {entry.divisiNama}
                  </td>

                  <td
                    {...selectableCell("unit")}
                    className={cn(
                      selectableCell("unit").className,
                      "truncate px-2.5 text-[10.5px]",
                    )}
                    title={entry.unit ?? undefined}
                  >
                    {entry.unit || "—"}
                  </td>

                  <td
                    {...selectableCell("keterangan")}
                    title={entry.keterangan || undefined}
                    className={cn(
                      selectableCell("keterangan").className,
                      "truncate px-2.5 text-[11px]",
                    )}
                  >
                    {isVoid && (
                      <span className="mr-1.5 inline-flex rounded-sm bg-danger/10 px-1 py-0.5 align-middle text-[8px] font-bold uppercase tracking-wide text-danger">
                        Dibatalkan
                      </span>
                    )}
                    <span
                      className={cn(
                        isVoid && entry.keterangan && "line-through",
                        !entry.keterangan && "text-muted-foreground/60",
                      )}
                    >
                      {entry.keterangan || "—"}
                    </span>
                  </td>

                  <td
                    {...selectableCell("masuk")}
                    className={cn(
                      selectableCell("masuk").className,
                      "px-2.5 text-right font-mono text-[10.5px] tabular-nums",
                      isIncome && !isVoid
                        ? "font-semibold text-success"
                        : "text-muted-foreground/70",
                      isVoid && "line-through",
                    )}
                  >
                    {isIncome ? formatAmount(entry.cash_in) : "—"}
                  </td>

                  <td
                    {...selectableCell("keluar")}
                    className={cn(
                      selectableCell("keluar").className,
                      "px-2.5 text-right font-mono text-[10.5px] tabular-nums",
                      !isIncome && !isVoid
                        ? "font-semibold text-danger"
                        : "text-muted-foreground/70",
                      isVoid && "line-through",
                    )}
                  >
                    {!isIncome ? formatAmount(entry.cash_out) : "—"}
                  </td>

                  <td
                    {...selectableCell("saldo")}
                    className={cn(
                      selectableCell("saldo").className,
                      "px-2.5 text-right font-mono text-[10.5px] font-semibold tabular-nums",
                      entry.saldoSetelah != null && entry.saldoSetelah < 0
                        ? "text-danger"
                        : "text-foreground",
                      isVoid && "text-muted-foreground",
                    )}
                  >
                    {entry.saldoSetelah == null
                      ? "—"
                      : formatSignedAmount(entry.saldoSetelah)}
                  </td>

                  <td
                    {...selectableCell("bukti")}
                    className={cn(
                      selectableCell("bukti").className,
                      "px-1 text-center",
                    )}
                  >
                    {hasReceipt ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void onOpenReceipt(entry);
                        }}
                        title={`Lihat bukti${entry.receipt_name ? `: ${entry.receipt_name}` : ""}`}
                        aria-label={`Lihat bukti transaksi ${entryLabel}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-primary transition-colors hover:bg-primary/10"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <span className="text-muted-foreground/55">—</span>
                    )}
                  </td>

                  <td
                    {...selectableCell("aksi")}
                    className="px-1 text-center"
                  >
                    <div className="flex items-center justify-center gap-0.5">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenDetail(entry);
                        }}
                        title="Detail transaksi"
                        aria-label={`Detail transaksi ${entryLabel}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      {canEdit && !isVoid && (
                        <>
                          <button
                            type="button"
                            disabled={rowDisabledWhileEditing}
                            onClick={(event) => {
                              event.stopPropagation();
                              startEdit(entry);
                            }}
                            title="Ubah transaksi di baris ini"
                            aria-label={`Ubah transaksi ${entryLabel}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={rowDisabledWhileEditing}
                            onClick={(event) => {
                              event.stopPropagation();
                              onVoid(entry);
                            }}
                            title="Batalkan transaksi"
                            aria-label={`Batalkan transaksi ${entryLabel}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}

            {showEmptyNotice && (
              <tr>
                <th className={cn(ROW_GUTTER, "font-normal")}>2</th>
                <td
                  colSpan={COLUMNS.length}
                  className="border-b border-r border-slate-300 bg-card px-4 py-4 text-center text-[11px] text-muted-foreground dark:border-slate-700"
                >
                  {ledgerCount === 0 ? (
                    "Buku Kas masih kosong."
                  ) : (
                    <span className="inline-flex flex-wrap items-center justify-center gap-2">
                      <Search className="h-3.5 w-3.5" />
                      Tidak ada transaksi yang cocok dengan filter.
                      {hasActiveFilter && (
                        <button
                          type="button"
                          onClick={onResetFilters}
                          className="font-semibold text-primary underline-offset-2 hover:underline"
                        >
                          Reset filter
                        </button>
                      )}
                    </span>
                  )}
                </td>
              </tr>
            )}

            {Array.from({ length: fillerCount }).map((_, index) => (
              <tr key={`filler-${index}`} className="h-9" aria-hidden="true">
                <th className={cn(ROW_GUTTER, "select-none font-normal")}>
                  {fillerStart + index}
                </th>
                {COLUMNS.map((column) => (
                  <td
                    key={column.key}
                    className={cn(GRID_LINE, "bg-card p-0")}
                  />
                ))}
              </tr>
            ))}
          </tbody>

          <tfoot className="sticky bottom-0 z-30">
            <tr className="h-9 bg-slate-100/95 text-[10px] font-bold backdrop-blur dark:bg-slate-800/95">
              <td
                className="sticky left-0 z-40 border-r border-t border-slate-300 bg-slate-200/95 px-1 text-center font-mono text-[11px] text-slate-500 dark:border-slate-700 dark:bg-slate-800"
                title="Total sesuai filter"
              >
                Σ
              </td>
              <td
                colSpan={6}
                className="truncate border-r border-t border-slate-300 px-2.5 text-[10px] uppercase tracking-[0.06em] text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Total sesuai filter
                <span className="ml-2 font-normal normal-case tracking-normal text-muted-foreground">
                  {totals.activeCount} aktif
                  {totals.voidCount > 0 ? ` · ${totals.voidCount} dibatalkan` : ""}
                </span>
              </td>
              <td className="border-r border-t border-slate-300 px-2.5 text-right font-mono text-[10.5px] tabular-nums text-success dark:border-slate-700">
                {formatAmount(totals.totalIn)}
              </td>
              <td className="border-r border-t border-slate-300 px-2.5 text-right font-mono text-[10.5px] tabular-nums text-danger dark:border-slate-700">
                {formatAmount(totals.totalOut)}
              </td>
              <td
                className={cn(
                  "border-r border-t border-slate-300 px-2.5 text-right font-mono text-[10.5px] tabular-nums dark:border-slate-700",
                  currentBalance < 0 ? "text-danger" : "text-foreground",
                )}
                title="Saldo kas saat ini — dihitung dari seluruh transaksi aktif, tidak terpengaruh filter"
              >
                {formatSignedAmount(currentBalance)}
              </td>
              <td
                colSpan={2}
                className="border-t border-slate-300 bg-slate-100/95 dark:border-slate-700 dark:bg-slate-800/95"
              />
            </tr>
          </tfoot>
        </table>
      </div>
        </>
      )}
    </div>
  );
});

export default CashBookGrid;
