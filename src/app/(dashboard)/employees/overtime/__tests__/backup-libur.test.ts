import { describe, expect, it } from "vitest";
import { calculateMaintenanceBackup, isMaintenancePosition, type MaintenanceSource } from "../backup-libur";

describe("Maintenance Backup Libur", () => {
  it("allows only the three agreed positions, case-insensitively", () => {
    for (const name of ["Maintenance", " Koordinator Maintenance ", "MAINTENANCE SIPIL"]) expect(isMaintenancePosition(name)).toBe(true);
    for (const name of ["Driver", "Helper", "Admin", "Head Maintenance", "", null]) expect(isMaintenancePosition(name)).toBe(false);
  });
  it("sums approval snapshots, not the current master rate", () => {
    const rows: MaintenanceSource[] = [
      { employee_id: "A", tanggal: "2026-11-01", status: "Disetujui", nominal: 65000 },
      { employee_id: "A", tanggal: "2026-11-02", status: "Disetujui", nominal: 70000 },
      { employee_id: "A", tanggal: "2026-11-03", status: "Menunggu", nominal: 0 },
      { employee_id: "A", tanggal: "2026-11-04", status: "Ditolak", nominal: 0 },
      { employee_id: "B", tanggal: "2026-11-01", status: "Disetujui", nominal: 65000 },
    ];
    const result = calculateMaintenanceBackup(rows);
    expect(result.get("A")).toEqual({ days: 2, total: 135000 });
    expect(result.get("B")).toEqual({ days: 1, total: 65000 });
  });
  it("counts each employee/date once and returns zero sources for empty input", () => {
    const row: MaintenanceSource = { employee_id: "A", tanggal: "2026-11-01", status: "Disetujui", nominal: 65000 };
    expect(calculateMaintenanceBackup([row, row]).get("A")).toEqual({ days: 1, total: 65000 });
    expect(calculateMaintenanceBackup([]).size).toBe(0);
  });
});
