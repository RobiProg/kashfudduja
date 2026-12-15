import "server-only";

import { randomUUID } from "node:crypto";
import {
  MemberStatus,
  MembershipApplicationStatus,
  type Prisma,
  type PrismaClient,
} from "@/generated/prisma";
import { getDhakaTodayDateString } from "@/lib/dates/dhaka";
import { AppHttpError } from "@/lib/http/responses";
import { normalizeEmailAddress, normalizePhoneNumber } from "@/lib/security/crypto";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import type { AuthenticatedContext } from "@/modules/auth/session-service";

function assertActiveAdmin(auth: AuthenticatedContext): void {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }
}

function normalizeApplicationPhone(rawPhone: string): string {
  try {
    return normalizePhoneNumber(rawPhone);
  } catch {
    throw new AppHttpError(400, "VALIDATION_ERROR", "Invalid Bangladesh phone number");
  }
}

function normalizeApplicationEmail(rawEmail?: string | null): string | null {
  if (!rawEmail?.trim()) {
    return null;
  }
  try {
    return normalizeEmailAddress(rawEmail);
  } catch {
    throw new AppHttpError(400, "VALIDATION_ERROR", "Invalid email address");
  }
}

function generateMembershipId(now: Date): string {
  const year = now.getUTCFullYear();
  const suffix = randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
  return `KWOMS-${year}-${suffix}`;
}

export function getNextDhakaMonthStart(now: Date = new Date()): Date {
  const dhakaToday = getDhakaTodayDateString(now);
  const [yearText, monthText] = dhakaToday.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  if (month === 12) {
    return new Date(Date.UTC(year + 1, 0, 1));
  }
  return new Date(Date.UTC(year, month, 1));
}

async function assertNoDuplicateApplicant(
  tx: Prisma.TransactionClient,
  phone: string,
  email: string | null,
): Promise<void> {
  const existingUserByPhone = await tx.user.findUnique({
    where: { phone },
    select: { id: true },
  });
  if (existingUserByPhone) {
    throw new AppHttpError(
      409,
      "MEMBERSHIP_PHONE_ALREADY_REGISTERED",
      "This phone number already belongs to a registered user",
    );
  }

  const existingAppByPhone = await tx.membershipApplication.findFirst({
    where: { phone, status: { in: ["SUBMITTED", "APPROVED"] } },
    select: { id: true, status: true },
  });
  if (existingAppByPhone) {
    throw new AppHttpError(
      409,
      existingAppByPhone.status === "SUBMITTED"
        ? "MEMBERSHIP_APPLICATION_ALREADY_PENDING"
        : "MEMBERSHIP_PHONE_ALREADY_REGISTERED",
      existingAppByPhone.status === "SUBMITTED"
        ? "A membership application for this phone number is already pending review"
        : "This phone number has already been approved for membership",
    );
  }

  if (email) {
    const existingUserByEmail = await tx.user.findFirst({
      where: { email },
      select: { id: true },
    });
    if (existingUserByEmail) {
      throw new AppHttpError(
        409,
        "MEMBERSHIP_EMAIL_ALREADY_REGISTERED",
        "This email address already belongs to a registered user",
      );
    }

    const existingAppByEmail = await tx.membershipApplication.findFirst({
      where: { email, status: { in: ["SUBMITTED", "APPROVED"] } },
      select: { id: true, status: true },
    });
    if (existingAppByEmail) {
      throw new AppHttpError(
        409,
        existingAppByEmail.status === "SUBMITTED"
          ? "MEMBERSHIP_APPLICATION_ALREADY_PENDING"
          : "MEMBERSHIP_EMAIL_ALREADY_REGISTERED",
        existingAppByEmail.status === "SUBMITTED"
          ? "A membership application for this email address is already pending review"
          : "This email address has already been approved for membership",
      );
    }
  }
}

export async function submitMembershipApplication(
  prisma: PrismaClient,
  input: {
    applicantName: string;
    phone: string;
    email?: string | null;
    address?: string | null;
    occupation?: string | null;
    notes?: string | null;
    requestId: string;
  },
) {
  const applicantName = input.applicantName.trim();
  if (!applicantName) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "Applicant name is required");
  }

  const phone = normalizeApplicationPhone(input.phone);
  const email = normalizeApplicationEmail(input.email);

  return prisma.$transaction(async (tx) => {
    if (typeof tx.$executeRaw === "function") {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kwoms:membership-app:phone:${phone}`}))`;
      if (email) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kwoms:membership-app:email:${email}`}))`;
      }
    }

    await assertNoDuplicateApplicant(tx, phone, email);

    const application = await tx.membershipApplication.create({
      data: {
        applicantName,
        phone,
        email,
        address: input.address?.trim() || null,
        occupation: input.occupation?.trim() || null,
        notes: input.notes?.trim() || null,
        status: "SUBMITTED",
      },
    });

    await recordAuditEvent(tx, {
      action: "MEMBERSHIP_APPLICATION_SUBMITTED",
      entityType: "MembershipApplication",
      entityId: application.id,
      requestId: input.requestId,
      metadata: {
        phone,
        applicantName,
        hasEmail: Boolean(email),
      },
    });

    return {
      id: application.id,
      applicantName: application.applicantName,
      status: application.status,
      createdAt: application.createdAt,
    };
  });
}

export async function listMembershipApplications(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  options: { status?: MembershipApplicationStatus; limit?: number } = {},
) {
  assertActiveAdmin(auth);
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);

  const items = await prisma.membershipApplication.findMany({
    where: options.status ? { status: options.status } : undefined,
    take: limit,
    orderBy: { createdAt: "desc" },
  });

  return {
    items: items.map((item) => ({
      id: item.id,
      applicantName: item.applicantName,
      phone: item.phone,
      email: item.email,
      address: item.address,
      occupation: item.occupation,
      notes: item.notes,
      status: item.status,
      reviewedByUserId: item.reviewedByUserId,
      reviewedAt: item.reviewedAt,
      reviewNotes: item.reviewNotes,
      createdAt: item.createdAt,
    })),
  };
}

export async function reviewMembershipApplication(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    applicationId: string;
    decision: "APPROVE" | "REJECT";
    reviewNotes?: string | null;
    requestId: string;
  },
) {
  assertActiveAdmin(auth);

  const reviewNotes = input.reviewNotes?.trim() || null;
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const application = await tx.membershipApplication.findUnique({
      where: { id: input.applicationId },
      include: { member: { select: { id: true } } },
    });
    if (!application) {
      throw new AppHttpError(404, "APPLICATION_NOT_FOUND", "Membership application not found");
    }
    if (application.status !== "SUBMITTED") {
      throw new AppHttpError(
        409,
        "APPLICATION_ALREADY_REVIEWED",
        `Application is already ${application.status}`,
      );
    }

    if (input.decision === "REJECT") {
      const updated = await tx.membershipApplication.update({
        where: { id: application.id },
        data: {
          status: "REJECTED",
          reviewedByUserId: auth.user.id,
          reviewedAt: now,
          reviewNotes,
        },
      });

      await recordAuditEvent(tx, {
        actorUserId: auth.user.id,
        actorRoleSnapshot: auth.user.role,
        action: "MEMBERSHIP_APPLICATION_REJECTED",
        entityType: "MembershipApplication",
        entityId: updated.id,
        requestId: input.requestId,
        metadata: { reviewNotes },
      });

      return {
        id: updated.id,
        status: updated.status,
        reviewedAt: updated.reviewedAt,
        reviewNotes: updated.reviewNotes,
      };
    }

    const existingUser = await tx.user.findUnique({
      where: { phone: application.phone },
      include: { member: { select: { id: true } } },
    });
    if (existingUser?.role === "ADMIN") {
      throw new AppHttpError(
        409,
        "ADMIN_PHONE_CANNOT_BE_MEMBER",
        "An administrator phone cannot be approved as a member",
      );
    }
    if (existingUser?.member) {
      throw new AppHttpError(
        409,
        "MEMBER_ALREADY_EXISTS",
        "A member profile already exists for this application phone",
      );
    }

    if (application.email) {
      const existingUserByEmail = await tx.user.findFirst({
        where: {
          email: application.email,
          ...(existingUser ? { id: { not: existingUser.id } } : {}),
        },
        select: { id: true },
      });
      if (existingUserByEmail) {
        throw new AppHttpError(
          409,
          "EMAIL_ALREADY_REGISTERED",
          "Email is already assigned to another user",
        );
      }
    }

    const user = existingUser
      ? await tx.user.update({
          where: { id: existingUser.id },
          data: {
            fullName: application.applicantName,
            email: application.email,
            status: "ACTIVE",
          },
        })
      : await tx.user.create({
          data: {
            phone: application.phone,
            email: application.email,
            fullName: application.applicantName,
            role: "MEMBER",
            status: "ACTIVE",
          },
        });

    const dhakaToday = getDhakaTodayDateString(now);
    const [yearText, monthText] = dhakaToday.split("-");
    const obligationStartYear = Number(yearText);
    const obligationStartMonth = Number(monthText);

    const member = await tx.member.create({
      data: {
        userId: user.id,
        membershipId: generateMembershipId(now),
        applicationId: application.id,
        fullName: application.applicantName,
        phone: application.phone,
        email: application.email,
        address: application.address,
        status: "ACTIVE",
        approvedAt: now,
        obligationStartYear,
        obligationStartMonth,
      },
    });

    const updated = await tx.membershipApplication.update({
      where: { id: application.id },
      data: {
        status: "APPROVED",
        reviewedByUserId: auth.user.id,
        reviewedAt: now,
        reviewNotes,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "MEMBERSHIP_APPLICATION_APPROVED",
      entityType: "MembershipApplication",
      entityId: updated.id,
      requestId: input.requestId,
      metadata: {
        memberId: member.id,
        membershipId: member.membershipId,
        obligationStartYear,
        obligationStartMonth,
      },
    });

    return {
      applicationId: updated.id,
      applicationStatus: updated.status,
      memberId: member.id,
      membershipId: member.membershipId,
      userId: user.id,
      obligationStartYear,
      obligationStartMonth,
      reviewedAt: updated.reviewedAt,
    };
  });
}

export async function listMembers(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  options: { status?: MemberStatus; limit?: number } = {},
) {
  assertActiveAdmin(auth);
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);

  const items = await prisma.member.findMany({
    where: options.status ? { status: options.status } : undefined,
    take: limit,
    orderBy: { approvedAt: "desc" },
  });

  return {
    items: items.map((item) => ({
      id: item.id,
      userId: item.userId,
      membershipId: item.membershipId,
      fullName: item.fullName,
      phone: item.phone,
      email: item.email,
      address: item.address,
      status: item.status,
      approvedAt: item.approvedAt,
      obligationStartYear: item.obligationStartYear,
      obligationStartMonth: item.obligationStartMonth,
      statusEffectiveDate: item.statusEffectiveDate,
    })),
  };
}

export async function updateMemberStatus(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    memberId: string;
    status: MemberStatus;
    requestId: string;
  },
) {
  assertActiveAdmin(auth);

  return prisma.$transaction(async (tx) => {
    const member = await tx.member.findUnique({
      where: { id: input.memberId },
      select: {
        id: true,
        membershipId: true,
        status: true,
        statusEffectiveDate: true,
      },
    });
    if (!member) {
      throw new AppHttpError(404, "MEMBER_NOT_FOUND", "Member profile was not found");
    }

    const effectiveDate = input.status === "ACTIVE" ? null : getNextDhakaMonthStart(new Date());
    const updated = await tx.member.update({
      where: { id: member.id },
      data: {
        status: input.status,
        statusEffectiveDate: effectiveDate,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "MEMBER_STATUS_UPDATED",
      entityType: "Member",
      entityId: updated.id,
      requestId: input.requestId,
      metadata: {
        membershipId: updated.membershipId,
        previousStatus: member.status,
        nextStatus: updated.status,
        statusEffectiveDate: effectiveDate?.toISOString() ?? null,
      },
    });

    return {
      id: updated.id,
      membershipId: updated.membershipId,
      status: updated.status,
      statusEffectiveDate: updated.statusEffectiveDate,
      updatedAt: updated.updatedAt,
    };
  });
}

export async function getMemberIdForUser(
  prisma: PrismaClient,
  userId: string,
): Promise<string | null> {
  const member = await prisma.member.findUnique({
    where: { userId },
    select: { id: true },
  });
  return member?.id ?? null;
}
