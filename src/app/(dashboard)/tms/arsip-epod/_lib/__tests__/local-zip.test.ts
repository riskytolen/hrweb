import { describe, expect, it } from "vitest";
import { buildZipStore, readZipStore } from "@/lib/zip-store";
import {
  EPOD_ARCHIVE_MANIFEST_FORMAT,
  EPOD_ARCHIVE_VERSION,
  type ArchiveManifest,
} from "@/lib/tms-epod-archive-shared";
import { findLocalZipEntry, parseArchiveManifest, type LocalZipFile } from "../local-zip";

function makeZip(manifest: Partial<ArchiveManifest> | null, entries: Record<string, string>): LocalZipFile {
  const encoder = new TextEncoder();
  const zipEntries = Object.entries(entries).map(([path, value]) => ({
    path,
    data: encoder.encode(value),
  }));
  if (manifest !== null) {
    zipEntries.push({
      path: "manifest.json",
      data: encoder.encode(JSON.stringify(manifest)),
    });
  }
  const built = buildZipStore(zipEntries);
  const parsed = readZipStore(built.bytes.buffer.slice(0) as ArrayBuffer);
  return {
    id: "zip-1",
    name: "epod_part-001.zip",
    sizeBytes: built.bytes.byteLength,
    files: parsed.files,
    manifest: parseArchiveManifest(parsed.files),
  };
}

describe("local-zip archive matching", () => {
  const baseManifest: Partial<ArchiveManifest> = {
    format: EPOD_ARCHIVE_MANIFEST_FORMAT,
    version: EPOD_ARCHIVE_VERSION,
    jobId: "job-abc",
    partId: "part-1",
    partNo: 1,
    totalParts: 1,
    files: [
      {
        path: "bukti/a1/s1/e1.jpg",
        evidenceId: "e1",
        assignmentId: "a1",
        submissionId: "s1",
        sizeBytes: 4,
        mimeType: "image/jpeg",
        crc32: "00000000",
      },
    ],
  };

  it("membaca manifest arsip yang valid dan menolak manifest rusak", () => {
    const valid = makeZip(baseManifest, { "bukti/a1/s1/e1.jpg": "foto" });
    expect(valid.manifest?.jobId).toBe("job-abc");
    expect(valid.manifest?.files).toHaveLength(1);

    const invalid = makeZip(
      { format: "lain" as ArchiveManifest["format"], version: EPOD_ARCHIVE_VERSION, files: [] },
      {},
    );
    expect(invalid.manifest).toBeNull();

    const withoutManifest = makeZip(null, { "bukti/a1/s1/e1.jpg": "foto" });
    expect(withoutManifest.manifest).toBeNull();
  });

  it("mencocokkan bukti berdasarkan path di dalam manifest dan job backup", () => {
    const zip = makeZip(baseManifest, {
      "bukti/a1/s1/e1.jpg": "foto",
      "bukti/a1/s1/lain.jpg": "lain",
    });
    const found = findLocalZipEntry([zip], "bukti/a1/s1/e1.jpg", { jobId: "job-abc" });
    expect(found?.data.byteLength).toBe(4);
    expect(found?.zip.name).toBe("epod_part-001.zip");

    expect(findLocalZipEntry([zip], "bukti/a1/s1/e1.jpg", { jobId: "job-lain" })).toBeNull();
    expect(findLocalZipEntry([zip], "bukti/a1/s1/lain.jpg", { jobId: "job-abc" })).toBeNull();
    expect(findLocalZipEntry([zip], "bukti/a1/s1/tidak-ada.jpg")).toBeNull();
  });

  it("tetap membaca file dari ZIP tanpa manifest berdasarkan path", () => {
    const zip = makeZip(null, { "bukti/a1/s1/e1.jpg": "foto" });
    const found = findLocalZipEntry([zip], "bukti/a1/s1/e1.jpg", { jobId: "job-abc" });
    expect(found?.data.byteLength).toBe(4);
  });

  it("memprioritaskan ZIP terbaru yang cocok", () => {
    const older = makeZip(baseManifest, { "bukti/a1/s1/e1.jpg": "lama" });
    const newer = { ...makeZip(baseManifest, { "bukti/a1/s1/e1.jpg": "baru!" }), id: "zip-2" };
    const found = findLocalZipEntry([older, newer], "bukti/a1/s1/e1.jpg", { jobId: "job-abc" });
    expect(found?.zip.id).toBe("zip-2");
    expect(new TextDecoder().decode(found?.data)).toBe("baru!");
  });
});
