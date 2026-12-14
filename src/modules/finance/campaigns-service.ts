import "server-only";

import { CampaignStatus, Prisma, type PrismaClient } from "@/generated/prisma";
import { parseIsoCalendarDate } from "@/lib/dates/dhaka";
import { BDT_ZERO, formatMoney, parseMoney } from "@/lib/finance/money";
import { AppHttpError } from "@/lib/http/responses";
import { recordAuditEvent } from "@/modules/audit/audit-service";
import type { AuthenticatedContext } from "@/modules/auth/session-service";
import { computeCampaignSummary } from "@/modules/finance/ledger-balance";

const VALID_CAMPAIGN_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  DRAFT: ["ACTIVE", "ARCHIVED"],
  ACTIVE: ["COMPLETED", "ARCHIVED"],
  COMPLETED: ["ARCHIVED"],
  ARCHIVED: [],
};

export interface CampaignDto {
  id: string;
  slug: string;
  title: string;
  description: string;
  fundId: string;
  fundName: string;
  isZakatFund: boolean;
  targetAmount: string | null;
  status: CampaignStatus;
  startsAt: Date | null;
  endsAt: Date | null;
  confirmedInflow: string;
  confirmedExpense: string;
  confirmedRefund: string;
  remainingBalance: string;
  createdAt: Date;
}

export async function listCampaignsWithSummary(
  prisma: PrismaClient,
  options: { viewerRole: "PUBLIC" | "MEMBER" | "ADMIN"; status?: CampaignStatus },
): Promise<{ items: CampaignDto[] }> {
  const visibleStatuses: CampaignStatus[] =
    options.viewerRole === "ADMIN"
      ? options.status
        ? [options.status]
        : ["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"]
      : options.status && options.status !== "DRAFT"
        ? [options.status]
        : ["ACTIVE", "COMPLETED", "ARCHIVED"];

  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      slug: string;
      title: string;
      description: string;
      fund_id: string;
      fund_name: string;
      is_zakat: boolean;
      target_amount: string | null;
      status: CampaignStatus;
      starts_at: Date | null;
      ends_at: Date | null;
      created_at: Date;
      inflow: string;
      expenses: string;
      refunds: string;
      net_balance: string;
    }>
  >`
    SELECT
      c."id"::text AS id,
      c."slug",
      c."title",
      c."description",
      c."fund_id"::text AS fund_id,
      f."name" AS fund_name,
      f."is_zakat",
      c."target_amount"::text AS target_amount,
      c."status",
      c."starts_at",
      c."ends_at",
      c."created_at",
      COALESCE(SUM(CASE WHEN le."direction" = 'CREDIT'::"LedgerEntryDirection" THEN le."amount" ELSE 0 END), 0)::text AS inflow,
      COALESCE(SUM(CASE
        WHEN le."direction" = 'DEBIT'::"LedgerEntryDirection"
         AND lt."tx_type" IN ('EXPENSE'::"LedgerTransactionType", 'ASSISTANCE'::"LedgerTransactionType")
        THEN le."amount" ELSE 0
      END), 0)::text AS expenses,
      COALESCE(SUM(CASE
        WHEN le."direction" = 'DEBIT'::"LedgerEntryDirection"
         AND lt."tx_type" = 'REFUND'::"LedgerTransactionType"
        THEN le."amount" ELSE 0
      END), 0)::text AS refunds,
      COALESCE(SUM(CASE
        WHEN le."direction" = 'CREDIT'::"LedgerEntryDirection" THEN le."amount"
        WHEN le."direction" = 'DEBIT'::"LedgerEntryDirection" THEN -le."amount"
        ELSE 0
      END), 0)::text AS net_balance
    FROM "campaigns" c
    JOIN "funds" f ON f."id" = c."fund_id"
    LEFT JOIN "ledger_entries" le ON le."campaign_id" = c."id"
    LEFT JOIN "ledger_transactions" lt ON lt."id" = le."transaction_id"
    WHERE c."status"::text = ANY(${visibleStatuses}::text[])
    GROUP BY c."id", f."id"
    ORDER BY c."created_at" DESC
  `;

  return {
    items: rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      fundId: row.fund_id,
      fundName: row.fund_name,
      isZakatFund: row.is_zakat,
      targetAmount: row.target_amount ? formatMoney(row.target_amount) : null,
      status: row.status,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      confirmedInflow: formatMoney(new Prisma.Decimal(row.inflow || BDT_ZERO)),
      confirmedExpense: formatMoney(new Prisma.Decimal(row.expenses || BDT_ZERO)),
      confirmedRefund: formatMoney(new Prisma.Decimal(row.refunds || BDT_ZERO)),
      remainingBalance: formatMoney(new Prisma.Decimal(row.net_balance || BDT_ZERO)),
      createdAt: row.created_at,
    })),
  };
}

export async function createCampaign(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    slug: string;
    title: string;
    description: string;
    fundId: string;
    targetAmount?: string | number | null;
    startsAt?: string | null;
    endsAt?: string | null;
    status?: "DRAFT" | "ACTIVE";
    requestId: string;
  },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  const slug = input.slug.trim().toLowerCase();
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) {
    throw new AppHttpError(
      400,
      "VALIDATION_ERROR",
      "Campaign slug must be 3–80 lowercase alphanumeric characters or hyphens",
    );
  }

  const targetAmount =
    input.targetAmount !== undefined && input.targetAmount !== null && input.targetAmount !== ""
      ? parseMoney(input.targetAmount, { allowZero: false, fieldName: "targetAmount" })
      : null;

  const startsAt = input.startsAt ? parseIsoCalendarDate(input.startsAt, "startsAt") : null;
  const endsAt = input.endsAt ? parseIsoCalendarDate(input.endsAt, "endsAt") : null;
  if (startsAt && endsAt && endsAt < startsAt) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "endsAt must be on or after startsAt");
  }

  return prisma.$transaction(async (tx) => {
    const fund = await tx.fund.findUnique({
      where: { id: input.fundId },
      select: { id: true, name: true, isZakat: true, status: true },
    });
    if (!fund) {
      throw new AppHttpError(404, "FUND_NOT_FOUND", "Linked permanent fund was not found");
    }
    if (fund.status !== "ACTIVE") {
      throw new AppHttpError(
        409,
        "FUND_INACTIVE",
        "Campaigns can only be created under an ACTIVE permanent fund",
      );
    }

    const existingSlug = await tx.campaign.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (existingSlug) {
      throw new AppHttpError(409, "CAMPAIGN_SLUG_EXISTS", "Campaign slug already exists");
    }

    const created = await tx.campaign.create({
      data: {
        slug,
        title: input.title.trim(),
        description: input.description.trim(),
        fundId: fund.id,
        targetAmount,
        status: input.status ?? "DRAFT",
        startsAt,
        endsAt,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "CAMPAIGN_CREATED",
      entityType: "Campaign",
      entityId: created.id,
      requestId: input.requestId,
      metadata: {
        slug: created.slug,
        fundId: created.fundId,
        status: created.status,
      },
    });

    return {
      id: created.id,
      slug: created.slug,
      title: created.title,
      description: created.description,
      fundId: created.fundId,
      fundName: fund.name,
      isZakatFund: fund.isZakat,
      targetAmount: created.targetAmount ? formatMoney(created.targetAmount) : null,
      status: created.status,
      startsAt: created.startsAt,
      endsAt: created.endsAt,
      confirmedInflow: "0.00",
      confirmedExpense: "0.00",
      confirmedRefund: "0.00",
      remainingBalance: "0.00",
      createdAt: created.createdAt,
    };
  });
}

export async function updateCampaignStatus(
  prisma: PrismaClient,
  auth: AuthenticatedContext,
  input: {
    campaignId: string;
    status: CampaignStatus;
    requestId: string;
  },
) {
  if (auth.user.role !== "ADMIN" || auth.user.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN", "Active administrator access is required");
  }

  return prisma.$transaction(async (tx) => {
    const campaign = await tx.campaign.findUnique({
      where: { id: input.campaignId },
    });
    if (!campaign) {
      throw new AppHttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign was not found");
    }

    if (campaign.status !== input.status) {
      const allowedNext = VALID_CAMPAIGN_TRANSITIONS[campaign.status];
      if (!allowedNext.includes(input.status)) {
        throw new AppHttpError(
          409,
          "INVALID_CAMPAIGN_TRANSITION",
          `Cannot transition campaign from ${campaign.status} to ${input.status}`,
        );
      }
    }

    const updated = await tx.campaign.update({
      where: { id: input.campaignId },
      data: { status: input.status },
    });

    const summary = await computeCampaignSummary(tx, updated.id);

    await recordAuditEvent(tx, {
      actorUserId: auth.user.id,
      actorRoleSnapshot: auth.user.role,
      action: "CAMPAIGN_STATUS_UPDATED",
      entityType: "Campaign",
      entityId: updated.id,
      requestId: input.requestId,
      metadata: {
        previousStatus: campaign.status,
        nextStatus: updated.status,
      },
    });

    return {
      ...updated,
      targetAmount: updated.targetAmount ? formatMoney(updated.targetAmount) : null,
      confirmedInflow: formatMoney(summary.confirmedInflow),
      confirmedExpense: formatMoney(summary.confirmedExpense),
      confirmedRefund: formatMoney(summary.confirmedRefund),
      remainingBalance: formatMoney(summary.remainingBalance),
    };
  });
}
