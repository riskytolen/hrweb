export async function parseArchiveResponse<T>(response: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  const record = (payload ?? {}) as { data?: T; error?: string };
  if (!response.ok || record.error) {
    throw new Error(record.error || `Permintaan gagal (${response.status}).`);
  }
  return record.data as T;
}
