"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Check, X, Trash2 } from "lucide-react";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import DatePicker from "@/components/ui/DatePicker";
import Pagination from "@/components/ui/Pagination";
import Portal from "@/components/ui/Portal";
import { useAuth } from "@/components/AuthProvider";
import { supabase, type DbBackupLiburRequest } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { formatCurrency, localDateStr } from "@/lib/utils";
import { isMaintenancePosition } from "./backup-libur";

type Row = DbBackupLiburRequest & { pegawai: { nama: string } | null };
type Employee = { id: string; nama: string; jabatan: { nama: string } | null };
const inputClass = "w-full rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary";
const statuses = ["Semua", "Menunggu", "Disetujui", "Ditolak"];

export default function BackupLiburTab() {
  const { getPermissionLevel } = useAuth();
  const permission = getPermissionLevel("overtime");
  const canInput = permission === "input" || permission === "edit";
  const canEdit = permission === "edit";
  const [rows, setRows] = useState<Row[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [rate, setRate] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("Semua");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ id: number | null; employee_id: string; tanggal: string; alasan: string } | null>(null);
  const [action, setAction] = useState<{ row: Row; type: "approve" | "reject" | "delete" } | null>(null);
  const [note, setNote] = useState("");
  const [modalError, setModalError] = useState("");

  const load = useCallback(async () => {
    try {
      const collected: Row[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("backup_libur_requests").select("*, pegawai(nama)")
          .order("tanggal", { ascending: false }).order("id", { ascending: false }).range(from, from + 999);
        if (error) throw error;
        collected.push(...(data as Row[]));
        if (data.length < 1000) break;
      }
      setRows(collected);
      const [employeeResult, settingResult] = await Promise.all([
        supabase.from("pegawai").select("id, nama, jabatan:jabatan_id(nama)").eq("status", "Aktif").order("nama"),
        supabase.from("backup_libur_settings").select("maintenance_amount").eq("id", 1).single(),
      ]);
      if (employeeResult.error) throw employeeResult.error;
      if (settingResult.error) throw settingResult.error;
      setEmployees((employeeResult.data as unknown as Employee[]).filter((e) => isMaintenancePosition(e.jabatan?.nama)));
      setRate(settingResult.data.maintenance_amount);
      setError("");
    } catch (e) {
      setError((e as { message?: string }).message || "Gagal memuat Backup Libur.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => { if (!cancelled) return load(); });
    return () => { cancelled = true; };
  }, [load]);
  const modalOpen = !!form || !!action;
  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [modalOpen]);

  const save = async () => {
    if (!form || busy) return;
    if (!form.employee_id || !form.tanggal) { setModalError("Pilih pegawai dan tanggal."); return; }
    setBusy(true); setModalError(""); setMessage("");
    try {
      const payload = { employee_id: form.employee_id, tanggal: form.tanggal, alasan: form.alasan.trim() || null };
      const old = rows.find((r) => r.id === form.id);
      const query = form.id
        ? supabase.from("backup_libur_requests").update(payload).eq("id", form.id).eq("status", "Menunggu")
        : supabase.from("backup_libur_requests").insert(payload);
      const { data, error } = await query.select().single();
      if (error) throw error;
      await logAudit({ supabase, action: form.id ? "update" : "create", entityType: "backup_libur_requests", entityId: data.id,
        entityLabel: `Backup Libur ${employees.find((e) => e.id === form.employee_id)?.nama || form.employee_id} (${form.tanggal})`,
        oldData: old ? { ...old } : null, newData: data });
      setForm(null); setMessage("Pengajuan tersimpan dan menunggu persetujuan."); await load();
    } catch (e) {
      const err = e as { code?: string; message?: string };
      setModalError(err.code === "23505" ? "Pegawai sudah memiliki pengajuan pada tanggal tersebut." : err.message || "Gagal menyimpan.");
    } finally { setBusy(false); }
  };

  const processAction = async () => {
    if (!action || busy) return;
    if (action.type === "reject" && !note.trim()) { setModalError("Alasan penolakan wajib diisi."); return; }
    setBusy(true); setModalError(""); setMessage("");
    try {
      const { row, type } = action;
      const query = type === "delete"
        ? supabase.from("backup_libur_requests").delete().eq("id", row.id)
        : supabase.from("backup_libur_requests").update({ status: type === "approve" ? "Disetujui" : "Ditolak", catatan_approval: note.trim() || null }).eq("id", row.id).eq("status", "Menunggu");
      const { data, error } = await query.select().single();
      if (error) throw error;
      await logAudit({ supabase, action: type, entityType: "backup_libur_requests", entityId: row.id,
        entityLabel: `Backup Libur ${row.pegawai?.nama || row.employee_id} (${row.tanggal})`, oldData: { ...row }, newData: type === "delete" ? null : data });
      setAction(null); setMessage(type === "approve" ? "Disetujui. Nominal masuk saat hitung atau refresh Worksheet periode terkait." : type === "reject" ? "Pengajuan ditolak." : "Pengajuan dihapus.");
      await load();
    } catch (e) { setModalError((e as { message?: string }).message || "Gagal memproses pengajuan."); }
    finally { setBusy(false); }
  };

  const filtered = rows.filter((r) => (status === "Semua" || r.status === status) && `${r.pegawai?.nama} ${r.employee_id}`.toLowerCase().includes(search.toLowerCase()));
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 10)));
  const close = () => { if (!busy) { setForm(null); setAction(null); } };

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-bold">Backup Libur Maintenance</h2>
        <p className="text-xs text-muted-foreground">Maintenance, Koordinator Maintenance, dan Maintenance Sipil. Tarif: {rate === null ? "—" : `${formatCurrency(rate)}/hari`}.</p>
        <p className="text-xs text-muted-foreground">Nominal mengikuti tarif Master Data saat disetujui.</p></div>
      {canInput && <Button size="sm" icon={Plus} disabled={loading || rate === null} onClick={() => { setModalError(""); setForm({ id: null, employee_id: "", tanggal: localDateStr(), alasan: "" }); }}>Tambah Backup Libur</Button>}
    </div>
    {error && <div role="alert" className="text-sm text-danger">{error} <button onClick={() => void load()} className="underline">Coba lagi</button></div>}
    {message && <p role="status" className="text-sm text-success">{message}</p>}
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{statuses.map((s) => <button key={s} onClick={() => { setStatus(s); setPage(1); }}
      className={`rounded-xl border p-4 text-left bg-card ${status === s ? "border-primary" : "border-border"}`}>
      <p className="text-xs text-muted-foreground">{s === "Semua" ? "Total Pengajuan" : s}</p>
      <p className="text-2xl font-bold">{rows.filter((r) => s === "Semua" || r.status === s).length}</p>
      {s === "Disetujui" && <p className="text-xs text-success">{formatCurrency(rows.filter((r) => r.status === s).reduce((sum, r) => sum + r.nominal, 0))}</p>}
    </button>)}</div>
    <input aria-label="Cari pegawai Backup Libur" className={inputClass} placeholder="Cari nama atau ID pegawai..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
    <div className="overflow-x-auto rounded-2xl border border-border bg-card"><table className="w-full text-sm">
      <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Pegawai", "Tanggal", "Nominal", "Status / Persetujuan", "Alasan", "Aksi"].map((h) => <th key={h} className="p-4 text-left">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-border">{loading ? <tr><td colSpan={6} className="p-8 text-center">Memuat...</td></tr> : !filtered.length ? <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">Belum ada pengajuan Backup Libur.</td></tr> : filtered.slice((currentPage - 1) * 10, currentPage * 10).map((r) => <tr key={r.id}>
        <td className="p-4"><p className="font-semibold">{r.pegawai?.nama || r.employee_id}</p><p className="text-xs text-muted-foreground">{r.employee_id}</p></td>
        <td className="p-4 whitespace-nowrap">{new Date(`${r.tanggal}T00:00:00`).toLocaleDateString("id-ID")}</td>
        <td className="p-4 whitespace-nowrap">{r.status === "Disetujui" ? formatCurrency(r.nominal) : "—"}</td>
        <td className="p-4"><p className={r.status === "Disetujui" ? "text-success" : r.status === "Ditolak" ? "text-danger" : "text-muted-foreground"}>{r.status}</p>
          {r.approved_by_nama && <p className="text-xs text-muted-foreground">oleh {r.approved_by_nama}</p>}
          {r.catatan_approval && <p className="text-xs whitespace-pre-wrap break-words max-w-xs">{r.catatan_approval}</p>}</td>
        <td className="p-4 whitespace-pre-wrap break-words max-w-xs">{r.alasan || "—"}</td>
        <td className="p-4"><div className="flex gap-2">
          {canInput && r.status === "Menunggu" && <button title="Edit" onClick={() => { setModalError(""); setForm({ id: r.id, employee_id: r.employee_id, tanggal: r.tanggal, alasan: r.alasan || "" }); }}><Pencil className="h-4 w-4" /></button>}
          {canEdit && r.status === "Menunggu" && <>{(["approve", "reject"] as const).map((type) => <button key={type} title={type === "approve" ? "Setujui" : "Tolak"} onClick={() => { setModalError(""); setNote(""); setAction({ row: r, type }); }}>{type === "approve" ? <Check className="h-4 w-4 text-success" /> : <X className="h-4 w-4 text-danger" />}</button>)}</>}
          {canEdit && <button title="Hapus" onClick={() => { setModalError(""); setAction({ row: r, type: "delete" }); }}><Trash2 className="h-4 w-4 text-danger" /></button>}
        </div></td>
      </tr>)}</tbody>
    </table></div>
    <Pagination currentPage={currentPage} totalItems={filtered.length} pageSize={10} onPageChange={setPage} />
    {modalOpen && <Portal><div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={close} />
      <div role="dialog" aria-modal="true" aria-label="Pengajuan Backup Libur" className="relative bg-card rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex justify-between items-center"><h3 className="font-bold">{form ? `${form.id ? "Edit" : "Tambah"} Backup Libur` : action?.type === "approve" ? "Setujui Backup Libur?" : action?.type === "reject" ? "Tolak Backup Libur?" : "Hapus Backup Libur?"}</h3><button title="Tutup" disabled={busy} onClick={close}><X className="w-4 h-4" /></button></div>
        {modalError && <p role="alert" className="text-sm text-danger">{modalError}</p>}
        {form ? <>
          <label className="block text-xs font-semibold">Pegawai</label><Select searchable value={form.employee_id} options={employees.map((e) => ({ value: e.id, label: `${e.nama} — ${e.jabatan?.nama}` }))} onChange={(v) => setForm({ ...form, employee_id: v })} placeholder="Pilih pegawai Maintenance" />
          <label className="block text-xs font-semibold">Tanggal</label><DatePicker value={form.tanggal} onChange={(v) => setForm({ ...form, tanggal: v })} />
          <label className="block text-xs font-semibold">Alasan (opsional)</label><textarea className={inputClass} rows={3} value={form.alasan} onChange={(e) => setForm({ ...form, alasan: e.target.value })} />
          <p className="text-xs text-muted-foreground">Maksimal satu pengajuan per pegawai per tanggal.</p>
        </> : <><p className="text-sm">{action?.row.pegawai?.nama} — {action?.row.tanggal}</p>
          {action?.type === "approve" && <p className="text-xs text-muted-foreground">Tarif terkini dari Master Data akan disimpan saat disetujui.</p>}
          {action?.type === "delete" ? <p className="text-sm text-muted-foreground">Pengajuan akan dihapus permanen.</p> : <><label className="block text-xs font-semibold">Catatan {action?.type === "reject" ? "(wajib)" : "(opsional)"}</label><textarea className={inputClass} rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></>}
        </>}
        <div className="flex justify-end gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={close}>Batal</Button><Button size="sm" disabled={busy} onClick={() => void (form ? save() : processAction())}>{busy ? "Memproses..." : form ? "Simpan" : "Konfirmasi"}</Button></div>
      </div>
    </div></Portal>}
  </div>;
}
