import { describe, expect, it } from "vitest";
import { wrapTextToWidth } from "@/lib/tms-epod-pdf-layout";

/** Pengukur sederhana: setiap karakter 1 unit, spasi juga 1 unit. */
const measure = (value: string) => value.length;

describe("wrapTextToWidth", () => {
  it("membungkus alamat panjang sesuai lebar kolom tanpa melewati batas", () => {
    const address =
      "Gereja Pantekosta di Indonesia, Jalan Danau Agung 3, RW 16, Sunter Agung, Tanjung Priok, North Jakarta, 14350, Indonesia";
    const lines = wrapTextToWidth(address, 42, measure);

    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(42);
    }
    expect(lines.join(" ")).toBe(address);
  });

  it("mempertahankan baris baru dan paragraf kosong", () => {
    const lines = wrapTextToWidth("Baris satu\n\nBaris dua", 20, measure);
    expect(lines).toEqual(["Baris satu", "", "Baris dua"]);
  });

  it("memecah kata tunggal yang lebih panjang dari kolom", () => {
    const token = "JalanTanpaSpasiYangSangatPanjangSekali1234567890";
    const lines = wrapTextToWidth(token, 12, measure);

    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(12);
    }
    expect(lines.join("")).toBe(token);
  });

  it("mengembalikan satu baris kosong untuk teks kosong", () => {
    expect(wrapTextToWidth("", 50, measure)).toEqual([""]);
    expect(wrapTextToWidth("   ", 50, measure)).toEqual([""]);
  });
});
