import { describe, expect, it } from "vitest";
import { buildZipStore, crc32Hex, readZipStore } from "../zip-store";

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("zip-store", () => {
  it("membangun dan membaca ulang ZIP STORE dengan isi byte identik", () => {
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55]);
    const built = buildZipStore([
      { path: "manifest.json", data: bytes('{"version":1}') },
      { path: "bukti/a/b/foto.jpg", data: photo },
    ]);

    expect(built.entries.map((entry) => entry.path)).toEqual(["manifest.json", "bukti/a/b/foto.jpg"]);
    expect(built.entries[1].crc32).toBe(parseInt(crc32Hex(photo), 16));

    const parsed = readZipStore(built.bytes);
    expect(parsed.entries).toHaveLength(2);
    expect(new TextDecoder().decode(parsed.files.get("manifest.json"))).toBe('{"version":1}');
    expect(Array.from(parsed.files.get("bukti/a/b/foto.jpg") ?? [])).toEqual(Array.from(photo));
  });

  it("menolak entri ganda dan path traversal", () => {
    expect(() =>
      buildZipStore([
        { path: "a.txt", data: bytes("a") },
        { path: "a.txt", data: bytes("b") },
      ]),
    ).toThrow(/ganda/i);

    expect(() => buildZipStore([{ path: "../rahasia.txt", data: bytes("x") }])).toThrow(/tidak valid/i);
  });

  it("menolak ZIP yang isinya diubah setelah dibuat", () => {
    const built = buildZipStore([{ path: "a.txt", data: bytes("halo dunia") }]);
    const tampered = new Uint8Array(built.bytes);
    const index = tampered.indexOf(0x68); // huruf 'h' pada isi data
    expect(index).toBeGreaterThan(0);
    tampered[index] = 0x48;
    expect(() => readZipStore(tampered)).toThrow(/CRC32/i);
  });

  it("menolak file yang bukan ZIP", () => {
    expect(() => readZipStore(bytes("bukan zip sama sekali"))).toThrow(/ZIP/i);
  });
});
