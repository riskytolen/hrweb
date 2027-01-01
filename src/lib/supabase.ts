import { createBrowserClient } from "@supabase/ssr";

export const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

// ─── Database Types ───

export interface DbPayrollEmployeeOrder {
  employee_id: string;
  sort_order: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbPayrollGroup {
  id: number;
  nama: string;
  warna: string;
  sort_order: number;
  status: "Aktif" | "Tidak Aktif";
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbPayrollEmployeeGroup {
  employee_id: string;
  group_id: number;
  member_sort_order: number;
  created_at: string;
  updated_at: string;
}

/** Inclusive date range for a historical non-active period (used by `pegawai.non_active_periods`). */
export interface NonActivePeriod {
  from: string;
  to: string;
}

export interface DbDivision {
  id: number;
  nama: string;
  deskripsi: string | null;
  color: string;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbAttendanceLocation {
  id: number;
  nama: string;
  latitude: number;
  longitude: number;
  radius: number;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbDivisionLocationAssignment {
  id: number;
  division_id: number;
  location_id: number;
  created_at: string;
  // joined
  divisions?: DbDivision;
  attendance_locations?: DbAttendanceLocation;
}

export interface DbDivisionSchedule {
  id: number;
  division_id: number;
  jam_masuk: string;
  jam_pulang: string | null;
  toleransi_menit: number;
  awal_absen_menit: number;
  /** Biaya lembur per jam (Rp). 0 = divisi tidak menerapkan lembur. */
  overtime_rate_per_hour: number;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
  // joined
  divisions?: DbDivision;
}

export interface DbBank {
  id: number;
  nama: string;
  kode: string | null;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbLevel {
  id: number;
  nama: string;
  urutan: number;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbJabatan {
  id: number;
  nama: string;
  deskripsi: string | null;
  level_id: number | null;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
  // joined
  levels?: DbLevel;
}

export interface DbPegawai {
  id: string;
  nama: string;
  jenis_kelamin: "Laki-laki" | "Perempuan" | null;
  agama: "Islam" | "Kristen" | "Katolik" | "Hindu" | "Buddha" | "Konghucu" | null;
  status: "Aktif" | "Tidak Aktif" | "Cuti" | "Training";
  no_ktp: string | null;
  tempat_lahir: string | null;
  tanggal_lahir: string | null;
  alamat_ktp: string | null;
  alamat_domisili: string | null;
  no_telp: string;
  tanggal_bergabung: string | null;
  jabatan_id: number | null;
  status_pernikahan: "Belum Menikah" | "Menikah" | "Cerai" | null;
  nama_pasangan: string | null;
  jumlah_anak: number;
  foto_ktp: string | null;
  foto_diri: string | null;
  no_bpjs_kesehatan: string | null;
  no_bpjs_ketenagakerjaan: string | null;
  foto_sim: string | null;
  foto_skck: string | null;
  no_rekening: string | null;
  bank: string | null;
  nama_rekening: string | null;
  kartu_keluarga: string | null;
  tanggal_mulai_pkwt: string | null;
  tanggal_berakhir_pkwt: string | null;
  /** Hari pertama TIDAK aktif saat status diubah ke "Tidak Aktif" (eksklusif, tidak dihitung). NULL jika masih aktif. */
  tanggal_keluar: string | null;
  /**
   * Historical non-active periods (inclusive date ranges) from past termination/rehire cycles.
   * The CURRENT non-active period (if any) is tracked by `tanggal_keluar` and NOT mirrored here.
   * Format: `[{ from: "YYYY-MM-DD", to: "YYYY-MM-DD" }, ...]`
   */
  non_active_periods: NonActivePeriod[];
  gaji_pokok: number;
  recruitment_id: number | null;
  created_at: string;
  updated_at: string;
  // joined
  jabatan?: DbJabatan;
}

export interface DbPayroll {
  id: number;
  employee_id: string;
  periode: string;
  periode_mulai: string;
  periode_selesai: string;
  // Pendapatan
  gaji_pokok: number;
  pendapatan_titik: number;
  /** Tambahan Rekap Titik dan pengajuan Backup Libur Maintenance yang disetujui. */
  tambahan_backup_libur: number;
  backup_libur_driver_days: number;
  backup_libur_helper_days: number;
  backup_libur_driver_rate: number;
  backup_libur_helper_rate: number;
  backup_libur_maintenance_days: number;
  backup_libur_maintenance_total: number;
  extra_job: number;
  extra_job_keterangan: string | null;
  uang_makan: number;
  insentif: number;
  insentif_keterangan: string | null;
  tunjangan_jabatan: number;
  transport: number;
  tunjangan_lain: number;
  tambahan_lain: number;
  /** Total biaya lembur dari overtime_requests Disetujui dalam periode. Auto-fill saat generate. */
  lembur: number;
  total_pendapatan: number;
  // Potongan
  koperasi: number;
  koperasi_keterangan: string | null;
  pinjaman_perusahaan: number;
  pinjaman_perusahaan_keterangan: string | null;
  potongan_absen: number;
  potongan_lain: number;
  potongan_lain_keterangan: string | null;
  jht: number;
  bpjs_kesehatan: number;
  total_potongan: number;
  // Netto
  netto: number;
  status: "Worksheet" | "Draft" | "Final";
  catatan: string | null;
  created_at: string;
  updated_at: string;
  locked_at: string | null;
  locked_by: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  version: number;
  snapshot_data: Record<string, unknown> | null;
  final_employee_nama: string | null;
  final_employee_jabatan: string | null;
  final_employee_bank: string | null;
  final_employee_no_rekening: string | null;
  final_employee_nama_rekening: string | null;
  final_snapshot_at: string | null;
  /** Kapan worksheet terakhir di-recompute. NULL untuk slip Draft/Final. */
  last_recomputed_at: string | null;
  /** Snapshot auto-computed nilai gapok saat worksheet di-compute. Untuk audit. */
  source_gaji_pokok: number | null;
  source_titik: number | null;
  source_lembur: number | null;
  /** Gapok bulanan penuh yang menjadi dasar prorata (sama dengan source_gaji_pokok). */
  gapok_bulanan?: number | null;
  /** Jumlah hari kalender aktif dalam periode (untuk prorata). */
  gapok_hari_aktif?: number | null;
  /** Total hari kalender dalam periode. */
  gapok_total_hari?: number | null;
  /** Pembagi prorata (kontrak: selalu 30). */
  gapok_pembagi?: number | null;
  /** True jika gapok periode ini hasil prorata (aktif sebagian). */
  gapok_is_prorata?: boolean | null;
  /** Rincian audit prorata, mis. "Prorata: 6000000 / 30 × 12 hari". Bukan catatan manual. */
  gapok_rincian?: string | null;
  // joined
  pegawai?: DbPegawai;
}

export interface DbDeliveryStatus {
  id: number;
  nama: string;
  kode: string;
  color: string;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbBackupLiburSetting {
  id: 1;
  delivery_status_id: number;
  driver_amount: number;
  helper_amount: number;
  maintenance_amount: number;
  created_at: string;
  updated_at: string;
  delivery_statuses?: DbDeliveryStatus;
}

export interface DbBackupLiburRequest {
  id: number;
  employee_id: string;
  tanggal: string;
  alasan: string | null;
  status: "Menunggu" | "Disetujui" | "Ditolak";
  nominal: number;
  catatan_approval: string | null;
  approved_at: string | null;
  approved_by_user_id: string | null;
  approved_by_nama: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbGapokSetting {
  id: 1;
  driver_jabatan_id: number;
  helper_jabatan_id: number;
  driver_default_amount: number;
  helper_default_amount: number;
  increment_amount: number;
  interval_months: number;
  notification_days: number;
  effective_from: string;
  created_at: string;
  updated_at: string;
  driver_jabatan?: DbJabatan | null;
  helper_jabatan?: DbJabatan | null;
}

export interface DbGapokIncrementEvent {
  id: number;
  employee_id: string;
  jabatan_id: number | null;
  milestone_no: number;
  due_date: string;
  status: "Scheduled" | "Applied" | "Skipped" | "Cancelled";
  amount: number;
  before_gapok: number | null;
  after_gapok: number | null;
  applied_at: string | null;
  applied_by: string | null;
  source: "seed" | "cron" | "manual" | "system";
  notes: string | null;
  created_at: string;
  updated_at: string;
  pegawai?: DbPegawai;
  jabatan?: DbJabatan;
}

/** Histori nominal gapok per tanggal efektif (untuk prorata yang dapat diaudit). */
export interface DbEmployeeGapokHistory {
  id: number;
  employee_id: string;
  amount: number;
  effective_date: string;
  source: "manual" | "cron" | "system" | "seed";
  notes: string | null;
  created_at: string;
  created_by: string | null;
}

/**
 * Nama titik pengantaran (delivery_zones).
 *
 * Terpisah penuh dari `divisions`. Divisi dipakai untuk konteks absen,
 * sedangkan delivery_zones hanya dipakai di Rekap Titik & Harga Titik
 * (lalu mengalir ke modul Penggajian).
 */
export interface DbDeliveryZone {
  id: number;
  nama: string;
  deskripsi: string | null;
  color: string;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbPointRate {
  id: number;
  zone_id: number;
  role: "Driver" | "Helper";
  rate_per_point: number;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
  // joined
  delivery_zones?: DbDeliveryZone;
}

export interface DbDeliveryPoint {
  id: number;
  employee_id: string | null;
  employee_nama: string | null;
  zone_id: number;
  role: "Driver" | "Helper";
  tanggal: string;
  jumlah_titik: number;
  rate_per_point: number;
  total: number;
  catatan: string | null;
  status_id: number | null;
  created_at: string;
  updated_at: string;
  // joined
  pegawai?: DbPegawai;
  delivery_zones?: DbDeliveryZone;
  delivery_statuses?: DbDeliveryStatus;
}

export interface DbRecruitment {
  id: number;
  nama: string;
  no_hp: string;
  email: string | null;
  posisi_dilamar: string;
  pendidikan_terakhir: string;
  pengalaman_kerja: string | null;
  alamat: string | null;
  sim: string | null;
  cv_url: string | null;
  ktp_url: string | null;
  pas_foto_url: string | null;
  sim_url: string | null;
  status: "Lamaran Masuk" | "Terpilih" | "Training" | "Diterima" | "Ditolak";
  catatan: string | null;
  tanggal_training_mulai: string | null;
  tanggal_training_selesai: string | null;
  /** Tanggal lahir pelamar (form landing public). NULL untuk entry manual lama. */
  tanggal_lahir: string | null;
  /** Lama bekerja di perusahaan sebelumnya (text bebas, mis. "2 tahun"). */
  lama_kerja_terakhir: string | null;
  daerah_kerja_terakhir: string | null;
  /** "Berkeluarga" | "Belum Berkeluarga" — diisi via form landing. */
  status_pernikahan_pelamar: string | null;
  bisa_nyupir: boolean | null;
  bersedia_shift: boolean | null;
  bersedia_jabodetabek: boolean | null;
  /** Asal entri: "manual" (admin input) atau "landing" (form publik). */
  sumber_lamaran: "manual" | "landing";
  created_at: string;
  updated_at: string;
}

export interface DbAttendancePenaltyRate {
  id: number;
  division_id: number;
  denda_per_menit: number;
  batas_menit: number;
  denda_maksimum: number;
  denda_alpha: number;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
  // joined
  divisions?: DbDivision;
}

export interface DbEmployeeOffDay {
  id: number;
  employee_id: string;
  day_of_week: number;
  /** Tanggal mulai jadwal berlaku (inklusif). */
  effective_from: string;
  /** Tanggal selesai jadwal berlaku (inklusif). NULL = masih aktif. */
  effective_to: string | null;
  created_at: string;
}

export interface DbAttendanceRecord {
  id: number;
  employee_id: string;
  division_id: number;
  tanggal: string;
  jam_masuk: string;
  schedule_jam_masuk: string;
  toleransi_menit: number;
  status: "Hadir" | "Terlambat" | "Izin" | "Sakit" | "Alpha" | "Libur" | "Cuti";
  durasi_telat: number;
  denda: number;
  location_id: number | null;
  catatan: string | null;
  /** Realisasi jam pulang. NULL jika belum check-out atau divisi tidak menerapkan jam pulang. */
  jam_pulang: string | null;
  /** Snapshot jadwal jam pulang divisi saat check-in. NULL jika divisi tidak punya jam pulang. */
  schedule_jam_pulang: string | null;
  /** Tepat: pulang >= jadwal; Cepat: pulang sebelum jadwal; Lupa Pulang: belum absen pulang sampai akhir hari. */
  status_pulang: "Tepat" | "Cepat" | "Lupa Pulang" | null;
  /** Total durasi lembur (menit) yang sudah disetujui untuk hari ini. */
  durasi_lembur_menit: number;
  /** True jika record diinput manual oleh admin (bukan auto-gen). */
  is_manual: boolean;
  /** Alasan input manual (wajib diisi saat is_manual = true). */
  alasan_manual: string | null;
  /** Path foto eviden di bucket privat attendance-evidence. */
  evidence_path: string | null;
  evidence_file_name: string | null;
  evidence_mime_type: string | null;
  /** Ukuran foto eviden setelah kompresi (byte). */
  evidence_size: number | null;
  evidence_uploaded_at: string | null;
  evidence_uploaded_by: string | null;
  created_at: string;
  updated_at: string;
  // joined
  pegawai?: DbPegawai;
  divisions?: DbDivision;
  attendance_locations?: DbAttendanceLocation;
}

export interface DbOvertimeRequest {
  id: number;
  employee_id: string;
  tanggal: string;
  jam_mulai: string;
  jam_selesai: string;
  alasan: string | null;
  status: "Menunggu" | "Disetujui" | "Ditolak";
  catatan_approval: string | null;
  approved_at: string | null;
  /** FK ke auth.users untuk lookup. NULL kalau user dihapus. */
  approved_by_user_id: string | null;
  /** Snapshot nama approver saat approve. */
  approved_by_nama: string | null;
  /** Snapshot rate dari division_schedules saat approve. 0 sebelum approve. */
  rate_per_jam: number;
  /** Auto-computed dari jam_selesai - jam_mulai dalam menit. */
  durasi_menit: number;
  /** Auto-computed: durasi_jam * rate_per_jam. */
  total_lembur: number;
  created_at: string;
  updated_at: string;
  // joined
  pegawai?: DbPegawai;
}

export interface DbLeaveRequest {
  id: number;
  employee_id: string;
  jenis: "Izin" | "Sakit" | "Cuti";
  tanggal_mulai: string;
  tanggal_selesai: string;
  alasan: string | null;
  lampiran_url: string | null;
  status: "Menunggu" | "Disetujui" | "Ditolak";
  catatan_approval: string | null;
  approved_at: string | null;
  /** FK ke auth.users untuk lookup. NULL kalau user dihapus. */
  approved_by_user_id: string | null;
  /** Snapshot nama approver saat approve. */
  approved_by_nama: string | null;
  /** Sumber pengajuan: pegawai (mobile self-service) atau admin (manual input dari web). */
  created_by: "pegawai" | "admin";
  created_at: string;
  updated_at: string;
  // joined
  pegawai?: DbPegawai;
}

export interface DbEmployeeOffDay {
  id: number;
  employee_id: string;
  day_of_week: number;
  created_at: string;
  // joined
  pegawai?: DbPegawai;
}

export interface DbEmployeeLeaveOverride {
  id: number;
  employee_id: string;
  tanggal: string;
  type: "libur" | "masuk";
  catatan: string | null;
  created_at: string;
}

export interface DbEmployeeDevice {
  id: number;
  employee_id: string;
  device_id: string;
  device_name: string | null;
  platform: string | null;
  status: "Aktif" | "Tidak Aktif";
  registered_at: string;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
  // joined
  pegawai?: DbPegawai;
}

export interface DbEmployeeFaceProfile {
  id: number;
  employee_id: string;
  face_data_ref: string | null; // JSON array of 128 floats (face descriptor)
  status: "Aktif" | "Tidak Aktif";
  enrolled_at: string;
  created_at: string;
  updated_at: string;
  // joined
  pegawai?: DbPegawai;
}

// ─── Auth & Roles ───

export interface DbRole {
  id: number;
  nama: string;
  deskripsi: string | null;
  level: number;
  permissions: string[];
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbUserProfile {
  id: string;
  email: string;
  nama: string;
  role_id: number | null;
  employee_id: string | null;
  avatar_url: string | null;
  status: "Aktif" | "Tidak Aktif";
  account_type: "internal" | "external";
  last_login: string | null;
  created_at: string;
  updated_at: string;
  // joined
  roles?: DbRole;
}

export interface DbLegalDocument {
  id: number;
  employee_id: string;
  kategori: "PKWT" | "SP" | "PERNYATAAN";
  nomor_kontrak: string | null;
  kontrak_ke: number | null;
  tingkat_sp: "SP-1" | "SP-2" | "SP-3" | null;
  pelanggaran: string | null;
  tanggal_terbit: string;
  tanggal_berakhir: string | null;
  catatan: string | null;
  lampiran_url: string | null;
  status: "Aktif" | "Segera Berakhir" | "Berakhir";
  status_approval: "Menunggu" | "Disetujui" | "Ditolak";
  catatan_approval: string | null;
  /** Legacy: nama approver dalam bentuk text bebas. Pakai approved_by_nama untuk yang baru. */
  approved_by: string | null;
  approved_at: string | null;
  /** FK ke auth.users untuk lookup. NULL kalau user dihapus. */
  approved_by_user_id: string | null;
  /** Snapshot nama approver saat approve (struktur baru, lebih akurat). */
  approved_by_nama: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbLegalSetting {
  id: number;
  kode: string;
  label: string;
  masa_berlaku_bulan: number;
  keterangan: string | null;
  updated_at: string;
}

export interface DbAuditLog {
  id: number;
  user_id: string | null;
  user_email: string | null;
  user_nama: string | null;
  user_role: string | null;
  /** create | update | delete | approve | reject | generate | manual_input | status_change */
  action: string;
  /** Nama tabel target: pegawai, leave_requests, overtime_requests, attendance_records, dll. */
  entity_type: string;
  entity_id: string | null;
  /** Human-readable label untuk display (mis. nama pegawai, periode payroll). */
  entity_label: string | null;
  /** Snapshot row sebelum perubahan (NULL untuk create). */
  old_data: Record<string, unknown> | null;
  /** Snapshot row sesudah perubahan (NULL untuk delete). */
  new_data: Record<string, unknown> | null;
  /** Konteks bisnis tambahan: catatan approval, alasan, periode, dll. */
  metadata: Record<string, unknown> | null;
  created_at: string;
}

// ─── Petty Cash System ───

export interface DbPettyCashSettings {
  id: number;
  initial_balance: number;
  low_balance_threshold: number;
  custodian_id: string | null;
  catatan: string | null;
  updated_at: string;
  updated_by: string | null;
  // joined
  custodian?: DbPegawai;
}

export interface DbPettyCashCategory {
  id: number;
  nama: string;
  /** Kelompok tampilan, mis. "KATEGORI 1", "GA", "PEMASUKAN". */
  grup: string;
  /** Subkelompok khusus KATEGORI 1: "1A" atau "1B". */
  subgrup: string | null;
  icon: string | null;
  color: string;
  type: "income" | "expense" | "both";
  urutan: number;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
}

export interface DbPettyCashBagian {
  id: number;
  nama: string;
  urutan: number;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
}

export interface DbPettyCashUnit {
  id: number;
  nama: string;
  urutan: number;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
}

export interface DbPettyCashTransaction {
  id: number;
  tanggal: string;
  category_id: number;
  bagian_id: number | null;
  unit: string | null;
  keterangan: string;
  cash_in: number;
  cash_out: number;
  receipt_url: string | null;
  /** Path objek di bucket privat `petty-cash-receipts`. */
  receipt_path: string | null;
  receipt_name: string | null;
  status: "Aktif" | "Dibatalkan";
  void_reason: string | null;
  voided_at: string | null;
  voided_by: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  // joined
  category?: DbPettyCashCategory;
  bagian?: DbPettyCashBagian;
}

// ─── GA Aset ───

export interface DbGaAssetCategory {
  id: number;
  nama: string;
  kode_prefix: string;
  deskripsi: string | null;
  next_sequence: number;
  status: "Aktif" | "Tidak Aktif";
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface DbGaAssetLocation {
  id: number;
  nama: string;
  alamat: string | null;
  keterangan: string | null;
  status: "Aktif" | "Tidak Aktif";
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface DbGaAsset {
  id: number;
  kode_aset: string;
  nama_aset: string;
  category_id: number;
  merek: string | null;
  model: string | null;
  serial_number: string | null;
  spesifikasi: string | null;
  tanggal_beli: string | null;
  harga_beli: number | null;
  kondisi: "Baik" | "Rusak Ringan" | "Rusak Berat";
  status: "Aktif" | "Rusak" | "Tidak Aktif";
  lokasi_id: number | null;
  foto_url: string | null;
  foto_path: string | null;
  catatan: string | null;
  created_at: string;
  updated_at: string;
  // joined
  ga_asset_categories?: DbGaAssetCategory | null;
  ga_asset_locations?: DbGaAssetLocation | null;
}

export interface DbGaAssetAssignment {
  id: number;
  asset_id: number;
  pegawai_id: string | null;
  pegawai_nama: string | null;
  division_id: number | null;
  divisi_nama: string | null;
  lokasi_id: number | null;
  lokasi_nama: string | null;
  tanggal_serah: string;
  tanggal_kembali: string | null;
  status: "Aktif" | "Selesai";
  catatan: string | null;
  created_at: string;
  updated_at: string;
}

// ─── GA Vehicles (Data Mobil) ───

export interface DbGaVehicleVendor {
  id: number;
  nama: string;
  deskripsi: string | null;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbGaVehicleDivision {
  id: number;
  nama: string;
  deskripsi: string | null;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbGaVehicle {
  id: number;
  unit: string;
  jenis: string;
  divisi: string | null;
  vendor: string | null;
  vendor_id: number | null;
  vehicle_division_id: number | null;
  lokasi_administrasi: string | null;
  no_rangka: string | null;
  nomer_mesin: string | null;
  volume: string | null;
  tonase: string | null;
  suhu: string | null;
  photo_url: string | null;
  photo_path: string | null;
  kir_required: boolean;
  stnk_required: boolean;
  pajak_required: boolean;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbGaVehicleDocumentSetting {
  id: number;
  kir_reminder_days: number;
  stnk_reminder_days: number;
  pajak_reminder_days: number;
  kir_required_default: boolean;
  stnk_required_default: boolean;
  pajak_required_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface DbGaVehicleDocumentFile {
  id: number;
  document_id: number;
  file_url: string;
  file_path: string;
  file_name: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  sort_order: number;
  created_at: string;
}

export interface DbGaVehicleDocument {
  id: number;
  vehicle_id: number;
  document_type: "KIR" | "STNK";
  document_number: string | null;
  issued_date: string | null;
  expired_date: string | null;
  pajak_expired_date: string | null;
  notes: string | null;
  is_current: boolean;
  created_at: string;
  updated_at: string;
  // joined
  files?: DbGaVehicleDocumentFile[];
}

export interface DbVehicleOdometerVehicle {
  id: number;
  unit: string;
  jenis: string;
  status: "Aktif" | "Tidak Aktif";
  last_log_id: number | null;
  last_log_date: string | null;
  last_odometer: number | null;
  total_jarak: number;
}

export interface DbVehicleOdometerLog {
  id: number;
  vehicle_id: number;
  vehicle_unit: string;
  vehicle_jenis: string;
  vehicle_status: "Aktif" | "Tidak Aktif";
  tanggal: string;
  odometer_awal: number;
  odometer_akhir: number;
  jarak_km: number;
  catatan: string | null;
  created_by: string | null;
  created_by_nama: string | null;
  created_at: string;
  updated_at: string;
  is_latest: boolean;
}

export interface DbCompanyLegalCategory {
  id: number;
  nama: string;
  deskripsi: string | null;
  status: "Aktif" | "Tidak Aktif";
  sort_order: number;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface DbCompanyLegalDocument {
  id: number;
  category_id: number;
  judul: string;
  catatan: string | null;
  status: "Aktif" | "Diarsipkan";
  current_version_no: number;
  file_count: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  // joined
  company_legal_categories?: DbCompanyLegalCategory;
}

export interface DbCompanyLegalDocumentVersion {
  id: number;
  document_id: number;
  version_no: number;
  catatan: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // joined
  company_legal_document_files?: DbCompanyLegalDocumentFile[];
}

export interface DbCompanyLegalDocumentFile {
  id: number;
  version_id: number;
  file_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  sort_order: number;
  created_at: string;
}

export interface DbUserUiPreference {
  user_id: string;
  preference_key: string;
  value: Record<string, unknown>;
  updated_at: string;
}

// ─── Finance Module (standalone) ───

export interface DbFinanceCompanySettings {
  id: number;
  company_name: string;
  address: string | null;
  npwp: string | null;
  phone: string | null;
  email: string | null;
  ppn_default: number;
  initial_cash_balance: number;
  logo_url: string | null;
  logo_path: string | null;
  /** Rekening utama untuk instruksi pembayaran pada invoice fisik. */
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_name: string | null;
  /** Identitas penandatangan pada invoice fisik (kolom tanda tangan manual). */
  signer_city: string | null;
  signer_name: string | null;
  signer_title: string | null;
  /** Path file TTD digital (PNG transparan) di bucket privat finance-signatures. */
  signer_signature_path: string | null;
  books_start_month: string | null;
  finance_timezone: string | null;
  updated_at: string;
  updated_by: string | null;
}

export interface DbFinanceClient {
  id: number;
  contact_name: string;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbFinanceInvoice {
  id: number;
  invoice_no: string;
  invoice_date: string;
  due_date: string | null;
  client_id: number | null;
  description: string | null;
  /** Total biaya sebelum pajak (Perjalanan + Toll + Parkir + Biaya Lain). */
  subtotal: number;
  trip_amount: number;
  toll_amount: number;
  parking_amount: number;
  other_amount: number;
  tax_scheme: "trip_only" | "all_components";
  tax_base_amount: number;
  ppn_percent: number;
  ppn_amount: number;
  pph_percent: number;
  pph_amount: number;
  total_amount: number;
  notes: string | null;
  /** True = PDF memakai TTD sistem; false = area TTD dikosongkan (manual). */
  use_system_signature: boolean;
  created_at: string;
  updated_at: string;
  // joined
  client?: DbFinanceClient | null;
}

export interface DbFinanceInvoicePayment {
  id: number;
  invoice_id: number;
  payment_date: string;
  amount: number;
  method: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbFinanceExpenseCategory {
  id: number;
  name: string;
  color: string;
  sort_order: number;
  status: "Aktif" | "Tidak Aktif";
  created_at: string;
  updated_at: string;
}

export interface DbFinanceExpense {
  id: number;
  expense_date: string;
  category_id: number | null;
  description: string;
  vendor: string | null;
  method: string | null;
  amount: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  // joined
  category?: DbFinanceExpenseCategory | null;
}

export interface DbFinanceCashAdjustment {
  id: number;
  adjustment_date: string;
  type: "Masuk" | "Keluar";
  amount: number;
  description: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Finance Forecast (rencana kas mingguan) ───

export interface DbFinanceForecastMonth {
  id: number;
  period_start: string;
  opening_balance: number;
  /** Asal saldo awal: manual / previous_forecast. */
  opening_source: "manual" | "previous_forecast" | null;
  notes: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
}

export interface DbFinanceForecastIncome {
  id: number;
  month_id: number;
  week_no: number;
  planned_date: string;
  description: string;
  amount: number;
  invoice_id: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface DbFinanceForecastExpense {
  id: number;
  month_id: number;
  week_no: number;
  planned_date: string;
  description: string;
  amount: number;
  payment: number;
  admin: number;
  category: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface DbFinanceForecastCategory {
  id: number;
  name: string;
  sort_order: number;
  created_at?: string;
  created_by?: string | null;
}

export interface DbFinanceMonthEvent {
  id: number;
  period_start: string;
  period_end: string;
  event_seq: number;
  event_type: "close" | "reopen";
  calculation_version: string;
  opening_prev_balance: number | null;
  deficit_reset: number | null;
  opening_cash_balance: number | null;
  cash_in: number | null;
  cash_out_expenses: number | null;
  adjustment_in: number | null;
  adjustment_out: number | null;
  ending_cash_balance: number | null;
  revenue_total: number | null;
  revenue_subtotal: number | null;
  ppn_amount: number | null;
  pph_amount: number | null;
  expense_total: number | null;
  net_profit: number | null;
  cash_on_hand_profit: number | null;
  opening_receivable: number | null;
  new_invoices_total: number | null;
  period_payments_total: number | null;
  closing_receivable: number | null;
  invoice_count: number | null;
  payment_count: number | null;
  expense_count: number | null;
  adjustment_count: number | null;
  snapshot_data: Record<string, unknown> | null;
  source_hash: string | null;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  reason: string | null;
  created_at: string;
}

export interface DbFinanceMonthStatus {
  period_start: string;
  period_end: string;
  latest_event_id: number;
  latest_seq: number;
  state: "close" | "reopen";
  calculation_version: string | null;
  opening_cash_balance: number | null;
  cash_in: number | null;
  cash_out_expenses: number | null;
  adjustment_in: number | null;
  adjustment_out: number | null;
  ending_cash_balance: number | null;
  revenue_total: number | null;
  expense_total: number | null;
  net_profit: number | null;
  cash_on_hand_profit: number | null;
  opening_receivable: number | null;
  closing_receivable: number | null;
  invoice_count: number | null;
  payment_count: number | null;
  expense_count: number | null;
  adjustment_count: number | null;
  source_hash: string | null;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_name: string | null;
  reason: string | null;
  created_at: string;
}
