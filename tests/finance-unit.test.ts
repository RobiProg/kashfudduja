import { describe, expect, it } from "vitest";
import {
  formatIsoCalendarDate,
  getDhakaTodayDateString,
  parseIsoCalendarDate,
  shiftCalendarDays,
} from "@/lib/dates/dhaka";
import { BDT_COMMITTEE_THRESHOLD, formatMoney, parseMoney } from "@/lib/finance/money";

describe("KWOMS finance Decimal & Asia/Dhaka date unit tests", () => {
  it("parses exact BDT money without binary floating-point drift", () => {
    const a = parseMoney("0.1");
    const b = parseMoney("0.2");
    expect(formatMoney(a.plus(b))).toBe("0.30");
    expect(formatMoney(BDT_COMMITTEE_THRESHOLD)).toBe("5000.00");

    expect(formatMoney(parseMoney("0.00", { allowZero: true }))).toBe("0.00");
    expect(formatMoney(parseMoney("-150.25", { allowNegative: true }))).toBe("-150.25");

    expect(() => parseMoney("0.00")).toThrow(/greater than zero/i);
    expect(() => parseMoney("-1.00")).toThrow(/cannot be negative/i);
    expect(() => parseMoney("12.345")).toThrow(/2 decimal places/i);
    expect(() => parseMoney("1e5")).toThrow(/valid decimal/i);
  });

  it("parses calendar dates and Asia/Dhaka (UTC+6) day boundaries accurately", () => {
    const parsed = parseIsoCalendarDate("2026-12-13");
    expect(formatIsoCalendarDate(parsed)).toBe("2026-12-13");
    expect(formatIsoCalendarDate(shiftCalendarDays(parsed, -6))).toBe("2026-12-07");

    expect(() => parseIsoCalendarDate("2026-02-30")).toThrow(/valid calendar date/i);

    // 2026-12-13T18:30:00Z is 2026-12-14T00:30:00+06:00 in Bangladesh (Asia/Dhaka)
    expect(getDhakaTodayDateString(new Date("2026-12-13T18:30:00Z"))).toBe("2026-12-14");
  });
});
