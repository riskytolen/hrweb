export const PETTY_CASH_ZOOM_MIN = 20;
export const PETTY_CASH_ZOOM_MAX = 150;
export const PETTY_CASH_ZOOM_DEFAULT = 100;
export const PETTY_CASH_ZOOM_STORAGE_KEY = "petty-cash:zoom";
/** Sensitivitas cubit trackpad (wheel + Ctrl) per piksel delta. */
export const PETTY_CASH_WHEEL_ZOOM_SENSITIVITY = 0.005;
/** Batas perubahan zoom per event wheel agar Ctrl+wheel mouse tidak melompat. */
export const PETTY_CASH_WHEEL_ZOOM_MAX_STEP = 0.25;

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

/**
 * Menghitung zoom baru dari gestur cubit dua jari berdasarkan perbandingan
 * jarak jari saat ini terhadap jarak awal.
 */
export function pinchZoomPercent(
  startZoom: number,
  startDistance: number,
  currentDistance: number,
): number {
  if (
    !Number.isFinite(startDistance) ||
    startDistance <= 0 ||
    !Number.isFinite(currentDistance) ||
    currentDistance <= 0
  ) {
    return clampZoomPercent(startZoom);
  }
  return clampZoomPercent(startZoom * (currentDistance / startDistance));
}

/**
 * Faktor pengali zoom untuk gestur trackpad (event wheel dengan Ctrl),
 * mis. `deltaY` negatif memperbesar dan positif memperkecil.
 */
export function wheelZoomFactor(deltaY: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1;
  const exponent = Math.max(
    -PETTY_CASH_WHEEL_ZOOM_MAX_STEP,
    Math.min(
      PETTY_CASH_WHEEL_ZOOM_MAX_STEP,
      -deltaY * PETTY_CASH_WHEEL_ZOOM_SENSITIVITY,
    ),
  );
  return Math.exp(exponent);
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
