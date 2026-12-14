import { describe, expect, it } from "vitest";
import {
  getObligationStatus,
  isMemberEligibleForObligation,
} from "@/modules/contributions/contributions-service";
import { getNextDhakaMonthStart } from "@/modules/membership/membership-service";
import { parseMoney } from "@/lib/finance/money";

describe("Milestone 4 membership and contribution rules", () => {
  it("computes obligation status from exact Decimal amounts", () => {
    const due = parseMoney("1000.00");
    expect(getObligationStatus(due, parseMoney("0.00", { allowZero: true }))).toBe("PENDING");
    expect(getObligationStatus(due, parseMoney("250.00"))).toBe("PARTIALLY_PAID");
    expect(getObligationStatus(due, parseMoney("1000.00"))).toBe("PAID");
  });

  it("keeps current-month obligations for inactive/left members but excludes following months", () => {
    const currentMonthStart = new Date(Date.UTC(2026, 11, 1));
    const nextMonthStart = new Date(Date.UTC(2027, 0, 1));
    const member = {
      status: "INACTIVE" as const,
      obligationStartYear: 2026,
      obligationStartMonth: 12,
      statusEffectiveDate: nextMonthStart,
    };

    expect(isMemberEligibleForObligation(member, 2026, 12)).toBe(true);
    expect(isMemberEligibleForObligation(member, 2027, 1)).toBe(false);
    expect(
      isMemberEligibleForObligation(
        { ...member, statusEffectiveDate: currentMonthStart },
        2026,
        12,
      ),
    ).toBe(false);
  });

  it("calculates the next Asia/Dhaka month boundary", () => {
    expect(getNextDhakaMonthStart(new Date("2026-12-14T18:30:00Z")).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });
});
