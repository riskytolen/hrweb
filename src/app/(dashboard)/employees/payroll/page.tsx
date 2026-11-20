"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  CreditCard,
  Search,
  X,
  CircleCheckBig,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Users,
  FileText,
  FileSpreadsheet,
  Download,
  Trash2,
  Zap,
  DollarSign,
  TrendingDown,
  CheckCircle2,
  Clock,
  Save,
  History,
  Loader2,
  Pencil,
  Check,
  Banknote,
  FileCheck,
  RotateCcw,
  BarChart3,
  ShieldCheck,
  Lock,
  Maximize2,
} from "lucide-react";
import PageHeader from "@/components/ui/PageHeader";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import Pagination from "@/components/ui/Pagination";
import Portal from "@/components/ui/Portal";
import { Skeleton, SkeletonTable } from "@/components/ui/Skeleton";
import { cn, formatCurrency } from "@/lib/utils";
import { supabase, type DbPayroll, type DbPegawai, type NonActivePeriod, type DbPayrollGroup, type DbPayrollEmployeeGroup, type DbBackupLiburSetting } from "@/lib/supabase";
import { logAudit } from "@/lib/audit";
import { useAuth } from "@/components/AuthProvider";
import RouteGuard from "@/components/RouteGuard";
import PayrollStepper, { type StepperStep } from "./components/PayrollStepper";
import BatchActionBar from "./components/BatchActionBar";
import ConfirmDialog from "./components/ConfirmDialog";
import EmptyState from "./components/EmptyState";
import StatusBadge, { type LegacyPayrollStatus } from "./components/StatusBadge";
import BreakdownAbsen, { type AbsenItem } from "./components/BreakdownAbsen";
import BreakdownLembur, { type LemburItem } from "./components/BreakdownLembur";
import WorksheetEditor from "./components/WorksheetEditor";
import WorksheetSheetFullscreen from "./components/WorksheetSheetFullscreen";
import { PENDAPATAN_FIELDS, POTONGAN_FIELDS, inputClass, parseCurrencyInput, formatInputCurrency, type PayrollRow, type AbsenBreakdownItem, type LemburBreakdownItem } from "./constants";
import { exportPayrollRecapPdf, exportPayrollRecapXlsx, exportPayrollSlipPdf, getPayrollEmployeeSnapshot } from "./payroll-export";
import { calculateBackupLiburByEmployee, getBackupLiburPayrollValues, type BackupLiburPoint } from "./backup-libur";
import { calculateMaintenanceBackup, type MaintenanceSource } from "../overtime/backup-libur";
import { filterPayrollPoints } from "./payroll-points";
import {
  GAPOK_PRORATA_DIVISOR,
  computeGapokProrata,
  countActiveDaysInPeriod,
  countDaysInRange,
  formatGapokProrataDetail,
  hasActiveDayInPeriod as hasActiveDayInPeriodShared,
  isEmployeeActiveOnDate,
  type EmployeeActivity,
} from "@/lib/employee-activity";

// ─── Types ───
type EmployeeLite = { id: string; nama: string; status: string; jabatan?: { nama: string } | null; bank?: string | null; no_rekening?: string | null; nama_rekening?: string | null; gaji_pokok?: number };

const GAPOK_PAGE_SIZE = 15;
const PAYROLL_PAGE_SIZE = 100;
const CUT_OFF_DAY = 7;
const SUPABASE_PAGE_SIZE = 1000;
const PAYROLL_PERIOD_STORAGE_KEY = "hrweb.payroll.periodKey";

type SupabasePagedResult<T> = {
  data: T[] | null;
  error: { message?: string } | null;
};

async function fetchAllRanges<T>(
  buildQuery: (from: number, to: number) => PromiseLike<SupabasePagedResult<T>>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += SUPABASE_PAGE_SIZE) {
    const to = from + SUPABASE_PAGE_SIZE - 1;
    const { data, error } = await buildQuery(from, to);
    if (error) throw new Error(error.message || "Gagal mengambil data payroll.");
    rows.push(...(data || []));
    if (!data || data.length < SUPABASE_PAGE_SIZE) break;
  }
  return rows;
}

async function fetchBackupLiburSettings(): Promise<DbBackupLiburSetting> {
  const { data, error } = await supabase
    .from("backup_libur_settings")
    .select("id, delivery_status_id, driver_amount, helper_amount, maintenance_amount, created_at, updated_at")
    .eq("id", 1)
    .single();
  if (error || !data) throw new Error(error?.message || "Pengaturan Backup Libur belum tersedia.");
  return data as DbBackupLiburSetting;
}

// ─── Period helpers ───
function getPeriodRange(periodKey: string): { start: string; end: string; label: string } {
  const [year, month] = periodKey.split("-").map(Number);
  // Rentang: tgl 8 bulan sebelumnya s/d tgl 7 bulan ini
  const startDate = new Date(year, month - 2, 8);
  const endDate = new Date(year, month - 1, 7);
  
  // Format to YYYY-MM-DD
  // Use local dates to avoid timezone shift
  const start = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-08`;
  const end = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-07`;
  
  const label = `8 ${startDate.toLocaleDateString("id-ID", { month: "short", year: "numeric" })} \u2013 7 ${endDate.toLocaleDateString("id-ID", { month: "short", year: "numeric" })}`;
  return { start, end, label };
}

function getCurrentPeriodKey(): string {
  const now = new Date();
  // Jika sekarang sebelum tgl 8, maka masuk ke siklus cut-off yang berakhir tgl 7 bulan ini.
  // Period key kita set sebagai "YYYY-MM" dimana MM adalah bulan akhir cut-off (bulan ini)
  if (now.getDate() <= 7) {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  }
  // Jika tgl 8 ke atas, masuk ke siklus cut-off yang berakhir tgl 7 bulan DEPAN.
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
}

function isValidPeriodKey(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.split("-")[1]);
  return month >= 1 && month <= 12;
}

function getInitialPayrollPeriodKey(): string {
  if (typeof window === "undefined") return getCurrentPeriodKey();
  try {
    const stored = window.localStorage.getItem(PAYROLL_PERIOD_STORAGE_KEY);
    return isValidPeriodKey(stored) ? stored : getCurrentPeriodKey();
  } catch {
    return getCurrentPeriodKey();
  }
}

function formatPeriodLabel(periodKey: string): string {
  const [y, m] = periodKey.split("-").map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
}

// ─── Helper aktivitas: single source of truth di @/lib/employee-activity ───
type ActiveCheckEmp = EmployeeActivity;
function hasActiveDayInPeriod(emp: ActiveCheckEmp, periodStart: string, periodEnd: string): boolean {
  return hasActiveDayInPeriodShared(emp, periodStart, periodEnd);
}

// ─── Pendapatan & Potongan field definitions & currency helpers — see ./constants.ts ───

/** Pindahkan periode key "YYYY-MM" sebanyak `months` bulan (negatif = mundur). */
function shiftPeriodKey(key: string, months: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + months, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Ringkasan status payroll per periode, dipakai untuk validasi duplikat & urutan periode. */
type PeriodState = {
  total: number;
  worksheet: number;
  draft: number;
  final: number;
  duplicates: number;
  error: string | null;
};

async function fetchPeriodState(periode: string): Promise<PeriodState> {
  try {
    const rows = await fetchAllRanges<{ id: number; employee_id: string; status: string }>((from, to) =>
      supabase
        .from("payrolls")
        .select("id, employee_id, status")
        .eq("periode", periode)
        .order("id", { ascending: true })
        .range(from, to)
    );
    const worksheet = rows.filter((r) => r.status === "Worksheet").length;
    const draft = rows.filter((r) => r.status === "Draft").length;
    const final = rows.filter((r) => r.status === "Final").length;
    const seen = new Map<string, number>();
    rows.forEach((r) => seen.set(r.employee_id, (seen.get(r.employee_id) || 0) + 1));
    const duplicates = rows.length - seen.size;
    return { total: rows.length, worksheet, draft, final, duplicates, error: null };
  } catch (err) {
    return { total: 0, worksheet: 0, draft: 0, final: 0, duplicates: 0, error: err instanceof Error ? err.message : "Gagal mengambil status periode." };
  }
}

export default function PayrollPage() {
  const { user, getPermissionLevel, isSuperAdmin } = useAuth();
  const permLevel = getPermissionLevel("payroll");
  const canEdit = permLevel === "edit";
  /** Izin edit manual Worksheet: payroll.edit penuh + payroll.input (tanpa ubah status/final/hapus). */
  const canEditWorksheet = permLevel === "edit" || permLevel === "input";
  // ─── Tab state ───
  const [activeTab, setActiveTab] = useState<"slip" | "gapok">("slip");

  // ─── Core state ───
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [periodKey, setPeriodKey] = useState(getInitialPayrollPeriodKey);
  const period = getPeriodRange(periodKey);

  const [employees, setEmployees] = useState<EmployeeLite[]>([]);
  const [payrolls, setPayrolls] = useState<PayrollRow[]>([]);
  const [payrollExporting, setPayrollExporting] = useState<{ type: "slip"; payrollId: number } | { type: "recap-pdf" } | { type: "recap-xlsx" } | null>(null);
  /** Map employee_id → sort_order (global, dari tabel payroll_employee_order) */
  const [payrollOrder, setPayrollOrder] = useState<Map<string, number>>(new Map());
  const [orderSaving, setOrderSaving] = useState(false);
  const [orderSavedTick, setOrderSavedTick] = useState(0);
  /** Kelompok pegawai (payroll_groups, diurutkan sort_order) */
  const [groups, setGroups] = useState<DbPayrollGroup[]>([]);
  /** Map employee_id → group_id (payroll_employee_groups) */
  const [employeeGroups, setEmployeeGroups] = useState<Map<string, number>>(new Map());
  const [groupSaving, setGroupSaving] = useState(false);
  const [groupSavedTick, setGroupSavedTick] = useState(0);

  // ─── (Legacy generate langsung ke Draft sudah dihapus; alur tunggal: Hitung Worksheet → Worksheet → Draft → Final) ───

  // ─── Detail slide-over ───
  const [showDetail, setShowDetail] = useState(false);
  const [selectedPayroll, setSelectedPayroll] = useState<PayrollRow | null>(null);
  const [editForm, setEditForm] = useState<Record<string, number>>({});
  const [editKeterangan, setEditKeterangan] = useState<Record<string, string>>({});
  const [editCatatan, setEditCatatan] = useState("");
  const [saving, setSaving] = useState(false);
  const detailRequestSeq = useRef(0);

  // ─── History ───
  const [history, setHistory] = useState<DbPayroll[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // ─── Gapok tab state ───
  const [gapokSearch, setGapokSearch] = useState("");
  const [gapokPage, setGapokPage] = useState(1);
  const [gapokEditId, setGapokEditId] = useState<string | null>(null);
  const [gapokEditValue, setGapokEditValue] = useState("");
  const [gapokEffectiveDate, setGapokEffectiveDate] = useState("");
  const [gapokSaving, setGapokSaving] = useState(false);
  const [gapokStatusFilter, setGapokStatusFilter] = useState<"semua" | "Aktif" | "Tidak Aktif">("semua");
  const [gapokIsiFilter, setGapokIsiFilter] = useState<"semua" | "terisi" | "belum">("semua");

  // ─── Fullscreen sheet mode ───
  const [sheetMode, setSheetMode] = useState(false);

  // ─── Workflow state: Worksheet → Draft → Final ───
  const [activeMainTab, setActiveMainTab] = useState<"worksheet" | "draft" | "final" | "laporan">("worksheet");
  const [wsData, setWsData] = useState<Record<number, Record<string, number>>>({});
  const [wsKeterangan, setWsKeterangan] = useState<Record<number, Record<string, string>>>({});
  /** Map<payrollId, Set<fieldKey>> — track cell-level changes untuk highlight */
  const [wsChangedCells, setWsChangedCells] = useState<Map<number, Set<string>>>(new Map());
  const [wsSaving, setWsSaving] = useState(false);
  const [wsExpandedId, setWsExpandedId] = useState<number | null>(null);
  /** Loading state untuk computeWorksheet (auto-recompute) */
  const [wsComputing, setWsComputing] = useState(false);
  const [wsRefreshProgress, setWsRefreshProgress] = useState({
    active: false,
    processed: 0,
    total: 0,
    stage: "Memuat sumber payroll...",
  });
  /** Ref guard anti klik ganda / race condition saat hitung worksheet. */
  const wsComputingRef = useRef(false);
  const wsAutoRefreshRef = useRef(false);
  const payrollLoadSeqRef = useRef(0);
  const wsLiveRef = useRef({ wsData, wsChangedCells, wsKeterangan, payrolls, canEdit, canEditWorksheet });
  wsLiveRef.current = { wsData, wsChangedCells, wsKeterangan, payrolls, canEdit, canEditWorksheet };
  /** Indikator validasi periode saat mencoba pindah ke periode berikutnya. */
  const [nextChecking, setNextChecking] = useState(false);
  /** Konfirmasi dialog: buat slip dari worksheet */
  const [buatSlipConfirm, setBuatSlipConfirm] = useState<{ ids: number[]; mode: "single" | "bulk" } | null>(null);
  /** Trigger reload data setelah action (worksheet/draft/final) */
  const [reloadKey, setReloadKey] = useState(0);
  /** Breakdown potongan absen per row di worksheet (lazy-fetch on expand) */
  const [wsAbsenBreakdown, setWsAbsenBreakdown] = useState<Record<number, { telat: number; alpha: number; lainnya: number; items: AbsenBreakdownItem[] } | null>>({});
  const [wsAbsenLoading, setWsAbsenLoading] = useState<Record<number, boolean>>({});
  /** Breakdown lembur per row di worksheet */
  const [wsLemburBreakdown, setWsLemburBreakdown] = useState<Record<number, { total: number; items: LemburBreakdownItem[] } | null>>({});
  const [wsLemburLoading, setWsLemburLoading] = useState<Record<number, boolean>>({});
  const [showBatchFill, setShowBatchFill] = useState(false);
  const [batchField, setBatchField] = useState("");
  const [batchValue, setBatchValue] = useState("");
  /** "semua" | "kosong" — preview filter untuk batch fill */
  const [batchFilter, setBatchFilter] = useState<"semua" | "kosong">("semua");

  // ─── Bulk Select & Actions ───
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [bulkFinalConfirm, setBulkFinalConfirm] = useState(false);
  const [bulkDraftConfirm, setBulkDraftConfirm] = useState(false);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [singleFinalConfirm, setSingleFinalConfirm] = useState<PayrollRow | null>(null);
  const [computeWorksheetConfirm, setComputeWorksheetConfirm] = useState(false);
  /** Konfirmasi salin input manual dari periode sebelumnya */
  const [copyInputsConfirm, setCopyInputsConfirm] = useState(false);
  const [copyInputsBusy, setCopyInputsBusy] = useState(false);
  const copyInputsRef = useRef(false);
  /** Konfirmasi reset input manual Worksheet (semua baris atau baris terpilih) */
  const [resetInputsConfirm, setResetInputsConfirm] = useState<{ scope: "all" | "selected"; employeeIds: string[] } | null>(null);
  /** Konfirmasi hapus nilai satu kolom manual Worksheet */
  const [resetColumnConfirm, setResetColumnConfirm] = useState<{ key: string; label: string } | null>(null);
  /** Key kolom yang sedang dihapus (spinner pada ikon header) */
  const [resettingColumnKey, setResettingColumnKey] = useState<string | null>(null);
  const [resetInputsBusy, setResetInputsBusy] = useState(false);
  const resetInputsRef = useRef(false);
  /** Sinyal untuk membersihkan seleksi baris di spreadsheet setelah reset terpilih */
  const [selectionClearTick, setSelectionClearTick] = useState(0);

  // ─── Delete confirm ───
  const [deleteConfirm, setDeleteConfirm] = useState<{ id: number; nama: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // ─── Toast ───
  const [toast, setToast] = useState<{ show: boolean; title: string; message: string; type: "success" | "error" }>({ show: false, title: "", message: "", type: "success" });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: "success" | "error", title: string, message?: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ show: true, title, message: message || "", type });
    toastTimer.current = setTimeout(() => setToast({ show: false, title: "", message: "", type: "success" }), 3500);
  }, []);

  useEffect(() => {
    return () => { if (toastTimer.current) clearTimeout(toastTimer.current); };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(PAYROLL_PERIOD_STORAGE_KEY, periodKey);
    } catch {
      // Ignore storage errors (private mode/quota). Period fallback still works.
    }
  }, [periodKey]);

  // ─── Lock body scroll ───
  useEffect(() => {
    if (showDetail) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => { document.body.style.overflow = ""; };
  }, [showDetail]);

  // ─── Fetch employees ───
  const fetchEmployees = useCallback(async () => {
    const { data, error } = await supabase
      .from("pegawai")
      .select("id, nama, status, jabatan:jabatan_id(nama), bank, no_rekening, nama_rekening, gaji_pokok")
      .order("nama");
    if (error) { showToast("error", "Gagal Memuat Pegawai", error.message); return; }
    if (data) setEmployees(data.map((d: Record<string, unknown>) => ({
      id: d.id as string,
      nama: d.nama as string,
      status: d.status as string,
      jabatan: d.jabatan as { nama: string } | null,
      bank: d.bank as string | null,
      no_rekening: d.no_rekening as string | null,
      nama_rekening: d.nama_rekening as string | null,
      gaji_pokok: (d.gaji_pokok as number) || 0,
    })));
  }, [showToast]);

  // ─── Fetch payroll order ───
  const fetchPayrollOrder = useCallback(async () => {
    const { data, error } = await supabase
      .from("payroll_employee_order")
      .select("employee_id, sort_order")
      .order("sort_order", { ascending: true });
    if (error) { showToast("error", "Gagal Memuat Urutan", error.message); return; }
    if (data) setPayrollOrder(new Map((data as { employee_id: string; sort_order: number }[]).map((d) => [d.employee_id, d.sort_order])));
  }, [showToast]);

  // ─── Fetch payroll groups ───
  const fetchPayrollGroups = useCallback(async () => {
    const [gRes, mRes] = await Promise.all([
      supabase.from("payroll_groups").select("*").order("sort_order", { ascending: true }),
      supabase.from("payroll_employee_groups").select("employee_id, group_id"),
    ]);
    if (gRes.error) { showToast("error", "Gagal Memuat Kelompok", gRes.error.message); return; }
    if (mRes.error) { showToast("error", "Gagal Memuat Kelompok", mRes.error.message); return; }
    if (gRes.data) setGroups((gRes.data as DbPayrollGroup[]).filter((g) => g.status === "Aktif"));
    if (mRes.data) setEmployeeGroups(new Map((mRes.data as DbPayrollEmployeeGroup[]).map((m) => [m.employee_id, m.group_id])));
  }, [showToast]);

  // ─── Fetch payrolls ───
  const fetchPayrolls = useCallback(async (targetPeriodKey?: string): Promise<PayrollRow[]> => {
    const targetKey = targetPeriodKey ?? periodKey;
    try {
      const data = await fetchAllRanges<Record<string, unknown>>((from, to) =>
        supabase
          .from("payrolls")
          .select("*, pegawai(nama, jabatan:jabatan_id(nama), bank, no_rekening, nama_rekening, status)")
          .eq("periode", targetKey)
          .order("id", { ascending: true })
          .range(from, to)
      );
      const mapped: PayrollRow[] = data.map((d) => {
        const peg = d.pegawai as Record<string, unknown> | null;
        return {
          ...d,
          pegawaiNama: (peg?.nama as string) || (d.employee_id as string) || "?",
          pegawaiJabatan: (peg?.jabatan as Record<string, unknown>)?.nama as string || "-",
        } as PayrollRow;
      });
      if (targetKey === periodKey) setPayrolls(mapped);
      return mapped;
    } catch (err) {
      if (targetKey === periodKey) setPayrolls([]);
      showToast("error", "Gagal Memuat Payroll", err instanceof Error ? err.message : "Gagal mengambil data payroll.");
      return [];
    }
  }, [periodKey, showToast]);

  const refreshWorksheetSources = useCallback(async (
    targetPeriodKey: string,
    targetPeriod: { start: string; end: string },
    worksheetRows: PayrollRow[],
  ): Promise<number> => {
    if (!canEdit) return 0;
    if (worksheetRows.length === 0) return 0;
    if (wsAutoRefreshRef.current) return 0;
    if (wsLiveRef.current.wsChangedCells.size > 0) return 0;
    wsAutoRefreshRef.current = true;
    setWsRefreshProgress({
      active: true,
      processed: 0,
      total: worksheetRows.length,
      stage: "Memuat sumber payroll...",
    });
    try {
      const employeeIds = worksheetRows.map((p) => p.employee_id);
      const refreshedAt = new Date().toISOString();
      const totalDays = countDaysInRange(targetPeriod.start, targetPeriod.end);
      const [backupLiburSettings, empData, dpData, attData, lemburData, maintenanceData] = await Promise.all([
        fetchBackupLiburSettings(),
        fetchAllRanges<{ id: string; gaji_pokok: number | null; status: string; tanggal_bergabung: string | null; tanggal_keluar: string | null; non_active_periods: NonActivePeriod[] | null }>((from, to) =>
          supabase.from("pegawai").select("id, gaji_pokok, status, tanggal_bergabung, tanggal_keluar, non_active_periods").in("id", employeeIds).order("id", { ascending: true }).range(from, to)
        ),
        fetchAllRanges<BackupLiburPoint & { total: number | null }>((from, to) =>
          supabase.from("delivery_points").select("employee_id, total, tanggal, status_id, role").gte("tanggal", targetPeriod.start).lte("tanggal", targetPeriod.end).in("employee_id", employeeIds).order("id", { ascending: true }).range(from, to)
        ),
        fetchAllRanges<{ employee_id: string; denda: number | null; tanggal: string }>((from, to) =>
          supabase.from("attendance_records").select("employee_id, denda, tanggal").gte("tanggal", targetPeriod.start).lte("tanggal", targetPeriod.end).in("employee_id", employeeIds).order("id", { ascending: true }).range(from, to)
        ),
        fetchAllRanges<{ employee_id: string; total_lembur: number | null; tanggal: string }>((from, to) =>
          supabase.from("overtime_requests").select("employee_id, total_lembur, tanggal").eq("status", "Disetujui").gte("tanggal", targetPeriod.start).lte("tanggal", targetPeriod.end).in("employee_id", employeeIds).order("id", { ascending: true }).range(from, to)
        ),
        fetchAllRanges<MaintenanceSource>((from, to) =>
          supabase.from("backup_libur_requests").select("employee_id, tanggal, status, nominal").eq("status", "Disetujui").gte("tanggal", targetPeriod.start).lte("tanggal", targetPeriod.end).in("employee_id", employeeIds).order("id", { ascending: true }).range(from, to)
        ),
      ]);

      const empMap = new Map(empData.map((e) => [e.id, e]));
      // Filter sumber hanya pada tanggal pegawai aktif (kontrak tanggal_keluar eksklusif).
      const isActiveFor = (employeeId: string, tanggal: string | null | undefined): boolean => {
        const emp = empMap.get(employeeId);
        if (!emp || !tanggal) return false;
        return isEmployeeActiveOnDate(tanggal, {
          tanggal_bergabung: emp.tanggal_bergabung,
          tanggal_keluar: emp.tanggal_keluar,
          non_active_periods: emp.non_active_periods,
          status: emp.status,
        });
      };
      const activeDpData = filterPayrollPoints(dpData, empMap);
      const titikTotals = new Map<string, number>();
      activeDpData.forEach((d) => {
        if (!d.employee_id) return;
        titikTotals.set(d.employee_id, (titikTotals.get(d.employee_id) || 0) + (d.total || 0));
      });
      const backupLiburByEmployee = calculateBackupLiburByEmployee(activeDpData, backupLiburSettings);
      const maintenanceByEmployee = calculateMaintenanceBackup(maintenanceData.filter((r) => isActiveFor(r.employee_id, r.tanggal)));
      const absenTotals = new Map<string, number>();
      attData.forEach((d) => {
        if (!d.employee_id || !d.tanggal || !isActiveFor(d.employee_id, d.tanggal)) return;
        absenTotals.set(d.employee_id, (absenTotals.get(d.employee_id) || 0) + (d.denda || 0));
      });
      const lemburTotals = new Map<string, number>();
      lemburData.forEach((d) => {
        if (!d.employee_id || !d.tanggal || !isActiveFor(d.employee_id, d.tanggal)) return;
        lemburTotals.set(d.employee_id, (lemburTotals.get(d.employee_id) || 0) + (d.total_lembur || 0));
      });

      const missingExitNames: string[] = [];
      let updated = 0;
      let failed = 0;
      let unchanged = 0;
      let skipped = 0;
      let firstUpdateError: string | null = null;
      setWsRefreshProgress((current) => ({ ...current, stage: "Memperbarui Worksheet..." }));
      for (const row of worksheetRows) {
        const emp = empMap.get(row.employee_id);
        if (!emp) {
          failed += 1;
          firstUpdateError ||= `Data pegawai ${row.pegawaiNama || row.employee_id} tidak ditemukan.`;
          setWsRefreshProgress((current) => ({ ...current, processed: current.processed + 1 }));
          continue;
        }
        if (emp.status === "Tidak Aktif" && !emp.tanggal_keluar) {
          missingExitNames.push(row.pegawaiNama || row.employee_id);
          failed += 1;
          firstUpdateError ||= "Lengkapi Tanggal Mulai Tidak Aktif agar prorata dapat dihitung.";
          setWsRefreshProgress((current) => ({ ...current, processed: current.processed + 1 }));
          continue;
        }
        const activity: EmployeeActivity = {
          tanggal_bergabung: emp.tanggal_bergabung,
          tanggal_keluar: emp.tanggal_keluar,
          non_active_periods: emp.non_active_periods,
          status: emp.status,
        };
        const activeDays = countActiveDaysInPeriod(activity, targetPeriod.start, targetPeriod.end);
        if (activeDays <= 0) {
          // Tidak eligible lagi; jangan hapus diam-diam.
          skipped += 1;
          setWsRefreshProgress((current) => ({ ...current, processed: current.processed + 1 }));
          continue;
        }
        const monthly = emp.gaji_pokok || 0;
        const prorata = computeGapokProrata(monthly, activeDays, totalDays, GAPOK_PRORATA_DIVISOR);
        const rincian = formatGapokProrataDetail(prorata);
        const sourceTitik = titikTotals.get(row.employee_id) || 0;
        const sourceLembur = lemburTotals.get(row.employee_id) || 0;
        const sourcePotonganAbsen = absenTotals.get(row.employee_id) || 0;
        const backupLibur = getBackupLiburPayrollValues(backupLiburByEmployee, row.employee_id, backupLiburSettings);
        const maintenance = maintenanceByEmployee.get(row.employee_id) || { days: 0, total: 0 };
        const payload: Record<string, number | string | boolean | null> = {
          gaji_pokok: prorata.amount,
          pendapatan_titik: sourceTitik,
          tambahan_backup_libur: backupLibur.tambahan_backup_libur + maintenance.total,
          backup_libur_maintenance_days: maintenance.days,
          backup_libur_maintenance_total: maintenance.total,
          backup_libur_driver_days: backupLibur.backup_libur_driver_days,
          backup_libur_helper_days: backupLibur.backup_libur_helper_days,
          backup_libur_driver_rate: backupLibur.backup_libur_driver_rate,
          backup_libur_helper_rate: backupLibur.backup_libur_helper_rate,
          lembur: sourceLembur,
          potongan_absen: sourcePotonganAbsen,
          source_gaji_pokok: prorata.monthly,
          source_titik: sourceTitik,
          source_lembur: sourceLembur,
          gapok_bulanan: prorata.monthly,
          gapok_hari_aktif: prorata.activeDays,
          gapok_total_hari: prorata.totalDays,
          gapok_pembagi: prorata.divisor,
          gapok_is_prorata: prorata.isProrata,
          gapok_rincian: rincian,
          last_recomputed_at: refreshedAt,
        };
        if (
          row.catatan?.startsWith("Prorata:") ||
          row.catatan?.startsWith("Tidak aktif") ||
          row.catatan?.startsWith("Belum bergabung") ||
          row.catatan?.startsWith("Sudah tidak aktif")
        ) {
          payload.catatan = null;
        }
        const hasChange =
          (row.gaji_pokok ?? 0) !== payload.gaji_pokok ||
          (row.pendapatan_titik ?? 0) !== payload.pendapatan_titik ||
          (row.tambahan_backup_libur ?? 0) !== payload.tambahan_backup_libur ||
          (row.backup_libur_maintenance_days ?? 0) !== payload.backup_libur_maintenance_days ||
          (row.backup_libur_maintenance_total ?? 0) !== payload.backup_libur_maintenance_total ||
          (row.backup_libur_driver_days ?? 0) !== payload.backup_libur_driver_days ||
          (row.backup_libur_helper_days ?? 0) !== payload.backup_libur_helper_days ||
          (row.backup_libur_driver_rate ?? 0) !== payload.backup_libur_driver_rate ||
          (row.backup_libur_helper_rate ?? 0) !== payload.backup_libur_helper_rate ||
          (row.lembur ?? 0) !== payload.lembur ||
          (row.potongan_absen ?? 0) !== payload.potongan_absen ||
          (row.source_gaji_pokok ?? null) !== payload.source_gaji_pokok ||
          (row.source_titik ?? null) !== payload.source_titik ||
          (row.source_lembur ?? null) !== payload.source_lembur ||
          ((row.gapok_hari_aktif ?? null) !== payload.gapok_hari_aktif) ||
          ((row.gapok_total_hari ?? null) !== payload.gapok_total_hari) ||
          ((row.gapok_bulanan ?? null) !== payload.gapok_bulanan) ||
          ((row.gapok_is_prorata ?? null) !== payload.gapok_is_prorata) ||
          ((row.gapok_rincian ?? null) !== payload.gapok_rincian) ||
          (payload.catatan !== undefined && row.catatan !== payload.catatan);
        if (!hasChange) {
          unchanged += 1;
          setWsRefreshProgress((current) => ({ ...current, processed: current.processed + 1 }));
          continue;
        }
        const { data, error } = await supabase.from("payrolls").update(payload).eq("id", row.id).eq("status", "Worksheet").select("id");
        if (error || !data || data.length === 0) {
          failed += 1;
          if (!firstUpdateError) {
            firstUpdateError = error?.message || "Slip tidak ditemukan atau statusnya bukan Worksheet.";
          }
        } else updated += 1;
        setWsRefreshProgress((current) => ({ ...current, processed: current.processed + 1 }));
      }

      setWsRefreshProgress((current) => ({ ...current, stage: "Menyelesaikan refresh..." }));
      if (updated > 0) {
        await logAudit({
          supabase,
          action: "update",
          entityType: "payrolls",
          entityLabel: `Auto-refresh Worksheet ${formatPeriodLabel(targetPeriodKey)}`,
          metadata: {
            periode: targetPeriodKey,
            jumlah_slip: updated,
            sumber: ["gaji_pokok", "pendapatan_titik", "tambahan_backup_libur", "lembur", "potongan_absen"],
            prorata: { pembagi: GAPOK_PRORATA_DIVISOR, total_hari: totalDays },
            backup_libur: {
              delivery_status_id: backupLiburSettings.delivery_status_id,
              driver_amount: backupLiburSettings.driver_amount,
              helper_amount: backupLiburSettings.helper_amount,
            },
          },
        });
      }
      if (failed > 0) {
        const completed = updated + unchanged;
        const missingExitDetail = missingExitNames.length > 0
          ? ` Belum ada tanggal nonaktif: ${missingExitNames.slice(0, 3).join(", ")}${missingExitNames.length > 3 ? ` (+${missingExitNames.length - 3} lainnya)` : ""}.`
          : "";
        showToast(
          "error",
          completed > 0 ? "Refresh Sebagian Berhasil" : "Refresh Gagal",
          `${completed} slip berhasil diperiksa (${updated} diperbarui, ${unchanged} sudah terbaru), ${failed} gagal${skipped > 0 ? `, ${skipped} dilewati` : ""}. ${firstUpdateError || "Periksa izin dan status slip."}${missingExitDetail}`,
        );
      } else if (updated > 0) {
        showToast(
          "success",
          "Refresh Berhasil",
          `${updated} slip diperbarui, ${unchanged} slip sudah terbaru${skipped > 0 ? `, dan ${skipped} slip tidak aktif dilewati` : ""}.`,
        );
      } else {
        showToast(
          "success",
          "Worksheet Sudah Terbaru",
          `${unchanged} slip telah diperiksa dan tidak ada perubahan${skipped > 0 ? `; ${skipped} slip tidak aktif dilewati` : ""}.`,
        );
      }
      return updated;
    } catch (e) {
      showToast("error", "Gagal Refresh", e instanceof Error ? e.message : "Gagal refresh data worksheet.");
      return 0;
    } finally {
      wsAutoRefreshRef.current = false;
      setWsRefreshProgress((current) => ({ ...current, active: false }));
    }
  }, [canEdit, showToast]);

  const loadPayrollsForPeriod = useCallback(async (targetPeriodKey: string, seq: number) => {
    const mapped = await fetchPayrolls(targetPeriodKey);
    if (payrollLoadSeqRef.current !== seq) return;
    setPayrolls(mapped);
    const targetRange = getPeriodRange(targetPeriodKey);
    const worksheetRows = mapped.filter((p) => p.status === "Worksheet");
    if (worksheetRows.length > 0 && canEdit && wsLiveRef.current.wsChangedCells.size === 0) {
      const updated = await refreshWorksheetSources(targetPeriodKey, targetRange, worksheetRows);
      if (payrollLoadSeqRef.current !== seq) return;
      if (updated > 0) {
        const refreshed = await fetchPayrolls(targetPeriodKey);
        if (payrollLoadSeqRef.current !== seq) return;
        setPayrolls(refreshed);
        setWsAbsenBreakdown({});
        setWsLemburBreakdown({});
        await fetchEmployees();
      }
    }
  }, [fetchPayrolls, refreshWorksheetSources, canEdit, fetchEmployees]);

  useEffect(() => {
    const seq = ++payrollLoadSeqRef.current;
    setLoading(true);
    Promise.all([fetchEmployees(), fetchPayrollOrder(), fetchPayrollGroups()]).then(() => {
      if (payrollLoadSeqRef.current !== seq) return;
      void loadPayrollsForPeriod(periodKey, seq).finally(() => {
        if (payrollLoadSeqRef.current === seq) setLoading(false);
      });
    });
  }, [fetchEmployees, fetchPayrollOrder, fetchPayrollGroups, loadPayrollsForPeriod, periodKey]);

  useEffect(() => {
    if (reloadKey === 0) return;
    const seq = ++payrollLoadSeqRef.current;
    setLoading(true);
    void loadPayrollsForPeriod(periodKey, seq).finally(() => {
      if (payrollLoadSeqRef.current === seq) setLoading(false);
    });
  }, [periodKey, reloadKey, loadPayrollsForPeriod]);

  // ─── (Dihapus) Jalur generate langsung ke Draft dihilangkan agar tidak kontradiktif.
  // Alur tunggal yang didukung: Hitung Worksheet → Worksheet → Draft → Final.

  // ─── Open detail panel ───
  const [absenBreakdown, setAbsenBreakdown] = useState<{ telat: number; alpha: number; lainnya: number; items: AbsenBreakdownItem[] } | null>(null);
  const [lemburBreakdown, setLemburBreakdown] = useState<LemburBreakdownItem[] | null>(null);
  const [lemburBreakdownLoading, setLemburBreakdownLoading] = useState(false);
  const [absenBreakdownLoading, setAbsenBreakdownLoading] = useState(false);

  const openDetail = async (row: PayrollRow) => {
    const requestId = detailRequestSeq.current + 1;
    detailRequestSeq.current = requestId;
    setSelectedPayroll(row);
    // Initialize edit form with current values
    const form: Record<string, number> = {};
    PENDAPATAN_FIELDS.forEach((f) => { form[f.key] = (row as unknown as Record<string, number>)[f.key] || 0; });
    POTONGAN_FIELDS.forEach((f) => { form[f.key] = (row as unknown as Record<string, number>)[f.key] || 0; });
    setEditForm(form);
    const ket: Record<string, string> = {};
    [...PENDAPATAN_FIELDS, ...POTONGAN_FIELDS].forEach((f) => {
      if (f.keteranganKey) ket[f.keteranganKey] = (row as unknown as Record<string, string | null>)[f.keteranganKey] || "";
    });
    setEditKeterangan(ket);
    setEditCatatan(row.catatan || "");
    setShowDetail(true);
    setAbsenBreakdown(null);
    setLemburBreakdown(null);
    fetchHistory(row.employee_id, requestId);
    
    // Fetch breakdown denda — pakai periode_mulai & periode_selesai yang tersimpan di slip
    setAbsenBreakdownLoading(true);
    const startDate = row.periode_mulai || getPeriodRange(row.periode).start;
    const endDate = row.periode_selesai || getPeriodRange(row.periode).end;
    const { data: attData } = await supabase
      .from("attendance_records")
      .select("tanggal, status, denda, durasi_telat")
      .gte("tanggal", startDate)
      .lte("tanggal", endDate)
      .eq("employee_id", row.employee_id)
      .gt("denda", 0)
      .order("tanggal", { ascending: true });
    if (detailRequestSeq.current !== requestId) return;
      
    let telat = 0;
    let alpha = 0;
    let lainnya = 0;
    (attData || []).forEach(d => {
      if (d.status === "Telat" || d.status === "Terlambat") telat += d.denda;
      else if (d.status === "Alpha") alpha += d.denda;
      else lainnya += d.denda;
    });
    setAbsenBreakdown({ telat, alpha, lainnya, items: (attData || []) as AbsenBreakdownItem[] });
    setAbsenBreakdownLoading(false);

    // Fetch breakdown lembur (status Disetujui) untuk periode yang sama
    setLemburBreakdownLoading(true);
    const { data: lemburData } = await supabase
      .from("overtime_requests")
      .select("tanggal, jam_mulai, jam_selesai, durasi_menit, rate_per_jam, total_lembur, alasan")
      .eq("status", "Disetujui")
      .eq("employee_id", row.employee_id)
      .gte("tanggal", startDate)
      .lte("tanggal", endDate)
      .order("tanggal", { ascending: true });
    if (detailRequestSeq.current !== requestId) return;
    setLemburBreakdown((lemburData || []) as LemburBreakdownItem[]);
    setLemburBreakdownLoading(false);
  };

  // ─── Fetch history ───
  const fetchHistory = async (employeeId: string, requestId?: number) => {
    setLoadingHistory(true);
    const { data } = await supabase
      .from("payrolls")
      .select("*")
      .eq("employee_id", employeeId)
      .order("periode", { ascending: false })
      .limit(6);
    if (requestId && detailRequestSeq.current !== requestId) return;
    setHistory(data || []);
    setLoadingHistory(false);
  };

  // ─── Computed totals for edit form ───
  const computedTotalPendapatan = PENDAPATAN_FIELDS.reduce((sum, f) => sum + (editForm[f.key] || 0), 0);
  const computedTotalPotongan = POTONGAN_FIELDS.reduce((sum, f) => sum + (editForm[f.key] || 0), 0);
  const computedNetto = computedTotalPendapatan - computedTotalPotongan;

// ─── Urutan tampilan global (payroll_employee_order + kelompok) ───
  /** Urutkan pegawai: kelompok berprioritas sort_order, di dalam kelompok ikut payroll_order, tanpa kelompok di paling bawah. */
  const orderedEmployeeIds = useMemo(() => {
    const groupRank = new Map(groups.map((g, i) => [g.id, i]));
    const rankOf = (empId: string): number => {
      const gid = employeeGroups.get(empId);
      if (gid === undefined) return Infinity;
      const r = groupRank.get(gid);
      return r === undefined ? Infinity : r;
    };
    return [...employees].sort((a, b) => {
      const ra = rankOf(a.id);
      const rb = rankOf(b.id);
      if (ra !== rb) return ra - rb;
      const oa = payrollOrder.get(a.id);
      const ob = payrollOrder.get(b.id);
      if (oa === undefined && ob === undefined) return a.nama.localeCompare(b.nama, "id");
      if (oa === undefined) return 1;
      if (ob === undefined) return -1;
      if (oa !== ob) return oa - ob;
      return a.nama.localeCompare(b.nama, "id");
    }).map((e) => e.id);
  }, [employees, groups, employeeGroups, payrollOrder]);

  const orderedPayrolls = useMemo(() => {
    const posById = new Map(orderedEmployeeIds.map((id, i) => [id, i]));
    return [...payrolls].sort((a, b) => {
      const pa = posById.get(a.employee_id);
      const pb = posById.get(b.employee_id);
      if (pa !== undefined && pb !== undefined) return pa - pb;
      if (pa === undefined && pb === undefined) {
        return (a.pegawaiNama || a.employee_id).localeCompare(b.pegawaiNama || b.employee_id, "id");
      }
      return pa === undefined ? 1 : -1;
    });
  }, [payrolls, orderedEmployeeIds]);

  const orderedEmployees = useMemo(() => {
    const posById = new Map(orderedEmployeeIds.map((id, i) => [id, i]));
    return [...employees].sort((a, b) => {
      const pa = posById.get(a.id);
      const pb = posById.get(b.id);
      if (pa !== undefined && pb !== undefined) return pa - pb;
      if (pa === undefined && pb === undefined) return a.nama.localeCompare(b.nama, "id");
      return pa === undefined ? 1 : -1;
    });
  }, [employees, orderedEmployeeIds]);

  const getRowsForMainTab = useCallback((tab: "worksheet" | "draft" | "final" | "laporan" = activeMainTab) => {
    if (tab === "laporan") return orderedPayrolls.filter((p) => p.status === "Final");
    if (tab === "worksheet") return orderedPayrolls.filter((p) => p.status === "Worksheet");
    if (tab === "final") return orderedPayrolls.filter((p) => p.status === "Final");
    return orderedPayrolls.filter((p) => p.status === "Draft");
  }, [activeMainTab, orderedPayrolls]);

  const getFilteredRowsForMainTab = useCallback((tab: "worksheet" | "draft" | "final" | "laporan" = activeMainTab) => {
    const q = search.toLowerCase();
    return getRowsForMainTab(tab).filter((p) =>
      (p.pegawaiNama || "").toLowerCase().includes(q) ||
      p.employee_id.toLowerCase().includes(q)
    );
  }, [activeMainTab, getRowsForMainTab, search]);

  const getScopedSelectedRows = useCallback(() => {
    const visibleIds = new Set(getFilteredRowsForMainTab().map((p) => p.id));
    return payrolls.filter((p) => selectedIds.has(p.id) && visibleIds.has(p.id));
  }, [getFilteredRowsForMainTab, payrolls, selectedIds]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [activeTab, activeMainTab, periodKey, search]);

  // ─── Save edit ───
  const handleSave = async () => {
    if (!selectedPayroll) return;
    if (!canEdit) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin edit payroll.");
      return;
    }
    if (selectedPayroll.status === "Final") {
      showToast("error", "Slip Terkunci", "Slip Final tidak dapat diedit. Kembalikan ke Draft terlebih dahulu.");
      return;
    }
    setSaving(true);

    // Only send individual component fields, NOT generated columns
    const updatePayload: Record<string, unknown> = { catatan: editCatatan || null };
    PENDAPATAN_FIELDS.forEach((f) => {
      if (!f.readonly) updatePayload[f.key] = editForm[f.key] || 0;
    });
    POTONGAN_FIELDS.forEach((f) => {
      if (!f.readonly) updatePayload[f.key] = editForm[f.key] || 0;
    });
    [...PENDAPATAN_FIELDS, ...POTONGAN_FIELDS].forEach((f) => {
      if (f.keteranganKey) updatePayload[f.keteranganKey] = editKeterangan[f.keteranganKey] || null;
    });

    const { data, error } = await supabase
      .from("payrolls")
      .update(updatePayload)
      .eq("id", selectedPayroll.id)
      .select("*, pegawai(nama, jabatan:jabatan_id(nama), bank, no_rekening, nama_rekening, status)")
      .single();

    if (error) {
      showToast("error", "Gagal Menyimpan", error.message);
      setSaving(false);
      return;
    }

    if (data) {
      const peg = data.pegawai as Record<string, unknown> | null;
      const updated: PayrollRow = {
        ...data,
        pegawaiNama: (peg?.nama as string) || data.employee_id || "?",
        pegawaiJabatan: (peg?.jabatan as Record<string, unknown>)?.nama as string || "-",
      } as PayrollRow;
      setPayrolls((prev) => prev.map((p) => p.id === updated.id ? updated : p));
      setSelectedPayroll(updated);

      await logAudit({
        supabase,
        action: "update",
        entityType: "payrolls",
        entityId: updated.id,
        entityLabel: `Slip ${updated.pegawaiNama} (${updated.periode})`,
        oldData: { ...selectedPayroll } as unknown as Record<string, unknown>,
        newData: { ...updated } as unknown as Record<string, unknown>,
      });
    }

    showToast("success", "Slip Disimpan", "Perubahan berhasil disimpan.");
    setSaving(false);
  };

  // ─── Toggle status ───
  const handleToggleStatus = async () => {
    if (!selectedPayroll) return;
    const newStatus = selectedPayroll.status === "Draft" ? "Final" : "Draft";
    const oldStatus = selectedPayroll.status;
    if (newStatus === "Final" && !canEdit) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin finalisasi payroll.");
      return;
    }
    if (oldStatus === "Final" && !isSuperAdmin) {
      showToast("error", "Tidak Diizinkan", "Hanya super admin yang dapat mengembalikan Final ke Draft.");
      return;
    }

    setSaving(true);
    const updatePayload: Record<string, unknown> = { status: newStatus };
    if (newStatus === "Final") {
      updatePayload.locked_at = new Date().toISOString();
      updatePayload.locked_by = user?.id ?? null;
    } else {
      updatePayload.locked_at = null;
      updatePayload.locked_by = null;
    }

    const { data, error } = await supabase
      .from("payrolls")
      .update(updatePayload)
      .eq("id", selectedPayroll.id)
      .select("*, pegawai(nama, jabatan:jabatan_id(nama), bank, no_rekening, nama_rekening, status)")
      .single();

    if (error) {
      showToast("error", "Gagal Mengubah Status", error.message);
      setSaving(false);
      return;
    }

    if (data) {
      const peg = data.pegawai as Record<string, unknown> | null;
      const updated: PayrollRow = {
        ...data,
        pegawaiNama: (peg?.nama as string) || data.employee_id || "?",
        pegawaiJabatan: (peg?.jabatan as Record<string, unknown>)?.nama as string || "-",
      } as PayrollRow;
      setPayrolls((prev) => prev.map((p) => p.id === updated.id ? updated : p));
      setSelectedPayroll(updated);

      await logAudit({
        supabase,
        action: newStatus === "Final" ? "finalisasi" : "status_change",
        entityType: "payrolls",
        entityId: updated.id,
        entityLabel: `Slip ${updated.pegawaiNama} (${updated.periode})`,
        metadata: { from: oldStatus, to: newStatus },
      });
    }

    showToast("success", "Status Diubah", `Slip gaji diubah menjadi ${newStatus}.`);
    setSaving(false);
    setSingleFinalConfirm(null);
  };

  // ─── Delete slip (Final tidak boleh dihapus langsung) ───
  const handleDelete = async () => {
    if (!deleteConfirm) return;
    if (!canEdit) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin hapus payroll.");
      setDeleteConfirm(null);
      return;
    }
    const oldRecord = payrolls.find((p) => p.id === deleteConfirm.id);
    if (oldRecord?.status === "Final") {
      showToast("error", "Slip Final Terkunci", "Slip Final tidak boleh dihapus langsung. Minta Super Admin mengembalikannya ke Draft terlebih dahulu.");
      setDeleteConfirm(null);
      return;
    }
    setDeleting(true);
    const { error } = await supabase.from("payrolls").delete().eq("id", deleteConfirm.id).neq("status", "Final");
    if (error) {
      showToast("error", "Gagal Menghapus", error.message);
      setDeleting(false);
      setDeleteConfirm(null);
      return;
    }
    await logAudit({
      supabase,
      action: "delete",
      entityType: "payrolls",
      entityId: deleteConfirm.id,
      entityLabel: `Slip ${deleteConfirm.nama} (${oldRecord?.periode ?? ""})`,
      oldData: oldRecord ? { ...oldRecord } as unknown as Record<string, unknown> : null,
    });
    setPayrolls((prev) => prev.filter((p) => p.id !== deleteConfirm.id));
    // Remove from selection if exists
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(deleteConfirm.id);
      return next;
    });
    showToast("success", "Slip Dihapus", `Slip gaji ${deleteConfirm.nama} berhasil dihapus.`);
    setDeleting(false);
    setDeleteConfirm(null);
    if (selectedPayroll?.id === deleteConfirm.id) {
      setShowDetail(false);
      setSelectedPayroll(null);
    }
  };

  const handleBulkDelete = async () => {
    if (!canEdit) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin hapus payroll.");
      setBulkDeleteConfirm(false);
      return;
    }
    const scopedRows = getScopedSelectedRows();
    if (scopedRows.length === 0) return;
    if (scopedRows.some((p) => p.status === "Final")) {
      showToast("error", "Slip Final Terkunci", "Pilihan mencakup slip Final. Kembalikan ke Draft oleh Super Admin terlebih dahulu sebelum menghapus.");
      setBulkDeleteConfirm(false);
      return;
    }
    setDeleting(true);

    const idsToDelete = scopedRows.map((p) => p.id);
    // Optimistically get records for audit
    const oldRecords = scopedRows;

    const { error } = await supabase.from("payrolls").delete().in("id", idsToDelete).neq("status", "Final");
    if (error) {
      showToast("error", "Gagal Menghapus", error.message);
      setDeleting(false);
      setBulkDeleteConfirm(false);
      return;
    }
    
    await logAudit({
      supabase,
      action: "delete",
      entityType: "payrolls",
      entityId: `bulk-${idsToDelete.length}`,
      entityLabel: `Bulk delete ${idsToDelete.length} slip gaji`,
      metadata: { ids: idsToDelete, records: oldRecords.map(r => ({ id: r.id, nama: r.pegawaiNama, periode: r.periode })) }
    });
    
    setPayrolls((prev) => prev.filter((p) => !idsToDelete.includes(p.id)));
    showToast("success", "Slip Dihapus", `${idsToDelete.length} slip gaji berhasil dihapus.`);
    setDeleting(false);
    setBulkDeleteConfirm(false);
    setSelectedIds(new Set());
    
    if (selectedPayroll && idsToDelete.includes(selectedPayroll.id)) {
      setShowDetail(false);
      setSelectedPayroll(null);
    }
  };

  const handleBulkFinal = async () => {
    if (!canEdit) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin finalisasi payroll.");
      setBulkFinalConfirm(false);
      return;
    }
    if (activeMainTab !== "draft") {
      showToast("error", "Tab Tidak Sesuai", "Finalisasi massal hanya bisa dilakukan dari tab Draft.");
      setBulkFinalConfirm(false);
      return;
    }
    const scopedRows = getScopedSelectedRows();
    if (scopedRows.length === 0) return;
    setBulkUpdating(true);
    
    // Hanya proses slip yang statusnya masih "Draft"
    const draftsToUpdate = scopedRows.filter((p) => p.status === "Draft");
    
    if (draftsToUpdate.length === 0) {
      showToast("error", "Info", "Semua slip yang dipilih sudah Final.");
      setBulkUpdating(false);
      setBulkFinalConfirm(false);
      return;
    }

    const draftIds = draftsToUpdate.map(p => p.id);
    const lockedAt = new Date().toISOString();
    
    const { error } = await supabase
      .from("payrolls")
      .update({ status: "Final", locked_at: lockedAt, locked_by: user?.id ?? null })
      .in("id", draftIds);
      
    if (error) {
      showToast("error", "Gagal Memfinalkan", error.message);
      setBulkUpdating(false);
      setBulkFinalConfirm(false);
      return;
    }
    
    await logAudit({
      supabase,
      action: "finalisasi",
      entityType: "payrolls",
      entityId: `bulk-final-${draftIds.length}`,
      entityLabel: `Bulk update ${draftIds.length} slip gaji ke Final`,
      metadata: { ids: draftIds, records: draftsToUpdate.map(r => ({ id: r.id, nama: r.pegawaiNama })) }
    });

    setPayrolls((prev) => prev.map((p) => draftIds.includes(p.id) ? { ...p, status: "Final", locked_at: lockedAt, locked_by: user?.id ?? null } : p));
    await fetchPayrolls();
    showToast("success", "Slip Difinalkan", `${draftIds.length} slip gaji berhasil diubah menjadi Final.`);
    
    // Update selected payroll if it's currently open
    if (selectedPayroll && draftIds.includes(selectedPayroll.id)) {
      setSelectedPayroll((prev) => prev ? { ...prev, status: "Final", locked_at: lockedAt, locked_by: user?.id ?? null } : null);
    }
    
    setBulkUpdating(false);
    setBulkFinalConfirm(false);
    setSelectedIds(new Set()); // Reset selection setelah aksi berhasil
  };

  const handleBulkDraft = async () => {
    if (!isSuperAdmin) {
      showToast("error", "Tidak Diizinkan", "Hanya super admin yang dapat mengembalikan Final ke Draft.");
      setBulkDraftConfirm(false);
      return;
    }
    if (activeMainTab !== "final") {
      showToast("error", "Tab Tidak Sesuai", "Batch Draft hanya bisa dilakukan dari tab Final.");
      setBulkDraftConfirm(false);
      return;
    }
    const scopedRows = getScopedSelectedRows();
    if (scopedRows.length === 0) return;
    setBulkUpdating(true);

    const finalsToUpdate = scopedRows.filter((p) => p.status === "Final");
    if (finalsToUpdate.length === 0) {
      showToast("error", "Info", "Semua slip yang dipilih sudah bukan Final.");
      setBulkUpdating(false);
      setBulkDraftConfirm(false);
      return;
    }

    const finalIds = finalsToUpdate.map((p) => p.id);
    const { error } = await supabase
      .from("payrolls")
      .update({ status: "Draft", locked_at: null, locked_by: null })
      .in("id", finalIds);

    if (error) {
      showToast("error", "Gagal Mengembalikan ke Draft", error.message);
      setBulkUpdating(false);
      setBulkDraftConfirm(false);
      return;
    }

    await logAudit({
      supabase,
      action: "status_change",
      entityType: "payrolls",
      entityId: `bulk-draft-${finalIds.length}`,
      entityLabel: `Bulk update ${finalIds.length} slip gaji ke Draft`,
      metadata: { from: "Final", to: "Draft", ids: finalIds, records: finalsToUpdate.map((r) => ({ id: r.id, nama: r.pegawaiNama })) },
    });

    setPayrolls((prev) =>
      prev.map((p) =>
        finalIds.includes(p.id) ? { ...p, status: "Draft", locked_at: null, locked_by: null } : p,
      ),
    );
    showToast("success", "Slip Dikembalikan", `${finalIds.length} slip gaji berhasil dikembalikan ke Draft.`);

    if (selectedPayroll && finalIds.includes(selectedPayroll.id)) {
      setSelectedPayroll((prev) =>
        prev ? { ...prev, status: "Draft", locked_at: null, locked_by: null } : null,
      );
    }

    setBulkUpdating(false);
    setBulkDraftConfirm(false);
    setSelectedIds(new Set());
  };

// ─── Export CSV Gaji Pokok ───
  const exportGapokCsv = async () => {
    const data = gapokFiltered;
    if (data.length === 0) {
      showToast("error", "Tidak Ada Data", "Tidak ada data gaji pokok untuk di-export.");
      return;
    }
    try {
      const periodLabel = formatPeriodLabel(periodKey);
      const filename = `Gaji_Pokok_${periodLabel.replace(/\s/g, "_")}.csv`;

      const csvEscape = (v: unknown): string => {
        const s = String(v ?? "");
        return /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };

      const headers = ["No", "ID", "Nama Pegawai", "Jabatan", "Status", "Gaji Pokok"];
      const rows = data.map((e, idx) => [
        idx + 1,
        e.id,
        e.nama,
        e.jabatan?.nama || "-",
        e.status,
        e.gaji_pokok || 0,
      ]);

      const csvContent = [
        headers.join(","),
        ...rows.map((r) => r.map(csvEscape).join(",")),
      ].join("\r\n");

      // UTF-8 BOM for Excel compatibility
      const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showToast("success", "Export CSV", `${data.length} data gaji pokok diekspor ke ${filename}.`);

      await logAudit({
        supabase,
        action: "export",
        entityType: "pegawai",
        entityLabel: `Export CSV Gaji Pokok ${periodLabel}`,
        metadata: { periode: periodKey, jumlah_pegawai: data.length, filename },
      });
    } catch (err) {
      console.error("[Payroll] Export CSV Gaji Pokok failed:", err);
      showToast("error", "Gagal Export", err instanceof Error ? err.message : "Tidak dapat membuat file CSV.");
    }
  };

  const ensureCanExportPayrollRecap = () => {
    if (payrolls.length === 0) {
      showToast("error", "Tidak Ada Data", "Periode ini belum memiliki payroll untuk direkap.");
      return false;
    }
    if (!isPayrollPeriodFullyFinal) {
      showToast("error", "Periode Belum Final", `Selesaikan ${worksheetCount} Worksheet dan ${draftCount} Draft sebelum export rekap resmi.`);
      return false;
    }
    return true;
  };

  const handleExportPayrollSlipPdf = async (row: PayrollRow) => {
    if (payrollExporting) return;
    if (row.status !== "Final") {
      showToast("error", "Slip Belum Final", "PDF slip hanya tersedia untuk payroll berstatus Final.");
      return;
    }
    setPayrollExporting({ type: "slip", payrollId: row.id });
    try {
      const filename = await exportPayrollSlipPdf(row, getPeriodRange(row.periode));
      const employee = getPayrollEmployeeSnapshot(row);
      showToast("success", "PDF Slip Dibuat", `${employee.nama} diexport ke ${filename}.`);
      await logAudit({
        supabase,
        action: "export",
        entityType: "payrolls",
        entityId: row.id,
        entityLabel: `Export PDF slip ${employee.nama} (${row.periode})`,
        metadata: { periode: row.periode, employee_id: row.employee_id, filename },
      });
    } catch (err) {
      showToast("error", "Gagal Export Slip", err instanceof Error ? err.message : "Tidak dapat membuat PDF slip.");
    } finally {
      setPayrollExporting(null);
    }
  };

  const handleExportPayrollRecapPdf = async () => {
    if (payrollExporting || !ensureCanExportPayrollRecap()) return;
    setPayrollExporting({ type: "recap-pdf" });
    try {
      const filename = await exportPayrollRecapPdf(finalReportRows, periodKey, period);
      showToast("success", "PDF Rekap Dibuat", `${finalReportRows.length} slip Final diexport ke ${filename}.`);
      await logAudit({
        supabase,
        action: "export",
        entityType: "payrolls",
        entityLabel: `Export PDF rekap payroll final ${periodKey}`,
        metadata: { periode: periodKey, jumlah_slip: finalReportRows.length, filename },
      });
    } catch (err) {
      showToast("error", "Gagal Export PDF", err instanceof Error ? err.message : "Tidak dapat membuat PDF rekap.");
    } finally {
      setPayrollExporting(null);
    }
  };

  const handleExportPayrollRecapXlsx = async () => {
    if (payrollExporting || !ensureCanExportPayrollRecap()) return;
    setPayrollExporting({ type: "recap-xlsx" });
    try {
      const filename = await exportPayrollRecapXlsx(finalReportRows, periodKey, period);
      showToast("success", "Excel Rekap Dibuat", `${finalReportRows.length} slip Final diexport ke ${filename}.`);
      await logAudit({
        supabase,
        action: "export",
        entityType: "payrolls",
        entityLabel: `Export Excel rekap payroll final ${periodKey}`,
        metadata: { periode: periodKey, jumlah_slip: finalReportRows.length, filename },
      });
    } catch (err) {
      showToast("error", "Gagal Export Excel", err instanceof Error ? err.message : "Tidak dapat membuat Excel rekap.");
    } finally {
      setPayrollExporting(null);
    }
  };

  // ─── Worksheet helpers ───
  const initWsData = useCallback((rows: PayrollRow[]) => {
    const data: Record<number, Record<string, number>> = {};
    const keterangan: Record<number, Record<string, string>> = {};
    rows.forEach((r) => {
      const vals: Record<string, number> = {};
      PENDAPATAN_FIELDS.forEach((f) => { vals[f.key] = (r as unknown as Record<string, number>)[f.key] || 0; });
      POTONGAN_FIELDS.forEach((f) => { vals[f.key] = (r as unknown as Record<string, number>)[f.key] || 0; });
      data[r.id] = vals;
      const ket: Record<string, string> = {};
      [...PENDAPATAN_FIELDS, ...POTONGAN_FIELDS].forEach((f) => {
        if (f.keteranganKey) ket[f.keteranganKey] = (r as unknown as Record<string, string | null>)[f.keteranganKey] || "";
      });
      keterangan[r.id] = ket;
    });
    setWsData(data);
    setWsKeterangan(keterangan);
    setWsChangedCells(new Map());
  }, []);

  // Init worksheet when payrolls change
  useEffect(() => {
    if (payrolls.length > 0) initWsData(payrolls);
  }, [payrolls, initWsData]);

  // Fetch breakdown potongan absen untuk row yang di-expand di worksheet
  useEffect(() => {
    if (wsExpandedId === null) return;
    const row = payrolls.find((r) => r.id === wsExpandedId);
    if (!row) return;
    if (wsAbsenBreakdown[wsExpandedId] !== undefined) return; // already fetched
    setWsAbsenLoading((prev) => ({ ...prev, [wsExpandedId]: true }));
    const startDate = row.periode_mulai || getPeriodRange(row.periode).start;
    const endDate = row.periode_selesai || getPeriodRange(row.periode).end;
    supabase
      .from("attendance_records")
      .select("tanggal, status, denda, durasi_telat")
      .gte("tanggal", startDate)
      .lte("tanggal", endDate)
      .eq("employee_id", row.employee_id)
      .gt("denda", 0)
      .order("tanggal", { ascending: true })
      .then(({ data }) => {
        let telat = 0, alpha = 0, lainnya = 0;
        (data || []).forEach((d) => {
          if (d.status === "Telat" || d.status === "Terlambat") telat += d.denda;
          else if (d.status === "Alpha") alpha += d.denda;
          else lainnya += d.denda;
        });
        setWsAbsenBreakdown((prev) => ({
          ...prev,
          [wsExpandedId]: { telat, alpha, lainnya, items: (data || []) as AbsenBreakdownItem[] },
        }));
        setWsAbsenLoading((prev) => ({ ...prev, [wsExpandedId]: false }));
      });

    // Fetch breakdown lembur disetujui untuk row yang sama
    if (wsLemburBreakdown[wsExpandedId] === undefined) {
      setWsLemburLoading((prev) => ({ ...prev, [wsExpandedId]: true }));
      supabase
        .from("overtime_requests")
        .select("tanggal, jam_mulai, jam_selesai, durasi_menit, rate_per_jam, total_lembur, alasan")
        .eq("status", "Disetujui")
        .eq("employee_id", row.employee_id)
        .gte("tanggal", startDate)
        .lte("tanggal", endDate)
        .order("tanggal", { ascending: true })
        .then(({ data }) => {
          const total = (data || []).reduce((s, x) => s + (x.total_lembur || 0), 0);
          setWsLemburBreakdown((prev) => ({
            ...prev,
            [wsExpandedId]: { total, items: (data || []) as LemburBreakdownItem[] },
          }));
          setWsLemburLoading((prev) => ({ ...prev, [wsExpandedId]: false }));
        });
    }
  }, [wsExpandedId, payrolls, wsAbsenBreakdown, wsLemburBreakdown]);

  /** Total cell yang berubah di seluruh worksheet (untuk header counter). */
  const wsTotalChanged = useMemo(() => {
    let total = 0;
    wsChangedCells.forEach((set) => { total += set.size; });
    return total;
  }, [wsChangedCells]);

  /** Total row yang punya minimal 1 cell berubah. */
  const wsRowsChanged = wsChangedCells.size;

  /** Cek apakah cell tertentu berubah. */
  const isCellChanged = useCallback((id: number, field: string) => {
    return wsChangedCells.get(id)?.has(field) ?? false;
  }, [wsChangedCells]);

  const handleWsChange = (id: number, field: string, rawValue: string) => {
    if (!canEditWorksheet) return;
    const row = payrolls.find((p) => p.id === id);
    if (row?.status === "Final") return;
    const value = parseCurrencyInput(rawValue);
    setWsData((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
    setWsChangedCells((prev) => {
      const next = new Map(prev);
      const cells = new Set(next.get(id) ?? []);
      cells.add(field);
      next.set(id, cells);
      return next;
    });
  };

  const handleWsKeteranganChange = (id: number, fieldKey: string, value: string) => {
    if (!canEditWorksheet) return;
    const row = payrolls.find((p) => p.id === id);
    if (row?.status === "Final") return;
    setWsKeterangan((prev) => ({ ...prev, [id]: { ...prev[id], [fieldKey]: value } }));
    setWsChangedCells((prev) => {
      const next = new Map(prev);
      const cells = new Set(next.get(id) ?? []);
      cells.add(fieldKey);
      next.set(id, cells);
      return next;
    });
  };

  const wsComputeTotals = (id: number) => {
    const vals = wsData[id];
    if (!vals) return { totalPendapatan: 0, totalPotongan: 0, netto: 0 };
    const totalPendapatan = PENDAPATAN_FIELDS.reduce((s, f) => s + (vals[f.key] || 0), 0);
    const totalPotongan = POTONGAN_FIELDS.reduce((s, f) => s + (vals[f.key] || 0), 0);
    return { totalPendapatan, totalPotongan, netto: totalPendapatan - totalPotongan };
  };

  const buildWsUpdatePayload = (id: number, vals: Record<string, number>, ket?: Record<string, string>) => {
    const payload: Record<string, number | string | null> = {};
    PENDAPATAN_FIELDS.filter((f) => !f.readonly).forEach((f) => { payload[f.key] = vals[f.key] || 0; });
    POTONGAN_FIELDS.filter((f) => !f.readonly).forEach((f) => { payload[f.key] = vals[f.key] || 0; });
    const keterangan = ket ?? wsKeterangan[id];
    if (keterangan) {
      [...PENDAPATAN_FIELDS, ...POTONGAN_FIELDS].forEach((f) => {
        if (f.keteranganKey) payload[f.keteranganKey] = keterangan[f.keteranganKey] || null;
      });
    }
    return payload;
  };

const wsSaveTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const wsSavingRowsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    return () => {
      wsSaveTimersRef.current.forEach((t) => clearTimeout(t));
      wsSaveTimersRef.current.clear();
    };
  }, []);

  const flushWsSaveRow = async (id: number, silent: boolean) => {
    const live = wsLiveRef.current;
    if (!live.wsChangedCells.has(id)) return;
    if (!live.canEditWorksheet) {
      if (!silent) showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin edit worksheet.");
      return;
    }
    if (wsSavingRowsRef.current.has(id)) {
      const timer = setTimeout(() => flushWsSaveRow(id, silent), 400);
      wsSaveTimersRef.current.set(id, timer);
      return;
    }
    const vals = live.wsData[id];
    if (!vals) return;

    const row = live.payrolls.find((p) => p.id === id);
    const status = row?.status;
    if (!status || status === "Final") {
      if (!silent) showToast("error", "Slip Terkunci", "Slip Final tidak dapat diedit.");
      return;
    }

    const savedCells = new Set(live.wsChangedCells.get(id) ?? []);
    const changedCellCount = savedCells.size;
    wsSavingRowsRef.current.add(id);
    setWsSaving(true);
    const { data, error } = await supabase
      .from("payrolls")
      .update(buildWsUpdatePayload(id, vals, live.wsKeterangan[id]))
      .eq("id", id)
      .eq("status", status)
      .select("id");
    wsSavingRowsRef.current.delete(id);
    setWsSaving(false);

    if (error || !data || data.length === 0) {
      showToast("error", "Gagal Menyimpan", error?.message || "Data sudah berubah status (mis. sudah Final). Muat ulang halaman.");
      return;
    }

    const statusLabel = status === "Draft" ? "Draft" : "Worksheet";
    await logAudit({
      supabase,
      action: "update",
      entityType: "payrolls",
      entityLabel: `${statusLabel} ${row?.pegawaiNama || row?.employee_id || id}`,
      metadata: {
        periode: periodKey,
        payroll_id: id,
        employee_id: row?.employee_id,
        jumlah_cell: changedCellCount,
      },
    });

    setWsChangedCells((prev) => {
      const next = new Map(prev);
      const cur = next.get(id);
      if (!cur) return next;
      const remaining = new Set([...cur].filter((c) => !savedCells.has(c)));
      if (remaining.size > 0) next.set(id, remaining);
      else next.delete(id);
      return next;
    });

    if (!silent) {
      showToast("success", `${statusLabel} Disimpan`, `${row?.pegawaiNama || "Pegawai"} berhasil diperbarui.`);
      if (live.wsChangedCells.size === 1) {
        await fetchPayrolls();
      }
    }
  };

  const handleWsSaveRow = (id: number): Promise<void> => {
    flushWsSaveRow(id, false);
    return Promise.resolve();
  };

  /** Autosave silent: Enter (immediate) atau pindah sel (debounce 450ms). */
  const handleWsAutoSave = (id: number, immediate: boolean) => {
    const existing = wsSaveTimersRef.current.get(id);
    if (existing) clearTimeout(existing);
    wsSaveTimersRef.current.delete(id);
    if (immediate) {
      flushWsSaveRow(id, true);
      return;
    }
    const timer = setTimeout(() => {
      wsSaveTimersRef.current.delete(id);
      flushWsSaveRow(id, true);
    }, 450);
    wsSaveTimersRef.current.set(id, timer);
  };

  /** Reorder global: pindahkan `movedId` sebelum/sesudah `targetId` (optimistic + upsert).
   *  Group-aware: pegawai yang dipindah mengikuti grup target (masuk/keluar grup otomatis). */
  const handleReorderRow = useCallback((movedId: string, targetId: string, placement: "before" | "after") => {
    if (!canEdit || orderSaving || groupSaving) return;
    if (movedId === targetId) return;
    const canonical = orderedEmployeeIds;
    if (!canonical.includes(movedId) || !canonical.includes(targetId)) return;
    const next = canonical.filter((id) => id !== movedId);
    const tIdx = next.indexOf(targetId);
    if (tIdx < 0) return;
    next.splice(placement === "after" ? tIdx + 1 : tIdx, 0, movedId);

    // Group pegawai pindah mengikuti grup target; tanpa grup = bukan anggota grup mana pun.
    const prevGroups = employeeGroups;
    const movedGroup = employeeGroups.get(movedId);
    const targetGroup = employeeGroups.get(targetId);
    const nextGroups = new Map(prevGroups);
    if (movedGroup !== targetGroup) {
      if (targetGroup === undefined) nextGroups.delete(movedId);
      else nextGroups.set(movedId, targetGroup);
    }

    const prevOrder = payrollOrder;
    setPayrollOrder(new Map(next.map((id, i) => [id, i + 1])));
    setEmployeeGroups(nextGroups);
    setOrderSaving(true);
    persistOrderAndMembership(next, nextGroups, prevGroups).then(() => {
      setOrderSaving(false);
      setOrderSavedTick((t) => t + 1);
    }).catch(() => {
      setOrderSaving(false);
      setPayrollOrder(prevOrder);
      setEmployeeGroups(prevGroups);
      showToast("error", "Gagal Menyimpan Urutan", "Perubahan urutan dibatalkan.");
    });
  }, [canEdit, orderSaving, groupSaving, orderedEmployeeIds, employeeGroups, payrollOrder, showToast]);

  /** Pindahkan pegawai ke kelompok tertentu (atau null = keluar dari kelompok), tanpa mengubah urutan global lain. */
  const handleMoveToGroup = useCallback((movedId: string, groupId: number | null) => {
    if (!canEdit || orderSaving || groupSaving) return;
    const prevGroups = employeeGroups;
    const nextGroups = new Map(prevGroups);
    if (groupId === null) nextGroups.delete(movedId);
    else nextGroups.set(movedId, groupId);
    if (nextGroups.get(movedId) === prevGroups.get(movedId)) return;

    setEmployeeGroups(nextGroups);
    setGroupSaving(true);
    persistMembershipOnly(nextGroups, prevGroups).then(() => {
      setGroupSaving(false);
      setGroupSavedTick((t) => t + 1);
    }).catch(() => {
      setGroupSaving(false);
      setEmployeeGroups(prevGroups);
      showToast("error", "Gagal Menyimpan Kelompok", "Perubahan kelompok dibatalkan.");
    });
  }, [canEdit, orderSaving, groupSaving, employeeGroups, showToast]);

  /** Buat kelompok baru dengan anggota terpilih (urutan sesuai tampilan saat ini). */
  const handleCreateGroup = useCallback(async (nama: string, warna: string, memberIds: string[]) => {
    if (!canEdit || memberIds.length === 0 || !nama.trim()) return false;
    try {
      const { data: newGroup, error: err1 } = await supabase
        .from("payroll_groups")
        .insert({ nama: nama.trim(), warna, sort_order: groups.length + 1 })
        .select()
        .single();
      if (err1) throw err1;
      const gid = (newGroup as DbPayrollGroup).id;
      const { error: err2 } = await supabase
        .from("payroll_employee_groups")
        .upsert(memberIds.map((id, i) => ({ employee_id: id, group_id: gid, member_sort_order: i + 1 })), { onConflict: "employee_id" });
      if (err2) throw err2;
      const prevGroups = employeeGroups;
      const nextGroups = new Map(prevGroups);
      memberIds.forEach((id) => nextGroups.set(id, gid));
      setGroups((prev) => [...prev, { ...newGroup } as DbPayrollGroup].sort((a, b) => a.sort_order - b.sort_order));
      setEmployeeGroups(nextGroups);
      setGroupSavedTick((t) => t + 1);
      return true;
    } catch (err) {
      showToast("error", "Gagal Membuat Kelompok", err instanceof Error ? err.message : "Terjadi kesalahan.");
      return false;
    }
  }, [canEdit, groups, employeeGroups, showToast]);

  /** Hapus kelompok (anggota otomatis keluar). */
  const handleDeleteGroup = useCallback((groupId: number) => {
    if (!canEdit) return;
    const prevGroups = employeeGroups;
    const prevGroupsList = groups;
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    setEmployeeGroups((prev) => {
      const next = new Map(prev);
      const toDelete = [...next.entries()].filter(([, gid]) => gid === groupId).map(([id]) => id);
      toDelete.forEach((id) => next.delete(id));
      return next;
    });
    setGroupSaving(true);
    supabase.from("payroll_groups").delete().eq("id", groupId).then(({ error }) => {
      setGroupSaving(false);
      if (error) {
        setGroups(prevGroupsList);
        setEmployeeGroups(prevGroups);
        showToast("error", "Gagal Menghapus Kelompok", error.message);
      } else {
        setGroupSavedTick((t) => t + 1);
      }
    });
  }, [canEdit, groups, employeeGroups, showToast]);

  // ─── Helper persistensi order + keanggotaan grup ───
  /** Tulis ulang payroll_employee_order + payroll_employee_groups (bulk upsert atomik). */
  const persistOrderAndMembership = useCallback(async (
    orderIds: string[],
    nextGroups: Map<string, number>,
    prevGroups: Map<string, number>,
  ) => {
    const { error: errOrder } = await supabase
      .from("payroll_employee_order")
      .upsert(orderIds.map((id, i) => ({ employee_id: id, sort_order: i + 1 })), { onConflict: "employee_id" });
    if (errOrder) throw errOrder;
    const removedIds = [...prevGroups.keys()].filter((id) => !nextGroups.has(id));
    if (removedIds.length > 0) {
      const { error: errDelete } = await supabase
        .from("payroll_employee_groups")
        .delete()
        .in("employee_id", removedIds);
      if (errDelete) throw errDelete;
    }
    // member_sort_order = urutan tampilan di dalam kelompok (nilai fallback; urutan utama tetap payroll_employee_order).
    const members = [...nextGroups.entries()].map(([employee_id, group_id]) => ({
      employee_id,
      group_id,
      member_sort_order: orderIds.indexOf(employee_id) + 1,
    }));
    if (members.length === 0) return;
    const { error: errMember } = await supabase
      .from("payroll_employee_groups")
      .upsert(members, { onConflict: "employee_id" });
    if (errMember) throw errMember;
  }, []);

  /** Tulis payroll_employee_groups saja (pindah grup tanpa ubah urutan global). */
  const persistMembershipOnly = useCallback(async (nextGroups: Map<string, number>, prevGroups: Map<string, number>) => {
    const members = [...nextGroups.entries()].map(([employee_id, group_id]) => ({
      employee_id,
      group_id,
      member_sort_order: orderedEmployeeIds.indexOf(employee_id) + 1,
    }));
    const { error: errUpsert } = await supabase
      .from("payroll_employee_groups")
      .upsert(members, { onConflict: "employee_id" });
    if (errUpsert) throw errUpsert;
    const removedIds = [...prevGroups.keys()].filter((id) => !nextGroups.has(id));
    if (removedIds.length > 0) {
      const { error: errDelete } = await supabase
        .from("payroll_employee_groups")
        .delete()
        .in("employee_id", removedIds);
      if (errDelete) throw errDelete;
    }
  }, [orderedEmployeeIds]);

  /** Reorder prioritas kelompok (drag header kelompok). */
  const handleReorderGroups = useCallback((fromId: number, toId: number) => {
    if (!canEdit || groupSaving) return;
    if (fromId === toId) return;
    const prev = groups;
    const next = [...groups];
    const fromIdx = next.findIndex((g) => g.id === fromId);
    const toIdx = next.findIndex((g) => g.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    next.splice(fromIdx, 1);
    next.splice(toIdx, 0, prev[fromIdx]);
    const withOrder = next.map((g, i) => ({ ...g, sort_order: i + 1 }));
    setGroups(withOrder);
    setGroupSaving(true);
    supabase
      .from("payroll_groups")
      .upsert(withOrder.map((g) => ({ id: g.id, sort_order: g.sort_order })), { onConflict: "id" })
      .then(({ error }) => {
        setGroupSaving(false);
        if (error) {
          setGroups(prev);
          showToast("error", "Gagal Menyimpan Prioritas", error.message);
        } else {
          setGroupSavedTick((t) => t + 1);
        }
      });
  }, [canEdit, groupSaving, groups, showToast]);

  // ─── Batch Fill handler ───
  const BATCH_FILL_OPTIONS = [
    ...PENDAPATAN_FIELDS.filter((f) => !f.readonly),
    ...POTONGAN_FIELDS.filter((f) => !f.readonly),
  ];

  /** Hitung target rows yang akan terkena batch fill (untuk preview & apply). */
  const computeBatchFillTargets = useCallback((rows: PayrollRow[]) => {
    if (!batchField) return [] as PayrollRow[];
    return rows.filter((row) => {
      if (batchFilter === "kosong") {
        const current = (wsData[row.id] || {})[batchField] || 0;
        return current === 0;
      }
      return true;
    });
  }, [batchField, batchFilter, wsData]);

  const handleBatchFill = () => {
    if (!canEditWorksheet) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin edit worksheet.");
      return;
    }
    if (!batchField) return;
    const value = parseCurrencyInput(batchValue);
    const targets = computeBatchFillTargets(filtered);
    if (targets.length === 0) {
      showToast("error", "Tidak Ada Target", "Tidak ada pegawai yang cocok dengan target Batch Fill.");
      return;
    }
    const newData = { ...wsData };
    const newChangedCells = new Map(wsChangedCells);
    targets.forEach((row) => {
      if (newData[row.id]) {
        newData[row.id] = { ...newData[row.id], [batchField]: value };
        const cells = new Set(newChangedCells.get(row.id) ?? []);
        cells.add(batchField);
        newChangedCells.set(row.id, cells);
      }
    });
    setWsData(newData);
    setWsChangedCells(newChangedCells);
    setShowBatchFill(false);
    setBatchField("");
    setBatchValue("");
    setBatchFilter("semua");
    const fieldLabel = BATCH_FILL_OPTIONS.find((f) => f.key === batchField)?.label || batchField;
    showToast("success", "Batch Fill Berhasil", `${targets.length} pegawai diisi ${fieldLabel} = ${formatCurrency(value)}`);
  };

  // ─── Gapok handlers (wajib tanggal efektif untuk prorata yang dapat diaudit) ───
  const handleGapokEdit = (empId: string, currentValue: number) => {
    setGapokEditId(empId);
    setGapokEditValue(formatInputCurrency(currentValue));
    setGapokEffectiveDate(new Date().toISOString().slice(0, 10));
  };

  const handleGapokCancel = () => {
    setGapokEditId(null);
    setGapokEditValue("");
    setGapokEffectiveDate("");
  };

  const handleGapokSave = async (empId: string) => {
    if (!canEdit) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin edit gaji pokok.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(gapokEffectiveDate)) {
      showToast("error", "Tanggal Efektif Wajib", "Pilih tanggal efektif berlakunya gapok baru.");
      return;
    }
    const value = parseCurrencyInput(gapokEditValue);
    setGapokSaving(true);
    const { data, error } = await supabase.rpc("set_employee_gapok", { p_employee_id: empId, p_amount: value, p_effective_date: gapokEffectiveDate });
    setGapokSaving(false);
    if (error) {
      showToast("error", "Gagal Menyimpan", error.message);
      return;
    }
    const savedValue = Array.isArray(data) && data[0]?.new_gapok != null
      ? Number(data[0].new_gapok)
      : value;
    setEmployees((prev) => prev.map((e) => e.id === empId ? { ...e, gaji_pokok: savedValue } : e));
    await logAudit({
      supabase,
      action: "update",
      entityType: "employee_gapok_history",
      entityId: empId,
      entityLabel: `Gapok ${empId} efektif ${gapokEffectiveDate}`,
      metadata: { employee_id: empId, amount: savedValue, effective_date: gapokEffectiveDate },
    });
    setGapokEditId(null);
    setGapokEditValue("");
    setGapokEffectiveDate("");
    showToast("success", "Gaji Pokok Diperbarui", `Berlaku sejak ${gapokEffectiveDate}.`);
  };

  // ─── Gapok filter & paginate ───
  const gapokFiltered = orderedEmployees.filter((e) => {
    // Search
    const matchSearch =
      e.nama.toLowerCase().includes(gapokSearch.toLowerCase()) ||
      e.id.toLowerCase().includes(gapokSearch.toLowerCase()) ||
      (e.jabatan?.nama || "").toLowerCase().includes(gapokSearch.toLowerCase());
    if (!matchSearch) return false;
    // Status filter
    if (gapokStatusFilter !== "semua" && e.status !== gapokStatusFilter) return false;
    // Gapok isi filter
    if (gapokIsiFilter === "terisi" && !e.gaji_pokok) return false;
    if (gapokIsiFilter === "belum" && e.gaji_pokok) return false;
    return true;
  });
  const gapokPaged = gapokFiltered.slice((gapokPage - 1) * GAPOK_PAGE_SIZE, gapokPage * GAPOK_PAGE_SIZE);
  const gapokTotalGapok = employees.reduce((s, e) => s + (e.gaji_pokok || 0), 0);
  const gapokBelumDiisi = employees.filter((e) => !e.gaji_pokok).length;

  // ─── Filter & paginate (by tab + search) ───
  const tabFiltered = getRowsForMainTab(activeMainTab);
  const filtered = activeMainTab === "laporan" ? tabFiltered : getFilteredRowsForMainTab(activeMainTab);
  const paged = filtered.slice((page - 1) * PAYROLL_PAGE_SIZE, page * PAYROLL_PAGE_SIZE);
  const scopedSelectedRows = filtered.filter((p) => selectedIds.has(p.id));
  const scopedSelectedIds = scopedSelectedRows.map((p) => p.id);
  const scopedDraftSelectedCount = scopedSelectedRows.filter((p) => p.status === "Draft").length;
  const scopedFinalSelectedCount = scopedSelectedRows.filter((p) => p.status === "Final").length;
  const hasUnsavedBuatSlipSelection = buatSlipConfirm?.ids.some((id) => wsChangedCells.has(id)) ?? false;

  // ─── Summary ───
  const totalNetto = payrolls.reduce((s, p) => s + p.netto, 0);
  const totalPendapatanAll = payrolls.reduce((s, p) => s + p.total_pendapatan, 0);
  const totalPegawai = payrolls.length;
  const draftCount = payrolls.filter((p) => p.status === "Draft").length;
  const finalCount = payrolls.filter((p) => p.status === "Final").length;
  const worksheetCount = payrolls.filter((p) => p.status === "Worksheet").length;
  const finalReportRows = getRowsForMainTab("laporan");
  const isPayrollPeriodFullyFinal = payrolls.length > 0 && worksheetCount === 0 && draftCount === 0 && finalCount === payrolls.length;
  const payrollRecapDisabled = loading || !!payrollExporting || !isPayrollPeriodFullyFinal;
  const isSlipExporting = payrollExporting?.type === "slip";
  const isSlipExportingFor = (payrollId: number) => payrollExporting?.type === "slip" && payrollExporting.payrollId === payrollId;
  const isRecapPdfExporting = payrollExporting?.type === "recap-pdf";
  const isRecapXlsxExporting = payrollExporting?.type === "recap-xlsx";

  // ─── Periode navigation: berurutan (tidak boleh melompat) ───
  const prevPeriod = () => {
    setPeriodKey(shiftPeriodKey(periodKey, -1));
    setPage(1);
  };

  /** Pindah ke periode berikutnya; periode kosong tetap boleh dilewati. */
  const nextPeriod = async () => {
    if (nextChecking) return;
    setNextChecking(true);
    try {
      const state = await fetchPeriodState(periodKey);
      if (state.error) {
        showToast("error", "Validasi Periode Gagal", "Status periode tidak dapat diperiksa. Perpindahan periode dibatalkan.");
        return;
      }
      if (state.worksheet > 0) {
        showToast("error", "Worksheet Belum Selesai", `Periode ${formatPeriodLabel(periodKey)} masih memiliki ${state.worksheet} Worksheet. Selesaikan dan finalisasi seluruh slip terlebih dahulu.`);
        return;
      }
      if (state.draft > 0) {
        showToast("error", "Periode Belum Final", `Periode ${formatPeriodLabel(periodKey)} masih memiliki ${state.draft} slip Draft. Finalisasi seluruh slip sebelum melanjutkan ke periode berikutnya.`);
        return;
      }
      setPeriodKey(shiftPeriodKey(periodKey, 1));
      setPage(1);
    } finally {
      setNextChecking(false);
    }
  };

// ─── Compute Worksheet (auto-recompute) ───
  const handleComputeWorksheet = async (specificPeriod?: string) => {
    if (!canEdit) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin menghitung worksheet.");
      return;
    }
    if (wsComputingRef.current) {
      showToast("error", "Proses Sedang Berjalan", "Perhitungan worksheet masih berlangsung. Mohon tunggu sampai selesai.");
      return;
    }
    wsComputingRef.current = true;
    const targetPeriod = specificPeriod || periodKey;
    setWsComputing(true);
    const genPeriod = getPeriodRange(targetPeriod);
    try {
      // ── Validasi 1: periode target belum boleh memiliki payroll (cegah duplikasi) ──
      const targetState = await fetchPeriodState(targetPeriod);
      if (targetState.error) {
        showToast("error", "Validasi Gagal", "Data periode tidak dapat diverifikasi. Perhitungan dibatalkan dan tidak ada perubahan yang dilakukan.");
        return;
      }
      if (targetState.total > 0) {
        if (targetState.duplicates > 0) {
          showToast("error", "Data Payroll Duplikat", `Ditemukan payroll ganda untuk pegawai pada periode ${formatPeriodLabel(targetPeriod)}. Perhitungan dibatalkan.`);
        } else {
          showToast("error", "Periode Sudah Memiliki Data", `Periode ${formatPeriodLabel(targetPeriod)} sudah memiliki ${targetState.total} baris payroll. Perhitungan dibatalkan agar tidak terjadi duplikasi. Muat ulang halaman untuk memperbarui Worksheet otomatis.`);
        }
        return;
      }

      // ── Validasi 2: periode sebelumnya harus seluruhnya Final (tidak boleh melompat) ──
      const prevKey = shiftPeriodKey(targetPeriod, -1);
      const prevState = await fetchPeriodState(prevKey);
      if (prevState.error) {
        showToast("error", "Validasi Gagal", `Data periode sebelumnya (${formatPeriodLabel(prevKey)}) tidak dapat diverifikasi. Perhitungan dibatalkan.`);
        return;
      }
      if (prevState.total === 0) {
        if (!isSuperAdmin) {
          showToast("error", "Periode Belum Diproses", `Periode ${formatPeriodLabel(prevKey)} belum memiliki data payroll. Hitung dan finalisasi periode sebelumnya terlebih dahulu, atau minta Super Admin menetapkan periode awal.`);
          return;
        }
      } else if (prevState.worksheet > 0) {
        showToast("error", "Worksheet Belum Selesai", `Periode ${formatPeriodLabel(prevKey)} masih memiliki ${prevState.worksheet} Worksheet. Selesaikan dan finalisasi seluruh slip terlebih dahulu.`);
        return;
      } else if (prevState.draft > 0) {
        showToast("error", "Periode Belum Final", `Periode ${formatPeriodLabel(prevKey)} masih memiliki ${prevState.draft} slip Draft. Finalisasi seluruh slip terlebih dahulu.`);
        return;
      }

      // 1. Fetch semua pegawai. Gaji pokok selalu mengikuti master pegawai.
      const { data: allEmps, error: empErr } = await supabase
        .from("pegawai")
        .select("id, nama, gaji_pokok, tanggal_keluar, status, tanggal_bergabung, non_active_periods")
        .order("nama");
      if (empErr || !allEmps) {
        showToast("error", "Gagal Memuat Pegawai", (empErr as { message?: string } | null)?.message || "Unknown error");
        setWsComputing(false);
        return;
      }

      // 2. Validasi data tanggal nonaktif: Tidak Aktif tanpa tanggal wajib diperbaiki dulu.
      type Emp = { id: string; nama: string; status: string; gaji_pokok?: number; tanggal_keluar: string | null; tanggal_bergabung: string | null; non_active_periods: NonActivePeriod[] | null };
      const typedEmps = allEmps as Emp[];
      const missingExit = typedEmps.filter((e) => e.status === "Tidak Aktif" && !e.tanggal_keluar);
      if (missingExit.length > 0) {
        showToast("error", "Tanggal Nonaktif Belum Lengkap", `${missingExit.slice(0, 5).map((e) => e.nama).join(", ")}${missingExit.length > 5 ? ` (+${missingExit.length - 5} lainnya)` : ""} berstatus Tidak Aktif tanpa Tanggal Mulai Tidak Aktif. Lengkapi dulu sebelum Hitung Worksheet.`);
        setWsComputing(false);
        return;
      }

      // 3. Fetch delivery points, attendance, lembur dalam periode (dengan tanggal untuk filter aktif).
      const totalDays = countDaysInRange(genPeriod.start, genPeriod.end);
      const [backupLiburSettings, dpData, maintenanceData] = await Promise.all([
        fetchBackupLiburSettings(),
        fetchAllRanges<BackupLiburPoint & { total: number }>((from, to) =>
          supabase
            .from("delivery_points")
            .select("employee_id, total, tanggal, status_id, role")
            .gte("tanggal", genPeriod.start)
            .lte("tanggal", genPeriod.end)
            .in("employee_id", typedEmps.map((e) => e.id))
            .order("id", { ascending: true })
            .range(from, to)
        ),
        fetchAllRanges<MaintenanceSource>((from, to) =>
          supabase.from("backup_libur_requests").select("employee_id, tanggal, status, nominal").eq("status", "Disetujui").gte("tanggal", genPeriod.start).lte("tanggal", genPeriod.end).in("employee_id", typedEmps.map((e) => e.id)).order("id", { ascending: true }).range(from, to)
        ),
      ]);
      const empMap = new Map(typedEmps.map((e) => [e.id, e]));
      const isActiveFor = (employeeId: string, tanggal: string | null | undefined): boolean => {
        const emp = empMap.get(employeeId);
        if (!emp || !tanggal) return false;
        return isEmployeeActiveOnDate(tanggal, emp);
      };
      const activeDpData = filterPayrollPoints(dpData, empMap);
      const dpTotals = new Map<string, number>();
      activeDpData.forEach((d) => {
        if (!d.employee_id) return;
        dpTotals.set(d.employee_id, (dpTotals.get(d.employee_id) || 0) + d.total);
      });
      const backupLiburByEmployee = calculateBackupLiburByEmployee(activeDpData, backupLiburSettings);

      const maintenanceByEmployee = calculateMaintenanceBackup(maintenanceData.filter((r) => isActiveFor(r.employee_id, r.tanggal)));
      const attData = await fetchAllRanges<{ employee_id: string; denda: number; tanggal: string; status: string }>((from, to) =>
        supabase
          .from("attendance_records")
          .select("employee_id, denda, tanggal, status")
          .gte("tanggal", genPeriod.start)
          .lte("tanggal", genPeriod.end)
          .in("employee_id", typedEmps.map((e) => e.id))
          .order("id", { ascending: true })
          .range(from, to)
      );
      const dendaTotals = new Map<string, number>();
      attData.forEach((d) => {
        if (!d.employee_id || !d.tanggal || !isActiveFor(d.employee_id, d.tanggal)) return;
        dendaTotals.set(d.employee_id, (dendaTotals.get(d.employee_id) || 0) + d.denda);
      });

      const lemburData = await fetchAllRanges<{ employee_id: string; total_lembur: number | null; tanggal: string }>((from, to) =>
        supabase
          .from("overtime_requests")
          .select("employee_id, total_lembur, tanggal")
          .eq("status", "Disetujui")
          .gte("tanggal", genPeriod.start)
          .lte("tanggal", genPeriod.end)
          .in("employee_id", typedEmps.map((e) => e.id))
          .order("id", { ascending: true })
          .range(from, to)
      );
      const lemburTotals = new Map<string, number>();
      lemburData.forEach((d) => {
        if (!d.employee_id || !d.tanggal || !isActiveFor(d.employee_id, d.tanggal)) return;
        lemburTotals.set(d.employee_id, (lemburTotals.get(d.employee_id) || 0) + (d.total_lembur || 0));
      });

      // 4. Bangun insert rows untuk pegawai yang eligible, dengan prorata gapok.
      const computedAt = new Date().toISOString();
      const inserts = typedEmps.flatMap((e) => {
        const monthly = e.gaji_pokok || 0;
        if (!hasActiveDayInPeriod(e, genPeriod.start, genPeriod.end)) return [];
        const activeDays = countActiveDaysInPeriod(e, genPeriod.start, genPeriod.end);
        if (activeDays <= 0) return [];
        const prorata = computeGapokProrata(monthly, activeDays, totalDays, GAPOK_PRORATA_DIVISOR);

        const sourceTitik = dpTotals.get(e.id) || 0;
        const sourceLembur = lemburTotals.get(e.id) || 0;
        const totalPotongan = dendaTotals.get(e.id) || 0;
        const backupLibur = getBackupLiburPayrollValues(backupLiburByEmployee, e.id, backupLiburSettings);
        const maintenance = maintenanceByEmployee.get(e.id) || { days: 0, total: 0 };

        return [{
          employee_id: e.id,
          periode: targetPeriod,
          periode_mulai: genPeriod.start,
          periode_selesai: genPeriod.end,
          gaji_pokok: prorata.amount,
          pendapatan_titik: sourceTitik,
          ...backupLibur,
          tambahan_backup_libur: backupLibur.tambahan_backup_libur + maintenance.total,
          backup_libur_maintenance_days: maintenance.days,
          backup_libur_maintenance_total: maintenance.total,
          extra_job: 0,
          uang_makan: 0,
          insentif: 0,
          tunjangan_jabatan: 0,
          transport: 0,
          tunjangan_lain: 0,
          tambahan_lain: 0,
          lembur: sourceLembur,
          koperasi: 0,
          pinjaman_perusahaan: 0,
          potongan_absen: totalPotongan,
          potongan_lain: 0,
          jht: 0,
          bpjs_kesehatan: 0,
          status: "Worksheet",
          catatan: null,
          extra_job_keterangan: null,
          insentif_keterangan: null,
          koperasi_keterangan: null,
          pinjaman_perusahaan_keterangan: null,
          potongan_lain_keterangan: null,
          last_recomputed_at: computedAt,
          source_gaji_pokok: prorata.monthly,
          source_titik: sourceTitik,
          source_lembur: sourceLembur,
          gapok_bulanan: prorata.monthly,
          gapok_hari_aktif: prorata.activeDays,
          gapok_total_hari: prorata.totalDays,
          gapok_pembagi: prorata.divisor,
          gapok_is_prorata: prorata.isProrata,
          gapok_rincian: formatGapokProrataDetail(prorata),
        }];
      });

      if (inserts.length === 0) {
        showToast("error", "Tidak Ada Data", "Tidak ada pegawai aktif pada periode ini.");
        setWsComputing(false);
        return;
      }

      const { error: insErr } = await supabase.from("payrolls").insert(inserts);
      if (insErr) {
        showToast("error", "Gagal Menyimpan", insErr.message);
        setWsComputing(false);
        return;
      }

      const prorataCount = inserts.filter((r) => (r as { gapok_is_prorata?: boolean }).gapok_is_prorata).length;
      showToast("success", "Worksheet Diperbarui", `${inserts.length} baris worksheet dihitung untuk ${formatPeriodLabel(targetPeriod)}${prorataCount > 0 ? ` (${prorataCount} prorata).` : "."}`);
      // Audit log
      await logAudit({
        supabase,
        action: "generate",
        entityType: "payrolls",
        entityLabel: `Worksheet ${formatPeriodLabel(targetPeriod)}`,
        metadata: {
          periode: targetPeriod,
          jumlah_baris: inserts.length,
          jumlah_prorata: prorataCount,
          prorata: { pembagi: GAPOK_PRORATA_DIVISOR, total_hari: totalDays },
          rentang: `${genPeriod.start} – ${genPeriod.end}`,
        },
      });
      // Reload
      setReloadKey((k) => k + 1);
    } catch (e) {
      showToast("error", "Error", (e as Error).message);
    } finally {
      wsComputingRef.current = false;
      setWsComputing(false);
    }
  };

  // ─── Salin input manual dari periode sebelumnya (isi yang masih kosong) ───
  const handleCopyInputsFromPrev = async () => {
    if (!canEditWorksheet) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin mengubah worksheet.");
      return;
    }
    if (copyInputsRef.current) {
      showToast("error", "Proses Sedang Berjalan", "Penyalinan input manual masih berlangsung. Mohon tunggu sampai selesai.");
      return;
    }
    if (wsChangedCells.size > 0) {
      showToast("error", "Simpan Worksheet Dulu", "Ada perubahan worksheet yang belum disimpan. Simpan atau reset sebelum menyalin input dari periode sebelumnya.");
      return;
    }
    const worksheetRows = payrolls.filter((p) => p.status === "Worksheet");
    if (worksheetRows.length === 0) {
      showToast("error", "Tidak Ada Worksheet", "Tidak ada baris Worksheet pada periode ini untuk disalin. Hitung Worksheet terlebih dahulu.");
      return;
    }

    copyInputsRef.current = true;
    setCopyInputsBusy(true);
    try {
      // ── Validasi: periode sumber (sebelumnya) harus seluruhnya Final ──
      const prevKey = shiftPeriodKey(periodKey, -1);
      const prevState = await fetchPeriodState(prevKey);
      if (prevState.error) {
        showToast("error", "Validasi Gagal", `Data periode ${formatPeriodLabel(prevKey)} tidak dapat diverifikasi. Penyalinan dibatalkan.`);
        return;
      }
      if (prevState.total === 0) {
        showToast("error", "Periode Sumber Belum Diproses", `Periode ${formatPeriodLabel(prevKey)} belum memiliki data payroll. Input manual tidak dapat disalin.`);
        return;
      }
      if (prevState.worksheet > 0) {
        showToast("error", "Periode Sumber Belum Selesai", `Periode ${formatPeriodLabel(prevKey)} masih memiliki ${prevState.worksheet} Worksheet. Finalisasi seluruh slip terlebih dahulu.`);
        return;
      }
      if (prevState.draft > 0) {
        showToast("error", "Periode Sumber Belum Final", `Periode ${formatPeriodLabel(prevKey)} masih memiliki ${prevState.draft} slip Draft. Finalisasi seluruh slip sebelum menyalin input.`);
        return;
      }

      // RPC transaksional: salin hanya field manual yang masih kosong, tanpa menyentuh kolom generated.
      const { data: copyResult, error: copyErr } = await supabase.rpc(
        "copy_payroll_manual_inputs_from_previous",
        { p_target_period: periodKey, p_source_period: prevKey }
      );
      if (copyErr) {
        const msg = copyErr.message || "";
        if (msg.includes("source_period_empty")) {
          showToast("error", "Periode Sumber Belum Diproses", `Periode ${formatPeriodLabel(prevKey)} belum memiliki data payroll. Input manual tidak dapat disalin.`);
        } else if (msg.includes("source_period_has_worksheet")) {
          showToast("error", "Periode Sumber Belum Selesai", `Periode ${formatPeriodLabel(prevKey)} masih memiliki Worksheet. Finalisasi seluruh slip terlebih dahulu.`);
        } else if (msg.includes("source_period_has_draft")) {
          showToast("error", "Periode Sumber Belum Final", `Periode ${formatPeriodLabel(prevKey)} masih memiliki slip Draft. Finalisasi seluruh slip sebelum menyalin input.`);
        } else if (msg.includes("insufficient_payroll_permission")) {
          showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin menyalin input manual.");
        } else if (msg.includes("invalid_period_format")) {
          showToast("error", "Periode Tidak Valid", "Format periode tidak valid. Penyalinan dibatalkan.");
        } else if (msg.includes("source_period_not_previous")) {
          showToast("error", "Periode Sumber Tidak Valid", "Periode sumber harus tepat satu bulan sebelum periode target.");
        } else if (msg.includes("duplicate_payroll_rows")) {
          showToast("error", "Data Payroll Duplikat", "Ditemukan payroll ganda pada periode sumber atau target. Bersihkan duplikat terlebih dahulu.");
        } else {
          showToast("error", "Gagal Menyalin", copyErr.message || "Input manual tidak dapat disalin dari periode sebelumnya.");
        }
        return;
      }

      const stats = (Array.isArray(copyResult) ? copyResult[0] : copyResult) as {
        updated_count?: number;
        without_source_count?: number;
        unchanged_count?: number;
      } | null;
      const updated = Number(stats?.updated_count || 0);
      const tanpaSumber = Number(stats?.without_source_count || 0);
      const sudahTerisi = Number(stats?.unchanged_count || 0);

      if (updated > 0) {
        await logAudit({
          supabase,
          action: "update",
          entityType: "payrolls",
          entityLabel: `Salin input manual ${formatPeriodLabel(periodKey)}`,
          metadata: {
            periode: periodKey,
            periode_sumber: prevKey,
            jumlah_slip: updated,
            jumlah_tanpa_sumber: tanpaSumber,
            jumlah_tanpa_perubahan: sudahTerisi,
          },
        });
      }

      setWsAbsenBreakdown({});
      setWsLemburBreakdown({});
      await Promise.all([fetchEmployees(), fetchPayrolls()]);

      if (updated === 0 && tanpaSumber > 0 && sudahTerisi === 0) {
        showToast("error", "Tidak Ada Data Sumber Cocok", `${tanpaSumber} pegawai Worksheet tidak memiliki payroll Final pada periode sumber.`);
      } else if (updated === 0 && sudahTerisi > 0) {
        showToast("success", "Tidak Ada Perubahan", "Seluruh input manual pada periode ini sudah terisi.");
      } else {
        const parts: string[] = [];
        if (updated > 0) parts.push(`${updated} slip diperbarui dari periode sebelumnya`);
        if (tanpaSumber > 0) parts.push(`${tanpaSumber} pegawai tidak memiliki data di periode sumber`);
        if (sudahTerisi > 0) parts.push(`${sudahTerisi} slip sudah terisi`);
        showToast("success", "Input Manual Disalin", parts.length > 0 ? `${parts.join(", ")}.` : "Tidak ada perubahan yang dilakukan.");
      }
    } catch (e) {
      showToast("error", "Gagal Menyalin", e instanceof Error ? e.message : "Gagal menyalin input dari periode sebelumnya.");
    } finally {
      copyInputsRef.current = false;
      setCopyInputsBusy(false);
    }
  };

  // ─── Reset input manual Worksheet (kosongkan nominal/keterangan/catatan manual) ───
  const handleResetInputs = async (scope: "all" | "selected", employeeIds: string[]) => {
    if (!canEditWorksheet) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin mereset worksheet.");
      return;
    }
    if (resetInputsRef.current) {
      showToast("error", "Proses Sedang Berjalan", "Reset input manual masih berlangsung. Mohon tunggu sampai selesai.");
      return;
    }
    if (wsChangedCells.size > 0) {
      showToast("error", "Simpan Worksheet Dulu", "Ada perubahan worksheet yang belum disimpan. Simpan atau reset perubahan sebelum mereset input manual.");
      return;
    }
    const worksheetRows = payrolls.filter((p) => p.status === "Worksheet");
    if (worksheetRows.length === 0) {
      showToast("error", "Tidak Ada Worksheet", "Tidak ada baris Worksheet pada periode ini untuk direset. Hitung Worksheet terlebih dahulu.");
      return;
    }
    const targetIds = scope === "selected"
      ? worksheetRows.filter((p) => employeeIds.includes(p.employee_id)).map((p) => p.employee_id)
      : [];
    if (scope === "selected" && targetIds.length === 0) {
      showToast("error", "Tidak Ada Baris Terpilih", "Pilih minimal satu baris Worksheet pada mode spreadsheet untuk direset.");
      return;
    }

    resetInputsRef.current = true;
    setResetInputsBusy(true);
    try {
      const { data: resetResult, error: resetErr } = await supabase.rpc(
        "reset_payroll_manual_inputs",
        { p_target_period: periodKey, p_employee_ids: scope === "selected" ? targetIds : null }
      );
      if (resetErr) {
        const msg = resetErr.message || "";
        if (msg.includes("insufficient_payroll_permission")) {
          showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin mereset input manual.");
        } else if (msg.includes("invalid_period_format")) {
          showToast("error", "Periode Tidak Valid", "Format periode tidak valid. Reset dibatalkan.");
        } else if (msg.includes("duplicate_payroll_rows")) {
          showToast("error", "Data Payroll Duplikat", "Ditemukan payroll ganda pada periode ini. Bersihkan duplikat terlebih dahulu.");
        } else {
          showToast("error", "Gagal Mereset", resetErr.message || "Input manual tidak dapat direset.");
        }
        return;
      }

      const stats = (Array.isArray(resetResult) ? resetResult[0] : resetResult) as {
        reset_count?: number;
        already_empty_count?: number;
      } | null;
      const reset = Number(stats?.reset_count || 0);
      const sudahKosong = Number(stats?.already_empty_count || 0);

      if (reset > 0) {
        await logAudit({
          supabase,
          action: "update",
          entityType: "payrolls",
          entityLabel: `Reset input manual ${formatPeriodLabel(periodKey)}`,
          metadata: {
            periode: periodKey,
            cakupan: scope,
            jumlah_slip: reset,
            jumlah_sudah_kosong: sudahKosong,
            ...(scope === "selected" ? { employee_ids: targetIds } : {}),
          },
        });
      }

      setWsAbsenBreakdown({});
      setWsLemburBreakdown({});
      await fetchPayrolls();
      if (scope === "selected") setSelectionClearTick((t) => t + 1);

      if (reset === 0) {
        showToast("success", "Sudah Kosong", "Seluruh input manual Worksheet yang diproses sudah kosong.");
      } else {
        showToast("success", "Input Manual Direset", `${reset} slip direset${sudahKosong > 0 ? `, ${sudahKosong} slip sudah kosong` : ""}. Nilai otomatis tidak berubah.`);
      }
    } catch (e) {
      showToast("error", "Gagal Mereset", e instanceof Error ? e.message : "Gagal mereset input manual.");
    } finally {
      resetInputsRef.current = false;
      setResetInputsBusy(false);
    }
  };

  // ─── Hapus nilai satu kolom manual Worksheet (semua baris periode aktif) ───
  const handleResetColumn = async (columnKey: string, columnLabel: string) => {
    if (!canEditWorksheet) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin mereset worksheet.");
      return;
    }
    if (resetInputsRef.current) {
      showToast("error", "Proses Sedang Berjalan", "Reset input manual masih berlangsung. Mohon tunggu sampai selesai.");
      return;
    }
    if (wsChangedCells.size > 0) {
      showToast("error", "Simpan Worksheet Dulu", "Ada perubahan worksheet yang belum disimpan. Simpan atau batalkan perubahan sebelum menghapus nilai kolom.");
      return;
    }
    const worksheetCount = payrolls.filter((p) => p.status === "Worksheet").length;
    if (worksheetCount === 0) {
      showToast("error", "Tidak Ada Worksheet", "Tidak ada baris Worksheet pada periode ini. Hitung Worksheet terlebih dahulu.");
      return;
    }

    resetInputsRef.current = true;
    setResetInputsBusy(true);
    setResettingColumnKey(columnKey);
    try {
      const { data: resetResult, error: resetErr } = await supabase.rpc(
        "reset_payroll_manual_input_column",
        { p_target_period: periodKey, p_column_key: columnKey }
      );
      if (resetErr) {
        const msg = resetErr.message || "";
        if (msg.includes("insufficient_payroll_permission")) {
          showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin menghapus nilai kolom.");
        } else if (msg.includes("invalid_period_format")) {
          showToast("error", "Periode Tidak Valid", "Format periode tidak valid. Penghapusan dibatalkan.");
        } else if (msg.includes("invalid_column_key")) {
          showToast("error", "Kolom Tidak Valid", `Kolom ${columnLabel} bukan kolom manual yang dapat dikosongkan.`);
        } else if (msg.includes("duplicate_payroll_rows")) {
          showToast("error", "Data Payroll Duplikat", "Ditemukan payroll ganda pada periode ini. Bersihkan duplikat terlebih dahulu.");
        } else {
          showToast("error", "Gagal Menghapus", resetErr.message || "Nilai kolom tidak dapat dihapus.");
        }
        return;
      }

      const stats = (Array.isArray(resetResult) ? resetResult[0] : resetResult) as {
        reset_count?: number;
        already_empty_count?: number;
      } | null;
      const reset = Number(stats?.reset_count || 0);
      const sudahKosong = Number(stats?.already_empty_count || 0);

      if (reset > 0) {
        await logAudit({
          supabase,
          action: "update",
          entityType: "payrolls",
          entityLabel: `Hapus kolom ${columnLabel} ${formatPeriodLabel(periodKey)}`,
          metadata: {
            periode: periodKey,
            kolom: columnKey,
            label_kolom: columnLabel,
            jumlah_slip: reset,
            jumlah_sudah_kosong: sudahKosong,
          },
        });
      }

      setWsAbsenBreakdown({});
      setWsLemburBreakdown({});
      await fetchPayrolls();

      if (reset === 0) {
        showToast("success", "Sudah Kosong", `Kolom ${columnLabel} sudah kosong pada seluruh Worksheet.`);
      } else {
        showToast("success", "Kolom Dikosongkan", `${reset} slip dikosongkan pada kolom ${columnLabel}${sudahKosong > 0 ? `, ${sudahKosong} slip sudah kosong` : ""}.`);
      }
    } catch (e) {
      showToast("error", "Gagal Menghapus", e instanceof Error ? e.message : "Gagal menghapus nilai kolom.");
    } finally {
      resetInputsRef.current = false;
      setResetInputsBusy(false);
      setResettingColumnKey(null);
    }
  };

  // ─── Buat Slip dari Worksheet (Worksheet → Draft, snapshot terkunci) ───
  const handleBuatSlip = async (ids: number[]) => {
    if (ids.length === 0) return;
    if (!canEdit) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin membuat slip.");
      setBuatSlipConfirm(null);
      return;
    }
    if (ids.some((id) => wsChangedCells.has(id))) {
      showToast("error", "Simpan Worksheet Dulu", "Ada perubahan worksheet yang belum disimpan pada slip yang dipilih.");
      return;
    }
    const targets = payrolls.filter((p) => ids.includes(p.id));
    if (targets.some((p) => p.status !== "Worksheet")) {
      showToast("error", "Status Berubah", "Sebagian slip sudah tidak berstatus Worksheet. Muat ulang halaman.");
      return;
    }
    if (targets.some((p) => p.gapok_bulanan == null || p.gapok_hari_aktif == null)) {
      showToast("error", "Worksheet Belum Valid", "Sebagian Worksheet belum memiliki rincian prorata. Muat ulang halaman agar auto-refresh menghitung ulang, lalu coba lagi.");
      return;
    }
    const { data, error } = await supabase
      .from("payrolls")
      .update({ status: "Draft", last_recomputed_at: null })
      .in("id", ids)
      .eq("status", "Worksheet")
      .select("id");
    if (error || !data || data.length !== ids.length) {
      showToast("error", "Gagal", error?.message || "Sebagian slip gagal dipindahkan (kemungkinan status berubah). Muat ulang halaman.");
      return;
    }
    showToast("success", "Slip Berhasil Dibuat", `${ids.length} slip dipindahkan ke tab Draft.`);
    await logAudit({
      supabase,
      action: "status_change",
      entityType: "payrolls",
      entityLabel: `${ids.length} slip dari worksheet`,
      metadata: { jumlah: ids.length, dari: "Worksheet", ke: "Draft" },
    });
    setBuatSlipConfirm(null);
    setReloadKey((k) => k + 1);
  };

  // ─── Batalkan Draft (Draft → Worksheet) ───
  const handleBatalkanDraft = async (ids: number[]) => {
    if (ids.length === 0) return;
    if (!canEdit) {
      showToast("error", "Tidak Diizinkan", "Anda tidak memiliki izin membatalkan draft.");
      return;
    }
    const { error } = await supabase
      .from("payrolls")
      .update({ status: "Worksheet" })
      .in("id", ids)
      .eq("status", "Draft");
    if (error) {
      showToast("error", "Gagal", error.message);
      return;
    }
    showToast("success", "Draft Dibatalkan", `${ids.length} slip dikembalikan ke tab Worksheet.`);
    setReloadKey((k) => k + 1);
  };

  const wsRefreshPercent = wsRefreshProgress.total > 0
    ? Math.min(100, Math.round((wsRefreshProgress.processed / wsRefreshProgress.total) * 100))
    : 0;

  return (
    <>
    {sheetMode && (
      <WorksheetSheetFullscreen
        filtered={getFilteredRowsForMainTab(activeMainTab === "laporan" ? "final" : activeMainTab)}
        wsData={wsData}
        wsChangedCells={wsChangedCells}
        wsAbsenBreakdown={wsAbsenBreakdown}
        wsLemburBreakdown={wsLemburBreakdown}
        wsSaving={wsSaving}
        period={period}
        prevPeriod={prevPeriod}
        nextPeriod={nextPeriod}
        handleWsChange={handleWsChange}
        handleWsKeteranganChange={handleWsKeteranganChange}
        wsKeterangan={wsKeterangan}
        handleWsSaveRow={handleWsSaveRow}
        handleWsAutoSave={handleWsAutoSave}
        isCellChanged={isCellChanged}
wsComputeTotals={wsComputeTotals}
        setDeleteConfirm={setDeleteConfirm}
        setBuatSlipConfirm={activeMainTab === "worksheet" ? setBuatSlipConfirm : undefined}
        onCopyInputs={() => {
          if (wsChangedCells.size > 0) {
            showToast("error", "Simpan Worksheet Dulu", "Ada perubahan worksheet yang belum disimpan. Simpan atau reset sebelum menyalin input dari periode sebelumnya.");
            return;
          }
          setCopyInputsConfirm(true);
        }}
        copyInputsBusy={copyInputsBusy}
        onResetInputs={(scope, employeeIds) => {
          if (wsChangedCells.size > 0) {
            showToast("error", "Simpan Worksheet Dulu", "Ada perubahan worksheet yang belum disimpan. Simpan atau batalkan perubahan sebelum mereset input manual.");
            return;
          }
          setResetInputsConfirm({ scope, employeeIds });
        }}
        resetInputsBusy={resetInputsBusy}
        onResetColumn={(columnKey, columnLabel) => {
          if (wsChangedCells.size > 0) {
            showToast("error", "Simpan Worksheet Dulu", "Ada perubahan worksheet yang belum disimpan. Simpan atau batalkan perubahan sebelum menghapus nilai kolom.");
            return;
          }
          setResetColumnConfirm({ key: columnKey, label: columnLabel });
        }}
        resettingColumnKey={resettingColumnKey}
        selectionClearTick={selectionClearTick}
        canEdit={canEdit}
        canEditWorksheet={canEditWorksheet}
        mode={activeMainTab === "laporan" ? "Final" : (activeMainTab.charAt(0).toUpperCase() + activeMainTab.slice(1)) as "Worksheet" | "Draft" | "Final"}
        orderSaving={orderSaving}
        orderSavedTick={orderSavedTick}
        handleReorderRow={handleReorderRow}
        groups={groups}
        employeeGroups={employeeGroups}
        handleMoveToGroup={handleMoveToGroup}
        handleCreateGroup={handleCreateGroup}
        handleDeleteGroup={handleDeleteGroup}
        handleReorderGroups={handleReorderGroups}
        groupSaving={groupSaving}
        groupSavedTick={groupSavedTick}
        onClose={() => setSheetMode(false)}
      />
    )}
    <RouteGuard permission="payroll">
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Penggajian"
        description={activeTab === "gapok" ? "Kelola gaji pokok master data pegawai" : "Kelola slip gaji pegawai perusahaan"}
        icon={CreditCard}
        actions={
          <div className="flex items-center gap-2">
            {activeTab === "slip" && (
              <>
                <Button variant="outline" icon={FileText} size="sm" onClick={() => {
                  if (wsChangedCells.size > 0) setComputeWorksheetConfirm(true);
                  else handleComputeWorksheet();
                }} disabled={wsComputing || loading || !canEdit}>
                  {wsComputing ? "Menghitung..." : "Hitung Worksheet"}
                </Button>
                {activeMainTab !== "laporan" && (
                  <Button variant="outline" icon={Maximize2} size="sm" onClick={() => setSheetMode(true)}>
                    Spreadsheet
                  </Button>
                )}
              </>
            )}
            <div className="flex items-center gap-1 bg-muted rounded-xl p-1">
              <button onClick={prevPeriod} className="p-1.5 rounded-lg hover:bg-card text-muted-foreground hover:text-foreground transition-colors">
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-bold text-foreground px-2.5 min-w-[200px] text-center whitespace-nowrap">{period.label}</span>
              <button onClick={nextPeriod} disabled={nextChecking} className="p-1.5 rounded-lg hover:bg-card text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40">
                {nextChecking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
            {activeTab === "gapok" && (
              <Button variant="outline" icon={Download} size="sm" onClick={exportGapokCsv} disabled={gapokFiltered.length === 0}>
                Export CSV
              </Button>
            )}
            <Button
              variant={activeTab === "gapok" ? "primary" : "outline"}
              icon={Banknote}
              size="sm"
              onClick={() => setActiveTab(activeTab === "gapok" ? "slip" : "gapok")}
            >
              Data Gaji Pokok
              {gapokBelumDiisi > 0 && !loading && (
                <span className={cn(
                  "ml-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full",
                  activeTab === "gapok" ? "bg-white/20 text-white" : "bg-danger text-white"
                )}>{gapokBelumDiisi}</span>
              )}
            </Button>
          </div>
        }
      />

      {wsRefreshProgress.active && (
        <div
          className="relative overflow-hidden rounded-2xl border border-primary/20 bg-card px-4 py-3 shadow-sm animate-fade-in"
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <RotateCcw className="h-4 w-4 animate-spin motion-reduce:animate-none" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-foreground">Menyegarkan data Worksheet</p>
                  <p className="truncate text-[11px] text-muted-foreground">{wsRefreshProgress.stage}</p>
                </div>
                <span className="flex-shrink-0 text-[11px] font-semibold tabular-nums text-primary">
                  {wsRefreshProgress.processed}/{wsRefreshProgress.total} slip
                </span>
              </div>
              <div
                className="mt-2 h-1.5 overflow-hidden rounded-full bg-primary/10"
                role="progressbar"
                aria-label="Progres refresh Worksheet"
                aria-valuemin={0}
                aria-valuemax={wsRefreshProgress.total}
                aria-valuenow={wsRefreshProgress.processed}
              >
                <div
                  className="relative h-full rounded-full bg-gradient-to-r from-primary via-sky-500 to-cyan-400 transition-[width] duration-300 ease-out motion-reduce:transition-none"
                  style={{ width: `${wsRefreshPercent}%` }}
                >
                  <div className="absolute inset-0 bg-white/25 animate-pulse motion-reduce:animate-none" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══ Toast ═══ */}
      {toast.show && (
        <Portal>
          <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[100] animate-fade-in">
            <div className={cn("flex items-start gap-3 px-5 py-4 bg-card rounded-2xl shadow-2xl border min-w-[360px] max-w-[480px]",
              toast.type === "error" ? "border-danger/20" : "border-success/20")}>
              <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0",
                toast.type === "error" ? "bg-danger/10" : "bg-success/10")}>
                {toast.type === "error"
                  ? <AlertTriangle className="w-5 h-5 text-danger" />
                  : <CircleCheckBig className="w-5 h-5 text-success" />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-foreground">{toast.title}</p>
                {toast.message && <p className="text-xs text-muted-foreground mt-0.5">{toast.message}</p>}
              </div>
              <button onClick={() => setToast({ show: false, title: "", message: "", type: "success" })} className="p-1 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-3.5 h-3.5" /></button>
            </div>
          </div>
        </Portal>
      )}

      {/* ═══════════════════════════════════════ */}
      {/* ═══ TAB: DATA GAJI POKOK ═══ */}
      {/* ═══════════════════════════════════════ */}
      {activeTab === "gapok" && (
        <>
          {/* Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="bg-card rounded-2xl border border-border p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary-light flex items-center justify-center"><Banknote className="w-5 h-5 text-primary" /></div>
              <div><p className="text-xs text-muted-foreground font-medium">Total Gaji Pokok</p><p className="text-lg font-bold text-foreground">{formatCurrency(gapokTotalGapok)}</p></div>
            </div>
            <div className="bg-card rounded-2xl border border-border p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-success-light flex items-center justify-center"><Users className="w-5 h-5 text-success" /></div>
              <div><p className="text-xs text-muted-foreground font-medium">Jumlah Pegawai</p><p className="text-lg font-bold text-foreground">{employees.length}</p></div>
            </div>
            <div className={cn("bg-card rounded-2xl border p-4 flex items-center gap-3", gapokBelumDiisi > 0 ? "border-danger/30" : "border-border")}>
              <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center", gapokBelumDiisi > 0 ? "bg-danger/10" : "bg-success-light")}>
                <span className={cn("text-sm font-bold", gapokBelumDiisi > 0 ? "text-danger" : "text-success")}>{gapokBelumDiisi}</span>
              </div>
              <div><p className="text-xs text-muted-foreground font-medium">Belum Diisi</p><p className="text-xs text-muted-foreground">pegawai</p></div>
            </div>
          </div>

          {/* Search */}
          <div className="bg-card rounded-2xl border border-border p-4">
            <div className="flex items-center gap-2 bg-muted rounded-xl px-3 py-2.5">
              <Search className="w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Cari nama, ID, atau jabatan..."
                value={gapokSearch}
                onChange={(e) => { setGapokSearch(e.target.value); setGapokPage(1); }}
                className="bg-transparent text-sm outline-none w-full placeholder:text-muted-foreground/60 text-foreground"
              />
            </div>
          </div>

          {/* Filter controls */}
          <div className="bg-card rounded-2xl border border-border p-4">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">Status:</span>
                <select
                  value={gapokStatusFilter}
                  onChange={(e) => { setGapokStatusFilter(e.target.value as "semua" | "Aktif" | "Tidak Aktif"); setGapokPage(1); }}
                  className="px-3 py-2 rounded-xl bg-muted border-none text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer"
                >
                  <option value="semua">Semua Status</option>
                  <option value="Aktif">Aktif</option>
                  <option value="Tidak Aktif">Tidak Aktif</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">Gaji Pokok:</span>
                <select
                  value={gapokIsiFilter}
                  onChange={(e) => { setGapokIsiFilter(e.target.value as "semua" | "terisi" | "belum"); setGapokPage(1); }}
                  className="px-3 py-2 rounded-xl bg-muted border-none text-sm text-foreground outline-none focus:ring-2 focus:ring-primary/20 cursor-pointer"
                >
                  <option value="semua">Semua Gaji Pokok</option>
                  <option value="terisi">Sudah Diisi</option>
                  <option value="belum">Belum Diisi</option>
                </select>
              </div>
            </div>
          </div>

          {/* Table */}
          <div className="bg-card rounded-2xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5 w-12">#</th>
                    <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">ID</th>
                    <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Nama Pegawai</th>
                    <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Jabatan</th>
                    <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Status</th>
                    <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Gaji Pokok</th>
                    <th className="text-center text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5 w-28">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {loading ? (
                    <SkeletonTable rows={6} cols={7} />
                  ) : gapokPaged.length === 0 ? (
                    <tr><td colSpan={7} className="text-center py-16 text-sm text-muted-foreground">
                      <div className="flex flex-col items-center gap-2">
                        <Users className="w-10 h-10 text-muted-foreground/20" />
                        <p>Tidak ada pegawai ditemukan</p>
                      </div>
                    </td></tr>
                  ) : gapokPaged.map((emp, idx) => {
                    const isEditing = gapokEditId === emp.id;
                    return (
                      <tr key={emp.id} className="hover:bg-muted/30">
                        <td className="px-5 py-3.5 text-xs text-muted-foreground">{(gapokPage - 1) * GAPOK_PAGE_SIZE + idx + 1}</td>
                        <td className="px-5 py-3.5"><span className="text-xs font-mono text-muted-foreground">{emp.id}</span></td>
                        <td className="px-5 py-3.5"><p className="text-sm font-semibold text-foreground">{emp.nama}</p></td>
                        <td className="px-5 py-3.5 text-sm text-muted-foreground">{emp.jabatan?.nama || "-"}</td>
                        <td className="px-5 py-3.5">
                          <Badge variant={emp.status === "Aktif" ? "success" : "warning"}>{emp.status}</Badge>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {isEditing ? (
                            <div className="flex flex-col items-end gap-1.5">
                              <div className="flex items-center justify-end gap-1.5">
                                <span className="text-xs text-muted-foreground">Rp</span>
                                <input
                                  type="text"
                                  value={gapokEditValue}
                                  onChange={(e) => {
                                    const raw = parseCurrencyInput(e.target.value);
                                    setGapokEditValue(formatInputCurrency(raw));
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") handleGapokSave(emp.id);
                                    if (e.key === "Escape") handleGapokCancel();
                                  }}
                                  autoFocus
                                  className="w-32 px-2 py-1.5 rounded-lg border border-primary bg-muted/30 text-sm text-right outline-none focus:ring-2 focus:ring-primary/20 text-foreground"
                                />
                              </div>
                              <label className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                                Efektif
                                <input
                                  type="date"
                                  value={gapokEffectiveDate}
                                  onChange={(e) => setGapokEffectiveDate(e.target.value)}
                                  className="px-1.5 py-1 rounded-lg border border-border bg-card text-[11px] text-foreground outline-none"
                                />
                              </label>
                            </div>
                          ) : (
                            <span className={cn("text-sm font-semibold", emp.gaji_pokok ? "text-foreground" : "text-muted-foreground italic")}>
                              {emp.gaji_pokok ? formatCurrency(emp.gaji_pokok) : "Belum diisi"}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-center gap-1">
                            {isEditing ? (
                              <>
                                <button
                                  onClick={() => handleGapokSave(emp.id)}
                                  disabled={gapokSaving}
                                  className="p-1.5 rounded-lg bg-success-light text-success hover:bg-success hover:text-white disabled:opacity-50"
                                  title="Simpan"
                                >
                                  {gapokSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  onClick={handleGapokCancel}
                                  disabled={gapokSaving}
                                  className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
                                  title="Batal"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              canEdit && <button
                                onClick={() => handleGapokEdit(emp.id, emp.gaji_pokok || 0)}
                                className="p-1.5 rounded-lg hover:bg-primary-light text-muted-foreground hover:text-primary"
                                title="Edit Gaji Pokok"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination currentPage={gapokPage} totalItems={gapokFiltered.length} pageSize={GAPOK_PAGE_SIZE} onPageChange={setGapokPage} />
          </div>
        </>
      )}

      {/* ═══════════════════════════════════════ */}
      {/* ═══ TAB: SLIP GAJI ═══ */}
      {/* ═══════════════════════════════════════ */}
      {activeTab === "slip" && (<>

      {/* ═══ Hero Metrics ═══ */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {loading ? Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-card rounded-2xl border border-border p-4 space-y-2">
            <Skeleton className="w-10 h-10 rounded-xl" />
            <Skeleton className="h-3 w-20 rounded-md" />
            <Skeleton className="h-7 w-32 rounded-md" />
          </div>
        )) : (
          <>
            <_HeroMetric
              icon={DollarSign}
              label="Total Netto"
              value={formatCurrency(totalNetto)}
              iconBg="bg-primary/15"
              iconColor="text-primary"
            />
            <_HeroMetric
              icon={Users}
              label="Jumlah Pegawai"
              value={String(totalPegawai)}
              unit="slip"
              iconBg="bg-success/15"
              iconColor="text-success"
            />
            <_HeroMetric
              icon={Clock}
              label="Draft"
              value={String(draftCount)}
              unit="belum final"
              iconBg="bg-warning/15"
              iconColor="text-warning"
            />
            <_HeroMetric
              icon={CheckCircle2}
              label="Final"
              value={String(finalCount)}
              unit="terkunci"
              iconBg="bg-success/15"
              iconColor="text-success"
            />
          </>
        )}
      </div>

      {/* ═══ Stepper: Worksheet → Draft → Final → Laporan ═══ */}
      <PayrollStepper
        current={activeMainTab}
        counts={{
          worksheet: worksheetCount,
          draft: draftCount,
          final: finalCount,
          laporan: finalCount,
        }}
        onChange={(s) => {
          setActiveMainTab(s);
          setPage(1);
        }}
      />

      {/* ═══ Tab Body: Worksheet (inline editor) atau Ringkasan Tabel (Draft/Final/Laporan) ═══ */}
      {activeMainTab === "worksheet" ? (
        worksheetCount > 0 ? (
          <WorksheetEditor
            payrolls={payrolls}
            filtered={filtered}
            wsData={wsData}
            wsChangedCells={wsChangedCells}
            wsAbsenBreakdown={wsAbsenBreakdown}
            wsAbsenLoading={wsAbsenLoading}
            wsLemburBreakdown={wsLemburBreakdown}
            wsLemburLoading={wsLemburLoading}
            wsSaving={wsSaving}
            wsExpandedId={wsExpandedId}
            wsRowsChanged={wsRowsChanged}
            wsTotalChanged={wsTotalChanged}
            search={search}
            setSearch={setSearch}
            period={period}
            prevPeriod={prevPeriod}
            nextPeriod={nextPeriod}
            handleWsChange={handleWsChange}
            handleWsKeteranganChange={handleWsKeteranganChange}
            wsKeterangan={wsKeterangan}
            handleWsSaveRow={handleWsSaveRow}
            handleWsAutoSave={handleWsAutoSave}
            initWsData={initWsData}
            isCellChanged={isCellChanged}
            wsComputeTotals={wsComputeTotals}
            setWsExpandedId={setWsExpandedId}
            setDeleteConfirm={setDeleteConfirm}
            setBuatSlipConfirm={setBuatSlipConfirm}
            onOpenBatchFill={() => { setBatchField(""); setBatchValue(""); setShowBatchFill(true); }}
            canEdit={canEdit}
            canEditWorksheet={canEditWorksheet}
          />
        ) : (
          <EmptyState
            icon={CreditCard}
            title="Belum ada worksheet"
            description={"Klik \u201cHitung Worksheet\u201d untuk membuat draft slip gaji."}
          />
        )
      ) : activeMainTab === "laporan" ? (
        <div className="bg-card rounded-2xl border border-border overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-border bg-card">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary to-primary/70 flex items-center justify-center shadow-sm shadow-primary/20 flex-shrink-0">
                  <BarChart3 className="w-4.5 h-4.5 text-white" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-foreground">Laporan Payroll Final</h2>
                  <p className="text-[10px] text-muted-foreground mt-0.5">Rekap read-only untuk slip yang sudah difinalkan</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!isPayrollPeriodFullyFinal && payrolls.length > 0 && (
                  <span className="rounded-full border border-warning/20 bg-warning/10 px-2.5 py-1 text-[10px] font-semibold text-warning">
                    Rekap resmi menunggu {worksheetCount} Worksheet / {draftCount} Draft
                  </span>
                )}
                <Button variant="outline" size="sm" icon={isRecapPdfExporting ? Loader2 : Download} onClick={handleExportPayrollRecapPdf} disabled={payrollRecapDisabled} aria-busy={isRecapPdfExporting}>
                  {isRecapPdfExporting ? "Export..." : "PDF Rekap"}
                </Button>
                <Button variant="outline" size="sm" icon={isRecapXlsxExporting ? Loader2 : FileSpreadsheet} onClick={handleExportPayrollRecapXlsx} disabled={payrollRecapDisabled} aria-busy={isRecapXlsxExporting}>
                  {isRecapXlsxExporting ? "Export..." : "Excel Rekap"}
                </Button>
              </div>
            </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-5 border-b border-border bg-muted/20">
            <_HeroMetric icon={ShieldCheck} label="Slip Final" value={String(filtered.length)} unit="slip" iconBg="bg-emerald-100" iconColor="text-emerald-700" />
            <_HeroMetric icon={TrendingDown} label="Pendapatan" value={formatCurrency(filtered.reduce((s, p) => s + p.total_pendapatan, 0))} iconBg="bg-success/15" iconColor="text-success" />
            <_HeroMetric icon={AlertTriangle} label="Potongan" value={formatCurrency(filtered.reduce((s, p) => s + p.total_potongan, 0))} iconBg="bg-danger/10" iconColor="text-danger" />
            <_HeroMetric icon={DollarSign} label="Netto" value={formatCurrency(filtered.reduce((s, p) => s + p.netto, 0))} iconBg="bg-primary/15" iconColor="text-primary" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px]">
              <thead>
                <tr className="border-b border-border bg-muted/50">
                  <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5 w-12">#</th>
                  <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Pegawai</th>
                  <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Rekening</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Pendapatan</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Potongan</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Netto Transfer</th>
                  <th className="text-center text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Status</th>
                  <th className="text-center text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Export</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {loading ? (
                  <SkeletonTable rows={6} cols={8} />
                ) : paged.length === 0 ? (
                  <tr><td colSpan={8} className="text-center py-16 text-sm text-muted-foreground">
                    <div className="flex flex-col items-center gap-2">
                      <BarChart3 className="w-10 h-10 text-muted-foreground/20" />
                      <p>Belum ada laporan Final</p>
                      <p className="text-xs text-muted-foreground/60">Finalkan slip dari tab Draft untuk menampilkan laporan.</p>
                    </div>
                  </td></tr>
                ) : paged.map((row, idx) => {
                  const employee = getPayrollEmployeeSnapshot(row);
                  return (
                    <tr key={row.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-5 py-3.5 text-xs text-muted-foreground">{(page - 1) * PAYROLL_PAGE_SIZE + idx + 1}</td>
                      <td className="px-5 py-3.5 cursor-pointer" onClick={() => openDetail(row)}>
                        <p className="text-sm font-semibold text-foreground">{employee.nama}</p>
                        <p className="text-xs text-muted-foreground">{employee.jabatan}</p>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-muted-foreground">
                        <p className="font-semibold text-foreground">{employee.bank}</p>
                        <p>{employee.noRekening}</p>
                        <p className="text-[10px]">{employee.namaRekening}</p>
                      </td>
                      <td className="px-5 py-3.5 text-right text-sm font-semibold text-success tabular-nums">{formatCurrency(row.total_pendapatan)}</td>
                      <td className="px-5 py-3.5 text-right text-sm font-semibold text-danger tabular-nums">{formatCurrency(row.total_potongan)}</td>
                      <td className="px-5 py-3.5 text-right text-sm font-bold text-foreground tabular-nums">{formatCurrency(row.netto)}</td>
                      <td className="px-5 py-3.5 text-center"><FinalPillBadge /></td>
                      <td className="px-5 py-3.5 text-center">
                        <button
                          onClick={(e) => { e.stopPropagation(); void handleExportPayrollSlipPdf(row); }}
                          disabled={!!payrollExporting}
                          aria-busy={isSlipExportingFor(row.id)}
                          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-semibold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                          title="Export PDF slip perorangan"
                        >
                          {isSlipExportingFor(row.id) ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                          PDF
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={page} totalItems={filtered.length} pageSize={PAYROLL_PAGE_SIZE} onPageChange={setPage} />
        </div>
      ) : (
      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        {activeMainTab === "draft" && filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-3 border-b border-border bg-card">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-success to-success/70 flex items-center justify-center shadow-sm shadow-success/20 flex-shrink-0">
                <ShieldCheck className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground">Draft Penggajian</h2>
                <p className="text-[10px] text-muted-foreground mt-0.5">Review slip, lalu finalkan untuk mengunci</p>
              </div>
            </div>
            {canEdit && <Button
              variant="primary"
              icon={ShieldCheck}
              size="sm"
              onClick={() => {
                setSelectedIds(new Set(filtered.map((r) => r.id)));
                setBulkFinalConfirm(true);
              }}
            >
              Finalkan ({filtered.length})
            </Button>}
          </div>
        )}
        {activeMainTab === "final" && filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-3 border-b border-border bg-card">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center shadow-sm shadow-emerald-500/20 flex-shrink-0">
                <Lock className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground">Slip Gaji Final</h2>
                <p className="text-[10px] text-muted-foreground mt-0.5">{filtered.length} slip telah dikunci — siap untuk pembayaran</p>
              </div>
            </div>
            <FinalPillBadge />
          </div>
        )}
        {(canEdit || (activeMainTab === "final" && isSuperAdmin)) && <BatchActionBar
          count={scopedSelectedRows.length}
          onClear={() => setSelectedIds(new Set())}
          actions={(() => {
            const acts: { type: "buat" | "finalkan" | "batalkan" | "hapus" | "draftkan"; onClick: () => void }[] = [];
            if (activeMainTab === "draft") {
              acts.push({
                type: "batalkan",
                onClick: () => handleBatalkanDraft(scopedSelectedIds),
              });
              acts.push({
                type: "finalkan",
                onClick: () => setBulkFinalConfirm(true),
              });
            }
            if (activeMainTab === "final" && isSuperAdmin) {
              acts.push({
                type: "draftkan",
                onClick: () => setBulkDraftConfirm(true),
              });
            }
            if (canEdit) {
              acts.push({
                type: "hapus",
                onClick: () => setBulkDeleteConfirm(true),
              });
            }
            return acts;
          })()}
        />}
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="px-5 py-3.5 w-12 text-center">
                  <input type="checkbox" className="rounded border-muted-foreground/30 text-primary cursor-pointer w-4 h-4 disabled:opacity-40 disabled:cursor-not-allowed"
                    disabled={!canEdit && !(activeMainTab === "final" && isSuperAdmin)}
                    checked={paged.length > 0 && paged.every(r => selectedIds.has(r.id))}
                    onChange={(e) => {
                      if (!canEdit && !(activeMainTab === "final" && isSuperAdmin)) return;
                      if (e.target.checked) {
                        setSelectedIds(new Set([...selectedIds, ...paged.map(r => r.id)]));
                      } else {
                        const next = new Set(selectedIds);
                        paged.forEach(r => next.delete(r.id));
                        setSelectedIds(next);
                      }
                    }}
                  />
                </th>
                <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-2 py-3.5 w-12">#</th>
                <th className="text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Pegawai</th>
                <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Total Pendapatan</th>
                <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Total Potongan</th>
                <th className="text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Netto</th>
                <th className="text-center text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5">Status</th>
                <th className="text-center text-xs font-semibold text-muted-foreground uppercase tracking-wider px-5 py-3.5 w-28">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {loading ? (
                <SkeletonTable rows={6} cols={8} />
              ) : paged.length === 0 ? (
                <tr><td colSpan={8} className="text-center py-16 text-sm text-muted-foreground">
                  <div className="flex flex-col items-center gap-2">
                    <CreditCard className="w-10 h-10 text-muted-foreground/20" />
                    {activeMainTab === "draft" ? (
                      <>
                        <p>Belum ada slip di tab Draft</p>
                        <p className="text-xs text-muted-foreground/60">Pilih slip di tab Worksheet, lalu klik &quot;Buat Slip&quot;</p>
                      </>
                    ) : activeMainTab === "final" ? (
                      <>
                        <p>Belum ada slip yang difinalkan</p>
                        <p className="text-xs text-muted-foreground/60">Finalkan slip dari tab Draft untuk melihat laporan di sini</p>
                      </>
                    ) : (
                      <>
                        <p>Belum ada slip gaji untuk periode ini</p>
                        <p className="text-xs text-muted-foreground/60">Pilih periode lain atau buat slip terlebih dahulu</p>
                      </>
                    )}
                  </div>
                </td></tr>
              ) : paged.map((row, idx) => (
                <tr key={row.id} className={cn("hover:bg-muted/30 transition-colors", selectedIds.has(row.id) && "bg-primary/5")}>
                  <td className="px-5 py-3.5 text-center">
                    <input type="checkbox" className="rounded border-muted-foreground/30 text-primary cursor-pointer w-4 h-4 disabled:opacity-40 disabled:cursor-not-allowed"
                      disabled={!canEdit && !(activeMainTab === "final" && isSuperAdmin)}
                      checked={selectedIds.has(row.id)}
                      onChange={(e) => {
                        if (!canEdit && !(activeMainTab === "final" && isSuperAdmin)) return;
                        const next = new Set(selectedIds);
                        if (e.target.checked) next.add(row.id);
                        else next.delete(row.id);
                        setSelectedIds(next);
                      }}
                    />
                  </td>
                  <td className="px-2 py-3.5 text-xs text-muted-foreground cursor-pointer" onClick={() => openDetail(row)}>{(page - 1) * PAYROLL_PAGE_SIZE + idx + 1}</td>
                  <td className="px-5 py-3.5 cursor-pointer" onClick={() => openDetail(row)}>
                    <p className="text-sm font-semibold text-foreground">{row.pegawaiNama}</p>
                    <p className="text-xs text-muted-foreground">{row.pegawaiJabatan}</p>
                  </td>
                  <td className="px-5 py-3.5 text-right text-sm font-semibold text-success cursor-pointer" onClick={() => openDetail(row)}>{formatCurrency(row.total_pendapatan)}</td>
                  <td className="px-5 py-3.5 text-right text-sm font-semibold text-danger cursor-pointer" onClick={() => openDetail(row)}>{formatCurrency(row.total_potongan)}</td>
                  <td className="px-5 py-3.5 text-right text-sm font-bold text-foreground cursor-pointer" onClick={() => openDetail(row)}>{formatCurrency(row.netto)}</td>
                  <td className="px-5 py-3.5 text-center cursor-pointer" onClick={() => openDetail(row)}>
                    {row.status === "Final" ? <FinalPillBadge /> : <Badge variant="muted">{row.status}</Badge>}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center justify-center gap-1">
                      {row.status === "Worksheet" && canEdit && (
                        <button onClick={() => setBuatSlipConfirm({ ids: [row.id], mode: "single" })} className="p-1.5 rounded-lg hover:bg-primary-light text-muted-foreground hover:text-primary" title="Buat Slip (Worksheet → Draft)">
                          <FileCheck className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {row.status === "Draft" && canEdit && (
                        <button onClick={() => handleBatalkanDraft([row.id])} className="p-1.5 rounded-lg hover:bg-warning-light text-muted-foreground hover:text-warning" title="Batalkan (kembali ke Worksheet)">
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canEdit && <button onClick={() => setDeleteConfirm({ id: row.id, nama: row.pegawaiNama || row.employee_id })} className="p-1.5 rounded-lg hover:bg-danger-light text-muted-foreground hover:text-danger" title="Hapus">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination currentPage={page} totalItems={filtered.length} pageSize={PAYROLL_PAGE_SIZE} onPageChange={setPage} />
      </div>
      )}

      </>)}

      {/* ═══ Batch Fill Modal ═══ */}
      {showBatchFill && (
        <Portal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowBatchFill(false)} />
            <div className="relative bg-card rounded-2xl border border-border shadow-2xl w-full max-w-sm mx-4 animate-fade-in">
              <div className="flex items-center justify-between px-5 py-4 border-b border-border">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-primary-light flex items-center justify-center">
                    <Zap className="w-4 h-4 text-primary" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Batch Fill</h3>
                    <p className="text-[10px] text-muted-foreground">Isi nilai yang sama untuk {filtered.length} pegawai</p>
                  </div>
                </div>
                <button onClick={() => setShowBatchFill(false)} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"><X className="w-4 h-4" /></button>
              </div>
              <div className="px-5 py-4 space-y-4">
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Target</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" onClick={() => setBatchFilter("semua")}
                      className={cn(
                        "px-3 py-2 rounded-xl text-xs font-semibold transition-colors border",
                        batchFilter === "semua" ? "bg-primary/10 border-primary/30 text-primary" : "bg-muted/30 border-border/40 text-muted-foreground hover:bg-muted"
                      )}>
                      Semua pegawai
                    </button>
                    <button type="button" onClick={() => setBatchFilter("kosong")}
                      className={cn(
                        "px-3 py-2 rounded-xl text-xs font-semibold transition-colors border",
                        batchFilter === "kosong" ? "bg-primary/10 border-primary/30 text-primary" : "bg-muted/30 border-border/40 text-muted-foreground hover:bg-muted"
                      )}>
                      Yang masih kosong
                    </button>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Komponen</label>
                  <select
                    value={batchField}
                    onChange={(e) => setBatchField(e.target.value)}
                    className={cn(inputClass, "appearance-none")}
                  >
                    <option value="">Pilih komponen...</option>
                    <optgroup label="Pendapatan">
                      {PENDAPATAN_FIELDS.filter((f) => !f.readonly).map((f) => (
                        <option key={f.key} value={f.key}>{f.label}</option>
                      ))}
                    </optgroup>
                    <optgroup label="Potongan">
                      {POTONGAN_FIELDS.filter((f) => !f.readonly).map((f) => (
                        <option key={f.key} value={f.key}>{f.label}</option>
                      ))}
                    </optgroup>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground mb-1.5 block">Nilai</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">Rp</span>
                    <input
                      type="text"
                      value={batchValue}
                      onChange={(e) => {
                        if (e.target.value.trim() === "") {
                          setBatchValue("");
                          return;
                        }
                        const raw = parseCurrencyInput(e.target.value);
                        setBatchValue(raw === 0 ? "0" : formatInputCurrency(raw));
                      }}
                      placeholder="0"
                      className={cn(inputClass, "pl-9 text-right")}
                    />
                  </div>
                </div>
                {batchField && batchValue !== "" && (() => {
                  const targets = computeBatchFillTargets(filtered);
                  return (
                    <div className="bg-muted/50 rounded-xl px-3 py-2.5 text-xs text-muted-foreground">
                      <strong className="text-foreground">{BATCH_FILL_OPTIONS.find((f) => f.key === batchField)?.label}</strong> akan diisi <strong className="text-primary">{formatCurrency(parseCurrencyInput(batchValue))}</strong> untuk <strong className="text-foreground">{targets.length}</strong> dari {filtered.length} pegawai
                      {batchFilter === "kosong" && <span className="block mt-0.5 text-[10px] text-muted-foreground/70">Hanya yang nilai komponen ini masih 0.</span>}
                    </div>
                  );
                })()}
              </div>
              <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-border">
                <Button variant="outline" size="sm" onClick={() => setShowBatchFill(false)}>Batal</Button>
                <Button icon={Zap} size="sm" onClick={handleBatchFill} disabled={!batchField || batchValue === ""}>Terapkan</Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ═══ Detail Slide-over Panel ═══ */}
      {showDetail && selectedPayroll && (
        <Portal>
          <div className="fixed inset-0 z-50 flex justify-end">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowDetail(false)} />
            <div className="relative w-full max-w-xl bg-card border-l border-border shadow-2xl flex flex-col animate-slide-in-right overflow-hidden">
              {/* Header */}
              <div className={cn(
                "flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0 bg-gradient-to-r",
                selectedPayroll.status === "Final"
                  ? "from-card via-card to-card"
                  : "from-card via-card to-primary/[0.03]"
              )}>
                <div className="flex items-center gap-3">
                  <div className={cn(
                    "w-9 h-9 rounded-xl flex items-center justify-center",
                    selectedPayroll.status === "Final"
                      ? "bg-emerald-100 dark:bg-emerald-500/15"
                      : "bg-primary-light"
                  )}>
                    {selectedPayroll.status === "Final" ? (
                      <Lock className="w-4.5 h-4.5 text-emerald-700 dark:text-emerald-300" />
                    ) : (
                      <FileText className="w-4.5 h-4.5 text-primary" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">{selectedPayroll.pegawaiNama}</h3>
                    <p className="text-xs text-muted-foreground">{selectedPayroll.pegawaiJabatan} &middot; {formatPeriodLabel(selectedPayroll.periode)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {selectedPayroll.status === "Final" ? <FinalPillBadge /> : <StatusBadge status={selectedPayroll.status as LegacyPayrollStatus} />}
                  <button onClick={() => setShowDetail(false)} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Lock banner untuk Final */}
              {selectedPayroll.status === "Final" && (
                <div className="relative mx-6 mt-5 px-3 py-2.5 pl-4 rounded-xl border border-emerald-200 bg-card flex items-center gap-2.5 flex-shrink-0 shadow-sm overflow-hidden">
                  <div className="absolute inset-y-0 left-0 w-1 bg-emerald-500" />
                  <div className="w-7 h-7 rounded-lg bg-emerald-50 flex items-center justify-center flex-shrink-0">
                    <Lock className="w-3.5 h-3.5 text-emerald-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-foreground leading-tight">Slip Terkunci</p>
                    <p className="text-[10px] text-muted-foreground leading-tight">Difinalkan dan siap untuk pembayaran. Tidak dapat diedit.</p>
                  </div>
                </div>
              )}

              {/* Scrollable content */}
              <div className="flex-1 overflow-y-auto">
                <div className="px-6 py-5 space-y-6">

                  {/* ── PENDAPATAN ── */}
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-6 h-6 rounded-lg bg-success/10 flex items-center justify-center">
                        <TrendingDown className="w-3.5 h-3.5 text-success rotate-180" />
                      </div>
                      <h4 className="text-xs font-bold text-foreground uppercase tracking-wider">Pendapatan</h4>
                    </div>
                    <div className="space-y-2.5">
                      {PENDAPATAN_FIELDS.map((f) => {
                        const isLembur = f.key === "lembur";
                        return (
                          <div key={f.key} className={cn(isLembur || f.keteranganKey ? "space-y-2" : "flex items-center gap-3")}>
                            <div className="flex items-center gap-3">
                              <label className="text-xs text-muted-foreground w-36 flex-shrink-0">
                                {f.label}
                                {f.readonly && <span className="text-[9px] text-primary ml-1">(auto)</span>}
                              </label>
                              <div className="flex-1 relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">Rp</span>
                                <input
                                  type="text"
                                  value={formatInputCurrency(editForm[f.key] || 0)}
                                  onChange={(e) => {
                                    if (f.readonly || selectedPayroll.status === "Final" || !canEdit) return;
                                    const val = parseCurrencyInput(e.target.value);
                                    setEditForm((prev) => ({ ...prev, [f.key]: val }));
                                  }}
                                  readOnly={f.readonly || selectedPayroll.status === "Final" || !canEdit}
                                  className={cn(
                                    inputClass,
                                    "pl-9 text-right",
                                    (f.readonly || selectedPayroll.status === "Final" || !canEdit) && "bg-muted/60 text-muted-foreground cursor-not-allowed"
                                  )}
                                />
                              </div>
                            </div>
                            {f.keteranganKey && (
                              <div className="pl-[152px]">
                                <input
                                  type="text"
                                  value={editKeterangan[f.keteranganKey] || ""}
                                  onChange={(e) => {
                                    if (selectedPayroll.status === "Final" || !canEdit) return;
                                    setEditKeterangan((prev) => ({ ...prev, [f.keteranganKey!]: e.target.value }));
                                  }}
                                  placeholder="Keterangan..."
                                  readOnly={selectedPayroll.status === "Final" || !canEdit}
                                  className={cn(inputClass, "text-xs", (selectedPayroll.status === "Final" || !canEdit) && "bg-muted/60 text-muted-foreground cursor-not-allowed")}
                                />
                              </div>
                            )}
                            {f.key === "gaji_pokok" && selectedPayroll.gapok_rincian && (
                              <div className="pl-[152px]">
                                <p className="text-[10px] text-amber-600 dark:text-amber-400">
                                  {selectedPayroll.gapok_rincian}
                                  {selectedPayroll.gapok_bulanan != null && selectedPayroll.gapok_hari_aktif != null && selectedPayroll.gapok_total_hari != null
                                    ? ` • Dasar ${formatCurrency(selectedPayroll.gapok_bulanan)} • Aktif ${selectedPayroll.gapok_hari_aktif}/${selectedPayroll.gapok_total_hari} hari`
                                    : ""}
                                </p>
                              </div>
                            )}
                            {isLembur && (
                              <div>
                                {lemburBreakdownLoading ? (
                                  <div className="text-[10px] text-muted-foreground text-right animate-pulse">Memuat detail...</div>
                                ) : lemburBreakdown && lemburBreakdown.length > 0 ? (
                                  <div className="rounded-xl border border-border bg-muted/10 overflow-hidden">
                                    <div className="px-3 py-2 bg-muted/30 border-b border-border flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]">
                                      <span className="text-muted-foreground">Total lembur disetujui: <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">{formatCurrency(lemburBreakdown.reduce((s, x) => s + (x.total_lembur || 0), 0))}</strong></span>
                                      <span className="ml-auto text-[10px] font-semibold text-muted-foreground">{lemburBreakdown.length} pengajuan</span>
                                    </div>
                                    <div className="max-h-40 overflow-y-auto divide-y divide-border/60">
                                      {lemburBreakdown.map((it, idx) => {
                                        const dateLabel = new Date(it.tanggal + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
                                        const jamMulai = it.jam_mulai?.slice(0, 5) || "";
                                        const jamSelesai = it.jam_selesai?.slice(0, 5) || "";
                                        const durasiJam = it.durasi_menit ? (it.durasi_menit / 60).toFixed(1).replace(/\.0$/, "") : "0";
                                        return (
                                          <div
                                            key={idx}
                                            className={cn(
                                              "grid grid-cols-[58px_minmax(0,1fr)_auto_auto] items-center gap-2 px-3 py-1.5 text-[10px]",
                                              idx % 2 === 0 ? "bg-transparent" : "bg-muted/20"
                                            )}
                                          >
                                            <span className="tabular-nums text-muted-foreground font-medium">{dateLabel}</span>
                                            <span className="font-semibold text-foreground truncate">
                                              {jamMulai && jamSelesai ? `${jamMulai}–${jamSelesai} (${durasiJam}j)` : `${durasiJam}j`}
                                            </span>
                                            <span className="text-muted-foreground tabular-nums whitespace-nowrap">@ {formatCurrency(it.rate_per_jam || 0)}/j</span>
                                            <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">{formatCurrency(it.total_lembur || 0)}</span>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ) : lemburBreakdown ? (
                                  <div className="text-[10px] text-muted-foreground text-right italic">Tidak ada lembur disetujui di periode ini</div>
                                ) : null}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <div className="flex items-center gap-3 pt-2 border-t border-border">
                        <span className="text-xs font-bold text-foreground w-36">Total Pendapatan</span>
                        <span className="flex-1 text-right text-sm font-bold text-success">{formatCurrency(computedTotalPendapatan)}</span>
                      </div>
                    </div>
                  </div>

                  {/* ── POTONGAN ── */}
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-6 h-6 rounded-lg bg-danger/10 flex items-center justify-center">
                        <TrendingDown className="w-3.5 h-3.5 text-danger" />
                      </div>
                      <h4 className="text-xs font-bold text-foreground uppercase tracking-wider">Potongan</h4>
                    </div>
                    <div className="space-y-2.5">
                      {POTONGAN_FIELDS.map((f) => (
                        <div key={f.key} className={cn(f.keteranganKey ? "space-y-2" : "flex items-center gap-3")}>
                          <div className="flex items-center gap-3">
                            <label className="text-xs text-muted-foreground w-36 flex-shrink-0">
                              {f.label}
                              {f.readonly && <span className="text-[9px] text-primary ml-1">(auto)</span>}
                            </label>
                            <div className="flex-1 min-w-0">
                              <div className="relative">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">Rp</span>
                                <input
                                  type="text"
                                  value={formatInputCurrency(editForm[f.key] || 0)}
                                  onChange={(e) => {
                                    if (f.readonly || selectedPayroll.status === "Final" || !canEdit) return;
                                    const val = parseCurrencyInput(e.target.value);
                                    setEditForm((prev) => ({ ...prev, [f.key]: val }));
                                  }}
                                  readOnly={f.readonly || selectedPayroll.status === "Final" || !canEdit}
                                  className={cn(
                                    inputClass,
                                    "pl-9 text-right",
                                    (f.readonly || selectedPayroll.status === "Final" || !canEdit) && "bg-muted/60 text-muted-foreground cursor-not-allowed"
                                  )}
                                />
                              </div>
                              {f.keteranganKey && (
                                <div className="mt-2">
                                  <input
                                    type="text"
                                    value={editKeterangan[f.keteranganKey] || ""}
                                    onChange={(e) => {
                                      if (selectedPayroll.status === "Final" || !canEdit) return;
                                      setEditKeterangan((prev) => ({ ...prev, [f.keteranganKey!]: e.target.value }));
                                    }}
                                    placeholder="Keterangan..."
                                    readOnly={selectedPayroll.status === "Final" || !canEdit}
                                    className={cn(inputClass, "text-xs", (selectedPayroll.status === "Final" || !canEdit) && "bg-muted/60 text-muted-foreground cursor-not-allowed")}
                                  />
                                </div>
                              )}
                              {f.key === "potongan_absen" && (
                              <div className="mt-3">
                                {absenBreakdownLoading ? (
                                  <div className="text-[10px] text-muted-foreground text-right animate-pulse">Memuat detail...</div>
                                ) : absenBreakdown && absenBreakdown.items.length > 0 ? (
                                  <div className="rounded-xl border border-border bg-muted/10 overflow-hidden">
                                    {/* Header ringkasan */}
                                    <div className="px-3 py-2 bg-muted/30 border-b border-border flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]">
                                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                                        <span>Telat: <strong className="text-foreground tabular-nums">{formatCurrency(absenBreakdown.telat)}</strong></span>
                                        {absenBreakdown.alpha > 0 && <span>Alpha: <strong className="text-foreground tabular-nums">{formatCurrency(absenBreakdown.alpha)}</strong></span>}
                                        {absenBreakdown.lainnya > 0 && <span>Lainnya: <strong className="text-foreground tabular-nums">{formatCurrency(absenBreakdown.lainnya)}</strong></span>}
                                      </div>
                                      <span className="ml-auto text-[10px] font-semibold text-muted-foreground">{absenBreakdown.items.length} kejadian</span>
                                    </div>
                                    {/* List kejadian — grid 3 kolom: Tgl · Status · Nominal */}
                                    <div className="max-h-40 overflow-y-auto divide-y divide-border/60">
                                      {absenBreakdown.items.map((it, idx) => {
                                        const isAlpha = it.status === "Alpha";
                                        const isTelat = it.status === "Telat" || it.status === "Terlambat";
                                        const dateLabel = new Date(it.tanggal + "T00:00:00").toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
                                        const statusLabel = isAlpha
                                          ? "Alpha"
                                          : isTelat
                                            ? (it.durasi_telat ? `Telat (${it.durasi_telat}m)` : "Telat")
                                            : it.status;
                                        return (
                                          <div
                                            key={idx}
                                            className={cn(
                                              "grid grid-cols-[58px_minmax(0,1fr)_auto] items-center gap-2 px-3 py-1.5 text-[10px]",
                                              idx % 2 === 0 ? "bg-transparent" : "bg-muted/20"
                                            )}
                                          >
                                            <span className="tabular-nums text-muted-foreground font-medium">{dateLabel}</span>
                                            <span className={cn(
                                              "font-semibold truncate",
                                              isAlpha ? "text-rose-600 dark:text-rose-400" : isTelat ? "text-amber-600 dark:text-amber-400" : "text-foreground"
                                            )}>
                                              {statusLabel}
                                            </span>
                                            <span className="font-bold text-foreground tabular-nums whitespace-nowrap">{formatCurrency(it.denda)}</span>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ) : absenBreakdown ? (
                                  <div className="text-[10px] text-muted-foreground text-right italic">Tidak ada denda di periode ini</div>
                                ) : null}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      ))}
                      <div className="flex items-center gap-3 pt-2 border-t border-border">
                        <span className="text-xs font-bold text-foreground w-36">Total Potongan</span>
                        <span className="flex-1 text-right text-sm font-bold text-danger">{formatCurrency(computedTotalPotongan)}</span>
                      </div>
                    </div>
                  </div>

                  {/* ── NETTO ── */}
                  <div className="bg-gradient-to-r from-primary/5 to-primary/10 rounded-xl p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                          <DollarSign className="w-4 h-4 text-primary" />
                        </div>
                        <span className="text-sm font-bold text-foreground">Gaji Bersih (Netto)</span>
                      </div>
                      <span className={cn("text-xl font-bold", computedNetto >= 0 ? "text-primary" : "text-danger")}>
                        {formatCurrency(computedNetto)}
                      </span>
                    </div>
                  </div>

                  {/* ── Catatan ── */}
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 block">Catatan</label>
                    <textarea
                      value={editCatatan}
                      onChange={(e) => {
                        if (selectedPayroll.status === "Final" || !canEdit) return;
                        setEditCatatan(e.target.value);
                      }}
                      placeholder="Catatan tambahan (opsional)..."
                      rows={2}
                      readOnly={selectedPayroll.status === "Final" || !canEdit}
                      className={cn(inputClass, "resize-none", (selectedPayroll.status === "Final" || !canEdit) && "bg-muted/60 text-muted-foreground cursor-not-allowed")}
                    />
                  </div>

                  {/* ── Riwayat 6 bulan terakhir ── */}
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-6 h-6 rounded-lg bg-muted flex items-center justify-center">
                        <History className="w-3.5 h-3.5 text-muted-foreground" />
                      </div>
                      <h4 className="text-xs font-bold text-foreground uppercase tracking-wider">Riwayat (6 Bulan Terakhir)</h4>
                    </div>
                    {loadingHistory ? (
                      <div className="space-y-2">
                        {Array.from({ length: 3 }).map((_, i) => (
                          <Skeleton key={i} className="h-14 w-full rounded-xl" />
                        ))}
                      </div>
                    ) : history.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic py-4 text-center">Belum ada riwayat</p>
                    ) : (
                      <div className="space-y-2">
                        {history.map((h) => (
                          <div
                            key={h.id}
                            className={cn(
                              "flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-colors",
                              h.id === selectedPayroll.id
                                ? "border-primary/30 bg-primary/5"
                                : "border-border bg-muted/20 hover:bg-muted/40"
                            )}
                          >
                            <div>
                              <p className="text-xs font-semibold text-foreground">{formatPeriodLabel(h.periode)}</p>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[10px] text-muted-foreground">
                                  Pend: <span className="text-success font-medium">{formatCurrency(h.total_pendapatan)}</span>
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  Pot: <span className="text-danger font-medium">{formatCurrency(h.total_potongan)}</span>
                                </span>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="text-sm font-bold text-foreground">{formatCurrency(h.netto)}</p>
                              {h.status === "Final" ? <FinalPillBadge /> : <Badge variant="muted" size="sm">{h.status}</Badge>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Footer actions */}
              <div className="flex items-center justify-between px-6 py-4 border-t border-border bg-card flex-shrink-0">
                <div className="flex items-center gap-2">
                  {selectedPayroll.status === "Final" && (
                    <Button
                      variant="outline"
                      size="sm"
                      icon={isSlipExportingFor(selectedPayroll.id) ? Loader2 : Download}
                      onClick={() => void handleExportPayrollSlipPdf(selectedPayroll)}
                      disabled={!!payrollExporting}
                      aria-busy={isSlipExportingFor(selectedPayroll.id)}
                    >
                      {isSlipExportingFor(selectedPayroll.id) ? "Export..." : "PDF Slip"}
                    </Button>
                  )}
                  {canEdit && <Button
                    variant="danger"
                    size="sm"
                    icon={Trash2}
                    onClick={() => setDeleteConfirm({ id: selectedPayroll.id, nama: selectedPayroll.pegawaiNama || selectedPayroll.employee_id })}
                  >
                    Hapus
                  </Button>}
                </div>
                <div className="flex items-center gap-2">
                  {/* Tombol Kembalikan ke Draft hanya untuk super admin (Final) */}
                  {selectedPayroll.status === "Final" ? (
                    isSuperAdmin && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleToggleStatus}
                        disabled={saving}
                        title="Hanya super admin yang bisa membatalkan finalisasi"
                      >
                        Kembalikan ke Draft
                      </Button>
                    )
                  ) : canEdit ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setSingleFinalConfirm(selectedPayroll)}
                        disabled={saving}
                      >
                        Finalkan
                      </Button>
                      <Button
                        icon={saving ? Loader2 : Save}
                        size="sm"
                        onClick={handleSave}
                        disabled={saving}
                      >
                        {saving ? "Menyimpan..." : "Simpan"}
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      <ConfirmDialog
        open={computeWorksheetConfirm}
        title="Hitung Ulang Worksheet?"
        variant="warning"
        confirmLabel="Hitung Ulang"
        loading={wsComputing}
        onCancel={() => setComputeWorksheetConfirm(false)}
        onConfirm={() => {
          setComputeWorksheetConfirm(false);
          handleComputeWorksheet();
        }}
        description={
          <div className="space-y-1.5">
            <p>Worksheet periode ini akan dihitung ulang dari data absensi, titik, lembur, dan gaji pokok terbaru. Perhitungan otomatis dibatalkan jika periode ini sudah memiliki data payroll atau periode sebelumnya belum seluruhnya Final.</p>
            {wsChangedCells.size > 0 && (
              <p className="font-semibold text-warning">Ada {wsRowsChanged} baris perubahan yang belum disimpan. Simpan dulu jika ingin mempertahankan edit manual.</p>
            )}
          </div>
        }
      />

      <ConfirmDialog
        open={copyInputsConfirm}
        title="Salin Input Manual dari Periode Sebelumnya?"
        variant="default"
        confirmLabel="Ya, Salin"
        loading={copyInputsBusy}
        onCancel={() => setCopyInputsConfirm(false)}
        onConfirm={() => {
          setCopyInputsConfirm(false);
          handleCopyInputsFromPrev();
        }}
        description={
          <div className="space-y-1.5">
            <p>Input manual yang <strong>masih kosong</strong> di Worksheet periode <strong>{formatPeriodLabel(periodKey)}</strong> akan diisi dari slip Final periode {formatPeriodLabel(shiftPeriodKey(periodKey, -1))}, termasuk <strong>catatan</strong> yang masih kosong sebagai pengingat inputan lalu.</p>
            <p>Nilai otomatis (gaji pokok, titik, backup libur, lembur, potongan absensi, prorata) dan input manual yang sudah terisi <strong>tidak akan ditimpa</strong>. Nilai <strong>0 dianggap kosong</strong>.</p>
            <p>Sumber harus berstatus <strong>Final</strong> agar dapat disalin.</p>
          </div>
        }
      />

      <ConfirmDialog
        open={resetInputsConfirm !== null}
        title={resetInputsConfirm?.scope === "selected" ? "Reset Input Manual Terpilih?" : "Reset Semua Input Manual?"}
        variant="danger"
        confirmLabel="Ya, Reset"
        loading={resetInputsBusy}
        onCancel={() => setResetInputsConfirm(null)}
        onConfirm={() => {
          const target = resetInputsConfirm;
          setResetInputsConfirm(null);
          if (target) void handleResetInputs(target.scope, target.employeeIds);
        }}
        description={
          <div className="space-y-1.5">
            <p>{resetInputsConfirm?.scope === "selected"
              ? <>Seluruh input manual pada <strong>{resetInputsConfirm.employeeIds.length} baris Worksheet terpilih</strong> periode <strong>{formatPeriodLabel(periodKey)}</strong> akan dikosongkan.</>
              : <>Seluruh input manual pada <strong>semua baris Worksheet</strong> periode <strong>{formatPeriodLabel(periodKey)}</strong> akan dikosongkan.</>}</p>
            <p>Nominal manual kembali ke <strong>0</strong>, keterangan dan catatan menjadi <strong>kosong</strong>. Nilai otomatis (gaji pokok, titik, backup libur, lembur, potongan absensi, prorata) <strong>tidak berubah</strong>.</p>
            <p>Tindakan ini <strong>tidak dapat dibatalkan</strong>, tetapi input dapat disalin ulang dari periode sebelumnya.</p>
          </div>
        }
      />

      <ConfirmDialog
        open={resetColumnConfirm !== null}
        title={resetColumnConfirm ? `Hapus Nilai Kolom ${resetColumnConfirm.label}?` : "Hapus Nilai Kolom?"}
        variant="danger"
        confirmLabel="Ya, Hapus"
        loading={resetInputsBusy}
        onCancel={() => setResetColumnConfirm(null)}
        onConfirm={() => {
          const target = resetColumnConfirm;
          setResetColumnConfirm(null);
          if (target) void handleResetColumn(target.key, target.label);
        }}
        description={
          <div className="space-y-1.5">
            <p>Seluruh nilai kolom <strong>{resetColumnConfirm?.label}</strong> pada <strong>semua baris Worksheet</strong> periode <strong>{formatPeriodLabel(periodKey)}</strong> akan dikosongkan.</p>
            <p>Filter pencarian atau kelompok <strong>tidak membatasi</strong> cakupan. Kolom otomatis tidak terpengaruh.</p>
            <p>Tindakan ini <strong>tidak dapat dibatalkan</strong>.</p>
          </div>
        }
      />

      <ConfirmDialog
        open={!!singleFinalConfirm}
        title="Finalkan Slip Gaji?"
        variant="success"
        confirmLabel="Ya, Finalkan"
        loading={saving}
        onCancel={() => setSingleFinalConfirm(null)}
        onConfirm={handleToggleStatus}
        description={
          <span>
            Slip gaji <strong>{singleFinalConfirm?.pegawaiNama}</strong> akan dikunci sebagai <strong>Final</strong>. Setelah final, data tidak dapat diedit kecuali dikembalikan ke Draft oleh super admin.
          </span>
        }
      />

      {/* ═══ Bulk Final Confirmation Modal ═══ */}
      {bulkFinalConfirm && (
        <Portal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !bulkUpdating && setBulkFinalConfirm(false)} />
            <div className="relative bg-card rounded-2xl border border-border shadow-2xl w-full max-w-sm mx-4 animate-fade-in">
              <div className="px-6 py-5 text-center">
                <div className="w-12 h-12 rounded-2xl bg-success/10 flex items-center justify-center mx-auto mb-4">
                  <CircleCheckBig className="w-6 h-6 text-success" />
                </div>
                <h3 className="text-sm font-bold text-foreground mb-1">Finalkan {scopedDraftSelectedCount} Slip Gaji?</h3>
                <p className="text-xs text-muted-foreground">
                  Semua slip gaji yang dipilih akan diubah statusnya menjadi <strong>Final</strong> dan tidak dapat diedit lagi oleh admin biasa.
                </p>
              </div>
              <div className="flex items-center gap-2 px-6 py-4 border-t border-border">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setBulkFinalConfirm(false)} disabled={bulkUpdating}>
                  Batal
                </Button>
                <Button size="sm" className="flex-1 bg-success hover:bg-success/90 text-white border-success" icon={bulkUpdating ? Loader2 : CircleCheckBig} onClick={handleBulkFinal} disabled={bulkUpdating || scopedDraftSelectedCount === 0}>
                  {bulkUpdating ? "Memproses..." : "Ya, Finalkan"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ═══ Bulk Draft Confirmation Modal (Final → Draft) ═══ */}
      {bulkDraftConfirm && (
        <Portal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !bulkUpdating && setBulkDraftConfirm(false)} />
            <div className="relative bg-card rounded-2xl border border-border shadow-2xl w-full max-w-sm mx-4 animate-fade-in">
              <div className="px-6 py-5 text-center">
                <div className="w-12 h-12 rounded-2xl bg-warning/10 flex items-center justify-center mx-auto mb-4">
                  <RotateCcw className="w-6 h-6 text-warning" />
                </div>
                <h3 className="text-sm font-bold text-foreground mb-1">Kembalikan {scopedFinalSelectedCount} Slip ke Draft?</h3>
                <p className="text-xs text-muted-foreground">
                  Slip gaji akan dikembalikan ke status <strong>Draft</strong> sehingga bisa diedit ulang. Slip tidak akan muncul di aplikasi mobile sampai difinalkan kembali.
                </p>
              </div>
              <div className="flex items-center gap-2 px-6 py-4 border-t border-border">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setBulkDraftConfirm(false)} disabled={bulkUpdating}>
                  Batal
                </Button>
                <Button size="sm" className="flex-1" icon={bulkUpdating ? Loader2 : RotateCcw} onClick={handleBulkDraft} disabled={bulkUpdating || scopedFinalSelectedCount === 0}>
                  {bulkUpdating ? "Memproses..." : "Ya, Kembalikan"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ═══ Bulk Delete Confirmation Modal ═══ */}
      {bulkDeleteConfirm && (
        <Portal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !deleting && setBulkDeleteConfirm(false)} />
            <div className="relative bg-card rounded-2xl border border-border shadow-2xl w-full max-w-sm mx-4 animate-fade-in">
              <div className="px-6 py-5 text-center">
                <div className="w-12 h-12 rounded-2xl bg-danger/10 flex items-center justify-center mx-auto mb-4">
                  <AlertTriangle className="w-6 h-6 text-danger" />
                </div>
                <h3 className="text-sm font-bold text-foreground mb-1">Hapus {scopedSelectedRows.length} Slip Gaji?</h3>
                <p className="text-xs text-muted-foreground">
                  Semua slip gaji yang dipilih akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.
                </p>
              </div>
              <div className="flex items-center gap-2 px-6 py-4 border-t border-border">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setBulkDeleteConfirm(false)} disabled={deleting}>
                  Batal
                </Button>
                <Button variant="danger" size="sm" className="flex-1" icon={deleting ? Loader2 : Trash2} onClick={handleBulkDelete} disabled={deleting || scopedSelectedRows.length === 0}>
                  {deleting ? "Menghapus..." : "Hapus Semua"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ═══ Delete Confirmation Modal ═══ */}
      {deleteConfirm && (
        <Portal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => !deleting && setDeleteConfirm(null)} />
            <div className="relative bg-card rounded-2xl border border-border shadow-2xl w-full max-w-sm mx-4 animate-fade-in">
              <div className="px-6 py-5 text-center">
                <div className="w-12 h-12 rounded-2xl bg-danger/10 flex items-center justify-center mx-auto mb-4">
                  <AlertTriangle className="w-6 h-6 text-danger" />
                </div>
                <h3 className="text-sm font-bold text-foreground mb-1">Hapus Slip Gaji?</h3>
                <p className="text-xs text-muted-foreground">
                  Slip gaji <strong>{deleteConfirm.nama}</strong> akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.
                </p>
                {(() => {
                  const slip = payrolls.find((p) => p.id === deleteConfirm.id);
                  if (slip?.status === "Final") {
                    return (
                      <div className="mt-3 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 text-left flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                          Slip ini berstatus <strong>Final</strong> (sudah dikunci). Penghapusan bersifat permanen dan tidak dapat dibatalkan.
                        </p>
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>
              <div className="flex items-center gap-2 px-6 py-4 border-t border-border">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setDeleteConfirm(null)} disabled={deleting}>
                  Batal
                </Button>
                <Button variant="danger" size="sm" className="flex-1" icon={deleting ? Loader2 : Trash2} onClick={handleDelete} disabled={deleting}>
                  {deleting ? "Menghapus..." : "Hapus"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ═══ Buat Slip Confirmation (Worksheet → Draft) ═══ */}
      {buatSlipConfirm && (
        <Portal>
          <div className="fixed inset-0 z-[60] flex items-center justify-center">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setBuatSlipConfirm(null)} />
            <div className="relative bg-card rounded-2xl border border-border shadow-2xl w-full max-w-sm mx-4 animate-fade-in">
              <div className="px-6 py-5 text-center">
                <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
                  <FileCheck className="w-6 h-6 text-primary" />
                </div>
                <h3 className="text-sm font-bold text-foreground mb-1">Buat Slip dari Worksheet?</h3>
                <p className="text-xs text-muted-foreground">
                  <strong>{buatSlipConfirm.ids.length} slip</strong> akan dipindahkan ke tab <strong>Draft</strong>. Data akan ter-freeze dan siap untuk diedit sebelum difinalkan. Anda masih bisa membatalkan dari tab Draft.
                </p>
                {hasUnsavedBuatSlipSelection && (
                  <div className="mt-3 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 text-left">
                    <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Ada perubahan worksheet yang belum disimpan pada slip terpilih. Simpan worksheet dulu sebelum membuat slip.</p>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 px-6 py-4 border-t border-border">
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setBuatSlipConfirm(null)}>
                  Batal
                </Button>
                <Button variant="primary" size="sm" className="flex-1" icon={FileCheck} onClick={() => handleBuatSlip(buatSlipConfirm.ids)} disabled={hasUnsavedBuatSlipSelection}>
                  {hasUnsavedBuatSlipSelection ? "Simpan Dulu" : "Buat Slip"}
                </Button>
              </div>
            </div>
          </div>
        </Portal>
      )}


    </div>
    </RouteGuard>
    </>
  );
}

// ═════════════════════════════════════════════════════════
// HERO METRIC CARD
// ═════════════════════════════════════════════════════════
function _HeroMetric({
  icon: Icon, label, value, unit, iconBg, iconColor,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  unit?: string;
  iconBg: string;
  iconColor: string;
}) {
  return (
    <div className="bg-card rounded-xl border border-border px-3 py-2.5 flex items-center gap-2.5">
      <div className={cn("w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0", iconBg)}>
        <Icon className={cn("w-3.5 h-3.5", iconColor)} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[9px] font-semibold text-muted-foreground uppercase tracking-wider leading-tight truncate">{label}</p>
        <div className="flex items-baseline gap-1">
          <p className="text-sm font-bold text-foreground tabular-nums truncate">{value}</p>
          {unit && <p className="text-[10px] text-muted-foreground truncate">{unit}</p>}
        </div>
      </div>
    </div>
  );
}

function FinalPillBadge({ className }: { className?: string }) {
  return (
    <span className={cn(
      "inline-flex items-center gap-1 rounded-full border border-emerald-600 bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm",
      className
    )}>
      <ShieldCheck className="w-3 h-3 text-white" />
      Final
    </span>
  );
}
