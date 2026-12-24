export const SUPABASE_RANGE_PAGE_SIZE = 1000;

export interface SupabaseRangeResult<T> {
  data: T[] | null;
  error: { message?: string } | null;
}

export type SupabaseRangeQuery<T> = PromiseLike<SupabaseRangeResult<T>>;

/**
 * Ambil seluruh baris dari query PostgREST/Supabase secara bertahap.
 *
 * Query harus sudah memiliki urutan yang deterministik (utamakan kolom unik
 * seperti `id` sebagai tie-breaker) agar halaman tidak saling tumpang tindih.
 * Offset dimajukan berdasarkan jumlah baris yang benar-benar diterima, sehingga
 * tetap aman bila batas baris server lebih kecil dari ukuran halaman permintaan.
 */
export async function fetchAllSupabaseRows<T>(
  buildQuery: (from: number, to: number) => SupabaseRangeQuery<T>,
  errorMessage = "Gagal mengambil data.",
): Promise<T[]> {
  const rows: T[] = [];
  let offset = 0;

  for (;;) {
    const { data, error } = await buildQuery(
      offset,
      offset + SUPABASE_RANGE_PAGE_SIZE - 1,
    );
    if (error) throw new Error(error.message || errorMessage);
    const batch = Array.isArray(data) ? data : [];
    if (batch.length === 0) return rows;
    rows.push(...batch);
    offset += batch.length;
  }
}
