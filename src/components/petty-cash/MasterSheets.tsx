"use client";

import { useMemo, useState } from "react";
import { Building2, Loader2, Pencil, Plus, Tags, Truck } from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalHeader from "@/components/ui/ModalHeader";
import ModalBody from "@/components/ui/ModalBody";
import ModalFooter from "@/components/ui/ModalFooter";
import Button from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { cn } from "@/lib/utils";
import {
  supabase,
  type DbPettyCashBagian,
  type DbPettyCashCategory,
  type DbPettyCashUnit,
} from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { CATEGORY_SHEET_COLUMNS } from "@/lib/petty-cash";

type NotifyFn = (type: "success" | "error", title: string, message?: string) => void;

const STATUS_OPTIONS = [
  { value: "Aktif", label: "Aktif" },
  { value: "Tidak Aktif", label: "Tidak Aktif" },
];

function colorForCategory(group: string, subgrup: string | null): string {
  if (group === "KATEGORI 1") return subgrup === "1B" ? "#0d9488" : "#0f766e";
  return CATEGORY_SHEET_COLUMNS.find((column) => column.key === group)?.color ?? "#64748b";
}

function columnTitle(column: (typeof CATEGORY_SHEET_COLUMNS)[number]) {
  return column.topLabel === column.title
    ? column.title
    : `${column.topLabel} · ${column.title}`;
}

// ─── Sheet Kategori ──────────────────────────────────────────────────────────

interface CategorySheetProps {
  categories: DbPettyCashCategory[];
  canEdit: boolean;
  onRefresh: () => Promise<void>;
  notify: NotifyFn;
}

interface CategoryDraftState {
  mode: "add" | "edit";
  group: string;
  subgrup: string | null;
  category?: DbPettyCashCategory;
}

export function CategorySheet({
  categories,
  canEdit,
  onRefresh,
  notify,
}: CategorySheetProps) {
  const [draft, setDraft] = useState<CategoryDraftState | null>(null);
  const [nama, setNama] = useState("");
  const [subgrup, setSubgrup] = useState<string | null>(null);
  const [status, setStatus] = useState<"Aktif" | "Tidak Aktif">("Aktif");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const grouped = useMemo(() => {
    const map = new Map<string, DbPettyCashCategory[]>();
    for (const category of categories) {
      if (category.grup === "PEMASUKAN") continue;
      const list = map.get(category.grup) ?? [];
      list.push(category);
      map.set(category.grup, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama));
    }
    return map;
  }, [categories]);

  const topUp = categories.find((category) => category.grup === "PEMASUKAN");

  const openAdd = (group: string, sectionKey: string | null) => {
    setDraft({ mode: "add", group, subgrup: sectionKey });
    setNama("");
    setSubgrup(sectionKey);
    setStatus("Aktif");
    setError(null);
  };

  const openEdit = (category: DbPettyCashCategory) => {
    setDraft({ mode: "edit", group: category.grup, subgrup: category.subgrup, category });
    setNama(category.nama);
    setSubgrup(category.subgrup);
    setStatus(category.status);
    setError(null);
  };

  const closeDraft = () => {
    if (saving) return;
    setDraft(null);
    setError(null);
  };

  const handleSave = async () => {
    if (!draft || saving) return;
    const cleaned = nama.trim().toUpperCase();
    if (!cleaned) {
      setError("Nama kategori wajib diisi.");
      return;
    }
    if (cleaned.length > 90) {
      setError("Nama kategori maksimal 90 karakter.");
      return;
    }
    const isKat1 = draft.group === "KATEGORI 1";
    const resolvedSubgrup = isKat1 ? subgrup : null;
    if (isKat1 && !resolvedSubgrup) {
      setError("Pilih subkategori 1A atau 1B.");
      return;
    }
    const duplicate = categories.find(
      (category) =>
        category.id !== draft.category?.id &&
        category.nama.trim().toLowerCase() === cleaned.toLowerCase(),
    );
    if (duplicate) {
      setError(`Kategori "${cleaned}" sudah ada.`);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const color = colorForCategory(draft.group, resolvedSubgrup);
      if (draft.mode === "edit" && draft.category) {
        const { error: updateError } = await supabase
          .from("petty_cash_categories")
          .update({
            nama: cleaned,
            subgrup: resolvedSubgrup,
            status,
            color,
          })
          .eq("id", draft.category.id);
        if (updateError) throw new Error(updateError.message);

        await logAudit({
          supabase,
          action: "update",
          entityType: "petty_cash_categories",
          entityId: draft.category.id,
          entityLabel: cleaned,
          oldData: {
            nama: draft.category.nama,
            grup: draft.category.grup,
            subgrup: draft.category.subgrup,
            status: draft.category.status,
          },
          newData: { nama: cleaned, grup: draft.group, subgrup: resolvedSubgrup, status },
        });
        notify("success", "Kategori Diperbarui", cleaned);
      } else {
        const maxOrder = categories.reduce(
          (max, category) => Math.max(max, category.urutan),
          0,
        );
        const { data, error: insertError } = await supabase
          .from("petty_cash_categories")
          .insert({
            nama: cleaned,
            grup: draft.group,
            subgrup: resolvedSubgrup,
            type: "expense",
            color,
            urutan: maxOrder + 1,
            status: "Aktif",
          })
          .select("*")
          .single();
        if (insertError) throw new Error(insertError.message);

        await logAudit({
          supabase,
          action: "create",
          entityType: "petty_cash_categories",
          entityId: data?.id ?? null,
          entityLabel: cleaned,
          newData: {
            nama: cleaned,
            grup: draft.group,
            subgrup: resolvedSubgrup,
            type: "expense",
            status: "Aktif",
          },
        });
        notify("success", "Kategori Ditambahkan", cleaned);
      }
      await onRefresh();
      setDraft(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal menyimpan kategori.";
      setError(message);
      notify("error", "Gagal Menyimpan", message);
    } finally {
      setSaving(false);
    }
  };

  const titleId = "petty-cash-category-modal-title";
  const activeCount = categories.filter(
    (category) => category.grup !== "PEMASUKAN" && category.status === "Aktif",
  ).length;
  const totalCount = categories.filter((category) => category.grup !== "PEMASUKAN").length;

  return (
    <>
      <div className="hidden overflow-x-auto lg:block">
        <div className="grid min-w-[980px] grid-cols-5">
          {CATEGORY_SHEET_COLUMNS.map((column) => {
            const columnItems = grouped.get(column.key) ?? [];
            const isMultiSection = column.sections.length > 1;
            return (
              <div
                key={column.key}
                className="flex min-h-[430px] flex-col border-r border-border/70 last:border-r-0"
              >
                <div
                  className="border-t-[3px] bg-muted/70 px-3 py-3"
                  style={{ borderTopColor: column.color }}
                >
                  {column.topLabel !== column.title && (
                    <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                      {column.topLabel}
                    </p>
                  )}
                  <p
                    className="text-xs font-bold uppercase tracking-[0.08em]"
                    style={{ color: column.color }}
                  >
                    {column.title}
                  </p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                    {columnItems.filter((item) => item.status === "Aktif").length} aktif
                  </p>
                </div>

                <div className="flex-1">
                  {isMultiSection ? (
                    column.sections.map((section) => {
                      const items = columnItems.filter(
                        (item) => (item.subgrup ?? null) === section.key,
                      );
                      return (
                        <div key={section.key ?? "all"}>
                          <div
                            className="flex items-center justify-between border-b border-border/70 bg-muted/35 px-3 py-1.5"
                            style={{ backgroundColor: `${column.color}12` }}
                          >
                            <span
                              className="text-[10px] font-bold uppercase tracking-[0.14em]"
                              style={{ color: column.color }}
                            >
                              {section.label}
                            </span>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openAdd(column.key, section.key)}
                                title={`Tambah item ${column.title} ${section.label}`}
                                aria-label={`Tambah item ${column.title} ${section.label}`}
                                className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-card hover:text-primary"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          {items.length === 0 ? (
                            <p className="border-b border-border/50 px-3 py-2 text-[11px] italic text-muted-foreground">
                              Belum ada item
                            </p>
                          ) : (
                            items.map((category) => (
                              <div
                                key={category.id}
                                className="group flex min-h-[36px] items-center justify-between gap-2 border-b border-border/50 px-3 py-1.5 hover:bg-primary/[0.03]"
                              >
                                <span
                                  className={cn(
                                    "min-w-0 break-words text-[11px] font-medium leading-snug text-foreground",
                                    category.status !== "Aktif" &&
                                      "text-muted-foreground line-through",
                                  )}
                                >
                                  {category.nama}
                                </span>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => openEdit(category)}
                                    title={`Ubah ${category.nama}`}
                                    aria-label={`Ubah kategori ${category.nama}`}
                                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-50 transition-opacity hover:bg-primary/10 hover:text-primary group-hover:opacity-100 focus-visible:opacity-100"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      );
                    })
                  ) : columnItems.length === 0 ? (
                    <p className="border-b border-border/50 px-3 py-3 text-[11px] italic text-muted-foreground">
                      Belum ada item
                    </p>
                  ) : (
                    columnItems.map((category) => (
                      <div
                        key={category.id}
                        className="group flex min-h-[36px] items-center justify-between gap-2 border-b border-border/50 px-3 py-1.5 hover:bg-primary/[0.03]"
                      >
                        <span
                          className={cn(
                            "min-w-0 break-words text-[11px] font-medium leading-snug text-foreground",
                            category.status !== "Aktif" &&
                              "text-muted-foreground line-through",
                          )}
                        >
                          {category.nama}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEdit(category)}
                            title={`Ubah ${category.nama}`}
                            aria-label={`Ubah kategori ${category.nama}`}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-50 transition-opacity hover:bg-primary/10 hover:text-primary group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {canEdit && !isMultiSection && (
                  <button
                    type="button"
                    onClick={() => openAdd(column.key, null)}
                    className="flex items-center gap-1.5 border-t border-dashed border-border/70 px-3 py-2 text-left text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-primary/[0.03] hover:text-primary"
                  >
                    <Plus className="h-3 w-3" />
                    Tambah item
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="divide-y divide-border/70 lg:hidden">
        {CATEGORY_SHEET_COLUMNS.map((column) => {
          const columnItems = grouped.get(column.key) ?? [];
          const isMultiSection = column.sections.length > 1;
          return (
            <section
              key={column.key}
              aria-label={`${column.topLabel} ${column.title}`}
              className="bg-card"
            >
              <div
                className="border-t-[3px] bg-muted/70 px-3 py-2.5"
                style={{ borderTopColor: column.color }}
              >
                <p
                  className="text-xs font-bold uppercase tracking-[0.08em]"
                  style={{ color: column.color }}
                >
                  {column.topLabel !== column.title
                    ? `${column.topLabel} · ${column.title}`
                    : column.title}
                </p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {columnItems.filter((item) => item.status === "Aktif").length} aktif
                </p>
              </div>

              {column.sections.map((section) => {
                const items = columnItems.filter(
                  (item) => (item.subgrup ?? null) === section.key,
                );
                return (
                  <div key={section.key ?? "all"}>
                    {isMultiSection && (
                      <div
                        className="flex items-center justify-between border-t border-border/50 px-3 py-1"
                        style={{ backgroundColor: `${column.color}12` }}
                      >
                        <span
                          className="text-[10px] font-bold uppercase tracking-[0.14em]"
                          style={{ color: column.color }}
                        >
                          {section.label}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openAdd(column.key, section.key)}
                            title={`Tambah item ${column.title} ${section.label}`}
                            aria-label={`Tambah item ${column.title} ${section.label}`}
                            className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground active:bg-card active:text-primary"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    )}
                    {items.length === 0 ? (
                      <p className="border-t border-border/50 px-3 py-2.5 text-[11px] italic text-muted-foreground">
                        Belum ada item
                      </p>
                    ) : (
                      items.map((category) => (
                        <div
                          key={category.id}
                          className="flex min-h-11 items-center justify-between gap-2 border-t border-border/50 px-3 py-1.5"
                        >
                          <span
                            className={cn(
                              "min-w-0 break-words text-xs font-medium leading-snug text-foreground",
                              category.status !== "Aktif" &&
                                "text-muted-foreground line-through",
                            )}
                          >
                            {category.nama}
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEdit(category)}
                              title={`Ubah ${category.nama}`}
                              aria-label={`Ubah kategori ${category.nama}`}
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground active:bg-primary/10 active:text-primary"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                );
              })}

              {canEdit && !isMultiSection && (
                <button
                  type="button"
                  onClick={() => openAdd(column.key, null)}
                  className="flex min-h-11 w-full items-center gap-1.5 border-t border-dashed border-border/70 px-3 py-2 text-left text-xs font-semibold text-muted-foreground active:bg-primary/[0.03] active:text-primary"
                >
                  <Plus className="h-4 w-4" />
                  Tambah item
                </button>
              )}
            </section>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Tags className="h-3.5 w-3.5" />
          {activeCount} aktif dari {totalCount} item kategori pengeluaran
        </span>
        <span>
          {topUp ? "Top-up dicatat lewat baris baru pada kolom Uang Masuk." : "Kategori TOP-UP belum tersedia."}
        </span>
      </div>

      {draft && (
        <Modal
          onClose={closeDraft}
          closeDisabled={saving}
          labelledBy={titleId}
          panelClassName="sm:max-w-lg"
        >
          <ModalHeader
            titleId={titleId}
            eyebrow={`Kategori · ${columnTitle(
              CATEGORY_SHEET_COLUMNS.find((column) => column.key === draft.group) ??
                CATEGORY_SHEET_COLUMNS[0],
            )}`}
            title={draft.mode === "edit" ? "Ubah Kategori" : "Tambah Kategori"}
            description="Nama kategori ditampilkan di sheet Kategori dan pilihan transaksi."
            icon={
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Tags className="h-5 w-5" />
              </span>
            }
            onClose={closeDraft}
            closeDisabled={saving}
          />
          <ModalBody className="space-y-4">
            <div>
              <label
                htmlFor="petty-cash-category-name"
                className="mb-1.5 block text-xs font-semibold text-foreground"
              >
                Nama item <span className="text-danger">*</span>
              </label>
              <Input
                id="petty-cash-category-name"
                value={nama}
                onChange={(event) => setNama(event.target.value)}
                placeholder="Contoh: BBM"
                maxLength={90}
                disabled={saving}
                autoFocus
                className="text-base sm:text-sm"
              />
            </div>

            {draft.group === "KATEGORI 1" && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-foreground">
                  Subkategori <span className="text-danger">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {["1A", "1B"].map((value) => (
                    <button
                      key={value}
                      type="button"
                      disabled={saving}
                      onClick={() => setSubgrup(value)}
                      className={cn(
                        "rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition-all disabled:opacity-60",
                        subgrup === value
                          ? "border-primary bg-primary/[0.07] text-primary ring-2 ring-primary/15"
                          : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                      )}
                    >
                      {value === "1A" ? "1A — Operasional kendaraan" : "1B — Uang makan, fee, uang jalan"}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-foreground">
                Status
              </label>
              <Select
                value={status}
                onChange={(value) => setStatus(value as "Aktif" | "Tidak Aktif")}
                options={STATUS_OPTIONS}
                portal
                disabled={saving}
                ariaLabel="Status kategori"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Kategori nonaktif tetap muncul di riwayat, tetapi tidak dapat dipilih untuk transaksi baru.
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
              onClick={closeDraft}
              disabled={saving}
              className="h-11 w-full sm:h-auto sm:w-auto"
            >
              Batal
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving || !nama.trim()}
              className="h-11 w-full sm:h-auto sm:w-auto sm:min-w-[140px]"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Menyimpan...
                </>
              ) : (
                "Simpan Kategori"
              )}
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </>
  );
}

// ─── Sheet Divisi ────────────────────────────────────────────────────────────

interface DivisionSheetProps {
  divisions: DbPettyCashBagian[];
  canEdit: boolean;
  onRefresh: () => Promise<void>;
  notify: NotifyFn;
}

interface DivisionDraftState {
  mode: "add" | "edit";
  division?: DbPettyCashBagian;
}

export function DivisionSheet({
  divisions,
  canEdit,
  onRefresh,
  notify,
}: DivisionSheetProps) {
  const [draft, setDraft] = useState<DivisionDraftState | null>(null);
  const [nama, setNama] = useState("");
  const [status, setStatus] = useState<"Aktif" | "Tidak Aktif">("Aktif");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const sorted = useMemo(
    () =>
      [...divisions].sort(
        (a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama, "id"),
      ),
    [divisions],
  );

  const openAdd = () => {
    setDraft({ mode: "add" });
    setNama("");
    setStatus("Aktif");
    setError(null);
  };

  const openEdit = (division: DbPettyCashBagian) => {
    setDraft({ mode: "edit", division });
    setNama(division.nama);
    setStatus(division.status);
    setError(null);
  };

  const closeDraft = () => {
    if (saving) return;
    setDraft(null);
    setError(null);
  };

  const handleSave = async () => {
    if (!draft || saving) return;
    const cleaned = nama.trim().toUpperCase();
    if (!cleaned) {
      setError("Nama divisi wajib diisi.");
      return;
    }
    if (cleaned.length > 80) {
      setError("Nama divisi maksimal 80 karakter.");
      return;
    }
    const duplicate = divisions.find(
      (division) =>
        division.id !== draft.division?.id &&
        division.nama.trim().toLowerCase() === cleaned.toLowerCase(),
    );
    if (duplicate) {
      setError(`Divisi "${cleaned}" sudah ada.`);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (draft.mode === "edit" && draft.division) {
        const { error: updateError } = await supabase
          .from("petty_cash_bagians")
          .update({ nama: cleaned, status })
          .eq("id", draft.division.id);
        if (updateError) throw new Error(updateError.message);

        await logAudit({
          supabase,
          action: "update",
          entityType: "petty_cash_bagians",
          entityId: draft.division.id,
          entityLabel: cleaned,
          oldData: { nama: draft.division.nama, status: draft.division.status },
          newData: { nama: cleaned, status },
        });
        notify("success", "Divisi Diperbarui", cleaned);
      } else {
        const maxOrder = divisions.reduce(
          (max, division) => Math.max(max, division.urutan),
          0,
        );
        const { data, error: insertError } = await supabase
          .from("petty_cash_bagians")
          .insert({ nama: cleaned, urutan: maxOrder + 1, status: "Aktif" })
          .select("*")
          .single();
        if (insertError) throw new Error(insertError.message);

        await logAudit({
          supabase,
          action: "create",
          entityType: "petty_cash_bagians",
          entityId: data?.id ?? null,
          entityLabel: cleaned,
          newData: { nama: cleaned, status: "Aktif" },
        });
        notify("success", "Divisi Ditambahkan", cleaned);
      }
      await onRefresh();
      setDraft(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal menyimpan divisi.";
      setError(message);
      notify("error", "Gagal Menyimpan", message);
    } finally {
      setSaving(false);
    }
  };

  const titleId = "petty-cash-division-modal-title";
  const activeCount = sorted.filter((division) => division.status === "Aktif").length;

  return (
    <>
      <ul className="divide-y divide-border/60 lg:hidden">
        {sorted.length === 0 ? (
          <li className="px-4 py-12 text-center text-sm text-muted-foreground">
            Belum ada divisi.
          </li>
        ) : (
          sorted.map((division, index) => (
            <li
              key={division.id}
              className="flex min-h-[52px] items-center gap-3 px-3 py-2"
            >
              <span className="w-6 shrink-0 text-center font-mono text-[11px] text-muted-foreground">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "break-words text-[13px] font-medium leading-snug text-foreground",
                    division.status !== "Aktif" &&
                      "text-muted-foreground line-through",
                  )}
                >
                  {division.nama}
                </p>
                <span
                  className={cn(
                    "mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                    division.status === "Aktif"
                      ? "bg-success/10 text-success"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {division.status}
                </span>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openEdit(division)}
                  title={`Ubah ${division.nama}`}
                  aria-label={`Ubah divisi ${division.nama}`}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground active:bg-primary/10 active:text-primary"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
            </li>
          ))
        )}
      </ul>

      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[620px] border-collapse text-left">
          <thead>
            <tr className="bg-muted/70 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <th className="w-16 border-b border-r border-border/70 px-3 py-3 text-center">No.</th>
              <th className="border-b border-r border-border/70 px-3 py-3">Nama Divisi</th>
              <th className="w-36 border-b border-r border-border/70 px-3 py-3">Status</th>
              {canEdit && (
                <th className="w-24 border-b border-border/70 px-3 py-3 text-center">Aksi</th>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td
                  colSpan={canEdit ? 4 : 3}
                  className="h-48 border-b border-border/60 px-4 text-center text-sm text-muted-foreground"
                >
                  Belum ada divisi.
                </td>
              </tr>
            ) : (
              sorted.map((division, index) => (
                <tr
                  key={division.id}
                  className="group border-b border-border/60 text-sm hover:bg-primary/[0.03]"
                >
                  <td className="border-r border-border/60 px-3 py-2.5 text-center font-mono text-xs text-muted-foreground">
                    {index + 1}
                  </td>
                  <td
                    className={cn(
                      "border-r border-border/60 px-3 py-2.5 font-medium text-foreground",
                      division.status !== "Aktif" && "text-muted-foreground line-through",
                    )}
                  >
                    {division.nama}
                  </td>
                  <td className="border-r border-border/60 px-3 py-2.5">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                        division.status === "Aktif"
                          ? "bg-success/10 text-success"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {division.status}
                    </span>
                  </td>
                  {canEdit && (
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => openEdit(division)}
                        title={`Ubah ${division.nama}`}
                        aria-label={`Ubah divisi ${division.nama}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Building2 className="h-3.5 w-3.5" />
          {activeCount} aktif dari {sorted.length} divisi
        </span>
        {canEdit && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary active:bg-muted lg:h-auto lg:w-auto lg:justify-start lg:rounded-md lg:px-2.5 lg:py-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Divisi
          </button>
        )}
      </div>

      {draft && (
        <Modal
          onClose={closeDraft}
          closeDisabled={saving}
          labelledBy={titleId}
          panelClassName="sm:max-w-lg"
        >
          <ModalHeader
            titleId={titleId}
            eyebrow="Divisi · Master"
            title={draft.mode === "edit" ? "Ubah Divisi" : "Tambah Divisi"}
            description="Nama divisi dipakai pada pilihan transaksi pengeluaran."
            icon={
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Building2 className="h-5 w-5" />
              </span>
            }
            onClose={closeDraft}
            closeDisabled={saving}
          />
          <ModalBody className="space-y-4">
            <div>
              <label
                htmlFor="petty-cash-division-name"
                className="mb-1.5 block text-xs font-semibold text-foreground"
              >
                Nama divisi <span className="text-danger">*</span>
              </label>
              <Input
                id="petty-cash-division-name"
                value={nama}
                onChange={(event) => setNama(event.target.value)}
                placeholder="Contoh: GUDANG"
                maxLength={80}
                disabled={saving}
                autoFocus
                className="text-base sm:text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-foreground">
                Status
              </label>
              <Select
                value={status}
                onChange={(value) => setStatus(value as "Aktif" | "Tidak Aktif")}
                options={STATUS_OPTIONS}
                portal
                disabled={saving}
                ariaLabel="Status divisi"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Divisi nonaktif tetap tampil pada transaksi lama, tetapi tidak muncul untuk transaksi baru.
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
              onClick={closeDraft}
              disabled={saving}
              className="h-11 w-full sm:h-auto sm:w-auto"
            >
              Batal
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving || !nama.trim()}
              className="h-11 w-full sm:h-auto sm:w-auto sm:min-w-[140px]"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Menyimpan...
                </>
              ) : (
                "Simpan Divisi"
              )}
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </>
  );
}

// ─── Sheet Unit ──────────────────────────────────────────────────────────────

interface UnitSheetProps {
  units: DbPettyCashUnit[];
  canEdit: boolean;
  onRefresh: () => Promise<void>;
  notify: NotifyFn;
}

interface UnitDraftState {
  mode: "add" | "edit";
  unit?: DbPettyCashUnit;
}

export function UnitSheet({
  units,
  canEdit,
  onRefresh,
  notify,
}: UnitSheetProps) {
  const [draft, setDraft] = useState<UnitDraftState | null>(null);
  const [nama, setNama] = useState("");
  const [status, setStatus] = useState<"Aktif" | "Tidak Aktif">("Aktif");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const sorted = useMemo(
    () =>
      [...units].sort(
        (a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama, "id"),
      ),
    [units],
  );

  const openAdd = () => {
    setDraft({ mode: "add" });
    setNama("");
    setStatus("Aktif");
    setError(null);
  };

  const openEdit = (unit: DbPettyCashUnit) => {
    setDraft({ mode: "edit", unit });
    setNama(unit.nama);
    setStatus(unit.status);
    setError(null);
  };

  const closeDraft = () => {
    if (saving) return;
    setDraft(null);
    setError(null);
  };

  const handleSave = async () => {
    if (!draft || saving) return;
    const cleaned = nama.trim().toUpperCase();
    if (!cleaned) {
      setError("Nama unit wajib diisi.");
      return;
    }
    if (cleaned.length > 100) {
      setError("Nama unit maksimal 100 karakter.");
      return;
    }
    const duplicate = units.find(
      (unit) =>
        unit.id !== draft.unit?.id &&
        unit.nama.trim().toLowerCase() === cleaned.toLowerCase(),
    );
    if (duplicate) {
      setError(`Unit "${cleaned}" sudah ada.`);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (draft.mode === "edit" && draft.unit) {
        const { error: updateError } = await supabase
          .from("petty_cash_units")
          .update({ nama: cleaned, status })
          .eq("id", draft.unit.id);
        if (updateError) throw new Error(updateError.message);

        await logAudit({
          supabase,
          action: "update",
          entityType: "petty_cash_units",
          entityId: draft.unit.id,
          entityLabel: cleaned,
          oldData: { nama: draft.unit.nama, status: draft.unit.status },
          newData: { nama: cleaned, status },
        });
        notify("success", "Unit Diperbarui", cleaned);
      } else {
        const maxOrder = units.reduce(
          (max, unit) => Math.max(max, unit.urutan),
          0,
        );
        const { data, error: insertError } = await supabase
          .from("petty_cash_units")
          .insert({ nama: cleaned, urutan: maxOrder + 1, status: "Aktif" })
          .select("*")
          .single();
        if (insertError) throw new Error(insertError.message);

        await logAudit({
          supabase,
          action: "create",
          entityType: "petty_cash_units",
          entityId: data?.id ?? null,
          entityLabel: cleaned,
          newData: { nama: cleaned, status: "Aktif" },
        });
        notify("success", "Unit Ditambahkan", cleaned);
      }
      await onRefresh();
      setDraft(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal menyimpan unit.";
      setError(message);
      notify("error", "Gagal Menyimpan", message);
    } finally {
      setSaving(false);
    }
  };

  const titleId = "petty-cash-unit-modal-title";
  const activeCount = sorted.filter((unit) => unit.status === "Aktif").length;

  return (
    <>
      <ul className="divide-y divide-border/60 lg:hidden">
        {sorted.length === 0 ? (
          <li className="px-4 py-12 text-center text-sm text-muted-foreground">
            Belum ada unit.
          </li>
        ) : (
          sorted.map((unit, index) => (
            <li
              key={unit.id}
              className="flex min-h-[52px] items-center gap-3 px-3 py-2"
            >
              <span className="w-6 shrink-0 text-center font-mono text-[11px] text-muted-foreground">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "break-words text-[13px] font-medium leading-snug text-foreground",
                    unit.status !== "Aktif" &&
                      "text-muted-foreground line-through",
                  )}
                >
                  {unit.nama}
                </p>
                <span
                  className={cn(
                    "mt-1 inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                    unit.status === "Aktif"
                      ? "bg-success/10 text-success"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {unit.status}
                </span>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => openEdit(unit)}
                  title={`Ubah ${unit.nama}`}
                  aria-label={`Ubah unit ${unit.nama}`}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground active:bg-primary/10 active:text-primary"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
            </li>
          ))
        )}
      </ul>

      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[620px] border-collapse text-left">
          <thead>
            <tr className="bg-muted/70 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <th className="w-16 border-b border-r border-border/70 px-3 py-3 text-center">No.</th>
              <th className="border-b border-r border-border/70 px-3 py-3">Nama Unit</th>
              <th className="w-36 border-b border-r border-border/70 px-3 py-3">Status</th>
              {canEdit && (
                <th className="w-24 border-b border-border/70 px-3 py-3 text-center">Aksi</th>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td
                  colSpan={canEdit ? 4 : 3}
                  className="h-48 border-b border-border/60 px-4 text-center text-sm text-muted-foreground"
                >
                  Belum ada unit.
                </td>
              </tr>
            ) : (
              sorted.map((unit, index) => (
                <tr
                  key={unit.id}
                  className="group border-b border-border/60 text-sm hover:bg-primary/[0.03]"
                >
                  <td className="border-r border-border/60 px-3 py-2.5 text-center font-mono text-xs text-muted-foreground">
                    {index + 1}
                  </td>
                  <td
                    className={cn(
                      "border-r border-border/60 px-3 py-2.5 font-medium text-foreground",
                      unit.status !== "Aktif" && "text-muted-foreground line-through",
                    )}
                  >
                    {unit.nama}
                  </td>
                  <td className="border-r border-border/60 px-3 py-2.5">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                        unit.status === "Aktif"
                          ? "bg-success/10 text-success"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {unit.status}
                    </span>
                  </td>
                  {canEdit && (
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => openEdit(unit)}
                        title={`Ubah ${unit.nama}`}
                        aria-label={`Ubah unit ${unit.nama}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Truck className="h-3.5 w-3.5" />
          {activeCount} aktif dari {sorted.length} unit
        </span>
        {canEdit && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary active:bg-muted lg:h-auto lg:w-auto lg:justify-start lg:rounded-md lg:px-2.5 lg:py-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah Unit
          </button>
        )}
      </div>

      {draft && (
        <Modal
          onClose={closeDraft}
          closeDisabled={saving}
          labelledBy={titleId}
          panelClassName="sm:max-w-lg"
        >
          <ModalHeader
            titleId={titleId}
            eyebrow="Unit · Master"
            title={draft.mode === "edit" ? "Ubah Unit" : "Tambah Unit"}
            description="Nama unit dipakai pada pilihan UNIT transaksi Petty Cash."
            icon={
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Truck className="h-5 w-5" />
              </span>
            }
            onClose={closeDraft}
            closeDisabled={saving}
          />
          <ModalBody className="space-y-4">
            <div>
              <label
                htmlFor="petty-cash-unit-name"
                className="mb-1.5 block text-xs font-semibold text-foreground"
              >
                Nama unit <span className="text-danger">*</span>
              </label>
              <Input
                id="petty-cash-unit-name"
                value={nama}
                onChange={(event) => setNama(event.target.value)}
                placeholder="Contoh: B 1234 ABC"
                maxLength={100}
                disabled={saving}
                autoFocus
                className="text-base sm:text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-foreground">
                Status
              </label>
              <Select
                value={status}
                onChange={(value) => setStatus(value as "Aktif" | "Tidak Aktif")}
                options={STATUS_OPTIONS}
                portal
                disabled={saving}
                ariaLabel="Status unit"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Unit nonaktif tetap tampil pada transaksi lama, tetapi tidak muncul untuk transaksi baru.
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
              onClick={closeDraft}
              disabled={saving}
              className="h-11 w-full sm:h-auto sm:w-auto"
            >
              Batal
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving || !nama.trim()}
              className="h-11 w-full sm:h-auto sm:w-auto sm:min-w-[140px]"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Menyimpan...
                </>
              ) : (
                "Simpan Unit"
              )}
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </>
  );
}
