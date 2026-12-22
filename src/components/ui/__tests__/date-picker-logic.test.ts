import { describe, expect, it } from "vitest";
import {
  formatDateId,
  formatIsoDate,
  parseIsoDateParts,
  todayIsoDate,
} from "../CalendarPanel";
import { parseDateTimeValue } from "../DateTimePicker";

describe("calendar date helpers", () => {
  it("mem-parse tanggal ISO sebagai tanggal lokal dan menolak tanggal tidak valid", () => {
    expect(parseIsoDateParts("2026-11-30")).toEqual({ year: 2026, month: 10, day: 30 });
    expect(parseIsoDateParts("2024-02-29")).toEqual({ year: 2024, month: 1, day: 29 });
    expect(parseIsoDateParts("2026-02-29")).toBeNull();
    expect(parseIsoDateParts("2026-13-01")).toBeNull();
    expect(parseIsoDateParts("")).toBeNull();
    expect(parseIsoDateParts(null)).toBeNull();
  });

  it("memformat tanggal ISO untuk tampilan Indonesia", () => {
    expect(formatIsoDate(2026, 10, 30)).toBe("2026-11-30");
    expect(formatDateId("2026-11-30")).toBe("30 November 2026");
    expect(formatDateId("2026-11-30", true)).toBe("30 Nov 2026");
    expect(formatDateId("tidak-valid")).toBe("");
    expect(todayIsoDate(new Date(2026, 11, 22, 23, 59))).toBe("2026-12-22");
  });
});

describe("datetime picker parsing", () => {
  it("mem-parse format lokal YYYY-MM-DDTHH:mm", () => {
    expect(parseDateTimeValue("2026-12-22T14:05")).toEqual({
      date: "2026-12-22",
      hour: 14,
      minute: 5,
    });
    expect(parseDateTimeValue("2026-12-22T14:05:59")).toEqual({
      date: "2026-12-22",
      hour: 14,
      minute: 5,
    });
  });

  it("menolak jam, menit, atau tanggal yang tidak valid", () => {
    expect(parseDateTimeValue("2026-12-22T24:00")).toBeNull();
    expect(parseDateTimeValue("2026-12-22T14:60")).toBeNull();
    expect(parseDateTimeValue("2026-02-30T09:00")).toBeNull();
    expect(parseDateTimeValue("")).toBeNull();
  });
});
