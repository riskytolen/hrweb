import { describe, expect, it, vi } from "vitest";
import { fetchAllSupabaseRows, SUPABASE_RANGE_PAGE_SIZE } from "../supabase-pagination";

describe("fetchAllSupabaseRows", () => {
  it("mengambil seluruh baris melewati batas satu halaman Supabase", async () => {
    const all = Array.from({ length: 1274 }, (_, index) => ({ id: index + 1 }));
    const ranges: Array<[number, number]> = [];
    const buildQuery = vi.fn((from: number, to: number) => {
      ranges.push([from, to]);
      return Promise.resolve({ data: all.slice(from, to + 1), error: null });
    });

    const rows = await fetchAllSupabaseRows(buildQuery);

    expect(rows).toHaveLength(1274);
    expect(rows[0]).toEqual({ id: 1 });
    expect(rows[1273]).toEqual({ id: 1274 });
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [1274, 2273],
    ]);
  });

  it("tetap lengkap saat batas baris server lebih kecil dari ukuran halaman", async () => {
    const all = Array.from({ length: 1274 }, (_, index) => ({ id: index + 1 }));
    const serverCap = 400;
    const ranges: Array<[number, number]> = [];
    const buildQuery = vi.fn((from: number, to: number) => {
      ranges.push([from, to]);
      const end = Math.min(to + 1, from + serverCap);
      return Promise.resolve({ data: all.slice(from, end), error: null });
    });

    const rows = await fetchAllSupabaseRows(buildQuery);

    expect(rows.map((row) => row.id)).toEqual(all.map((row) => row.id));
    expect(ranges).toEqual([
      [0, SUPABASE_RANGE_PAGE_SIZE - 1],
      [400, 1399],
      [800, 1799],
      [1200, 2199],
      [1274, 2273],
    ]);
  });

  it("melempar error yang jelas dari query", async () => {
    await expect(
      fetchAllSupabaseRows(
        () => Promise.resolve({ data: null, error: { message: "koneksi terputus" } }),
        "Gagal mengambil data arsip.",
      ),
    ).rejects.toThrow("koneksi terputus");
  });
});
