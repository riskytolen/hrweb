export const PETTY_CASH_ZOOM_MIN = 20;
export const PETTY_CASH_ZOOM_MAX = 150;
export const PETTY_CASH_ZOOM_STEP = 10;
export const PETTY_CASH_ZOOM_DEFAULT = 100;
export const PETTY_CASH_ZOOM_STORAGE_KEY = "petty-cash:zoom";

/**
 * Lebar minimum lembar (px) untuk menghitung zoom "Pas layar".
 * Buku Kas memakai lebar tabel 1240px + ruang scrollbar vertikal.
 */
export const PETTY_CASH_SHEET_WIDTHS = {
  "buku-kas": 1256,
  kategori: 980,
  divisi: 620,
  unit: 620,
} as const;

export type PettyCashSheetKey = keyof typeof PETTY_CASH_SHEET_WIDTHS;

export function clampZoomPercent(value: number): number {
  if (!Number.isFinite(value)) return PETTY_CASH_ZOOM_DEFAULT;
  return Math.min(
    PETTY_CASH_ZOOM_MAX,
    Math.max(PETTY_CASH_ZOOM_MIN, Math.round(value)),
  );
}

export function nextZoomInPercent(current: number): number {
  const normalized = clampZoomPercent(current);
  const upper =
    Math.ceil(normalized / PETTY_CASH_ZOOM_STEP) * PETTY_CASH_ZOOM_STEP;
  return clampZoomPercent(
    upper === normalized ? upper + PETTY_CASH_ZOOM_STEP : upper,
  );
}

export function nextZoomOutPercent(current: number): number {
  const normalized = clampZoomPercent(current);
  const lower =
    Math.floor(normalized / PETTY_CASH_ZOOM_STEP) * PETTY_CASH_ZOOM_STEP;
  return clampZoomPercent(
    lower === normalized ? lower - PETTY_CASH_ZOOM_STEP : lower,
  );
}

/** Persentase zoom agar lebar konten muat penuh pada lebar yang tersedia. */
export function fitZoomPercent(
  availableWidth: number,
  sheet: PettyCashSheetKey,
): number {
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) {
    return PETTY_CASH_ZOOM_DEFAULT;
  }
  const requiredWidth = PETTY_CASH_SHEET_WIDTHS[sheet];
  const raw = Math.floor((availableWidth / requiredWidth) * 100);
  return clampZoomPercent(
    Math.min(PETTY_CASH_ZOOM_DEFAULT, raw),
  );
}

export function parseStoredZoom(raw: string | null): number | null {
  if (raw == null || raw.trim() === "") return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < PETTY_CASH_ZOOM_MIN || parsed > PETTY_CASH_ZOOM_MAX) return null;
  return Math.round(parsed);
}
