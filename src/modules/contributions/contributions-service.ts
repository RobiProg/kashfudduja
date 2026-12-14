import "server-only";

import { ContributionObligationStatus, Prisma, type PrismaClient } from "@/generated/prisma";
import { getDhakaTodayDateString } from "@/lib/dates/dhaka";
import { BDT_ZERO, formatMoney, parseMoney } from "@/lib/finance/money";
import { AppHttpError } from "@/lib/http/responses";
import { requireAvailableEvidenceFile } from "@/lib/storage/files";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";
import type { AuthenticatedContext } from "@/modules/auth/session-service";
import { getMemberIdForUser } from "@/modules/membership/membership-service";
import { resolveContributionConfigAt } from "@/modules/settings/settings-service";

export interface ContributionTargetInput {
  targetYear: number;
  targetMonth: number;
  priorityOrder: number;
}

export function getObligationStatus(
  amountDue: Prisma.Decimal,
  amountPaid: Prisma.Decimal,
): ContributionObligationStatus {
  if (amountPaid.greaterThanOrEqualTo(amountDue)) {
    return "PAID";
  }
  if (amountPaid.greaterThan(BDT_ZERO)) {
    return "PARTIALLY_PAID";
  }
  return "PENDING";
}

export function isMemberEligibleForObligation(
  member: {
    status: "ACTIVE" | "INACTIVE" | "LEFT";
    obligationStartYear: number;
    obligationStartMonth: number;
    statusEffectiveDate?: Date | null;
  },
  targetYear: number,
  targetMonth: number,
): boolean {
  const startIndex = member.obligationStartYear * 12 + member.obligationStartMonth - 1;
  const targetIndex = targetYear * 12 + targetMonth - 1;
  if (startIndex > targetIndex) {
    return false;
  }

  if (member.status === "ACTIVE") {
    return true;
  }

  const targetMonthStart = new Date(Date.UTC(targetYear, targetMonth - 1, 1));
  return Boolean(
    member.statusEffectiveDate && member.statusEffectiveDate.getTime() > targetMonthStart.getTime(),
  );
}

function assertActiveAdmin(auth: AuthenticatedContext): void {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }
}

function validateTargetMonth(year: number, month: number): void {
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "targetYear is outside the supported range");
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "targetMonth must be between 1 and 12");
  }
}

function validateTargets(targets: ContributionTargetInput[]): void {
  const seenMonths = new Set<string>();
  const seenPriority = new Set<number>();
  for (const target of targets) {
    validateTargetMonth(target.targetYear, target.targetMonth);
    if (!Number.isInteger(target.priorityOrder) || target.priorityOrder < 1) {
      throw new AppHttpError(400, "VALIDATION_ERROR", "priorityOrder must be a positive integer");
    }
    const monthKey = `${target.targetYear}-${target.targetMonth}`;
    if (seenMonths.has(monthKey)) {
      throw new AppHttpError(400, "VALIDATION_ERROR", "A target month can only appear once");
    }
    if (seenPriority.has(target.priorityOrder)) {
      throw new AppHttpError(400, "VALIDATION_ERROR", "Target priorityOrder values must be unique");
    }
    seenMonths.add(monthKey);
    seenPriority.add(target.priorityOrder);
  }
}

async function resolveMemberId(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  requestedMemberId?: string,
): Promise<string> {
  if (auth.user.role === "ADMIN") {
    if (!requestedMemberId) {
      throw new AppHttpError(400, "VALIDATION_ERROR", "memberId is required for admin actions");
    }
    const member = await prisma.member.findUnique({
      where: { id: requestedMemberId },
      select: { id: true, status: true },
    });
    if (!member || member.status !== "ACTIVE") {
      throw new AppHttpError(404, "MEMBER_NOT_FOUND", "Active member was not found");
    }
    return member.id;
  }

  const memberId = await getMemberIdForUser(prisma, auth.user.id);
  if (!memberId) {
    throw new AppHttpError(403, "MEMBER_PROFILE_REQUIRED", "Member profile is required");
  }
  return memberId;
}

async function updateObligationAfterAllocation(
  tx: Prisma.TransactionClient,
  obligationId: string,
  allocatedAmount: Prisma.Decimal,
) {
  const obligation = await tx.contributionObligation.findUnique({
    where: { id: obligationId },
    select: { amountDue: true, amountPaid: true },
  });
  if (!obligation) {
    throw new AppHttpError(404, "OBLIGATION_NOT_FOUND", "Contribution obligation not found");
  }

  const amountPaid = new Prisma.Decimal(obligation.amountPaid.toString()).plus(allocatedAmount);
  const amountDue = new Prisma.Decimal(obligation.amountDue.toString());
  await tx.contributionObligation.update({
    where: { id: obligationId },
    data: {
      amountPaid,
      status: getObligationStatus(amountDue, amountPaid),
    },
  });
}

async function allocateToObligation(
  tx: Prisma.TransactionClient,
  input: {
    memberId: string;
    obligationId: string;
    amount: Prisma.Decimal;
    paymentId?: string;
    creditId?: string;
  },
): Promise<Prisma.Decimal> {
  const obligation = await tx.contributionObligation.findUnique({
    where: { id: input.obligationId },
    select: { id: true, amountDue: true, amountPaid: true },
  });
  if (!obligation) {
    throw new AppHttpError(404, "OBLIGATION_NOT_FOUND", "Contribution obligation not found");
  }

  const amountDue = new Prisma.Decimal(obligation.amountDue.toString());
  const amountPaid = new Prisma.Decimal(obligation.amountPaid.toString());
  const remainingDue = amountDue.minus(amountPaid);
  const allocatedAmount = Prisma.Decimal.min(input.amount, remainingDue);
  if (allocatedAmount.isZero() || allocatedAmount.isNegative()) {
    return BDT_ZERO;
  }

  if (input.paymentId) {
    await tx.contributionAllocation.create({
      data: {
        memberId: input.memberId,
        contributionPaymentId: input.paymentId,
        obligationId: input.obligationId,
        amount: allocatedAmount,
      },
    });
  } else if (input.creditId) {
    await tx.contributionCreditAllocation.create({
      data: {
        memberId: input.memberId,
        creditId: input.creditId,
        obligationId: input.obligationId,
        amount: allocatedAmount,
      },
    });
  } else {
    throw new AppHttpError(500, "ALLOCATION_SOURCE_MISSING", "Allocation source is missing");
  }

  await updateObligationAfterAllocation(tx, input.obligationId, allocatedAmount);
  return allocatedAmount;
}

async function applyUntargetedPaymentAmount(
  tx: Prisma.TransactionClient,
  memberId: string,
  paymentId: string,
  amount: Prisma.Decimal,
): Promise<Prisma.Decimal> {
  let remaining = amount;
  const obligations = await tx.contributionObligation.findMany({
    where: {
      memberId,
      status: { in: ["PENDING", "PARTIALLY_PAID"] },
    },
    orderBy: [{ obligationYear: "asc" }, { obligationMonth: "asc" }],
  });

  for (const obligation of obligations) {
    if (remaining.isZero()) break;
    const allocated = await allocateToObligation(tx, {
      memberId,
      obligationId: obligation.id,
      amount: remaining,
      paymentId,
    });
    remaining = remaining.minus(allocated);
  }

  return remaining;
}

export async function applyAvailableContributionCredits(
  tx: Prisma.TransactionClient,
  memberId: string,
): Promise<void> {
  const credits = await tx.contributionCredit.findMany({
    where: {
      memberId,
      isReversed: false,
      remainingAmount: { gt: 0 },
    },
    include: {
      targets: {
        orderBy: { priorityOrder: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  for (const credit of credits) {
    let remaining = new Prisma.Decimal(credit.remainingAmount.toString());
    if (credit.targets.length > 0) {
      for (const target of credit.targets) {
        if (remaining.isZero()) break;
        const obligation = await tx.contributionObligation.findUnique({
          where: {
            memberId_obligationYear_obligationMonth: {
              memberId,
              obligationYear: target.targetYear,
              obligationMonth: target.targetMonth,
            },
          },
          select: { id: true },
        });
        if (!obligation) continue;

        const allocated = await allocateToObligation(tx, {
          memberId,
          obligationId: obligation.id,
          amount: remaining,
          creditId: credit.id,
        });
        remaining = remaining.minus(allocated);
      }
    } else {
      const obligations = await tx.contributionObligation.findMany({
        where: {
          memberId,
          status: { in: ["PENDING", "PARTIALLY_PAID"] },
        },
        orderBy: [{ obligationYear: "asc" }, { obligationMonth: "asc" }],
      });
      for (const obligation of obligations) {
        if (remaining.isZero()) break;
        const allocated = await allocateToObligation(tx, {
          memberId,
          obligationId: obligation.id,
          amount: remaining,
          creditId: credit.id,
        });
        remaining = remaining.minus(allocated);
      }
    }

    await tx.contributionCredit.update({
      where: { id: credit.id },
      data: { remainingAmount: remaining },
    });
  }
}

export async function generateMonthlyObligations(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: { targetYear: number; targetMonth: number; requestId: string },
) {
  assertActiveAdmin(auth);
  validateTargetMonth(input.targetYear, input.targetMonth);

  return prisma.$transaction(async (tx) => {
    const config = await resolveContributionConfigAt(tx, input.targetYear, input.targetMonth);
    const monthlyRate = parseMoney(config.monthlyRate, {
      allowZero: false,
      fieldName: "monthlyRate",
    });

    const targetMonthStart = new Date(Date.UTC(input.targetYear, input.targetMonth - 1, 1));
    const activeMembers = await tx.member.findMany({
      where: {
        AND: [
          {
            OR: [
              { status: "ACTIVE" },
              {
                status: { in: ["INACTIVE", "LEFT"] },
                statusEffectiveDate: { gt: targetMonthStart },
              },
            ],
          },
          {
            OR: [
              { obligationStartYear: { lt: input.targetYear } },
              {
                obligationStartYear: input.targetYear,
                obligationStartMonth: { lte: input.targetMonth },
              },
            ],
          },
        ],
      },
      select: { id: true },
    });

    const created = await tx.contributionObligation.createMany({
      data: activeMembers.map((member) => ({
        memberId: member.id,
        obligationYear: input.targetYear,
        obligationMonth: input.targetMonth,
        amountDue: monthlyRate,
        amountPaid: BDT_ZERO,
        status: "PENDING",
      })),
      skipDuplicates: true,
    });

    for (const member of activeMembers) {
      await applyAvailableContributionCredits(tx, member.id);
    }

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "CONTRIBUTION_OBLIGATIONS_GENERATED",
      entityType: "ContributionObligation",
      requestId: input.requestId,
      metadata: {
        targetYear: input.targetYear,
        targetMonth: input.targetMonth,
        monthlyRate: formatMoney(monthlyRate),
        designatedFundId: config.designatedFundId,
        eligibleMembers: activeMembers.length,
        createdCount: created.count,
      },
    });

    return {
      targetYear: input.targetYear,
      targetMonth: input.targetMonth,
      monthlyRate: formatMoney(monthlyRate),
      designatedFundId: config.designatedFundId,
      eligibleMembers: activeMembers.length,
      createdCount: created.count,
    };
  });
}

export async function listContributionObligations(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  options: { memberId?: string; limit?: number } = {},
) {
  let memberId: string | undefined;
  if (auth.user.role === "ADMIN") {
    memberId = options.memberId;
  } else {
    memberId = (await getMemberIdForUser(prisma, auth.user.id)) ?? undefined;
    if (!memberId) {
      throw new AppHttpError(403, "MEMBER_PROFILE_REQUIRED", "Member profile is required");
    }
  }

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const items = await prisma.contributionObligation.findMany({
    where: memberId ? { memberId } : undefined,
    take: limit,
    orderBy: [{ obligationYear: "desc" }, { obligationMonth: "desc" }],
    include: {
      member: {
        select: { membershipId: true, fullName: true },
      },
    },
  });

  return {
    items: items.map((item) => ({
      id: item.id,
      memberId: item.memberId,
      membershipId: item.member.membershipId,
      memberName: item.member.fullName,
      obligationYear: item.obligationYear,
      obligationMonth: item.obligationMonth,
      amountDue: formatMoney(item.amountDue),
      amountPaid: formatMoney(item.amountPaid),
      status: item.status,
      generatedAt: item.generatedAt,
    })),
  };
}

export async function recordContributionPayment(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    memberId?: string;
    method: "CASH" | "BANK_TRANSFER" | "MFS_OFFLINE";
    amount: string | number;
    offlineReference?: string | null;
    proofFileId?: string | null;
    targets?: ContributionTargetInput[];
    requestId: string;
  },
) {
  const memberId = await resolveMemberId(prisma, auth, input.memberId);
  const amount = parseMoney(input.amount, { allowZero: false, fieldName: "amount" });
  const targets = input.targets ?? [];
  validateTargets(targets);

  if (input.method === "BANK_TRANSFER" || input.method === "MFS_OFFLINE") {
    if (!input.offlineReference?.trim()) {
      throw new AppHttpError(
        400,
        "VALIDATION_ERROR",
        "offlineReference is required for bank/MFS payments",
      );
    }
    if (!input.proofFileId) {
      throw new AppHttpError(
        400,
        "VALIDATION_ERROR",
        "proofFileId is required for bank/MFS payments",
      );
    }
  }

  const now = new Date();
  const dhakaToday = getDhakaTodayDateString(now);
  const [yearText, monthText] = dhakaToday.split("-");
  const config = await resolveContributionConfigAt(prisma, Number(yearText), Number(monthText));

  return prisma.$transaction(async (tx) => {
    if (input.proofFileId) {
      await requireAvailableEvidenceFile(tx, input.proofFileId, {
        fieldLabel: "Contribution proof file",
      });
    }

    const payment = await tx.contributionPayment.create({
      data: {
        memberId,
        designatedFundId: config.designatedFundId,
        amount,
        method: input.method,
        status: "PENDING",
        offlineReference: input.offlineReference?.trim() || null,
        proofFileId: input.proofFileId ?? null,
        targets:
          targets.length > 0
            ? {
                create: targets
                  .sort((a, b) => a.priorityOrder - b.priorityOrder)
                  .map((target) => ({
                    targetYear: target.targetYear,
                    targetMonth: target.targetMonth,
                    priorityOrder: target.priorityOrder,
                  })),
              }
            : undefined,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "CONTRIBUTION_PAYMENT_RECORDED",
      entityType: "ContributionPayment",
      entityId: payment.id,
      requestId: input.requestId,
      metadata: {
        memberId,
        method: payment.method,
        amount: formatMoney(payment.amount),
        targetCount: targets.length,
      },
    });

    return {
      id: payment.id,
      memberId,
      designatedFundId: payment.designatedFundId,
      amount: formatMoney(payment.amount),
      method: payment.method,
      status: payment.status,
      offlineReference: payment.offlineReference,
      proofFileId: payment.proofFileId,
      targetCount: targets.length,
      createdAt: payment.createdAt,
    };
  });
}

export async function verifyContributionPayment(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    paymentId: string;
    challengeId?: string | null;
    requestId: string;
  },
) {
  assertActiveAdmin(auth);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const payment = await tx.contributionPayment.findUnique({
      where: { id: input.paymentId },
      include: {
        targets: { orderBy: { priorityOrder: "asc" } },
        member: { select: { id: true } },
      },
    });
    if (!payment) {
      throw new AppHttpError(404, "PAYMENT_NOT_FOUND", "Contribution payment not found");
    }
    if (payment.status !== "PENDING") {
      throw new AppHttpError(
        409,
        "PAYMENT_NOT_PENDING",
        `Only PENDING payments can be verified (current: ${payment.status})`,
      );
    }

    const amount = new Prisma.Decimal(payment.amount.toString());
    if (amount.greaterThan("5000.00")) {
      if (!input.challengeId) {
        throw new AppHttpError(
          403,
          "FRESH_OTP_REQUIRED",
          "Fresh OTP is required to verify an offline contribution above BDT 5,000",
        );
      }
      await consumeActionBoundFreshOtp(tx, {
        userId: auth.user.id,
        sessionId: auth.session.id,
        challengeId: input.challengeId,
        sensitiveAction: "RECEIPT_OR_OFFLINE_OVERRIDE",
        actionResourceId: payment.id,
        now,
      });
    }

    if (payment.proofFileId) {
      await requireAvailableEvidenceFile(tx, payment.proofFileId, {
        fieldLabel: "Contribution proof file",
      });
    }

    const updated = await tx.contributionPayment.update({
      where: { id: payment.id },
      data: {
        status: "VERIFIED",
        verifiedByUserId: auth.user.id,
        verifiedAt: now,
      },
    });

    let paymentRemaining = amount;
    const futureTargets: Array<{
      targetYear: number;
      targetMonth: number;
      priorityOrder: number;
    }> = [];
    let reservedAmount = BDT_ZERO;

    for (const target of payment.targets) {
      if (paymentRemaining.isZero()) break;
      const obligation = await tx.contributionObligation.findUnique({
        where: {
          memberId_obligationYear_obligationMonth: {
            memberId: payment.memberId,
            obligationYear: target.targetYear,
            obligationMonth: target.targetMonth,
          },
        },
        select: { id: true },
      });

      if (obligation) {
        const allocated = await allocateToObligation(tx, {
          memberId: payment.memberId,
          obligationId: obligation.id,
          amount: paymentRemaining,
          paymentId: payment.id,
        });
        paymentRemaining = paymentRemaining.minus(allocated);
      } else {
        const config = await resolveContributionConfigAt(tx, target.targetYear, target.targetMonth);
        const targetDue = parseMoney(config.monthlyRate, {
          allowZero: false,
          fieldName: "monthlyRate",
        });
        const reserve = Prisma.Decimal.min(paymentRemaining, targetDue);
        if (!reserve.isZero()) {
          reservedAmount = reservedAmount.plus(reserve);
          futureTargets.push({
            targetYear: target.targetYear,
            targetMonth: target.targetMonth,
            priorityOrder: target.priorityOrder,
          });
          paymentRemaining = paymentRemaining.minus(reserve);
        }
      }
    }

    const untargetedRemainder = await applyUntargetedPaymentAmount(
      tx,
      payment.memberId,
      payment.id,
      paymentRemaining,
    );
    paymentRemaining = untargetedRemainder;

    if (reservedAmount.greaterThan(BDT_ZERO)) {
      await tx.contributionCredit.create({
        data: {
          memberId: payment.memberId,
          sourcePaymentId: payment.id,
          originalAmount: reservedAmount,
          remainingAmount: reservedAmount,
          targets: {
            create: futureTargets,
          },
        },
      });
    }

    if (paymentRemaining.greaterThan(BDT_ZERO)) {
      await tx.contributionCredit.create({
        data: {
          memberId: payment.memberId,
          sourcePaymentId: payment.id,
          originalAmount: paymentRemaining,
          remainingAmount: paymentRemaining,
        },
      });
    }

    const ledgerTransaction = await tx.ledgerTransaction.create({
      data: {
        txType: "CONTRIBUTION",
        description: `Verified contribution payment ${payment.id}`,
        contributionPaymentId: payment.id,
      },
    });
    await tx.ledgerEntry.create({
      data: {
        transactionId: ledgerTransaction.id,
        fundId: payment.designatedFundId,
        direction: "CREDIT",
        amount,
      },
    });

    const dhakaYear = Number(getDhakaTodayDateString(now).slice(0, 4));
    const receiptSequence = await tx.$queryRaw<Array<{ next: string }>>`
      SELECT nextval('receipt_number_seq')::text AS next
    `;
    const receiptNumber = `KWOMS-${dhakaYear}-${receiptSequence[0]!.next.padStart(6, "0")}`;
    const receipt = await tx.receipt.create({
      data: {
        receiptNumber,
        sourceType: "CONTRIBUTION_PAYMENT",
        contributionPaymentId: payment.id,
        status: "ACTIVE",
        amount,
        issuedByUserId: auth.user.id,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "CONTRIBUTION_PAYMENT_VERIFIED",
      entityType: "ContributionPayment",
      entityId: payment.id,
      requestId: input.requestId,
      metadata: {
        memberId: payment.memberId,
        amount: formatMoney(amount),
        reservedAmount: formatMoney(reservedAmount),
        untargetedRemainder: formatMoney(paymentRemaining),
        ledgerTransactionId: ledgerTransaction.id,
        receiptId: receipt.id,
        receiptNumber,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      amount: formatMoney(updated.amount),
      verifiedAt: updated.verifiedAt,
      reservedAmount: formatMoney(reservedAmount),
      untargetedRemainder: formatMoney(paymentRemaining),
      ledgerTransactionId: ledgerTransaction.id,
      receiptId: receipt.id,
      receiptNumber,
    };
  });
}

export async function listContributionPayments(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  options: { memberId?: string; limit?: number } = {},
) {
  let memberId: string | undefined;
  if (auth.user.role === "ADMIN") {
    memberId = options.memberId;
  } else {
    memberId = (await getMemberIdForUser(prisma, auth.user.id)) ?? undefined;
    if (!memberId) {
      throw new AppHttpError(403, "MEMBER_PROFILE_REQUIRED", "Member profile is required");
    }
  }

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const items = await prisma.contributionPayment.findMany({
    where: memberId ? { memberId } : undefined,
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      member: { select: { membershipId: true, fullName: true } },
      targets: { orderBy: { priorityOrder: "asc" } },
      receipts: {
        where: { status: "ACTIVE" },
        select: { id: true, receiptNumber: true },
        take: 1,
      },
    },
  });

  return {
    items: items.map((item) => ({
      id: item.id,
      memberId: item.memberId,
      membershipId: item.member.membershipId,
      memberName: item.member.fullName,
      designatedFundId: item.designatedFundId,
      amount: formatMoney(item.amount),
      method: item.method,
      status: item.status,
      offlineReference: item.offlineReference,
      proofFileId: item.proofFileId,
      verifiedAt: item.verifiedAt,
      rejectionReason: item.rejectionReason,
      targets: item.targets.map((target) => ({
        targetYear: target.targetYear,
        targetMonth: target.targetMonth,
        priorityOrder: target.priorityOrder,
      })),
      activeReceipt: item.receipts[0] ?? null,
      createdAt: item.createdAt,
    })),
  };
}
