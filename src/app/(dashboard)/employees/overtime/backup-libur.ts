import type { DbBackupLiburRequest } from "@/lib/supabase";

const MAINTENANCE_POSITIONS = new Set(["maintenance", "koordinator maintenance", "maintenance sipil"]);

export function isMaintenancePosition(name: string | null | undefined): boolean {
  return MAINTENANCE_POSITIONS.has((name || "").trim().toLowerCase());
}

export type MaintenanceSource = Pick<DbBackupLiburRequest, "employee_id" | "tanggal" | "status" | "nominal">;

export function calculateMaintenanceBackup(sources: MaintenanceSource[]) {
  const totals = new Map<string, { days: number; total: number }>();
  const seen = new Set<string>();
  for (const row of sources) {
    if (row.status !== "Disetujui") continue;
    const key = `${row.employee_id}\0${row.tanggal}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const value = totals.get(row.employee_id) || { days: 0, total: 0 };
    value.days += 1;
    value.total += row.nominal;
    totals.set(row.employee_id, value);
  }
  return totals;
}
