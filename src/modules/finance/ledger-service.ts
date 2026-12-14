import "server-only";

import type { LedgerEntryDirection, Prisma, PrismaClient } from "@/generated/prisma";
import { parseIsoCalendarDate } from "@/lib/dates/dhaka";
import { formatMoney, parseMoney } from "@/lib/finance/money";
import { AppHttpError } from "@/lib/http/responses";
import { requireAvailableEvidenceFile } from "@/lib/storage/files";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";
import type { AuthenticatedContext } from "@/modules/auth/session-service";
import { computeFundBalance, lockFundsInOrder } from "@/modules/finance/ledger-balance";

export async function listLedgerEntriesAndTransactions(
  prisma: PrismaClient,
  options: {
    viewerRole: "MEMBER" | "ADMIN";
    fundId?: string;
    campaignId?: string;
    limit?: number;
    cursor?: string;
  },
) {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const where: Prisma.LedgerTransactionWhereInput = {
    ...(options.fundId || options.campaignId
      ? {
          entries: {
            some: {
              ...(options.fundId ? { fundId: options.fundId } : {}),
              ...(options.campaignId ? { campaignId: options.campaignId } : {}),
            },
          },
        }
      : {}),
  };

  const rows = await prisma.ledgerTransaction.findMany({
    where,
    take: limit + 1,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    include: {
      entries: {
        include: {
          fund: { select: { id: true, code: true, name: true } },
          campaign: { select: { id: true, title: true } },
        },
      },
      ledgerAdjustment: {
        select: {
          id: true,
          reason: true,
          adjustmentDate: true,
          reversesTransactionId: true,
          evidenceFileId: true,
        },
      },
    },
  });

  const hasMore = rows.length > limit;
  const pageItems = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? (pageItems[pageItems.length - 1]?.id ?? null) : null;
  const isMemberView = options.viewerRole === "MEMBER";

  return {
    items: pageItems.map((tx) => ({
      id: tx.id,
      txType: tx.txType,
      occurredAt: tx.occurredAt,
      description:
        isMemberView && tx.txType === "ASSISTANCE"
          ? "Committee-approved beneficiary assistance disbursement (redacted)"
          : tx.description,
      entries: tx.entries.map((entry) => ({
        id: entry.id,
        fund: entry.fund,
        campaign: entry.campaign,
        direction: entry.direction,
        amount: formatMoney(entry.amount),
      })),
      ...(tx.ledgerAdjustment
        ? {
            adjustment: {
              id: tx.ledgerAdjustment.id,
              reason: tx.ledgerAdjustment.reason,
              adjustmentDate: tx.ledgerAdjustment.adjustmentDate,
              reversesTransactionId: tx.ledgerAdjustment.reversesTransactionId,
              ...(isMemberView ? {} : { evidenceFileId: tx.ledgerAdjustment.evidenceFileId }),
            },
          }
        : {}),
    })),
    nextCursor,
  };
}

/**
 * Records a formal `LedgerAdjustment` (`AUD-01`, `FR-12-07`, `FR-12-09`) with mandatory
 * `reason`, `LEDGER_ADJUSTMENT_CREATE` fresh OTP (`POL-10`), and atomic `ADJUSTMENT` ledger posting.
 */
export async function createLedgerAdjustment(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    fundId: string;
    campaignId?: string | null;
    direction: LedgerEntryDirection;
    amount: string | number;
    reason: string;
    adjustmentDate: string;
    reversesTransactionId?: string | null;
    evidenceFileId?: string | null;
    challengeId: string;
    requestId: string;
  },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  const trimmedReason = input.reason.trim();
  if (!trimmedReason) {
    throw new AppHttpError(
      400,
      "VALIDATION_ERROR",
      "Ledger adjustment reason is mandatory (AUD-01)",
    );
  }

  const amount = parseMoney(input.amount, { allowZero: false, fieldName: "amount" });
  const adjustmentDate = parseIsoCalendarDate(input.adjustmentDate, "adjustmentDate");
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    await consumeActionBoundFreshOtp(tx, {
      userId: auth.user.id,
      sessionId: auth.session.id,
      challengeId: input.challengeId,
      sensitiveAction: "LEDGER_ADJUSTMENT_CREATE",
      now,
    });

    await lockFundsInOrder(tx, [input.fundId]);

    if (input.campaignId) {
      const campaign = await tx.campaign.findUnique({
        where: { id: input.campaignId },
        select: { id: true, fundId: true },
      });
      if (!campaign) {
        throw new AppHttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign was not found");
      }
      if (campaign.fundId !== input.fundId) {
        throw new AppHttpError(
          422,
          "CAMPAIGN_FUND_MISMATCH",
          "Campaign-linked ledger adjustment must use the campaign's permanent fund",
        );
      }
    }

    if (input.reversesTransactionId) {
      const targetTx = await tx.ledgerTransaction.findUnique({
        where: { id: input.reversesTransactionId },
        select: { id: true, contributionPaymentId: true },
      });
      if (!targetTx) {
        throw new AppHttpError(
          404,
          "TARGET_TRANSACTION_NOT_FOUND",
          "Target LedgerTransaction to reverse was not found",
        );
      }
      if (targetTx.contributionPaymentId) {
        throw new AppHttpError(
          400,
          "USE_CONTRIBUTION_REVERSAL_WORKFLOW",
          "Contribution payment reversals must unwind payment/credit allocations through Milestone 4 contribution reversal",
        );
      }
    }

    if (input.evidenceFileId) {
      await requireAvailableEvidenceFile(tx, input.evidenceFileId, {
        fieldLabel: "Ledger adjustment evidence file",
      });
    }

    if (input.direction === "DEBIT") {
      const balanceSnapshot = await computeFundBalance(tx, input.fundId);
      if (balanceSnapshot.balance.minus(amount).isNegative()) {
        throw new AppHttpError(
          422,
          "INSUFFICIENT_FUND_BALANCE",
          `Debit adjustment exceeds current fund balance (${formatMoney(balanceSnapshot.balance)} BDT)`,
        );
      }
    }

    const adjustment = await tx.ledgerAdjustment.create({
      data: {
        fundId: input.fundId,
        campaignId: input.campaignId ?? null,
        direction: input.direction,
        amount,
        reason: trimmedReason,
        adjustmentDate,
        reversesTransactionId: input.reversesTransactionId ?? null,
        evidenceFileId: input.evidenceFileId ?? null,
        recordedByUserId: auth.user.id,
      },
    });

    const ledgerTx = await tx.ledgerTransaction.create({
      data: {
        txType: "ADJUSTMENT",
        description: trimmedReason,
        ledgerAdjustmentId: adjustment.id,
      },
    });

    await tx.ledgerEntry.create({
      data: {
        transactionId: ledgerTx.id,
        fundId: input.fundId,
        campaignId: input.campaignId ?? null,
        direction: input.direction,
        amount,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "LEDGER_ADJUSTMENT_CREATED",
      entityType: "LedgerAdjustment",
      entityId: adjustment.id,
      requestId: input.requestId,
      metadata: {
        fundId: input.fundId,
        direction: input.direction,
        amount: formatMoney(amount),
        reversesTransactionId: input.reversesTransactionId ?? null,
        hasEvidenceFile: Boolean(adjustment.evidenceFileId),
        ledgerTransactionId: ledgerTx.id,
      },
    });

    return {
      id: adjustment.id,
      fundId: adjustment.fundId,
      direction: adjustment.direction,
      amount: formatMoney(adjustment.amount),
      reason: adjustment.reason,
      adjustmentDate: adjustment.adjustmentDate,
      reversesTransactionId: adjustment.reversesTransactionId,
      ledgerTransactionId: ledgerTx.id,
      createdAt: adjustment.createdAt,
    };
  });
}
