import "server-only";

import { FundStatus, Prisma, type PrismaClient } from "@/generated/prisma";
import { parseIsoCalendarDate } from "@/lib/dates/dhaka";
import { BDT_ZERO, formatMoney, parseMoney } from "@/lib/finance/money";
import { AppHttpError } from "@/lib/http/responses";
import { requireAvailableEvidenceFile } from "@/lib/storage/files";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";
import type { AuthenticatedContext } from "@/modules/auth/session-service";
import { lockFundsInOrder } from "@/modules/finance/ledger-balance";

export interface FundSummaryDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isZakat: boolean;
  status: FundStatus;
  openingBalance: string;
  totalCredits: string;
  totalDebits: string;
  balance: string;
  hasOpeningBalance: boolean;
  createdAt: Date;
}

export async function listFundsWithBalances(
  prisma: PrismaClient,
  options: { includeInactive?: boolean } = {},
): Promise<{ items: FundSummaryDto[] }> {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      code: string;
      name: string;
      description: string | null;
      is_zakat: boolean;
      status: FundStatus;
      created_at: Date;
      opening_amount: string | null;
      has_opening: boolean;
      total_credits: string;
      total_debits: string;
    }>
  >`
    SELECT
      f."id"::text AS id,
      f."code",
      f."name",
      f."description",
      f."is_zakat",
      f."status",
      f."created_at",
      ob."amount"::text AS opening_amount,
      (ob."id" IS NOT NULL) AS has_opening,
      COALESCE(SUM(CASE WHEN le."direction" = 'CREDIT'::"LedgerEntryDirection" THEN le."amount" ELSE 0 END), 0)::text AS total_credits,
      COALESCE(SUM(CASE WHEN le."direction" = 'DEBIT'::"LedgerEntryDirection" THEN le."amount" ELSE 0 END), 0)::text AS total_debits
    FROM "funds" f
    LEFT JOIN "opening_balances" ob ON ob."fund_id" = f."id"
    LEFT JOIN "ledger_entries" le ON le."fund_id" = f."id"
    ${options.includeInactive ? Prisma.empty : Prisma.sql`WHERE f."status" = 'ACTIVE'::"FundStatus"`}
    GROUP BY f."id", ob."id", ob."amount"
    ORDER BY f."is_zakat" ASC, f."created_at" ASC
  `;

  return {
    items: rows.map((row) => {
      const opening = row.opening_amount ? new Prisma.Decimal(row.opening_amount) : BDT_ZERO;
      const credits = new Prisma.Decimal(row.total_credits);
      const debits = new Prisma.Decimal(row.total_debits);
      const balance = opening.plus(credits).minus(debits);
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        description: row.description,
        isZakat: row.is_zakat,
        status: row.status,
        openingBalance: formatMoney(opening),
        totalCredits: formatMoney(credits),
        totalDebits: formatMoney(debits),
        balance: formatMoney(balance),
        hasOpeningBalance: row.has_opening,
        createdAt: row.created_at,
      };
    }),
  };
}

export async function createPermanentFund(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    code: string;
    name: string;
    description?: string | null;
    isZakat?: boolean;
    requestId: string;
  },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  if (!/^[A-Z0-9_-]{2,32}$/.test(code)) {
    throw new AppHttpError(
      400,
      "VALIDATION_ERROR",
      "Fund code must be 2–32 characters (A-Z, 0-9, underscore, or hyphen)",
    );
  }
  if (!name) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "Fund name is required");
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.fund.findFirst({
      where: {
        OR: [{ code }, { name }],
      },
      select: { id: true },
    });
    if (existing) {
      throw new AppHttpError(409, "FUND_ALREADY_EXISTS", "Fund code or name already exists");
    }

    const created = await tx.fund.create({
      data: {
        code,
        name,
        description: input.description?.trim() || null,
        isZakat: Boolean(input.isZakat),
        status: "ACTIVE",
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "FUND_CREATED",
      entityType: "Fund",
      entityId: created.id,
      requestId: input.requestId,
      metadata: {
        code: created.code,
        name: created.name,
        isZakat: created.isZakat,
      },
    });

    return {
      id: created.id,
      code: created.code,
      name: created.name,
      description: created.description,
      isZakat: created.isZakat,
      status: created.status,
      openingBalance: "0.00",
      totalCredits: "0.00",
      totalDebits: "0.00",
      balance: "0.00",
      hasOpeningBalance: false,
      createdAt: created.createdAt,
    };
  });
}

export async function updatePermanentFundStatus(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    fundId: string;
    status: FundStatus;
    requestId: string;
  },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  return prisma.$transaction(async (tx) => {
    await lockFundsInOrder(tx, [input.fundId]);

    const current = await tx.fund.findUnique({
      where: { id: input.fundId },
      select: { id: true, code: true, status: true },
    });
    if (!current) {
      throw new AppHttpError(404, "FUND_NOT_FOUND", "Fund was not found");
    }

    const updated = await tx.fund.update({
      where: { id: input.fundId },
      data: { status: input.status },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "FUND_STATUS_UPDATED",
      entityType: "Fund",
      entityId: updated.id,
      requestId: input.requestId,
      metadata: {
        code: updated.code,
        previousStatus: current.status,
        nextStatus: updated.status,
      },
    });

    return updated;
  });
}

/**
 * Records the documented one-time opening balance for a permanent fund (`FR-12-06`, `BR-49`, `AUD-01`).
 * Requires fresh OTP `OPENING_BALANCE_CREATE` (`POL-10`) and mandatory textual `note` (`AUD-01`).
 */
export async function recordFundOpeningBalance(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    fundId: string;
    challengeId: string;
    amount: string | number;
    effectiveDate: string;
    note: string;
    evidenceFileId?: string | null;
    requestId: string;
  },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  const trimmedNote = input.note.trim();
  if (!trimmedNote) {
    throw new AppHttpError(
      400,
      "VALIDATION_ERROR",
      "Opening balance note/reference is required (AUD-01)",
    );
  }

  const amount = parseMoney(input.amount, { allowZero: true, fieldName: "amount" });
  const effectiveDate = parseIsoCalendarDate(input.effectiveDate, "effectiveDate");
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    await consumeActionBoundFreshOtp(tx, {
      userId: auth.user.id,
      sessionId: auth.session.id,
      challengeId: input.challengeId,
      sensitiveAction: "OPENING_BALANCE_CREATE",
      now,
    });

    await lockFundsInOrder(tx, [input.fundId]);

    const existingOpening = await tx.openingBalance.findUnique({
      where: { fundId: input.fundId },
      select: { id: true },
    });
    if (existingOpening) {
      throw new AppHttpError(
        409,
        "OPENING_BALANCE_EXISTS",
        "Opening balance is already recorded for this fund; use a ledger adjustment to correct history",
      );
    }

    if (input.evidenceFileId) {
      await requireAvailableEvidenceFile(tx, input.evidenceFileId, {
        fieldLabel: "Opening balance evidence file",
      });
    }

    const created = await tx.openingBalance.create({
      data: {
        fundId: input.fundId,
        amount,
        effectiveDate,
        note: trimmedNote,
        evidenceFileId: input.evidenceFileId ?? null,
        recordedByUserId: auth.user.id,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "OPENING_BALANCE_CREATED",
      entityType: "OpeningBalance",
      entityId: created.id,
      requestId: input.requestId,
      metadata: {
        fundId: created.fundId,
        amount: formatMoney(created.amount),
        effectiveDate: input.effectiveDate,
        hasEvidenceFile: Boolean(created.evidenceFileId),
      },
    });

    return {
      id: created.id,
      fundId: created.fundId,
      amount: formatMoney(created.amount),
      effectiveDate: created.effectiveDate,
      note: created.note,
      evidenceFileId: created.evidenceFileId,
      createdAt: created.createdAt,
    };
  });
}
