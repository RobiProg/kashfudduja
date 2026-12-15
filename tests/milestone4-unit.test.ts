import { describe, expect, it, vi } from "vitest";
import {
  getObligationStatus,
  isMemberEligibleForObligation,
} from "@/modules/contributions/contributions-service";
import {
  getNextDhakaMonthStart,
  listMembershipApplications,
  submitMembershipApplication,
} from "@/modules/membership/membership-service";
import type { AuthenticatedContext } from "@/modules/auth/session-service";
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

  it("submits a visitor membership application when phone and email are unregistered", async () => {
    const createdAt = new Date("2026-12-15T07:15:59.965Z");
    const tx = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      membershipApplication: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({
          id: "8ea7c87f-9da4-4019-ac5c-9d5b72b0820d",
          applicantName: "Md Robi",
          status: "SUBMITTED",
          createdAt,
        }),
      },
      auditLog: {
        create: vi.fn().mockResolvedValue({ id: "audit-1" }),
      },
    };
    const fakePrisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };

    const result = await submitMembershipApplication(fakePrisma as never, {
      applicantName: "  Md Robi  ",
      phone: "01516050514",
      email: " ROBI@Example.com ",
      address: "Dhaka",
      occupation: "Engineer",
      notes: "Applying",
      requestId: "req-1",
    });

    expect(tx.user.findUnique).toHaveBeenCalledWith({
      where: { phone: "+8801516050514" },
      select: { id: true },
    });
    expect(tx.membershipApplication.findFirst).toHaveBeenNthCalledWith(1, {
      where: { phone: "+8801516050514", status: { in: ["SUBMITTED", "APPROVED"] } },
      select: { id: true, status: true },
    });
    expect(tx.user.findFirst).toHaveBeenCalledWith({
      where: { email: "robi@example.com" },
      select: { id: true },
    });
    expect(tx.membershipApplication.findFirst).toHaveBeenNthCalledWith(2, {
      where: { email: "robi@example.com", status: { in: ["SUBMITTED", "APPROVED"] } },
      select: { id: true, status: true },
    });
    expect(tx.membershipApplication.create).toHaveBeenCalledWith({
      data: {
        applicantName: "Md Robi",
        phone: "+8801516050514",
        email: "robi@example.com",
        address: "Dhaka",
        occupation: "Engineer",
        notes: "Applying",
        status: "SUBMITTED",
      },
    });
    expect(result.status).toBe("SUBMITTED");
  });

  it("rejects duplicate pending membership applications by phone without creating a record", async () => {
    const create = vi.fn();
    const tx = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      membershipApplication: {
        findFirst: vi.fn().mockResolvedValue({ id: "existing-app", status: "SUBMITTED" }),
        create,
      },
      auditLog: { create: vi.fn() },
    };
    const fakePrisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };

    await expect(
      submitMembershipApplication(fakePrisma as never, {
        applicantName: "Md Robi",
        phone: "01516050514",
        requestId: "req-dup-phone",
      }),
    ).rejects.toThrow("A membership application for this phone number is already pending review");

    expect(create).not.toHaveBeenCalled();
  });

  it("rejects duplicate pending membership applications by email without creating a record", async () => {
    const create = vi.fn();
    const tx = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
      },
      membershipApplication: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: "existing-app-email", status: "SUBMITTED" }),
        create,
      },
      auditLog: { create: vi.fn() },
    };
    const fakePrisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };

    await expect(
      submitMembershipApplication(fakePrisma as never, {
        applicantName: "Md Robi",
        phone: "01516050515",
        email: "ROBI@example.com",
        requestId: "req-dup-email",
      }),
    ).rejects.toThrow("A membership application for this email address is already pending review");

    expect(create).not.toHaveBeenCalled();
  });

  it("enforces admin authorization and status filtering when listing membership applications", async () => {
    const memberAuth: AuthenticatedContext = {
      user: {
        id: "u-member",
        fullName: "Member",
        phone: "+8801700000001",
        role: "MEMBER",
        status: "ACTIVE",
      },
      session: {
        id: "s-1",
        idleExpiresAt: new Date(),
        absoluteExpiresAt: new Date(),
        freshOtpVerifiedAt: null,
      },
      signedCsrfToken: "csrf",
    };
    const adminAuth: AuthenticatedContext = {
      ...memberAuth,
      user: { ...memberAuth.user, id: "u-admin", role: "ADMIN" },
    };

    const findMany = vi.fn().mockResolvedValue([
      {
        id: "app-1",
        applicantName: "Md Robi",
        phone: "+8801516050514",
        email: null,
        address: "Dhaka",
        occupation: "Engineer",
        notes: "Note",
        status: "SUBMITTED",
        reviewedByUserId: null,
        reviewedAt: null,
        reviewNotes: null,
        createdAt: new Date("2026-12-15T07:15:59.965Z"),
      },
    ]);
    const fakePrisma = { membershipApplication: { findMany } };

    await expect(
      listMembershipApplications(fakePrisma as never, memberAuth, { status: "SUBMITTED" }),
    ).rejects.toThrow("Active administrator access is required");

    const listed = await listMembershipApplications(fakePrisma as never, adminAuth, {
      status: "SUBMITTED",
    });

    expect(findMany).toHaveBeenCalledWith({
      where: { status: "SUBMITTED" },
      take: 50,
      orderBy: { createdAt: "desc" },
    });
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).toMatchObject({
      address: "Dhaka",
      occupation: "Engineer",
    });
  });
});
