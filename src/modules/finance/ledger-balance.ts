import "server-only";

import { Prisma } from "@/generated/prisma";
import { BDT_ZERO } from "@/lib/finance/money";
import { AppHttpError } from "@/lib/http/responses";

export interface FundBalanceSnapshot {
  fundId: string;
  openingBalance: Prisma.Decimal;
  totalCredits: Prisma.Decimal;
  totalDebits: Prisma.Decimal;
  balance: Prisma.Decimal;
}

export interface CampaignLedgerSummary {
  campaignId: string;
  confirmedInflow: Prisma.Decimal;
  confirmedExpense: Prisma.Decimal;
  confirmedRefund: Prisma.Decimal;
  remainingBalance: Prisma.Decimal;
}

/**
 * Locks `funds` rows in deterministic ascending UUID order using PostgreSQL `FOR UPDATE`
 * to prevent concurrent balance/anti-splitting race conditions and deadlocks (`POL-06`, `FR-11-08`).
 */
export async function lockFundsInOrder(
  tx: Prisma.TransactionClient,
  fundIds: string[],
): Promise<void> {
  const uniqueSorted = Array.from(new Set(fundIds)).sort();
  for (const fundId of uniqueSorted) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "funds" WHERE "id" = ${fundId}::uuid FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new AppHttpError(404, "FUND_NOT_FOUND", `Fund ${fundId} was not found`);
    }
  }
}

/**
 * Authoritatively computes `openingBalance + credits - debits` for a permanent fund
 * directly from persisted PostgreSQL records (`FR-12-10`).
 */
export async function computeFundBalance(
  tx: Prisma.TransactionClient,
  fundId: string,
): Promise<FundBalanceSnapshot> {
  const [openingRow, sums] = await Promise.all([
    tx.openingBalance.findUnique({
      where: { fundId },
      select: { amount: true },
    }),
    tx.$queryRaw<Array<{ credits: string | null; debits: string | null }>>`
      SELECT
        COALESCE(SUM(CASE WHEN "direction" = 'CREDIT'::"LedgerEntryDirection" THEN "amount" ELSE 0 END), 0)::text AS credits,
        COALESCE(SUM(CASE WHEN "direction" = 'DEBIT'::"LedgerEntryDirection" THEN "amount" ELSE 0 END), 0)::text AS debits
      FROM "ledger_entries"
      WHERE "fund_id" = ${fundId}::uuid
    `,
  ]);

  const openingBalance = openingRow ? new Prisma.Decimal(openingRow.amount.toString()) : BDT_ZERO;
  const totalCredits = sums[0]?.credits ? new Prisma.Decimal(sums[0].credits) : BDT_ZERO;
  const totalDebits = sums[0]?.debits ? new Prisma.Decimal(sums[0].debits) : BDT_ZERO;
  const balance = openingBalance.plus(totalCredits).minus(totalDebits);

  return {
    fundId,
    openingBalance,
    totalCredits,
    totalDebits,
    balance,
  };
}

/**
 * Derives campaign inflows, expenses, refunds, and remaining balance strictly from
 * linked `ledger_entries` + `ledger_transactions` (`FR-10-06`, `FR-12-04`).
 */
export async function computeCampaignSummary(
  tx: Prisma.TransactionClient,
  campaignId: string,
): Promise<CampaignLedgerSummary> {
  const rows = await tx.$queryRaw<
    Array<{
      inflow: string | null;
      expenses: string | null;
      refunds: string | null;
      net: string | null;
    }>
  >`
    SELECT
      COALESCE(SUM(CASE
        WHEN le."direction" = 'CREDIT'::"LedgerEntryDirection" THEN le."amount"
        WHEN lt."tx_type" = 'ADJUSTMENT'::"LedgerTransactionType" AND lt."ledger_adjustment_id" IS NOT NULL THEN 0
        ELSE 0
      END), 0)::text AS inflow,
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
        ELSE -le."amount"
      END), 0)::text AS net
    FROM "ledger_entries" le
    JOIN "ledger_transactions" lt ON lt."id" = le."transaction_id"
    WHERE le."campaign_id" = ${campaignId}::uuid
  `;

  const row = rows[0];
  return {
    campaignId,
    confirmedInflow: row?.inflow ? new Prisma.Decimal(row.inflow) : BDT_ZERO,
    confirmedExpense: row?.expenses ? new Prisma.Decimal(row.expenses) : BDT_ZERO,
    confirmedRefund: row?.refunds ? new Prisma.Decimal(row.refunds) : BDT_ZERO,
    remainingBalance: row?.net ? new Prisma.Decimal(row.net) : BDT_ZERO,
  };
}
