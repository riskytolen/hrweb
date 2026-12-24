/**
 * Helper e-POD bersama (client-safe).
 *
 * Berisi konstanta, tipe, normalizer baris database, dan aturan validasi
 * yang dipakai bersama oleh UI web, Route Handler, dan worker sinkronisasi.
 * Tidak ada import server di sini agar aman dipakai komponen client.
 */

import { resolveRoutePointSequence } from "./tms-point-temperature";
import type { FleetTaskTimelinePoint } from "./fleet-task-track";

export const TMS_EPOD_BUCKET = "tms-epod-evidence";
export const TMS_EPOD_MIN_PHOTOS = 1;
export const TMS_EPOD_MAX_PHOTOS = 5;
export const TMS_EPOD_MAX_ITEMS = 20;
export const TMS_EPOD_MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** Target ukuran foto bukti e-POD setelah dikompres (KB). */
export const TMS_EPOD_COMPRESS_KB = 500;
export const TMS_EPOD_GEOFENCE_METERS = 500;
/** Retensi bukti e-POD dalam bulan. */
export const TMS_EPOD_RETENTION_MONTHS = 3;
export const TMS_EPOD_ALLOWED_MIME = ["image/jpeg", "image/jpg", "image/png", "image/webp"] as const;

export type EpodStopType = "LOADING" | "DELIVERY" | "RETURN";
export type EpodAssignmentStatus = "OPEN" | "CLAIMED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type EpodLoadingStatus = "PENDING_LOADING" | "LOADING_COMPLETED";
export type EpodDeliveryResult = "DELIVERED" | "PARTIAL" | "REJECTED";
export type EpodActorType = "WEB_ADMIN" | "DRIVER" | "HELPER" | "COORDINATOR" | "DEPUTY_COORDINATOR" | "OTHER";
export type EpodSource = "WEB" | "MOBILE";
export type EpodPetugasRole = "DRIVER" | "HELPER" | "COORDINATOR" | "DEPUTY_COORDINATOR" | "OTHER";
export type EpodEvidenceType = "PHOTO" | "RECIPIENT_SIGNATURE";

/** Label tampil role petugas e-POD (untuk OTHER, UI memakai nama jabatan). */
export const EPOD_PETUGAS_ROLE_LABELS: Record<EpodPetugasRole, string> = {
  DRIVER: "Driver",
  HELPER: "Helper",
  COORDINATOR: "Koordinator",
  DEPUTY_COORDINATOR: "Wakil Koordinator",
  OTHER: "Petugas",
};

export interface EpodAssignment {
  id: string;
  taskId: string;
  taskNumber: string | null;
  status: EpodAssignmentStatus;
  taskStatusRaw: string | null;
  vehicleId: number | null;
  licensePlate: string | null;
  vendorDriverName: string | null;
  assignedEmployeeId: string | null;
  assignedRole: EpodPetugasRole | null;
  assignedSource: EpodSource | null;
  assignedReason: string | null;
  assignedAt: string | null;
  assignedJabatanId: number | null;
  loadingStatus: EpodLoadingStatus;
  loadingCompletedAt: string | null;
  deliveryDoneCount: number;
  deliveryTotalCount: number;
  snapshotAt: string;
  /** Tanggal operasional FO (YYYY-MM-DD, zona Asia/Jakarta). */
  operationalDate: string | null;
  frozenAt: string | null;
  lastSyncedAt: string | null;
  /** Waktu e-POD selesai; null bila status belum COMPLETED. */
  completedAt: string | null;
  /** Client pemilik assignment (null = belum dipetakan). */
  clientId: string | null;
}

export interface EpodStop {
  id: string;
  assignmentId: string;
  sequence: number;
  stopType: EpodStopType;
  vendorPointId: string | null;
  vendorAddressId: string | null;
  pointName: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  arrivalActual: string | null;
  departureActual: string | null;
  visitStatusRaw: string | null;
  /** Client pemilik stop (null = belum dipetakan). */
  clientId: string | null;
}

/** Satu barang yang diantar pada sebuah titik pengantaran. */
export interface EpodItem {
  name: string;
  quantity: number;
  unit: string | null;
}

export interface EpodSubmission {
  id: string;
  stopId: string;
  version: number;
  result: EpodDeliveryResult | null;
  recipientName: string | null;
  note: string | null;
  items: EpodItem[];
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  distanceMeters: number | null;
  geofenceOk: boolean | null;
  outOfRadiusReason: string | null;
  capturedAtDevice: string | null;
  capturedAtServer: string;
  actorType: EpodActorType;
  actorEmployeeId: string | null;
  source: EpodSource;
  isCurrent: boolean;
  evidencePurgedAt: string | null;
}

export interface EpodEvidence {
  id: string;
  submissionId: string;
  bucketId: string;
  objectPath: string;
  mimeType: string | null;
  sizeBytes: number | null;
  originalFilename: string | null;
  sortOrder: number;
  evidenceType: EpodEvidenceType;
  /** Terisi bila file Storage sudah dihapus setelah backup lokal terverifikasi. */
  archivedAt: string | null;
  archiveEntryPath: string | null;
  archivePartId: string | null;
}

// ─── Normalizer baris database ───

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function toStr(value: unknown, max = 500): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function toNum(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function toInt(value: unknown, fallback = 0): number {
  const num = toNum(value);
  return num === null ? fallback : Math.trunc(num);
}

function toIntOrNull(value: unknown): number | null {
  const num = toNum(value);
  return num === null ? null : Math.trunc(num);
}

const PETUGAS_ROLES: readonly EpodPetugasRole[] = [
  "DRIVER",
  "HELPER",
  "COORDINATOR",
  "DEPUTY_COORDINATOR",
  "OTHER",
];

function toPetugasRole(value: unknown): EpodPetugasRole | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return (PETUGAS_ROLES as readonly string[]).includes(normalized)
    ? (normalized as EpodPetugasRole)
    : null;
}

function toAssignedSource(value: unknown): EpodSource | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return normalized === "MOBILE" || normalized === "WEB" ? normalized : null;
}

function toOperationalDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = Date.parse(`${trimmed}T00:00:00+07:00`);
  return Number.isNaN(parsed) ? null : trimmed;
}

const ACTOR_TYPES: readonly EpodActorType[] = [
  "WEB_ADMIN",
  "DRIVER",
  "HELPER",
  "COORDINATOR",
  "DEPUTY_COORDINATOR",
  "OTHER",
];

function toActorType(value: unknown): EpodActorType {
  if (typeof value !== "string") return "WEB_ADMIN";
  const normalized = value.trim().toUpperCase();
  return (ACTOR_TYPES as readonly string[]).includes(normalized)
    ? (normalized as EpodActorType)
    : "WEB_ADMIN";
}

function toBool(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  return null;
}

/**
 * Ambil nilai pertama yang ada dari beberapa kunci.
 *
 * Normalizer dipakai dua kali: di server untuk baris database (snake_case)
 * dan di client untuk payload API yang sudah dinormalkan (camelCase). Helper
 * ini membuat satu normalizer aman untuk kedua bentuk sehingga tidak ada
 * lagi normalisasi ganda yang saling mengosongkan.
 */
function pick(source: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

/** Normalisasi daftar barang dari payload submission. */
function normalizeEpodItems(value: unknown): EpodItem[] {
  if (!Array.isArray(value)) return [];
  const items: EpodItem[] = [];
  for (const entry of value) {
    const source = asRecord(entry);
    const name = toStr(pick(source, "name"), 200);
    const quantity = toNum(pick(source, "quantity", "qty"));
    if (!name || quantity === null || quantity <= 0) continue;
    items.push({ name, quantity, unit: toStr(pick(source, "unit"), 40) });
    if (items.length >= TMS_EPOD_MAX_ITEMS) break;
  }
  return items;
}

const ASSIGNMENT_STATUSES: readonly EpodAssignmentStatus[] = [
  "OPEN",
  "CLAIMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];

export function normalizeEpodAssignment(raw: unknown): EpodAssignment | null {
  const source = asRecord(raw);
  const id = toStr(pick(source, "id"), 60);
  const taskId = toStr(pick(source, "task_id", "taskId"), 100);
  if (!id || !taskId) return null;
  const status = toStr(pick(source, "status"), 20) as EpodAssignmentStatus | null;
  return {
    id,
    taskId,
    taskNumber: toStr(pick(source, "task_number", "taskNumber"), 60),
    status: status && ASSIGNMENT_STATUSES.includes(status) ? status : "OPEN",
    taskStatusRaw: toStr(pick(source, "task_status_raw", "taskStatusRaw"), 40),
    vehicleId: toNum(pick(source, "vehicle_id", "vehicleId")),
    licensePlate: toStr(pick(source, "license_plate", "licensePlate"), 40),
    vendorDriverName: toStr(pick(source, "vendor_driver_name", "vendorDriverName"), 120),
    assignedEmployeeId: toStr(pick(source, "assigned_employee_id", "assignedEmployeeId"), 60),
    assignedRole: toPetugasRole(pick(source, "assigned_role", "assignedRole")),
    assignedSource: toAssignedSource(pick(source, "assigned_source", "assignedSource")),
    assignedReason: toStr(pick(source, "assigned_reason", "assignedReason"), 500),
    assignedAt: toStr(pick(source, "assigned_at", "assignedAt"), 40),
    assignedJabatanId: toIntOrNull(pick(source, "assigned_jabatan_id", "assignedJabatanId")),
    loadingStatus:
      toStr(pick(source, "loading_status", "loadingStatus"), 30) === "LOADING_COMPLETED"
        ? "LOADING_COMPLETED"
        : "PENDING_LOADING",
    loadingCompletedAt: toStr(pick(source, "loading_completed_at", "loadingCompletedAt"), 40),
    deliveryDoneCount: toInt(pick(source, "delivery_done_count", "deliveryDoneCount")),
    deliveryTotalCount: toInt(pick(source, "delivery_total_count", "deliveryTotalCount")),
    snapshotAt: toStr(pick(source, "snapshot_at", "snapshotAt"), 40) ?? new Date(0).toISOString(),
    operationalDate: toOperationalDate(pick(source, "operational_date", "operationalDate")),
    /** Waktu e-POD selesai (null bila belum COMPLETED). */
    completedAt: toStr(pick(source, "completed_at", "completedAt"), 40),
    frozenAt: toStr(pick(source, "frozen_at", "frozenAt"), 40),
    lastSyncedAt: toStr(pick(source, "last_synced_at", "lastSyncedAt"), 40),
    clientId: toStr(pick(source, "client_id", "clientId"), 60),
  };
}

export function normalizeEpodStop(raw: unknown): EpodStop | null {
  const source = asRecord(raw);
  const id = toStr(pick(source, "id"), 60);
  const assignmentId = toStr(pick(source, "assignment_id", "assignmentId"), 60);
  if (!id || !assignmentId) return null;
  const rawStopType = toStr(pick(source, "stop_type", "stopType"), 20)?.toUpperCase() ?? "";
  const stopType: EpodStopType =
    rawStopType === "LOADING" || rawStopType === "RETURN" ? rawStopType : "DELIVERY";
  return {
    id,
    assignmentId,
    sequence: toInt(pick(source, "stop_sequence", "sequence")),
    stopType,
    vendorPointId: toStr(pick(source, "vendor_point_id", "vendorPointId"), 100),
    vendorAddressId: toStr(pick(source, "vendor_address_id", "vendorAddressId"), 100),
    pointName: toStr(pick(source, "point_name", "pointName"), 200),
    address: toStr(pick(source, "address"), 300),
    latitude: toNum(pick(source, "latitude")),
    longitude: toNum(pick(source, "longitude")),
    arrivalActual: toStr(pick(source, "arrival_actual", "arrivalActual"), 40),
    departureActual: toStr(pick(source, "departure_actual", "departureActual"), 40),
    visitStatusRaw: toStr(pick(source, "visit_status_raw", "visitStatusRaw"), 40),
    clientId: toStr(pick(source, "client_id", "clientId"), 60),
  };
}

export function normalizeEpodSubmission(raw: unknown): EpodSubmission | null {
  const source = asRecord(raw);
  const id = toStr(pick(source, "id"), 60);
  const stopId = toStr(pick(source, "stop_id", "stopId"), 60);
  if (!id || !stopId) return null;
  const result = toStr(pick(source, "result"), 20);
  const sourceType = toStr(pick(source, "source"), 20);
  return {
    id,
    stopId,
    version: toInt(pick(source, "version"), 1),
    result: result === "DELIVERED" || result === "PARTIAL" || result === "REJECTED" ? result : null,
    recipientName: toStr(pick(source, "recipient_name", "recipientName"), 200),
    note: toStr(pick(source, "note"), 1000),
    items: normalizeEpodItems(pick(source, "items")),
    latitude: toNum(pick(source, "latitude")),
    longitude: toNum(pick(source, "longitude")),
    accuracyMeters: toNum(pick(source, "accuracy_meters", "accuracyMeters")),
    distanceMeters: toNum(pick(source, "distance_meters", "distanceMeters")),
    geofenceOk: toBool(pick(source, "geofence_ok", "geofenceOk")),
    outOfRadiusReason: toStr(pick(source, "out_of_radius_reason", "outOfRadiusReason"), 500),
    capturedAtDevice: toStr(pick(source, "captured_at_device", "capturedAtDevice"), 40),
    capturedAtServer: toStr(pick(source, "captured_at_server", "capturedAtServer"), 40) ?? new Date(0).toISOString(),
    actorType: toActorType(pick(source, "actor_type", "actorType")),
    actorEmployeeId: toStr(pick(source, "actor_employee_id", "actorEmployeeId"), 60),
    source: sourceType === "MOBILE" ? "MOBILE" : "WEB",
    isCurrent: pick(source, "is_current", "isCurrent") !== false,
    evidencePurgedAt: toStr(pick(source, "evidence_purged_at", "evidencePurgedAt"), 40),
  };
}

const EVIDENCE_TYPES: readonly EpodEvidenceType[] = ["PHOTO", "RECIPIENT_SIGNATURE"];

function toEvidenceType(value: unknown): EpodEvidenceType {
  if (typeof value === "string" && (EVIDENCE_TYPES as readonly string[]).includes(value.trim().toUpperCase())) {
    return value.trim().toUpperCase() as EpodEvidenceType;
  }
  return "PHOTO";
}

export function normalizeEpodEvidence(raw: unknown): EpodEvidence | null {
  const source = asRecord(raw);
  const id = toStr(pick(source, "id"), 60);
  const submissionId = toStr(pick(source, "submission_id", "submissionId"), 60);
  const objectPath = toStr(pick(source, "object_path", "objectPath"), 500);
  if (!id || !submissionId || !objectPath) return null;
  return {
    id,
    submissionId,
    bucketId: toStr(pick(source, "bucket_id", "bucketId"), 100) ?? TMS_EPOD_BUCKET,
    objectPath,
    mimeType: toStr(pick(source, "mime_type", "mimeType"), 100),
    sizeBytes: toNum(pick(source, "size_bytes", "sizeBytes")),
    originalFilename: toStr(pick(source, "original_filename", "originalFilename"), 200),
    sortOrder: toInt(pick(source, "sort_order", "sortOrder")),
    evidenceType: toEvidenceType(pick(source, "evidence_type", "evidenceType")),
    archivedAt: toStr(pick(source, "archived_at", "archivedAt"), 40),
    archiveEntryPath: toStr(pick(source, "archive_entry_path", "archiveEntryPath"), 500),
    archivePartId: toStr(pick(source, "archive_part_id", "archivePartId"), 60),
  };
}

/**
 * Item daftar e-POD: assignment ditambah nama driver/helper hasil join.
 * Bentuk ini adalah kontrak respons `GET /api/tms/epod`.
 */
export interface EpodAssignmentListItem extends EpodAssignment {
  assignedName: string | null;
  assignedRoleLabel: string | null;
  clientCode: string | null;
  clientSlug: string | null;
  clientName: string | null;
}

export function normalizeEpodAssignmentListItem(raw: unknown): EpodAssignmentListItem | null {
  const base = normalizeEpodAssignment(raw);
  if (!base) return null;
  const source = asRecord(raw);
  const client = asRecord(pick(source, "client"));
  return {
    ...base,
    assignedName: toStr(pick(source, "assigned_name", "assignedName"), 120),
    assignedRoleLabel: toStr(pick(source, "assigned_role_label", "assignedRoleLabel"), 120),
    clientCode: toStr(pick(client, "code", "clientCode"), 40),
    clientSlug: toStr(pick(client, "slug", "clientSlug"), 60),
    clientName: toStr(pick(client, "name", "clientName"), 120),
  };
}

export function normalizeEpodAssignmentList(value: unknown): EpodAssignmentListItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(normalizeEpodAssignmentListItem)
    .filter((item): item is EpodAssignmentListItem => item !== null);
}

// ─── Aturan bisnis ───

/**
 * Titik pertama FO adalah titik loading. Bila vendor mengirim `point_type`
 * START, titik itulah yang dipakai; jika tidak, titik dengan sequence
 * terkecil.
 */
export function resolveLoadingStopSequence(points: FleetTaskTimelinePoint[]): number | null {
  if (points.length === 0) return null;
  const startIndex = points.findIndex((point) => (point.pointType ?? "").toUpperCase() === "START");
  const index = startIndex >= 0 ? startIndex : 0;
  return resolveRoutePointSequence(points[index], index);
}

/** Toleransi koordinat titik kembali bila ID alamat vendor tidak tersedia. */
export const TMS_EPOD_RETURN_LOCATION_METERS = 25;

function sameReturnLocation(
  loading: FleetTaskTimelinePoint,
  point: FleetTaskTimelinePoint,
): boolean {
  const loadingAddressId = (loading.addressId ?? "").trim();
  const pointAddressId = (point.addressId ?? "").trim();
  if (loadingAddressId && pointAddressId) {
    return loadingAddressId === pointAddressId;
  }

  const validCoordinates = (candidate: FleetTaskTimelinePoint) =>
    candidate.latitude !== null &&
    candidate.longitude !== null &&
    !(candidate.latitude === 0 && candidate.longitude === 0);
  if (!validCoordinates(loading) || !validCoordinates(point)) return false;
  return (
    haversineMeters(
      loading.latitude as number,
      loading.longitude as number,
      point.latitude as number,
      point.longitude as number,
    ) <= TMS_EPOD_RETURN_LOCATION_METERS
  );
}

/**
 * Klasifikasi satu titik rute e-POD:
 * - Titik loading: titik `START` (atau titik pertama bila vendor tidak mengirim START).
 * - Titik kembali: titik TERAKHIR yang bertipe `END` dan lokasinya sama dengan
 *   titik loading. Kecocokan memakai ID alamat vendor; koordinat hanya dipakai
 *   sebagai fallback bila ID alamat tidak tersedia. Nama yang sama saja tidak cukup.
 * - Selebihnya adalah titik pengantaran.
 */
export function resolveEpodStopType(
  points: FleetTaskTimelinePoint[],
  index: number,
): EpodStopType {
  if (index < 0 || index >= points.length) return "DELIVERY";
  const startIndex = points.findIndex((point) => (point.pointType ?? "").trim().toUpperCase() === "START");
  const loadingIndex = startIndex >= 0 ? startIndex : 0;
  if (index === loadingIndex) return "LOADING";

  if (points.length > 1 && index === points.length - 1) {
    const point = points[index];
    const pointType = (point.pointType ?? "").trim().toUpperCase();
    if (pointType === "END" && sameReturnLocation(points[loadingIndex], point)) {
      return "RETURN";
    }
  }
  return "DELIVERY";
}

/** Jarak Haversine dalam meter. */
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return earthRadius * 2 * Math.asin(Math.sqrt(a));
}

export interface EpodSubmissionInput {
  stopType: EpodStopType;
  result: EpodDeliveryResult | null;
  recipientName: string;
  note: string;
  photoCount: number;
  signatureCount: number;
  latitude: number | null;
  longitude: number | null;
  distanceMeters: number | null;
  outOfRadiusReason: string;
}

/** Validasi bersama client & server. Mengembalikan pesan error atau null. */
export function validateEpodSubmission(input: EpodSubmissionInput): string | null {
  if (input.stopType === "RETURN") {
    return "Titik kembali ke lokasi awal tidak memerlukan bukti e-POD.";
  }
  if (input.photoCount < TMS_EPOD_MIN_PHOTOS || input.photoCount > TMS_EPOD_MAX_PHOTOS) {
    return `Jumlah foto harus ${TMS_EPOD_MIN_PHOTOS} sampai ${TMS_EPOD_MAX_PHOTOS}.`;
  }
  if (input.stopType === "LOADING" && input.signatureCount > 0) {
    return "Titik loading tidak memakai tanda tangan.";
  }
  if (input.stopType === "DELIVERY" && input.signatureCount !== 1) {
    return "Tanda tangan penerima wajib diisi.";
  }
  if (input.latitude === null || input.longitude === null) {
    return "Lokasi GPS wajib diisi. Aktifkan izin lokasi pada browser.";
  }
  if (input.stopType === "LOADING") {
    if (input.result !== null) return "Titik loading tidak memakai hasil pengiriman.";
    return null;
  }
  if (input.result === null) return "Hasil pengiriman wajib dipilih.";
  if (input.result !== "REJECTED" && !input.recipientName.trim()) {
    return "Nama penerima wajib diisi.";
  }
  if (input.result !== "DELIVERED" && !input.note.trim()) {
    return input.result === "PARTIAL"
      ? "Catatan wajib diisi untuk pengiriman parsial."
      : "Alasan wajib diisi untuk pengiriman yang ditolak.";
  }
  if (
    input.distanceMeters !== null &&
    input.distanceMeters > TMS_EPOD_GEOFENCE_METERS &&
    !input.outOfRadiusReason.trim()
  ) {
    return `Alasan wajib diisi karena lokasi lebih dari ${TMS_EPOD_GEOFENCE_METERS} meter dari titik.`;
  }
  return null;
}

// ─── Tampilan ───

/**
 * Bucket lifecycle Monitoring e-POD: memisahkan status perjalanan McEasy
 * dari status bukti e-POD yang independen satu sama lain.
 */
export type EpodLifecycleBucket = "ACTIONABLE" | "TRIP_ENDED_PENDING" | "EPOD_COMPLETED" | "CANCELLED";

export const EPOD_LIFECYCLE_BUCKET_LABEL: Record<EpodLifecycleBucket, string> = {
  ACTIONABLE: "Perlu Dikerjakan",
  TRIP_ENDED_PENDING: "Trip Selesai, e-POD Tertinggal",
  EPOD_COMPLETED: "e-POD Selesai",
  CANCELLED: "Dibatalkan",
};

/** Status subfilter e-POD di dalam tab Perlu Dikerjakan / Trip Selesai. */
export type EpodOpenStatus = "OPEN" | "CLAIMED" | "IN_PROGRESS";

/**
 * Kelompokkan assignment ke bucket lifecycle.
 *
 * - `CANCELLED` selalu milik tab Dibatalkan.
 * - `COMPLETED` selalu milik tab e-POD Selesai, apa pun status trip.
 * - Trip `ENDED` dengan e-POD belum selesai masuk antrean pengecualian.
 * - Sisanya (trip aktif + e-POD belum selesai) actionable.
 */
export function resolveEpodLifecycleBucket(
  status: EpodAssignmentStatus,
  taskStatusRaw: string | null,
): EpodLifecycleBucket {
  if (status === "CANCELLED") return "CANCELLED";
  if (status === "COMPLETED") return "EPOD_COMPLETED";
  if (taskStatusRaw === "ENDED") return "TRIP_ENDED_PENDING";
  return "ACTIONABLE";
}

/** Label tampil status perjalanan McEasy. */
export function epodTripStatusLabel(taskStatusRaw: string | null): string {
  switch (taskStatusRaw) {
    case "SCHEDULED":
      return "Dijadwalkan";
    case "STARTED":
      return "Berjalan";
    case "ENDED":
      return "Selesai";
    case "CANCELED":
      return "Dibatalkan vendor";
    default:
      return "–";
  }
}

export const EPOD_ASSIGNMENT_STATUS_LABEL: Record<EpodAssignmentStatus, string> = {
  OPEN: "Belum diklaim",
  CLAIMED: "Sudah diklaim",
  IN_PROGRESS: "Berjalan",
  COMPLETED: "Selesai",
  CANCELLED: "Dibatalkan",
};

/** Laporan dianggap lengkap hanya bila seluruh e-POD sudah selesai. */
export function isEpodReportComplete(assignment: Pick<EpodAssignment, "status">): boolean {
  return assignment.status === "COMPLETED";
}

/**
 * Laporan PDF boleh diekspor bila e-POD sudah lengkap atau FO sudah selesai.
 * FO selesai tetap dapat diekspor meski bukti e-POD belum lengkap/kosong;
 * laporan wajib menandai bagian yang belum memiliki bukti.
 */
export function canExportEpodReport(
  assignment: Pick<EpodAssignment, "status" | "taskStatusRaw">,
): boolean {
  const taskStatus = (assignment.taskStatusRaw ?? "").trim().toUpperCase();
  return isEpodReportComplete(assignment) || taskStatus === "ENDED";
}

export const EPOD_RESULT_LABEL: Record<EpodDeliveryResult, string> = {
  DELIVERED: "Terkirim",
  PARTIAL: "Parsial",
  REJECTED: "Ditolak",
};

export function formatDistance(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return "–";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Label tanggal operasional FO (tanggal saja, tanpa jam, zona WIB).
 * Prioritas: `operationalDate` (YYYY-MM-DD), lalu tanggal Jakarta dari
 * `fallbackSnapshotAt`. Mengembalikan "–" bila keduanya tidak valid.
 */
export function formatEpodOperationalDate(
  operationalDate: string | null | undefined,
  fallbackSnapshotAt?: string | null,
): string {
  const formatJakartaDate = (parsed: number): string | null => {
    if (Number.isNaN(parsed)) return null;
    try {
      return new Intl.DateTimeFormat("id-ID", {
        dateStyle: "medium",
        timeZone: "Asia/Jakarta",
      }).format(new Date(parsed));
    } catch {
      return null;
    }
  };

  if (typeof operationalDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(operationalDate.trim())) {
    const label = formatJakartaDate(Date.parse(`${operationalDate.trim()}T00:00:00+07:00`));
    if (label) return label;
  }
  if (typeof fallbackSnapshotAt === "string" && fallbackSnapshotAt.trim() !== "") {
    const label = formatJakartaDate(Date.parse(fallbackSnapshotAt));
    if (label) return label;
  }
  return "–";
}
