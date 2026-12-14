import "server-only";

import { ExpenseCategory, ExpenseStatus, Prisma, type PrismaClient } from "@/generated/prisma";
import {
  formatIsoCalendarDate,
  getDhakaTodayDateString,
  parseIsoCalendarDate,
  shiftCalendarDays,
} from "@/lib/dates/dhaka";
import { BDT_COMMITTEE_THRESHOLD, BDT_ZERO, formatMoney, parseMoney } from "@/lib/finance/money";
import { AppHttpError } from "@/lib/http/responses";
import { requireAvailableEvidenceFile } from "@/lib/storage/files";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";
import type { AuthenticatedContext } from "@/modules/auth/session-service";
import { computeFundBalance, lockFundsInOrder } from "@/modules/finance/ledger-balance";

export interface ExpenseDto {
  id: string;
  fundId: string;
  fundName: string;
  campaignId: string | null;
  campaignTitle: string | null;
  category: ExpenseCategory;
  description: string;
  expenseDate: Date;
  amount: string;
  status: ExpenseStatus;
  requiresCommitteeApproval: boolean;
  committeeApprovalRef: string | null;
  committeeApprovalDate: Date | null;
  approvalEvidenceFileId?: string | null;
  proofFileId?: string | null;
  isNegativeBalanceOverride: boolean;
  negativeOverrideReason: string | null;
  confirmedAt: Date | null;
  createdAt: Date;
}

async function checkPol06AntiSplitting(
  tx: Prisma.TransactionClient,
  fundId: string,
  expenseDate: Date,
  amount: Prisma.Decimal,
  excludeExpenseId?: string,
): Promise<{ exceedsThreshold: boolean; maxWindowTotal: Prisma.Decimal }> {
  const minDate = shiftCalendarDays(expenseDate, -6);
  const maxDate = shiftCalendarDays(expenseDate, 6);

  const candidates = await tx.$queryRaw<Array<{ expense_date: Date; amount: string }>>`
    SELECT e."expense_date", e."amount"::text AS amount
    FROM "expenses" e
    WHERE e."fund_id" = ${fundId}::uuid
      ${excludeExpenseId ? Prisma.sql`AND e."id" <> ${excludeExpenseId}::uuid` : Prisma.empty}
      AND e."status" IN ('PENDING'::"ExpenseStatus", 'CONFIRMED'::"ExpenseStatus")
      AND e."category" IN ('OPERATIONAL'::"ExpenseCategory", 'OTHER'::"ExpenseCategory")
      AND e."requires_committee_approval" = false
      AND e."expense_date" BETWEEN ${minDate}::date AND ${maxDate}::date
      AND NOT EXISTS (
        SELECT 1
        FROM "ledger_transactions" lt
        JOIN "ledger_adjustments" la ON la."reverses_transaction_id" = lt."id"
        WHERE lt."expense_id" = e."id"
      )
  `;

  let maxWindowTotal = amount;
  for (let offset = 0; offset <= 6; offset += 1) {
    const windowStart = formatIsoCalendarDate(shiftCalendarDays(expenseDate, -offset));
    const windowEnd = formatIsoCalendarDate(shiftCalendarDays(expenseDate, 6 - offset));

    let windowSum = amount;
    for (const item of candidates) {
      const itemDate = formatIsoCalendarDate(item.expense_date);
      if (itemDate >= windowStart && itemDate <= windowEnd) {
        windowSum = windowSum.plus(new Prisma.Decimal(item.amount));
      }
    }

    if (windowSum.greaterThan(maxWindowTotal)) {
      maxWindowTotal = windowSum;
    }
  }

  return {
    exceedsThreshold: maxWindowTotal.greaterThan(BDT_COMMITTEE_THRESHOLD),
    maxWindowTotal,
  };
}

export async function listExpenses(
  prisma: PrismaClient,
  options: {
    viewerRole: "MEMBER" | "ADMIN";
    fundId?: string;
    status?: ExpenseStatus;
    limit?: number;
  },
): Promise<{ items: ExpenseDto[] }> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const rows = await prisma.expense.findMany({
    where: {
      ...(options.fundId ? { fundId: options.fundId } : {}),
      ...(options.status ? { status: options.status } : {}),
      ...(options.viewerRole === "MEMBER" ? { status: "CONFIRMED" } : {}),
    },
    take: limit,
    orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
    include: {
      fund: { select: { name: true } },
      campaign: { select: { title: true } },
    },
  });

  return {
    items: rows.map((row) => {
      const isAssistance = row.category === "BENEFICIARY_ASSISTANCE";
      const isMemberView = options.viewerRole === "MEMBER";

      return {
        id: row.id,
        fundId: row.fundId,
        fundName: row.fund.name,
        campaignId: row.campaignId,
        campaignTitle: row.campaign?.title ?? null,
        category: row.category,
        description:
          isMemberView && isAssistance
            ? "Committee-approved beneficiary assistance (identity redacted)"
            : row.description,
        expenseDate: row.expenseDate,
        amount: formatMoney(row.amount),
        status: row.status,
        requiresCommitteeApproval: row.requiresCommitteeApproval,
        committeeApprovalRef: row.committeeApprovalRef,
        committeeApprovalDate: row.committeeApprovalDate,
        ...(isMemberView
          ? {}
          : {
              approvalEvidenceFileId: row.approvalEvidenceFileId,
              proofFileId: row.proofFileId,
            }),
        isNegativeBalanceOverride: row.isNegativeBalanceOverride,
        negativeOverrideReason: isMemberView ? null : row.negativeOverrideReason,
        confirmedAt: row.confirmedAt,
        createdAt: row.createdAt,
      };
    }),
  };
}

export interface CreateExpenseInput {
  fundId: string;
  campaignId?: string | null;
  category: "OPERATIONAL" | "OTHER";
  description: string;
  expenseDate: string;
  amount: string | number;
  confirmImmediately?: boolean;
  requiresCommitteeApproval?: boolean;
  committeeApprovalRef?: string | null;
  committeeApprovalDate?: string | null;
  approvalEvidenceFileId?: string | null;
  proofFileId?: string | null;
  isNegativeBalanceOverride?: boolean;
  negativeOverrideReason?: string | null;
  challengeId?: string | null;
  requestId: string;
}

/**
 * Records a `PENDING` or `CONFIRMED` operational/other expense (`FR-11-01..10`, `POL-05`, `POL-06`).
 * Evaluates 7-day `Asia/Dhaka` fund-level anti-splitting under `FOR UPDATE` on `funds` and
 * requires action-bound fresh OTP on confirmed committee-approved or negative-override expenses.
 */
export async function createExpense(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: CreateExpenseInput,
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  const trimmedDescription = input.description.trim();
  if (!trimmedDescription) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "Expense description is required");
  }

  const amount = parseMoney(input.amount, { allowZero: false, fieldName: "amount" });
  const expenseDate = parseIsoCalendarDate(input.expenseDate, "expenseDate");
  const isNegativeOverride = Boolean(input.isNegativeBalanceOverride);
  const confirmImmediately = Boolean(input.confirmImmediately);
  const now = new Date();
  const isBackdated = input.expenseDate < getDhakaTodayDateString(now);

  return prisma.$transaction(async (tx) => {
    await lockFundsInOrder(tx, [input.fundId]);

    const fund = await tx.fund.findUnique({
      where: { id: input.fundId },
      select: { id: true, name: true, status: true },
    });
    if (!fund) {
      throw new AppHttpError(404, "FUND_NOT_FOUND", "Permanent fund was not found");
    }
    if (fund.status !== "ACTIVE") {
      throw new AppHttpError(409, "FUND_INACTIVE", "Expenses require an ACTIVE fund");
    }

    if (input.campaignId) {
      const campaign = await tx.campaign.findUnique({
        where: { id: input.campaignId },
        select: { id: true, fundId: true },
      });
      if (!campaign) {
        throw new AppHttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign was not found");
      }
      if (campaign.fundId !== fund.id) {
        throw new AppHttpError(
          422,
          "CAMPAIGN_FUND_MISMATCH",
          "Campaign-linked expense fundId must match campaign.fundId (FR-10-08)",
        );
      }
    }

    if (input.proofFileId) {
      await requireAvailableEvidenceFile(tx, input.proofFileId, {
        fieldLabel: "Expense proof file",
      });
    }

    const antiSplit = !input.requiresCommitteeApproval
      ? await checkPol06AntiSplitting(tx, fund.id, expenseDate, amount)
      : { exceedsThreshold: false, maxWindowTotal: BDT_ZERO };

    const exceedsSingleCap = amount.greaterThan(BDT_COMMITTEE_THRESHOLD);
    const needsCommittee = exceedsSingleCap || isNegativeOverride || antiSplit.exceedsThreshold;
    const requiresCommitteeApproval = Boolean(input.requiresCommitteeApproval);

    if (needsCommittee && !requiresCommitteeApproval) {
      if (antiSplit.exceedsThreshold && !exceedsSingleCap && !isNegativeOverride) {
        throw new AppHttpError(
          422,
          "ANTI_SPLITTING_APPROVAL_REQUIRED",
          `7-day Asia/Dhaka fund total (${formatMoney(antiSplit.maxWindowTotal)} BDT) exceeds BDT 5,000.00; committee approval and evidence are required (POL-06)`,
        );
      }
      throw new AppHttpError(
        422,
        "COMMITTEE_APPROVAL_REQUIRED",
        "Expenses above BDT 5,000.00 or negative-balance overrides require committee approval",
      );
    }

    let committeeApprovalRef: string | null = null;
    let committeeApprovalDate: Date | null = null;
    let approvalEvidenceFileId: string | null = null;
    let negativeOverrideReason: string | null = null;

    if (requiresCommitteeApproval) {
      committeeApprovalRef = input.committeeApprovalRef?.trim() ?? "";
      if (!committeeApprovalRef) {
        throw new AppHttpError(
          400,
          "VALIDATION_ERROR",
          "committeeApprovalRef is required for committee-approved expenses",
        );
      }
      if (!input.committeeApprovalDate) {
        throw new AppHttpError(
          400,
          "VALIDATION_ERROR",
          "committeeApprovalDate is required for committee-approved expenses",
        );
      }
      committeeApprovalDate = parseIsoCalendarDate(
        input.committeeApprovalDate,
        "committeeApprovalDate",
      );
      if (!input.approvalEvidenceFileId) {
        throw new AppHttpError(
          400,
          "COMMITTEE_EVIDENCE_REQUIRED",
          "Committee approval evidence file is mandatory (POL-05)",
        );
      }
      await requireAvailableEvidenceFile(tx, input.approvalEvidenceFileId, {
        fieldLabel: "Committee approval evidence file",
      });
      approvalEvidenceFileId = input.approvalEvidenceFileId;
    }

    if (isNegativeOverride) {
      negativeOverrideReason = input.negativeOverrideReason?.trim() ?? "";
      if (!negativeOverrideReason) {
        throw new AppHttpError(
          400,
          "VALIDATION_ERROR",
          "negativeOverrideReason is required for negative-balance override",
        );
      }
    }

    if (confirmImmediately) {
      const balanceSnapshot = await computeFundBalance(tx, fund.id);
      if (balanceSnapshot.balance.minus(amount).isNegative() && !isNegativeOverride) {
        throw new AppHttpError(
          422,
          "INSUFFICIENT_FUND_BALANCE",
          `Insufficient fund balance (${formatMoney(balanceSnapshot.balance)} BDT); override requires committee approval and fresh OTP`,
        );
      }

      if (isNegativeOverride || requiresCommitteeApproval) {
        if (!input.challengeId) {
          throw new AppHttpError(
            403,
            "FRESH_OTP_REQUIRED",
            `Fresh OTP verification is required to confirm ${isNegativeOverride ? "negative-balance override" : "committee-approved expense"}`,
          );
        }
        await consumeActionBoundFreshOtp(tx, {
          userId: auth.user.id,
          sessionId: auth.session.id,
          challengeId: input.challengeId,
          sensitiveAction: isNegativeOverride
            ? "EXPENSE_NEGATIVE_BALANCE_OVERRIDE"
            : "EXPENSE_COMMITTEE_CONFIRM",
          now,
        });
      }
    }

    const created = await tx.expense.create({
      data: {
        fundId: fund.id,
        campaignId: input.campaignId ?? null,
        category: input.category,
        description: trimmedDescription,
        expenseDate,
        amount,
        status: confirmImmediately ? "CONFIRMED" : "PENDING",
        requiresCommitteeApproval,
        committeeApprovalRef,
        committeeApprovalDate,
        approvalEvidenceFileId,
        proofFileId: input.proofFileId ?? null,
        isNegativeBalanceOverride: isNegativeOverride,
        negativeOverrideReason,
        recordedByUserId: auth.user.id,
        confirmedAt: confirmImmediately ? now : null,
      },
    });

    let ledgerTransactionId: string | null = null;
    if (confirmImmediately) {
      const ledgerTx = await tx.ledgerTransaction.create({
        data: {
          txType: "EXPENSE",
          description: trimmedDescription,
          expenseId: created.id,
        },
      });
      await tx.ledgerEntry.create({
        data: {
          transactionId: ledgerTx.id,
          fundId: fund.id,
          campaignId: created.campaignId,
          direction: "DEBIT",
          amount,
        },
      });
      ledgerTransactionId = ledgerTx.id;
    }

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: confirmImmediately ? "EXPENSE_CONFIRMED" : "EXPENSE_RECORDED_PENDING",
      entityType: "Expense",
      entityId: created.id,
      requestId: input.requestId,
      metadata: {
        fundId: fund.id,
        campaignId: created.campaignId,
        category: created.category,
        amount: formatMoney(amount),
        requiresCommitteeApproval,
        isNegativeBalanceOverride: isNegativeOverride,
        isBackdated,
        ledgerTransactionId,
      },
    });

    return {
      id: created.id,
      fundId: created.fundId,
      campaignId: created.campaignId,
      category: created.category,
      description: created.description,
      expenseDate: created.expenseDate,
      amount: formatMoney(created.amount),
      status: created.status,
      requiresCommitteeApproval: created.requiresCommitteeApproval,
      isNegativeBalanceOverride: created.isNegativeBalanceOverride,
      ledgerTransactionId,
      createdAt: created.createdAt,
    };
  });
}

/**
 * Confirms an existing `PENDING` expense and posts its `EXPENSE` ledger debit atomically (`FR-11-10`).
 */
export async function confirmPendingExpense(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    expenseId: string;
    challengeId?: string | null;
    requiresCommitteeApproval?: boolean;
    committeeApprovalRef?: string | null;
    committeeApprovalDate?: string | null;
    approvalEvidenceFileId?: string | null;
    isNegativeBalanceOverride?: boolean;
    negativeOverrideReason?: string | null;
    requestId: string;
  },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({
      where: { id: input.expenseId },
    });
    if (!existing) {
      throw new AppHttpError(404, "EXPENSE_NOT_FOUND", "Expense was not found");
    }
    if (existing.status !== "PENDING") {
      throw new AppHttpError(
        409,
        "EXPENSE_NOT_PENDING",
        `Only PENDING expenses can be confirmed (current status: ${existing.status})`,
      );
    }
    if (existing.category === "BENEFICIARY_ASSISTANCE" || existing.category === "GATEWAY_FEE") {
      throw new AppHttpError(
        400,
        "UNSUPPORTED_EXPENSE_CATEGORY",
        `${existing.category} expenses must be confirmed through their dedicated workflow`,
      );
    }

    await lockFundsInOrder(tx, [existing.fundId]);

    const amount = new Prisma.Decimal(existing.amount.toString());
    const requiresCommittee = input.requiresCommitteeApproval ?? existing.requiresCommitteeApproval;
    const isNegativeOverride =
      input.isNegativeBalanceOverride ?? existing.isNegativeBalanceOverride;

    const antiSplit = !requiresCommittee
      ? await checkPol06AntiSplitting(
          tx,
          existing.fundId,
          existing.expenseDate,
          amount,
          existing.id,
        )
      : { exceedsThreshold: false, maxWindowTotal: BDT_ZERO };

    if (
      (amount.greaterThan(BDT_COMMITTEE_THRESHOLD) ||
        isNegativeOverride ||
        antiSplit.exceedsThreshold) &&
      !requiresCommittee
    ) {
      throw new AppHttpError(
        422,
        antiSplit.exceedsThreshold
          ? "ANTI_SPLITTING_APPROVAL_REQUIRED"
          : "COMMITTEE_APPROVAL_REQUIRED",
        antiSplit.exceedsThreshold
          ? `Confirming pushes 7-day Asia/Dhaka fund total (${formatMoney(antiSplit.maxWindowTotal)} BDT) over BDT 5,000.00; committee approval required (POL-06)`
          : "Committee approval is required before confirming this expense",
      );
    }

    let committeeApprovalRef = existing.committeeApprovalRef;
    let committeeApprovalDate = existing.committeeApprovalDate;
    let approvalEvidenceFileId = existing.approvalEvidenceFileId;
    let negativeOverrideReason = existing.negativeOverrideReason;

    if (requiresCommittee) {
      committeeApprovalRef =
        input.committeeApprovalRef?.trim() ?? existing.committeeApprovalRef ?? "";
      committeeApprovalDate = input.committeeApprovalDate
        ? parseIsoCalendarDate(input.committeeApprovalDate, "committeeApprovalDate")
        : existing.committeeApprovalDate;
      approvalEvidenceFileId = input.approvalEvidenceFileId ?? existing.approvalEvidenceFileId;

      if (!committeeApprovalRef || !committeeApprovalDate || !approvalEvidenceFileId) {
        throw new AppHttpError(
          400,
          "COMMITTEE_EVIDENCE_REQUIRED",
          "Committee approval ref, date, and evidence file (POL-05) are required",
        );
      }
      await requireAvailableEvidenceFile(tx, approvalEvidenceFileId, {
        fieldLabel: "Committee approval evidence file",
      });
    }

    if (isNegativeOverride) {
      negativeOverrideReason =
        input.negativeOverrideReason?.trim() ?? existing.negativeOverrideReason ?? "";
      if (!negativeOverrideReason) {
        throw new AppHttpError(
          400,
          "VALIDATION_ERROR",
          "negativeOverrideReason is required for negative-balance override",
        );
      }
    }

    const balanceSnapshot = await computeFundBalance(tx, existing.fundId);
    if (balanceSnapshot.balance.minus(amount).isNegative() && !isNegativeOverride) {
      throw new AppHttpError(
        422,
        "INSUFFICIENT_FUND_BALANCE",
        `Insufficient fund balance (${formatMoney(balanceSnapshot.balance)} BDT)`,
      );
    }

    if (isNegativeOverride || requiresCommittee) {
      if (!input.challengeId) {
        throw new AppHttpError(
          403,
          "FRESH_OTP_REQUIRED",
          "Fresh OTP verification is required to confirm this expense",
        );
      }
      await consumeActionBoundFreshOtp(tx, {
        userId: auth.user.id,
        sessionId: auth.session.id,
        challengeId: input.challengeId,
        sensitiveAction: isNegativeOverride
          ? "EXPENSE_NEGATIVE_BALANCE_OVERRIDE"
          : "EXPENSE_COMMITTEE_CONFIRM",
        actionResourceId: existing.id,
        now,
      });
    }

    const updated = await tx.expense.update({
      where: { id: existing.id },
      data: {
        status: "CONFIRMED",
        requiresCommitteeApproval: requiresCommittee,
        committeeApprovalRef,
        committeeApprovalDate,
        approvalEvidenceFileId,
        isNegativeBalanceOverride: isNegativeOverride,
        negativeOverrideReason,
        confirmedAt: now,
      },
    });

    const ledgerTx = await tx.ledgerTransaction.create({
      data: {
        txType: "EXPENSE",
        description: updated.description,
        expenseId: updated.id,
      },
    });

    await tx.ledgerEntry.create({
      data: {
        transactionId: ledgerTx.id,
        fundId: updated.fundId,
        campaignId: updated.campaignId,
        direction: "DEBIT",
        amount,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "EXPENSE_CONFIRMED",
      entityType: "Expense",
      entityId: updated.id,
      requestId: input.requestId,
      metadata: {
        fundId: updated.fundId,
        amount: formatMoney(amount),
        requiresCommitteeApproval: requiresCommittee,
        isNegativeBalanceOverride: isNegativeOverride,
        ledgerTransactionId: ledgerTx.id,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      amount: formatMoney(updated.amount),
      ledgerTransactionId: ledgerTx.id,
      confirmedAt: updated.confirmedAt,
    };
  });
}

export async function cancelPendingExpense(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: { expenseId: string; reason: string; requestId: string },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({ where: { id: input.expenseId } });
    if (!existing) {
      throw new AppHttpError(404, "EXPENSE_NOT_FOUND", "Expense was not found");
    }
    if (existing.status !== "PENDING") {
      throw new AppHttpError(
        409,
        "EXPENSE_CANNOT_BE_CANCELLED",
        "Confirmed expenses cannot be cancelled; record a LedgerAdjustment reversal instead",
      );
    }

    const updated = await tx.expense.update({
      where: { id: existing.id },
      data: { status: "CANCELLED" },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "EXPENSE_CANCELLED",
      entityType: "Expense",
      entityId: updated.id,
      requestId: input.requestId,
      metadata: { reason: input.reason.trim() },
    });

    return {
      id: updated.id,
      status: updated.status,
    };
  });
}
