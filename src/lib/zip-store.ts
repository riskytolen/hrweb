/**
 * ZIP sederhana metode STORE (tanpa kompresi ulang) untuk arsip bukti ePOD.
 *
 * Foto/signature sudah berupa JPEG/PNG/WebP yang terkompresi, sehingga
 * menyimpan byte asli lebih aman (kualitas tidak berubah) dan lebih cepat.
 * Implementasi murni TypeScript agar bisa dipakai di browser (buat/baca ZIP
 * lokal) dan diuji di Node tanpa dependensi tambahan.
 */

export interface ZipInputEntry {
  path: string;
  data: Uint8Array;
  modifiedAt?: Date;
}

export interface ZipEntryInfo {
  path: string;
  size: number;
  crc32: number;
}

export interface BuiltZip {
  bytes: Uint8Array;
  entries: ZipEntryInfo[];
}

export interface ReadZipResult {
  entries: ZipEntryInfo[];
  files: Map<string, Uint8Array>;
}

const LOCAL_HEADER_SIG = 0x04034b50;
const CENTRAL_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const UTF8_FLAG = 0x0800;
const MAX_UINT32 = 0xffffffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function crc32Hex(data: Uint8Array): string {
  return crc32(data).toString(16).padStart(8, "0");
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const month = Math.min(12, Math.max(1, date.getMonth() + 1));
  const day = Math.min(31, Math.max(1, date.getDate()));
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  return {
    time: (hours << 11) | (minutes << 5) | seconds,
    date: ((year - 1980) << 9) | (month << 5) | day,
  };
}

function normalizeEntryPath(value: string): string {
  const normalized = value.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized) throw new Error("Path entri ZIP tidak boleh kosong.");
  if (normalized.split("/").some((segment) => segment === ".." || segment === ".")) {
    throw new Error(`Path entri ZIP tidak valid: ${value}`);
  }
  return normalized;
}

/** Bangun arsip ZIP (metode STORE) dari daftar entri. */
export function buildZipStore(inputEntries: ZipInputEntry[]): BuiltZip {
  const encoder = new TextEncoder();
  const seen = new Set<string>();
  const prepared = inputEntries.map((entry) => {
    const path = normalizeEntryPath(entry.path);
    if (seen.has(path)) throw new Error(`Entri ZIP ganda: ${path}`);
    seen.add(path);
    const nameBytes = encoder.encode(path);
    if (nameBytes.length > 0xffff) throw new Error(`Nama entri ZIP terlalu panjang: ${path}`);
    const data = entry.data;
    const crc = crc32(data);
    const modified = entry.modifiedAt ?? new Date();
    const dos = dosDateTime(modified);
    return { path, nameBytes, data, crc, dos };
  });

  if (prepared.length > 0xffff) throw new Error("Jumlah entri ZIP melebihi batas format ZIP.");

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;
  let centralSize = 0;
  const entriesInfo: ZipEntryInfo[] = [];

  for (const entry of prepared) {
    const size = entry.data.length;
    if (size > MAX_UINT32) throw new Error(`File terlalu besar untuk ZIP: ${entry.path}`);

    const local = new Uint8Array(30 + entry.nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, LOCAL_HEADER_SIG, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, UTF8_FLAG, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, entry.dos.time, true);
    lv.setUint16(12, entry.dos.date, true);
    lv.setUint32(14, entry.crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, entry.nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(entry.nameBytes, 30);

    const central = new Uint8Array(46 + entry.nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, CENTRAL_HEADER_SIG, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, UTF8_FLAG, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, entry.dos.time, true);
    cv.setUint16(14, entry.dos.date, true);
    cv.setUint32(16, entry.crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, entry.nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, localOffset, true);
    central.set(entry.nameBytes, 46);

    localParts.push(local, entry.data);
    centralParts.push(central);
    localOffset += local.length + size;
    centralSize += central.length;
    if (localOffset > MAX_UINT32 || centralSize > MAX_UINT32) {
      throw new Error("Arsip ZIP melebihi batas ukuran format ZIP.");
    }
    entriesInfo.push({ path: entry.path, size, crc32: entry.crc });
  }

  if (entryCountCheck(prepared.length)) {
    throw new Error("Arsip ZIP terlalu banyak entri.");
  }

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, EOCD_SIG, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, prepared.length, true);
  ev.setUint16(10, prepared.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, localOffset, true);
  ev.setUint16(20, 0, true);

  const totalSize = localOffset + centralSize + eocd.length;
  const bytes = new Uint8Array(totalSize);
  let cursor = 0;
  for (const part of localParts) {
    bytes.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    bytes.set(part, cursor);
    cursor += part.length;
  }
  bytes.set(eocd, cursor);

  return { bytes, entries: entriesInfo };
}

function entryCountCheck(count: number): boolean {
  return count > 0xffff;
}

function findEocd(view: DataView): number {
  const minOffset = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let offset = view.byteLength - 22; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIG) return offset;
  }
  return -1;
}

/**
 * Baca dan validasi arsip ZIP metode STORE buatan HR Web.
 * Semua CRC32 diperiksa; arsip rusak atau termodifikasi ditolak.
 */
export function readZipStore(input: ArrayBuffer | Uint8Array): ReadZipResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 22) throw new Error("File ZIP tidak valid atau kosong.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocd(view);
  if (eocdOffset < 0) throw new Error("Struktur ZIP tidak ditemukan.");

  const diskNumber = view.getUint16(eocdOffset + 4, true);
  const cdDisk = view.getUint16(eocdOffset + 6, true);
  const entryCountDisk = view.getUint16(eocdOffset + 8, true);
  const entryCountTotal = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (diskNumber !== 0 || cdDisk !== 0 || entryCountDisk !== entryCountTotal) {
    throw new Error("ZIP multi-disk tidak didukung.");
  }
  if (entryCountTotal === 0xffff || cdSize === MAX_UINT32 || cdOffset === MAX_UINT32) {
    throw new Error("ZIP64 tidak didukung.");
  }
  if (cdOffset + cdSize > eocdOffset) throw new Error("Direktori pusat ZIP rusak.");

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const files = new Map<string, Uint8Array>();
  const entries: ZipEntryInfo[] = [];
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;

  for (let index = 0; index < entryCountTotal; index += 1) {
    if (cursor + 46 > cdEnd) throw new Error("Entri direktori pusat ZIP rusak.");
    if (view.getUint32(cursor, true) !== CENTRAL_HEADER_SIG) {
      throw new Error("Header direktori pusat ZIP tidak valid.");
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const expectedCrc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);

    if (flags & 0x0001) throw new Error("ZIP terenkripsi tidak didukung.");
    if (method !== 0) throw new Error("Hanya ZIP metode STORE (tanpa kompresi) yang didukung.");
    if (compressedSize !== uncompressedSize) throw new Error("Ukuran entri ZIP tidak konsisten.");
    if (compressedSize === MAX_UINT32 || localOffset === MAX_UINT32) {
      throw new Error("ZIP64 tidak didukung.");
    }

    const headerEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (headerEnd > cdEnd) throw new Error("Entri direktori pusat ZIP melewati batas.");
    let path: string;
    try {
      path = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    } catch {
      throw new Error("Nama entri ZIP bukan UTF-8 yang valid.");
    }
    if (files.has(path)) throw new Error(`Entri ZIP ganda: ${path}`);

    if (localOffset + 30 > bytes.byteLength) throw new Error("Header lokal ZIP rusak.");
    const localView = new DataView(bytes.buffer, bytes.byteOffset + localOffset, bytes.byteLength - localOffset);
    if (localView.getUint32(0, true) !== LOCAL_HEADER_SIG) {
      throw new Error("Header lokal ZIP tidak valid.");
    }
    const localMethod = localView.getUint16(8, true);
    if (localMethod !== 0) throw new Error("Metode kompresi lokal ZIP tidak didukung.");
    const localNameLen = localView.getUint16(26, true);
    const localExtraLen = localView.getUint16(28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) throw new Error("Isi file ZIP melewati batas arsip.");

    const data = bytes.subarray(dataStart, dataEnd);
    const actualCrc = crc32(data);
    if (actualCrc !== expectedCrc) {
      throw new Error(`Checksum CRC32 tidak cocok untuk ${path}.`);
    }

    files.set(path, data);
    entries.push({ path, size: uncompressedSize, crc32: expectedCrc });
    cursor = headerEnd;
  }

  if (cursor > cdEnd) throw new Error("Direktori pusat ZIP melewati batas.");
  return { entries, files };
}
