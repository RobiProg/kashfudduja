import "server-only";

import { Prisma, type PrismaClient, ReconciliationStatus } from "@/generated/prisma";
import { parseIsoCalendarDate } from "@/lib/dates/dhaka";
import { BDT_ZERO, formatMoney, parseMoney } from "@/lib/finance/money";
import { AppHttpError } from "@/lib/http/responses";
import { requireAvailableEvidenceFile } from "@/lib/storage/files";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import type { AuthenticatedContext } from "@/modules/auth/session-service";
import { computeFundBalance } from "@/modules/finance/ledger-balance";

export async function listReconciliationsForAdmin(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  limit = 50,
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  const rows = await prisma.reconciliation.findMany({
    take: Math.min(Math.max(limit, 1), 100),
    orderBy: [{ periodEnd: "desc" }, { createdAt: "desc" }],
    include: {
      fund: { select: { id: true, code: true, name: true } },
    },
  });

  return {
    items: rows.map((row) => ({
      id: row.id,
      periodStart: row.periodStart,
      periodEnd: row.periodEnd,
      accountChannel: row.accountChannel,
      fund: row.fund,
      statementBalance: formatMoney(row.statementBalance),
      systemBalance: formatMoney(row.systemBalance),
      differenceAmount: formatMoney(row.differenceAmount),
      status: row.status,
      notes: row.notes,
      evidenceFileId: row.evidenceFileId,
      createdAt: row.createdAt,
    })),
  };
}

/**
 * Records a manual reconciliation comparing an external bank/cash/gateway statement balance
 * against the authoritative ledger balance without mutating historical transactions (`FR-12-11..12`).
 */
export async function createManualReconciliation(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    periodStart: string;
    periodEnd: string;
    accountChannel: string;
    fundId?: string | null;
    statementBalance: string | number;
    status?: ReconciliationStatus;
    notes?: string | null;
    evidenceFileId?: string | null;
    requestId: string;
  },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  const periodStart = parseIsoCalendarDate(input.periodStart, "periodStart");
  const periodEnd = parseIsoCalendarDate(input.periodEnd, "periodEnd");
  if (periodEnd < periodStart) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "periodEnd must be on or after periodStart");
  }

  const accountChannel = input.accountChannel.trim();
  if (!accountChannel) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "accountChannel is required");
  }

  const statementBalance = parseMoney(input.statementBalance, {
    allowZero: true,
    allowNegative: true,
    fieldName: "statementBalance",
  });

  return prisma.$transaction(async (tx) => {
    let systemBalance: Prisma.Decimal;
    if (input.fundId) {
      const fund = await tx.fund.findUnique({
        where: { id: input.fundId },
        select: { id: true },
      });
      if (!fund) {
        throw new AppHttpError(404, "FUND_NOT_FOUND", "Fund was not found");
      }
      systemBalance = (await computeFundBalance(tx, fund.id)).balance;
    } else {
      const rows = await tx.$queryRaw<
        Array<{ total_opening: string; total_credits: string; total_debits: string }>
      >`
        SELECT
          COALESCE((SELECT SUM("amount") FROM "opening_balances"), 0)::text AS total_opening,
          COALESCE((SELECT SUM("amount") FROM "ledger_entries" WHERE "direction" = 'CREDIT'::"LedgerEntryDirection"), 0)::text AS total_credits,
          COALESCE((SELECT SUM("amount") FROM "ledger_entries" WHERE "direction" = 'DEBIT'::"LedgerEntryDirection"), 0)::text AS total_debits
      `;
      const r = rows[0];
      const ob = r ? new Prisma.Decimal(r.total_opening) : BDT_ZERO;
      const cr = r ? new Prisma.Decimal(r.total_credits) : BDT_ZERO;
      const db = r ? new Prisma.Decimal(r.total_debits) : BDT_ZERO;
      systemBalance = ob.plus(cr).minus(db);
    }

    if (input.evidenceFileId) {
      await requireAvailableEvidenceFile(tx, input.evidenceFileId, {
        fieldLabel: "Reconciliation evidence file",
      });
    }

    const differenceAmount = new Prisma.Decimal(statementBalance.minus(systemBalance).toFixed(2));
    const derivedStatus: ReconciliationStatus = differenceAmount.isZero()
      ? "MATCHED"
      : input.status && input.status !== "MATCHED"
        ? input.status
        : "DISCREPANCY";

    const created = await tx.reconciliation.create({
      data: {
        periodStart,
        periodEnd,
        accountChannel,
        fundId: input.fundId ?? null,
        statementBalance,
        systemBalance,
        differenceAmount,
        status: derivedStatus,
        notes: input.notes?.trim() || null,
        evidenceFileId: input.evidenceFileId ?? null,
        recordedByUserId: auth.user.id,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "RECONCILIATION_RECORDED",
      entityType: "Reconciliation",
      entityId: created.id,
      requestId: input.requestId,
      metadata: {
        fundId: created.fundId,
        accountChannel: created.accountChannel,
        statementBalance: formatMoney(created.statementBalance),
        systemBalance: formatMoney(created.systemBalance),
        differenceAmount: formatMoney(created.differenceAmount),
        status: created.status,
      },
    });

    return {
      id: created.id,
      periodStart: created.periodStart,
      periodEnd: created.periodEnd,
      accountChannel: created.accountChannel,
      fundId: created.fundId,
      statementBalance: formatMoney(created.statementBalance),
      systemBalance: formatMoney(created.systemBalance),
      differenceAmount: formatMoney(created.differenceAmount),
      status: created.status,
      notes: created.notes,
      evidenceFileId: created.evidenceFileId,
      createdAt: created.createdAt,
    };
  });
}
