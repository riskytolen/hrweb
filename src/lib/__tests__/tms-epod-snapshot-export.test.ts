import { describe, expect, it } from "vitest";
import { buildEpodSnapshotExport } from "@/lib/tms-epod-snapshot-export";

const sourceBase = {
  taskId: "task-1",
  taskNumber: "FO-10988",
  vehicleId: 9044,
  licensePlate: "B 9044 ECD",
  driverName: "RIFFALDI ADI CAHYA",
  statusRaw: "ENDED",
  actualArrivalOn: "2026-12-23T21:20:00.000Z",
  terminalAt: "2026-12-23T21:20:00.000Z",
  frozenAt: "2026-12-23T21:21:00.000Z",
  firstSeenAt: "2026-12-23T01:00:00.000Z",
  lastSyncedAt: "2026-12-23T21:21:00.000Z",
  clientId: "client-1",
};

describe("buildEpodSnapshotExport", () => {
  it("mempertahankan nama, alamat, dan koordinat dari timeline snapshot ternormalisasi", () => {
    const result = buildEpodSnapshotExport(
      {
        ...sourceBase,
        timeline: [
          {
            sequence: 1,
            pointType: "START",
            pointId: "p1",
            addressId: "a1",
            name: "Gudang Tuku Sawangan",
            address: "Jalan Raya Cinangka, Kedaung, Sawangan, Depok, Jawa Barat, 16517, Indonesia",
            latitude: -6.376188335,
            longitude: 106.746121525,
            visitStatusRaw: "ON_TIME",
            arrivalActual: "2026-12-24T03:28:19+07:00",
            departureActual: "2026-12-24T03:42:28+07:00",
          },
          {
            sequence: 2,
            pointType: null,
            pointId: "p2",
            addressId: "a2",
            name: "Toko Kopi Tuku Cempaka Putih",
            address: "Cempaka Buah, 141, Jalan Cempaka Putih Raya, Jakarta, 10510, Indonesia",
            latitude: -6.18,
            longitude: 106.87,
            visitStatusRaw: "ON_TIME",
            arrivalActual: "2026-12-24T05:21:00+07:00",
          },
          {
            sequence: 3,
            pointType: "END",
            pointId: "p3",
            addressId: "a1",
            name: "Gudang Tuku Sawangan",
            address: "Jalan Raya Cinangka, Kedaung, Sawangan, Depok, Jawa Barat, 16517, Indonesia",
            latitude: -6.376188335,
            longitude: 106.746121525,
          },
        ],
      },
      [],
    );

    expect(result.stops).toHaveLength(3);
    expect(result.stops[0]).toMatchObject({
      sequence: 1,
      stopType: "LOADING",
      pointName: "Gudang Tuku Sawangan",
      address: "Jalan Raya Cinangka, Kedaung, Sawangan, Depok, Jawa Barat, 16517, Indonesia",
      latitude: -6.376188335,
      longitude: 106.746121525,
    });
    expect(result.stops[1]).toMatchObject({
      sequence: 2,
      stopType: "DELIVERY",
      pointName: "Toko Kopi Tuku Cempaka Putih",
    });
    expect(result.stops[2]).toMatchObject({
      sequence: 3,
      stopType: "RETURN",
      pointName: "Gudang Tuku Sawangan",
    });

    expect(result.assignment.status).toBe("OPEN");
    expect(result.assignment.taskStatusRaw).toBe("ENDED");
    expect(result.assignment.deliveryDoneCount).toBe(0);
    expect(result.assignment.deliveryTotalCount).toBe(1);
    expect(result.assignment.operationalDate).toBe("2026-12-24");
    expect(result.currentByStop).toEqual({});
    expect(result.evidenceBySubmission).toEqual({});
  });

  it("tidak menganggap titik END di alamat berbeda sebagai titik kembali", () => {
    const result = buildEpodSnapshotExport(
      {
        ...sourceBase,
        timeline: [
          { sequence: 1, pointType: "START", addressId: "a1", name: "Gudang A" },
          { sequence: 2, pointType: "DEFAULT", addressId: "a2", name: "Toko B" },
          {
            sequence: 3,
            pointType: "END",
            addressId: "a3",
            name: "Gudang Tujuan Lain",
            latitude: -6.376188335,
            longitude: 106.746121525,
          },
        ],
      },
      [],
    );
    expect(result.stops.map((stop) => stop.stopType)).toEqual([
      "LOADING",
      "DELIVERY",
      "DELIVERY",
    ]);
    expect(result.assignment.deliveryTotalCount).toBe(2);
  });

  it("tidak mengarang stop atau bukti saat timeline kosong", () => {
    const result = buildEpodSnapshotExport({ ...sourceBase, timeline: [] }, []);
    expect(result.stops).toEqual([]);
    expect(result.assignment.deliveryTotalCount).toBe(0);
    expect(result.currentByStop).toEqual({});
    expect(result.evidenceBySubmission).toEqual({});
  });
});
