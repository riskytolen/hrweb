/**
 * Penyusun data laporan e-POD dari snapshot Live Track (client-safe, murni).
 *
 * Dipakai saat FO sudah selesai tetapi belum memiliki assignment e-POD.
 * Timeline snapshot sudah tersimpan dalam bentuk ternormalisasi camelCase,
 * jadi jangan dilempar ulang ke normalizer vendor yang mengharapkan bentuk
 * alamat bertingkat. Tidak ada bukti yang dikarang: seluruh bukti kosong.
 */

import type { FleetTaskTimelinePoint } from "./fleet-task-track";
import {
  resolveLoadingStopSequence,
  type EpodAssignment,
  type EpodStop,
  type EpodSubmission,
} from "./tms-epod";
import { resolveRoutePointSequence, type TmsRoutePointTemperature } from "./tms-point-temperature";
import { resolveEpodPdfReturnStopId } from "./tms-epod-pdf-route";
import { slaServiceDate } from "./tms-sla";

export interface EpodSnapshotExportSource {
  taskId: string;
  taskNumber: string | null;
  vehicleId: number | null;
  licensePlate: string | null;
  driverName: string | null;
  statusRaw: string | null;
  timeline: unknown;
  actualArrivalOn: string | null;
  terminalAt: string | null;
  frozenAt: string | null;
  firstSeenAt: string | null;
  lastSyncedAt: string | null;
  clientId: string | null;
}

export interface EpodSnapshotExport {
  assignment: EpodAssignment;
  assignedName: null;
  assignedRoleLabel: null;
  stops: EpodStop[];
  currentByStop: Record<string, EpodSubmission>;
  evidenceBySubmission: Record<string, never[]>;
  pointTemperatures: TmsRoutePointTemperature[];
  pdfReturnStopId: string | null;
}

function text(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function normalizeSnapshotTimeline(value: unknown): FleetTaskTimelinePoint[] {
  if (!Array.isArray(value)) return [];
  const timeline: FleetTaskTimelinePoint[] = [];

  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const source = entry as Record<string, unknown>;
    const sequenceRaw = numberValue(source.sequence ?? source.planSequence ?? source.plan_sequence);
    const name = text(source.name ?? source.pointName ?? source.point_name, 200);
    const address = text(source.address ?? source.fullName ?? source.full_name, 300);
    const latitude = numberValue(source.latitude ?? source.lat);
    const longitude = numberValue(source.longitude ?? source.lng ?? source.lon);
    const validCoordinate =
      latitude !== null &&
      longitude !== null &&
      !(latitude === 0 && longitude === 0) &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180;

    if (!name && !address && !validCoordinate) continue;

    timeline.push({
      sequence: sequenceRaw === null ? null : Math.trunc(sequenceRaw),
      pointType: text(source.pointType ?? source.point_type ?? source.type, 40),
      pointId: text(source.pointId ?? source.point_id ?? source.id, 100),
      addressId: text(source.addressId ?? source.address_id, 100),
      name,
      address,
      latitude: validCoordinate ? latitude : null,
      longitude: validCoordinate ? longitude : null,
      visitStatusRaw: text(source.visitStatusRaw ?? source.visit_status_raw, 40),
      visitStatusName: text(source.visitStatusName ?? source.visit_status_name, 60),
      arrivalTarget: text(source.arrivalTarget ?? source.arrival_target, 60),
      arrivalActual: text(source.arrivalActual ?? source.arrival_actual, 60),
      departureTarget: text(source.departureTarget ?? source.departure_target, 60),
      departureActual: text(source.departureActual ?? source.departure_actual, 60),
    });
  }

  timeline.sort(
    (a, b) => (a.sequence ?? Number.MAX_SAFE_INTEGER) - (b.sequence ?? Number.MAX_SAFE_INTEGER),
  );
  return timeline;
}

export function buildEpodSnapshotExport(
  source: EpodSnapshotExportSource,
  pointTemperatures: TmsRoutePointTemperature[],
): EpodSnapshotExport {
  const timeline = normalizeSnapshotTimeline(source.timeline);
  const loadingSequence = resolveLoadingStopSequence(timeline);
  const assignmentId = `snapshot:${source.taskId}`;
  const stops: EpodStop[] = timeline.map((point, index) => {
    const sequence = resolveRoutePointSequence(point, index);
    return {
      id: `snapshot:${source.taskId}:${sequence}:${index + 1}`,
      assignmentId,
      sequence,
      stopType: sequence === loadingSequence ? "LOADING" : "DELIVERY",
      vendorPointId: point.pointId,
      vendorAddressId: point.addressId,
      pointName: point.name,
      address: point.address,
      latitude: point.latitude,
      longitude: point.longitude,
      arrivalActual: point.arrivalActual,
      departureActual: point.departureActual,
      visitStatusRaw: point.visitStatusRaw,
      clientId: source.clientId,
    };
  });

  const snapshotAt =
    source.firstSeenAt ?? source.frozenAt ?? source.lastSyncedAt ?? new Date().toISOString();
  const terminalTime =
    source.actualArrivalOn ?? source.terminalAt ?? source.frozenAt ?? source.lastSyncedAt;

  const assignment: EpodAssignment = {
    id: assignmentId,
    taskId: source.taskId,
    taskNumber: source.taskNumber,
    status: "OPEN",
    taskStatusRaw: source.statusRaw,
    vehicleId: source.vehicleId,
    licensePlate: source.licensePlate,
    vendorDriverName: source.driverName,
    assignedEmployeeId: null,
    assignedRole: null,
    assignedSource: null,
    assignedReason: null,
    assignedAt: null,
    assignedJabatanId: null,
    loadingStatus: "PENDING_LOADING",
    loadingCompletedAt: null,
    deliveryDoneCount: 0,
    deliveryTotalCount: stops.filter((stop) => stop.stopType === "DELIVERY").length,
    snapshotAt,
    operationalDate: terminalTime ? slaServiceDate(terminalTime) : null,
    completedAt: null,
    frozenAt: source.frozenAt,
    lastSyncedAt: source.lastSyncedAt,
    clientId: source.clientId,
  };

  return {
    assignment,
    assignedName: null,
    assignedRoleLabel: null,
    stops,
    currentByStop: {},
    evidenceBySubmission: {},
    pointTemperatures,
    pdfReturnStopId: resolveEpodPdfReturnStopId(stops, timeline),
  };
}
