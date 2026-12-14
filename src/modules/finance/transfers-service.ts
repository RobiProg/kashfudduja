import "server-only";

import type { PrismaClient } from "@/generated/prisma";
import { parseIsoCalendarDate } from "@/lib/dates/dhaka";
import { formatMoney, parseMoney } from "@/lib/finance/money";
import { AppHttpError } from "@/lib/http/responses";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";
import type { AuthenticatedContext } from "@/modules/auth/session-service";
import { computeFundBalance, lockFundsInOrder } from "@/modules/finance/ledger-balance";

export async function listFundTransfers(prisma: PrismaClient, limit = 50) {
  const rows = await prisma.fundTransfer.findMany({
    take: Math.min(Math.max(limit, 1), 100),
    orderBy: [{ createdAt: "desc" }],
    include: {
      sourceFund: { select: { id: true, code: true, name: true } },
      destinationFund: { select: { id: true, code: true, name: true } },
      ledgerTransaction: { select: { id: true } },
    },
  });

  return {
    items: rows.map((row) => ({
      id: row.id,
      sourceFund: row.sourceFund,
      destinationFund: row.destinationFund,
      amount: formatMoney(row.amount),
      reason: row.reason,
      transferDate: row.transferDate,
      ledgerTransactionId: row.ledgerTransaction?.id ?? null,
      createdAt: row.createdAt,
    })),
  };
}

/**
 * Executes an atomic inter-fund transfer between eligible non-Zakat permanent funds (`BR-44`, `FR-12-03`).
 * Requires fresh OTP `FUND_TRANSFER_EXECUTE`, locks both fund rows in deterministic UUID order,
 * checks non-negative source balance, and posts linked DEBIT + CREDIT ledger entries atomically.
 */
export async function executeFundTransfer(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    sourceFundId: string;
    destinationFundId: string;
    challengeId: string;
    amount: string | number;
    transferDate: string;
    reason: string;
    requestId: string;
  },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  if (input.sourceFundId === input.destinationFundId) {
    throw new AppHttpError(
      400,
      "SELF_TRANSFER_DISALLOWED",
      "Source and destination funds must be distinct",
    );
  }

  const trimmedReason = input.reason.trim();
  if (!trimmedReason) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "Transfer reason is required");
  }

  const amount = parseMoney(input.amount, { allowZero: false, fieldName: "amount" });
  const transferDate = parseIsoCalendarDate(input.transferDate, "transferDate");
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    await consumeActionBoundFreshOtp(tx, {
      userId: auth.user.id,
      sessionId: auth.session.id,
      challengeId: input.challengeId,
      sensitiveAction: "FUND_TRANSFER_EXECUTE",
      now,
    });

    await lockFundsInOrder(tx, [input.sourceFundId, input.destinationFundId]);

    const [sourceFund, destinationFund] = await Promise.all([
      tx.fund.findUnique({ where: { id: input.sourceFundId } }),
      tx.fund.findUnique({ where: { id: input.destinationFundId } }),
    ]);

    if (!sourceFund || !destinationFund) {
      throw new AppHttpError(404, "FUND_NOT_FOUND", "Source or destination fund was not found");
    }
    if (sourceFund.status !== "ACTIVE" || destinationFund.status !== "ACTIVE") {
      throw new AppHttpError(409, "FUND_INACTIVE", "Both funds must be ACTIVE for transfers");
    }
    if (sourceFund.isZakat || destinationFund.isZakat) {
      throw new AppHttpError(
        422,
        "ZAKAT_TRANSFER_PROHIBITED",
        "Zakat funds cannot participate in inter-fund transfers (BR-44)",
      );
    }

    const sourceBalance = await computeFundBalance(tx, sourceFund.id);
    if (sourceBalance.balance.lessThan(amount)) {
      throw new AppHttpError(
        422,
        "INSUFFICIENT_FUND_BALANCE",
        `Insufficient source fund balance (${formatMoney(sourceBalance.balance)} BDT) for transfer`,
      );
    }

    const transfer = await tx.fundTransfer.create({
      data: {
        sourceFundId: sourceFund.id,
        destinationFundId: destinationFund.id,
        amount,
        reason: trimmedReason,
        transferDate,
        recordedByUserId: auth.user.id,
      },
    });

    const ledgerTx = await tx.ledgerTransaction.create({
      data: {
        txType: "TRANSFER",
        description: `Transfer ${sourceFund.name} -> ${destinationFund.name}: ${trimmedReason}`,
        fundTransferId: transfer.id,
      },
    });

    await tx.ledgerEntry.createMany({
      data: [
        {
          transactionId: ledgerTx.id,
          fundId: sourceFund.id,
          direction: "DEBIT",
          amount,
        },
        {
          transactionId: ledgerTx.id,
          fundId: destinationFund.id,
          direction: "CREDIT",
          amount,
        },
      ],
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "FUND_TRANSFER_EXECUTED",
      entityType: "FundTransfer",
      entityId: transfer.id,
      requestId: input.requestId,
      metadata: {
        sourceFundId: sourceFund.id,
        destinationFundId: destinationFund.id,
        amount: formatMoney(amount),
        ledgerTransactionId: ledgerTx.id,
      },
    });

    return {
      id: transfer.id,
      sourceFundId: sourceFund.id,
      destinationFundId: destinationFund.id,
      amount: formatMoney(transfer.amount),
      reason: transfer.reason,
      transferDate: transfer.transferDate,
      ledgerTransactionId: ledgerTx.id,
      createdAt: transfer.createdAt,
    };
  });
}
