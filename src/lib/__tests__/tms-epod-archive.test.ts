import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: vi.fn(),
}));

import { createAdminClient } from "@/lib/supabase-admin";
import {
  getArchiveJob,
  getArchivePartExport,
  listArchiveJobs,
  verifyArchivePart,
} from "@/lib/tms-epod-archive";

type Row = Record<string, unknown>;
type TableName = "tms_epod_backup_jobs" | "tms_epod_backup_parts" | "tms_epod_backup_items";

interface ArchiveState {
  tms_epod_backup_jobs: Row[];
  tms_epod_backup_parts: Row[];
  tms_epod_backup_items: Row[];
}

const createAdminMock = vi.mocked(createAdminClient);

function installAdminMock(state: ArchiveState) {
  function createQuery(table: TableName, mode: "select" | "update", payload?: Row) {
    const filters: Array<(row: Row) => boolean> = [];
    const orders: Array<{ column: string; ascending: boolean }> = [];
    let limit: number | null = null;
    let range: { from: number; to: number } | null = null;
    let single = false;

    const execute = () => {
      let rows = state[table].filter((row) => filters.every((filter) => filter(row)));

      if (orders.length > 0) {
        rows = rows.slice().sort((left, right) => {
          for (const order of orders) {
            const a = left[order.column];
            const b = right[order.column];
            if (a === b) continue;
            const comparison = String(a ?? "").localeCompare(String(b ?? ""));
            if (comparison !== 0) return order.ascending ? comparison : -comparison;
          }
          return 0;
        });
      }

      if (mode === "update") {
        for (const row of rows) Object.assign(row, payload);
        return { data: null, error: null };
      }

      if (single) return { data: rows[0] ?? null, error: null };

      const start = range?.from ?? 0;
      const size = range ? range.to - range.from + 1 : 1000;
      let selected = rows.slice(start, start + size);
      if (limit !== null) selected = selected.slice(0, limit);
      return { data: selected, error: null };
    };

    const query: Record<string, unknown> = {
      eq: (column: string, value: unknown) => {
        filters.push((row) => row[column] === value);
        return query;
      },
      in: (column: string, values: unknown[]) => {
        const allowed = new Set(values);
        filters.push((row) => allowed.has(row[column]));
        return query;
      },
      neq: (column: string, value: unknown) => {
        filters.push((row) => row[column] !== value);
        return query;
      },
      is: (column: string, value: unknown) => {
        filters.push((row) => (row[column] ?? null) === value);
        return query;
      },
      gte: (column: string, value: unknown) => {
        filters.push((row) => String(row[column] ?? "") >= String(value));
        return query;
      },
      lte: (column: string, value: unknown) => {
        filters.push((row) => String(row[column] ?? "") <= String(value));
        return query;
      },
      order: (column: string, options?: { ascending?: boolean }) => {
        orders.push({ column, ascending: options?.ascending ?? true });
        return query;
      },
      limit: (count: number) => {
        limit = count;
        return query;
      },
      range: (from: number, to: number) => {
        range = { from, to };
        return query;
      },
      maybeSingle: () => {
        single = true;
        return Promise.resolve(execute());
      },
      then: (onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) =>
        Promise.resolve(execute()).then(onFulfilled, onRejected),
    };

    return query;
  }

  const admin = {
    from: (table: TableName) => ({
      select: () => createQuery(table, "select"),
      update: (payload: Row) => createQuery(table, "update", payload),
    }),
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => ({
          data: paths.map((path) => ({
            path,
            signedUrl: `https://signed.example/${encodeURIComponent(path)}`,
            error: null,
          })),
          error: null,
        }),
      }),
    },
  };

  createAdminMock.mockReturnValue(admin as never);
}

function makeArchiveState(itemCount = 1274) {
  const jobId = "7f3b2398-da94-4f30-8db3-553b8bd059c8";
  const partId = "85b98389-4ec7-4692-82e9-d2a33cb15342";
  const items: Row[] = Array.from({ length: itemCount }, (_, index) => {
    const sequence = String(index).padStart(4, "0");
    return {
      id: `item-${sequence}`,
      job_id: jobId,
      part_id: partId,
      evidence_id: `evidence-${sequence}`,
      assignment_id: "assignment-1",
      submission_id: "submission-1",
      bucket_id: "tms-epod-evidence",
      object_path: `objects/${sequence}.jpg`,
      entry_path: `bukti/${sequence}.jpg`,
      size_bytes: 10_000 + index,
      mime_type: "image/jpeg",
      original_filename: `${sequence}.jpg`,
      status: "pending",
      deleted_at: null,
    };
  });
  const totalBytes = items.reduce((sum, item) => sum + Number(item.size_bytes), 0);
  const state: ArchiveState = {
    tms_epod_backup_jobs: [
      {
        id: jobId,
        month_start: "2026-11-01",
        week_start: "2026-11-02",
        period_start: "2026-11-02",
        period_end: "2026-11-08",
        status: "ready",
        snapshot: {
          format: "hrweb-epod-archive",
          version: 1,
          jobId,
          month: "2026-11",
          periodStart: "2026-11-02",
          periodEnd: "2026-11-08",
          generatedAt: "2026-12-23T03:29:00.575Z",
          generatedBy: "admin@example.com",
          targetPartBytes: 100 * 1024 * 1024,
          assignments: [],
          files: [],
        },
        created_by: "user-1",
        created_by_email: "admin@example.com",
        created_at: "2026-12-23T03:29:00.575Z",
        verified_at: null,
        deleted_at: null,
      },
    ],
    tms_epod_backup_parts: [
      {
        id: partId,
        job_id: jobId,
        part_no: 1,
        filename: "epod_2026-11-02_2026-11-08_7f3b2398_part-001.zip",
        item_count: itemCount,
        total_bytes: totalBytes,
        status: "pending",
        verified_at: null,
        local_filename: null,
        zip_sha256: null,
      },
    ],
    tms_epod_backup_items: items,
  };
  return { jobId, partId, state, items };
}

function payloadFrom(items: Row[], count = items.length) {
  return {
    fileName: "epod_2026-11-02_2026-11-08_7f3b2398_part-001.zip",
    fileSize: 61_917_561,
    sha256: "a".repeat(64),
    files: items.slice(0, count).map((item) => ({
      path: String(item.entry_path),
      size: Number(item.size_bytes),
      crc32: "5c614600",
    })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("arsip e-POD dengan lebih dari 1.000 file per bagian", () => {
  it("mengekspor seluruh 1.274 file tanpa terpotong batas Supabase", async () => {
    const { jobId, state } = makeArchiveState();
    installAdminMock(state);

    const result = await getArchivePartExport(jobId, 1);

    expect(result).not.toBeNull();
    expect(result?.files).toHaveLength(1274);
    expect(result?.files[0]?.entryPath).toBe("bukti/0000.jpg");
    expect(result?.files[1273]?.entryPath).toBe("bukti/1273.jpg");
    expect(result?.files.every((file) => file.signedUrl !== null)).toBe(true);
    expect(result?.job.stats.itemCount).toBe(1274);
  });

  it("memverifikasi ZIP lengkap dan menghitung seluruh file", async () => {
    const { jobId, state, items } = makeArchiveState();
    installAdminMock(state);

    const job = await verifyArchivePart(jobId, 1, payloadFrom(items), "user-1");

    expect(job.status).toBe("verified");
    expect(job.parts[0]?.status).toBe("verified");
    expect(job.stats.itemCount).toBe(1274);
    expect(job.stats.verifiedCount).toBe(1274);
    expect(state.tms_epod_backup_items.every((item) => item.status === "verified")).toBe(true);
  });

  it("menolak ZIP parsial 1.000 file tanpa mengubah status backup", async () => {
    const { jobId, state, items } = makeArchiveState();
    installAdminMock(state);

    await expect(verifyArchivePart(jobId, 1, payloadFrom(items, 1000), "user-1")).rejects.toThrow(
      /Jumlah file di ZIP \(1000\) tidak sesuai daftar backup \(1274\)/,
    );

    expect(state.tms_epod_backup_parts[0]?.status).toBe("pending");
    expect(state.tms_epod_backup_items.every((item) => item.status === "pending")).toBe(true);
  });

  it("menghitung item lengkap saat memuat detail dan daftar backup", async () => {
    const { jobId, state } = makeArchiveState();
    installAdminMock(state);

    const [detail, listed] = await Promise.all([getArchiveJob(jobId), listArchiveJobs("2026-11")]);

    expect(detail?.stats.itemCount).toBe(1274);
    expect(listed[0]?.stats.itemCount).toBe(1274);
  });
});
