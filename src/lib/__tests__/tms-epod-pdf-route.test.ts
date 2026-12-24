import { describe, expect, it } from "vitest";
import { resolveEpodPdfReturnStopId, summarizeEpodPdfDeliveries } from "@/lib/tms-epod-pdf-route";
import type { EpodStop, EpodSubmission } from "@/lib/tms-epod";

const stops: EpodStop[] = [
  {
    id: "loading", assignmentId: "a1", sequence: 1, stopType: "LOADING",
    vendorPointId: "p1", vendorAddressId: "gudang", pointName: "Gudang",
    address: null, latitude: -6.3, longitude: 106.7, arrivalActual: null,
    departureActual: null, visitStatusRaw: null, clientId: null,
  },
  {
    id: "delivery", assignmentId: "a1", sequence: 2, stopType: "DELIVERY",
    vendorPointId: "p2", vendorAddressId: "toko", pointName: "Toko",
    address: null, latitude: -6.2, longitude: 106.8, arrivalActual: null,
    departureActual: null, visitStatusRaw: null, clientId: null,
  },
  {
    id: "back", assignmentId: "a1", sequence: 3, stopType: "DELIVERY",
    vendorPointId: "p3", vendorAddressId: "gudang", pointName: "Gudang",
    address: null, latitude: -6.3, longitude: 106.7, arrivalActual: null,
    departureActual: null, visitStatusRaw: null, clientId: null,
  },
];

const timeline = [
  { sequence: 1, pointType: "START", pointId: "p1", addressId: "gudang", latitude: -6.3, longitude: 106.7 },
  { sequence: 2, pointType: null, pointId: "p2", addressId: "toko", latitude: -6.2, longitude: 106.8 },
  { sequence: 3, pointType: "END", pointId: "p3", addressId: "gudang", latitude: -6.3, longitude: 106.7 },
];

describe("penanda titik kembali khusus PDF", () => {
  it("mengenali titik END terakhir yang kembali ke loading tanpa mengganti tipe stop", () => {
    expect(resolveEpodPdfReturnStopId(stops, timeline)).toBe("back");
    expect(stops[2].stopType).toBe("DELIVERY");
  });

  it("tidak menandai titik bila END, lokasi, atau snapshot tidak cocok", () => {
    expect(resolveEpodPdfReturnStopId(stops, [...timeline.slice(0, 2), { ...timeline[2], pointType: null }])).toBeNull();
    expect(resolveEpodPdfReturnStopId(stops, [...timeline.slice(0, 2), { ...timeline[2], addressId: "lokasi-lain" }])).toBeNull();
    expect(resolveEpodPdfReturnStopId(stops, [...timeline.slice(0, 2), { ...timeline[2], pointId: "p-lain" }])).toBeNull();
    expect(resolveEpodPdfReturnStopId(stops.slice(0, 2), timeline)).toBeNull();
    expect(resolveEpodPdfReturnStopId(stops, null)).toBeNull();
  });

  it("memakai koordinat hanya bila salah satu ID alamat tidak tersedia", () => {
    const withoutAddress = timeline.map((point) => ({ ...point, addressId: null }));
    expect(resolveEpodPdfReturnStopId(stops, withoutAddress)).toBe("back");
    expect(resolveEpodPdfReturnStopId(stops, [
      ...withoutAddress.slice(0, 2),
      { ...withoutAddress[2], latitude: -6.35 },
    ])).toBeNull();
    expect(resolveEpodPdfReturnStopId(stops, [
      ...withoutAddress.slice(0, 2),
      { ...withoutAddress[2], latitude: null, longitude: null },
    ])).toBeNull();
  });

  it("memisahkan hitungan pengantaran rute dari sistem dan tidak menghitung bukti titik kembali", () => {
    const current = {
      delivery: { id: "s1" },
      back: { id: "historical" },
    } as unknown as Record<string, EpodSubmission>;
    expect(summarizeEpodPdfDeliveries(stops, current, "back")).toEqual({ done: 1, total: 1 });
    expect(summarizeEpodPdfDeliveries(stops, current, null)).toEqual({ done: 2, total: 2 });
  });
});
