import type { EpodStop, EpodSubmission } from "./tms-epod";
import { haversineMeters } from "./tms-epod";

interface SnapshotPoint {
  sequence: number | null;
  pointType: string | null;
  pointId: string | null;
  addressId: string | null;
  latitude: number | null;
  longitude: number | null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberValue(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(number) ? number : null;
}

function snapshotPoint(value: unknown): SnapshotPoint | null {
  if (!value || typeof value !== "object") return null;
  const point = value as Record<string, unknown>;
  return {
    sequence: numberValue(point.sequence ?? point.planSequence ?? point.plan_sequence),
    pointType: text(point.pointType ?? point.point_type),
    pointId: text(point.pointId ?? point.point_id),
    addressId: text(point.addressId ?? point.address_id),
    latitude: numberValue(point.latitude ?? point.lat),
    longitude: numberValue(point.longitude ?? point.lng ?? point.lon),
  };
}

function validCoordinates(point: SnapshotPoint): boolean {
  return (
    point.latitude !== null &&
    point.longitude !== null &&
    !(point.latitude === 0 && point.longitude === 0) &&
    Math.abs(point.latitude) <= 90 &&
    Math.abs(point.longitude) <= 180
  );
}

/**
 * Penanda presentasi PDF saja; tidak mengubah tipe stop atau aturan submit.
 * Hanya cocokkan titik END terakhir yang kembali ke lokasi START dan masih
 * sesuai dengan stop yang tersimpan. Nama/alamat yang sama bukan bukti.
 */
export function resolveEpodPdfReturnStopId(stops: EpodStop[], timeline: unknown): string | null {
  if (!Array.isArray(timeline) || timeline.length < 2 || stops.length !== timeline.length) return null;
  const points = timeline.map(snapshotPoint);
  if (points.some((point) => point === null)) return null;
  const sorted = (points as SnapshotPoint[]).sort(
    (a, b) => (a.sequence ?? Number.MAX_SAFE_INTEGER) - (b.sequence ?? Number.MAX_SAFE_INTEGER),
  );
  const loading = sorted.find((point) => point.pointType?.toUpperCase() === "START") ?? sorted[0];
  const last = sorted[sorted.length - 1];
  if (last.pointType?.toUpperCase() !== "END" || last === loading) return null;

  const loadingStop = stops.find((stop) => stop.stopType === "LOADING");
  const lastStop = stops[stops.length - 1];
  if (!loadingStop || !lastStop || lastStop.stopType !== "DELIVERY") return null;
  if (loading.sequence !== null && loadingStop.sequence !== loading.sequence) return null;
  if (last.sequence !== null && lastStop.sequence !== last.sequence) return null;
  if (last.pointId && lastStop.vendorPointId && last.pointId !== lastStop.vendorPointId) return null;
  if (loading.pointId && loadingStop.vendorPointId && loading.pointId !== loadingStop.vendorPointId) return null;
  if (last.addressId && lastStop.vendorAddressId && last.addressId !== lastStop.vendorAddressId) return null;
  if (loading.addressId && loadingStop.vendorAddressId && loading.addressId !== loadingStop.vendorAddressId) return null;

  if (loading.addressId && last.addressId) {
    return loading.addressId === last.addressId ? lastStop.id : null;
  }
  if (!validCoordinates(loading) || !validCoordinates(last)) return null;
  return haversineMeters(
    loading.latitude as number,
    loading.longitude as number,
    last.latitude as number,
    last.longitude as number,
  ) <= 25
    ? lastStop.id
    : null;
}

export function summarizeEpodPdfDeliveries(
  stops: EpodStop[],
  currentByStop: Record<string, EpodSubmission>,
  returnStopId: string | null,
): { done: number; total: number } {
  const deliveries = stops.filter((stop) => stop.stopType === "DELIVERY" && stop.id !== returnStopId);
  return {
    done: deliveries.filter((stop) => Boolean(currentByStop[stop.id])).length,
    total: deliveries.length,
  };
}
