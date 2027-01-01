import { describe, expect, it } from "vitest";
import {
  PETTY_CASH_ZOOM_DEFAULT,
  PETTY_CASH_ZOOM_MAX,
  PETTY_CASH_ZOOM_MIN,
  clampZoomPercent,
  fitZoomPercent,
  nextZoomInPercent,
  nextZoomOutPercent,
  parseStoredZoom,
} from "@/lib/petty-cash-zoom";

describe("petty-cash zoom helpers", () => {
  it("membatasi persentase zoom pada rentang aman", () => {
    expect(clampZoomPercent(10)).toBe(PETTY_CASH_ZOOM_MIN);
    expect(clampZoomPercent(200)).toBe(PETTY_CASH_ZOOM_MAX);
    expect(clampZoomPercent(Number.NaN)).toBe(PETTY_CASH_ZOOM_DEFAULT);
    expect(clampZoomPercent(84.6)).toBe(85);
  });

  it("melangkah 10% dan menghormati batas", () => {
    expect(nextZoomInPercent(100)).toBe(110);
    expect(nextZoomOutPercent(100)).toBe(90);
    expect(nextZoomInPercent(84)).toBe(90);
    expect(nextZoomOutPercent(84)).toBe(80);
    expect(nextZoomInPercent(150)).toBe(150);
    expect(nextZoomOutPercent(20)).toBe(20);
    expect(nextZoomOutPercent(25)).toBe(20);
    expect(nextZoomOutPercent(28)).toBe(20);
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
