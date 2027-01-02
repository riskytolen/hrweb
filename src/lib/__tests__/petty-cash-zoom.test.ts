import { describe, expect, it } from "vitest";
import {
  PETTY_CASH_WHEEL_ZOOM_MAX_STEP,
  PETTY_CASH_ZOOM_DEFAULT,
  PETTY_CASH_ZOOM_MAX,
  PETTY_CASH_ZOOM_MIN,
  clampZoomPercent,
  fitZoomPercent,
  parseStoredZoom,
  pinchZoomPercent,
  wheelZoomFactor,
} from "@/lib/petty-cash-zoom";

describe("petty-cash zoom helpers", () => {
  it("membatasi persentase zoom pada rentang aman", () => {
    expect(clampZoomPercent(10)).toBe(PETTY_CASH_ZOOM_MIN);
    expect(clampZoomPercent(200)).toBe(PETTY_CASH_ZOOM_MAX);
    expect(clampZoomPercent(Number.NaN)).toBe(PETTY_CASH_ZOOM_DEFAULT);
    expect(clampZoomPercent(84.6)).toBe(85);
  });

  it("menghitung zoom dari rasio jarak pada gestur cubit dua jari", () => {
    expect(pinchZoomPercent(50, 100, 150)).toBe(75);
    expect(pinchZoomPercent(50, 100, 50)).toBe(25);
    expect(pinchZoomPercent(100, 100, 200)).toBe(PETTY_CASH_ZOOM_MAX);
    expect(pinchZoomPercent(30, 100, 10)).toBe(PETTY_CASH_ZOOM_MIN);
    expect(pinchZoomPercent(84, 120, 120)).toBe(84);
    expect(pinchZoomPercent(50, 0, 100)).toBe(50);
    expect(pinchZoomPercent(50, 100, Number.NaN)).toBe(50);
  });

  it("menghitung faktor zoom trackpad dengan batas langkah aman", () => {
    expect(wheelZoomFactor(0)).toBe(1);
    expect(wheelZoomFactor(Number.NaN)).toBe(1);
    expect(wheelZoomFactor(-100)).toBeCloseTo(
      Math.exp(PETTY_CASH_WHEEL_ZOOM_MAX_STEP),
      6,
    );
    expect(wheelZoomFactor(100)).toBeCloseTo(
      Math.exp(-PETTY_CASH_WHEEL_ZOOM_MAX_STEP),
      6,
    );
    expect(wheelZoomFactor(-10)).toBeCloseTo(Math.exp(0.05), 6);
    expect(wheelZoomFactor(10)).toBeCloseTo(Math.exp(-0.05), 6);
    expect(wheelZoomFactor(-0.5)).toBeGreaterThan(1);
    expect(wheelZoomFactor(0.5)).toBeLessThan(1);
  });

  it("menghitung zoom pas layar untuk tiap lembar", () => {
    expect(fitZoomPercent(358, "buku-kas")).toBe(28);
    expect(fitZoomPercent(281, "buku-kas")).toBe(22);
    expect(fitZoomPercent(1078, "buku-kas")).toBe(85);
    expect(fitZoomPercent(1600, "buku-kas")).toBe(100);
    expect(fitZoomPercent(358, "kategori")).toBe(36);
    expect(fitZoomPercent(358, "divisi")).toBe(57);
    expect(fitZoomPercent(0, "unit")).toBe(100);
    expect(fitZoomPercent(Number.NaN, "unit")).toBe(100);
  });

  it("memvalidasi nilai zoom tersimpan", () => {
    expect(parseStoredZoom("120")).toBe(120);
    expect(parseStoredZoom(" 80 ")).toBe(80);
    expect(parseStoredZoom(null)).toBeNull();
    expect(parseStoredZoom("")).toBeNull();
    expect(parseStoredZoom("abc")).toBeNull();
    expect(parseStoredZoom("10")).toBeNull();
    expect(parseStoredZoom("200")).toBeNull();
  });
});
