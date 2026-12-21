import { describe, expect, it } from "vitest";
import {
  archivePartFilename,
  canonicalEvidenceEntryPath,
  formatBytes,
  formatDateRangeId,
  getMonthWeekRanges,
  isValidIsoDate,
  todayJakarta,
} from "../tms-epod-archive-shared";

describe("tms-epod-archive-shared", () => {
  it("memecah bulan menjadi pekan Senin–Minggu yang dipotong di batas bulan", () => {
    const weeks = getMonthWeekRanges("2026-11");
    expect(weeks.map((w) => [w.periodStart, w.periodEnd])).toEqual([
      ["2026-11-01", "2026-11-01"],
      ["2026-11-02", "2026-11-08"],
      ["2026-11-09", "2026-11-15"],
      ["2026-11-16", "2026-11-22"],
      ["2026-11-23", "2026-11-29"],
      ["2026-11-30", "2026-11-30"],
    ]);
    expect(weeks.every((w) => w.month === "2026-11")).toBe(true);
  });

  it("menolak format bulan dan tanggal yang tidak valid", () => {
    expect(() => getMonthWeekRanges("2026-13")).toThrow();
    expect(() => getMonthWeekRanges("11-2026")).toThrow();
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
  });

  it("membuat path entri bukti yang deterministik dan aman", () => {
    expect(
      canonicalEvidenceEntryPath({
        assignmentId: "a1",
        submissionId: "s1",
        evidenceId: "e1",
        mimeType: "image/png",
        objectPath: "assignments/a1/stops/x/file.jpg",
      }),
    ).toBe("bukti/a1/s1/e1.jpg");
    expect(
      canonicalEvidenceEntryPath({
        assignmentId: "a1",
        submissionId: "s1",
        evidenceId: "e2",
        mimeType: "image/png",
        objectPath: "assignments/a1/stops/x/file",
      }),
    ).toBe("bukti/a1/s1/e2.png");
  });

  it("memformat rentang tanggal pekan dengan jelas", () => {
    expect(formatDateRangeId("2026-10-01", "2026-10-04")).toBe("1–4 Oktober 2026");
    expect(formatDateRangeId("2026-11-01", "2026-11-01")).toBe("1 November 2026");
    expect(formatDateRangeId("2026-09-28", "2026-10-04")).toBe("28 September – 4 Oktober 2026");
    expect(formatDateRangeId("2026-12-28", "2027-01-03")).toBe("28 Desember 2026 – 3 Januari 2027");
  });

  it("memakai waktu Jakarta untuk tanggal hari ini dan nama file bagian", () => {
    expect(todayJakarta(new Date("2026-12-31T18:00:00Z"))).toBe("2027-01-01");
    expect(archivePartFilename("2026-11-02", "2026-11-08", "12345678-aaaa-bbbb-cccc-ddddeeeeffff", 2)).toBe(
      "epod_2026-11-02_2026-11-08_12345678_part-002.zip",
    );
    expect(formatBytes(1024 * 1024)).toBe("1 MB");
  });
});
