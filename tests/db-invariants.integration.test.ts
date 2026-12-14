import { afterAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma";
import { getPrismaClient } from "@/lib/db/prisma";
import { loadLocalEnv } from "@/lib/env/load-local-env";
import { isDatabaseConfigured } from "@/lib/env/server";

loadLocalEnv();

const NON_PROD_POOLED_HOST = "ep-wandering-hat-birwc63d-pooler.c-5.ap-southeast-1.aws.neon.tech";
const NON_PROD_UNPOOLED_HOST = "ep-wandering-hat-birwc63d.c-5.ap-southeast-1.aws.neon.tech";

function assertSafeNonProdTarget(): boolean {
  if (!isDatabaseConfigured(process.env)) {
    console.warn(
      "[SKIPPED] Milestone 1 live Neon integration tests skipped: non-production DATABASE_URL / DATABASE_URL_UNPOOLED credentials are not configured.",
    );
    return false;
  }

  if (process.env.APP_ENV === "production" || process.env.NODE_ENV === "production") {
    throw new Error(
      "Refusing to run live Neon integration tests when APP_ENV or NODE_ENV is production.",
    );
  }

  const pooledHost = new URL(process.env.DATABASE_URL!).hostname;
  const unpooledHost = new URL(process.env.DATABASE_URL_UNPOOLED!).hostname;

  if (pooledHost !== NON_PROD_POOLED_HOST || unpooledHost !== NON_PROD_UNPOOLED_HOST) {
    throw new Error(
      `Refusing to run live Neon integration tests against unverified database host (${pooledHost} / ${unpooledHost}). Expected non-production Neon endpoint.`,
    );
  }

  return true;
}

const liveDbReady = assertSafeNonProdTarget();

class RollbackTestSentinel extends Error {
  constructor() {
    super("Intentional Milestone 1 verification rollback");
  }
}

async function withRollbackTx(fn: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
  const prisma = getPrismaClient();
  try {
    await prisma.$transaction(
      async (tx) => {
        // Isolate test tx from any pre-bootstrapped non-prod ADMIN while rolling back everything at end
        await tx.user.updateMany({
          where: { role: "ADMIN", status: "ACTIVE" },
          data: { status: "INACTIVE" },
        });
        await fn(tx);
        await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
        throw new RollbackTestSentinel();
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  } catch (error) {
    if (error instanceof RollbackTestSentinel) {
      return;
    }
    throw error;
  }
}

async function expectSavepointFailure(
  tx: Prisma.TransactionClient,
  savepointName: string,
  fn: () => Promise<unknown>,
  expectedPattern?: RegExp,
): Promise<void> {
  await tx.$executeRawUnsafe(`SAVEPOINT ${savepointName}`);
  let caught: unknown = null;
  try {
    await fn();
    await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
  } catch (error) {
    caught = error;
  } finally {
    await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${savepointName}`);
    await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${savepointName}`);
  }

  expect(caught, `Expected savepoint ${savepointName} to fail`).not.toBeNull();
  if (expectedPattern) {
    expect(String(caught)).toMatch(expectedPattern);
  }
}

async function seedTestAdminAndFunds(tx: Prisma.TransactionClient) {
  const admin = await tx.user.create({
    data: {
      phone: "+8801700000001",
      fullName: "Test Admin",
      role: "ADMIN",
      status: "ACTIVE",
    },
  });

  const evidenceFile = await tx.file.create({
    data: {
      storageProvider: "test-provider",
      bucketName: "test-private-bucket",
      bucketKey: `evidence/${admin.id}.pdf`,
      originalFilename: "committee-approval.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024,
      accessClassification: "PRIVATE_OPERATIONAL",
      status: "AVAILABLE",
      uploadedByUserId: admin.id,
    },
  });

  const regularFund = await tx.fund.create({
    data: {
      code: "TEST_REGULAR",
      name: "Test Regular Fund",
      isZakat: false,
      status: "ACTIVE",
    },
  });

  const secondaryFund = await tx.fund.create({
    data: {
      code: "TEST_SECONDARY",
      name: "Test Secondary Non-Zakat Fund",
      isZakat: false,
      status: "ACTIVE",
    },
  });

  const zakatFund = await tx.fund.create({
    data: {
      code: "TEST_ZAKAT",
      name: "Test Zakat Fund",
      isZakat: true,
      status: "ACTIVE",
    },
  });

  return { admin, evidenceFile, regularFund, secondaryFund, zakatFund };
}

describe.skipIf(!liveDbReady)(
  "Milestone 1 live Neon database verification (TECH-02 + SQL invariants)",
  () => {
    afterAll(async () => {
      if (liveDbReady) {
        await getPrismaClient().$disconnect();
      }
    });

    it("connects via pooled PrismaNeon adapter and verifies schema, triggers, and clean state", async () => {
      const prisma = getPrismaClient();

      const ping = await prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
      expect(ping).toEqual([{ ok: 1 }]);

      const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
        SELECT tablename::text AS tablename
        FROM pg_tables
        WHERE schemaname = 'public'
        ORDER BY tablename
      `;
      const domainTables = tables.filter((t) => t.tablename !== "_prisma_migrations");
      expect(domainTables).toHaveLength(43);

      const enums = await prisma.$queryRaw<Array<{ typname: string }>>`
        SELECT t.typname::text AS typname
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        WHERE n.nspname = 'public' AND t.typtype = 'e'
      `;
      expect(enums).toHaveLength(35);

      const extensions = await prisma.$queryRaw<Array<{ extname: string }>>`
        SELECT extname::text AS extname FROM pg_extension WHERE extname = 'btree_gist'
      `;
      expect(extensions).toHaveLength(1);

      const sequences = await prisma.$queryRaw<Array<{ sequencename: string }>>`
        SELECT sequencename::text AS sequencename
        FROM pg_sequences
        WHERE schemaname = 'public' AND sequencename = 'receipt_number_seq'
      `;
      expect(sequences).toHaveLength(1);

      const triggers = await prisma.$queryRaw<Array<{ tgname: string }>>`
        SELECT t.tgname::text AS tgname
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND NOT t.tgisinternal
        ORDER BY t.tgname
      `;
      const triggerNames = triggers.map((t) => t.tgname);
      expect(triggerNames).toHaveLength(34);
      for (const expectedTrigger of [
        "trg_audit_logs_immutable",
        "trg_ledger_transactions_immutable",
        "trg_ledger_entries_immutable",
        "trg_donations_no_delete",
        "trg_receipts_no_delete",
        "trg_assistance_records_category_check",
        "trg_expenses_assistance_record_required",
        "trg_receipts_validate",
        "trg_donations_fund_campaign",
        "trg_fund_transfers_non_zakat",
        "trg_ledger_transactions_source_check",
        "trg_ledger_transactions_entries_check",
        "trg_ledger_entries_balance_guard",
        "trg_refunds_cap_check",
        "trg_contribution_allocations_before_insert",
        "trg_contribution_allocations_caps",
        "trg_ledger_adjustments_payment_reversal",
        "trg_expenses_pol06_anti_splitting",
      ]) {
        expect(triggerNames).toContain(expectedTrigger);
      }

      const migrations = await prisma.$queryRaw<
        Array<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }>
      >`
        SELECT migration_name, finished_at, rolled_back_at
        FROM _prisma_migrations
        ORDER BY migration_name
      `;
      expect(migrations).toHaveLength(13);
      for (const mig of migrations) {
        expect(mig.finished_at).not.toBeNull();
        expect(mig.rolled_back_at).toBeNull();
      }
    }, 20_000);

    it("enforces single active admin, SystemSettingHistory non-overlap, CHECKs, and immutability", async () => {
      await withRollbackTx(async (tx) => {
        const { admin, evidenceFile, regularFund } = await seedTestAdminAndFunds(tx);

        // Second ACTIVE admin fails uq_single_active_admin
        await expectSavepointFailure(
          tx,
          "sp_second_admin",
          () =>
            tx.user.create({
              data: {
                phone: "+8801700000002",
                fullName: "Second Active Admin",
                role: "ADMIN",
                status: "ACTIVE",
              },
            }),
          /uq_single_active_admin|unique/i,
        );

        // Inactive admin is allowed
        const inactiveAdmin = await tx.user.create({
          data: {
            phone: "+8801700000003",
            fullName: "Inactive Admin",
            role: "ADMIN",
            status: "INACTIVE",
          },
        });
        expect(inactiveAdmin.status).toBe("INACTIVE");

        // SystemSettingHistory non-overlapping exclusion constraint
        const setting = await tx.systemSetting.create({
          data: {
            key: "test.rate",
            value: { amount: 500 },
            updatedByUserId: admin.id,
          },
        });

        await tx.systemSettingHistory.create({
          data: {
            settingId: setting.id,
            settingKey: setting.key,
            value: { amount: 500 },
            effectiveFrom: new Date("2026-01-01T00:00:00Z"),
            effectiveTo: new Date("2026-06-01T00:00:00Z"),
            changedByUserId: admin.id,
          },
        });

        await expectSavepointFailure(
          tx,
          "sp_setting_overlap",
          () =>
            tx.systemSettingHistory.create({
              data: {
                settingId: setting.id,
                settingKey: setting.key,
                value: { amount: 600 },
                effectiveFrom: new Date("2026-05-01T00:00:00Z"),
                effectiveTo: null,
                changedByUserId: admin.id,
              },
            }),
          /excl_system_setting_history_non_overlapping|exclusion|conflicting/i,
        );

        await tx.systemSettingHistory.create({
          data: {
            settingId: setting.id,
            settingKey: setting.key,
            value: { amount: 600 },
            effectiveFrom: new Date("2026-06-01T00:00:00Z"),
            effectiveTo: null,
            changedByUserId: admin.id,
          },
        });

        // CHECK constraint: chk_reconciliations_bounds rejects mismatched difference_amount
        await expectSavepointFailure(
          tx,
          "sp_reconciliation_bounds",
          () =>
            tx.reconciliation.create({
              data: {
                periodStart: new Date("2026-12-01"),
                periodEnd: new Date("2026-12-06"),
                accountChannel: "BANK",
                fundId: regularFund.id,
                statementBalance: "1000.00",
                systemBalance: "900.00",
                differenceAmount: "50.00",
                status: "DISCREPANCY",
                recordedByUserId: admin.id,
              },
            }),
          /chk_reconciliations_bounds/i,
        );

        await tx.reconciliation.create({
          data: {
            periodStart: new Date("2026-12-01"),
            periodEnd: new Date("2026-12-06"),
            accountChannel: "BANK",
            fundId: regularFund.id,
            statementBalance: "1000.00",
            systemBalance: "900.00",
            differenceAmount: "100.00",
            status: "DISCREPANCY",
            recordedByUserId: admin.id,
          },
        });

        // CHECK constraint: chk_fund_transfers_valid rejects self-transfer
        await expectSavepointFailure(
          tx,
          "sp_self_transfer",
          () =>
            tx.fundTransfer.create({
              data: {
                sourceFundId: regularFund.id,
                destinationFundId: regularFund.id,
                amount: "100.00",
                reason: "Invalid self transfer",
                transferDate: new Date("2026-12-06"),
                recordedByUserId: admin.id,
              },
            }),
          /chk_fund_transfers_valid/i,
        );

        // CHECK constraint: chk_beneficiary_media_publication rejects published without consent
        const beneficiary = await tx.beneficiary.create({
          data: {
            beneficiaryCode: "BEN-CHK-001",
            fullName: "Beneficiary Check",
          },
        });
        await expectSavepointFailure(
          tx,
          "sp_beneficiary_media_pub",
          () =>
            tx.beneficiaryMedia.create({
              data: {
                beneficiaryId: beneficiary.id,
                fileId: evidenceFile.id,
                mediaType: "IMAGE",
                isPublished: true,
                consentRecorded: false,
                approvedByUserId: admin.id,
                approvedAt: new Date(),
              },
            }),
          /chk_beneficiary_media_publication/i,
        );

        // AuditLog immutability triggers forbid UPDATE and DELETE
        const audit = await tx.auditLog.create({
          data: {
            actorUserId: admin.id,
            actorRoleSnapshot: "ADMIN",
            action: "TEST_EVENT",
            entityType: "SystemSetting",
            entityId: setting.id,
          },
        });

        await expectSavepointFailure(
          tx,
          "sp_audit_update",
          () =>
            tx.auditLog.update({
              where: { id: audit.id },
              data: { action: "MUTATED" },
            }),
          /append-only\/immutable/i,
        );

        await expectSavepointFailure(
          tx,
          "sp_audit_delete",
          () => tx.auditLog.delete({ where: { id: audit.id } }),
          /append-only\/immutable/i,
        );
      });
    }, 20_000);

    it("enforces POL-04 (1:1 AssistanceRecord -> Expense) and POL-05 (mandatory evidence files)", async () => {
      await withRollbackTx(async (tx) => {
        const { admin, evidenceFile, regularFund } = await seedTestAdminAndFunds(tx);

        await tx.openingBalance.create({
          data: {
            fundId: regularFund.id,
            amount: "100000.00",
            effectiveDate: new Date("2026-01-01"),
            recordedByUserId: admin.id,
          },
        });

        const beneficiary = await tx.beneficiary.create({
          data: {
            beneficiaryCode: "BEN-TEST-001",
            fullName: "Test Beneficiary",
            status: "ACTIVE",
          },
        });

        // POL-05: Routine operational expense <= BDT 5,000 without committee approval succeeds
        const routineExpense = await tx.expense.create({
          data: {
            fundId: regularFund.id,
            category: "OPERATIONAL",
            description: "Routine office stationery",
            expenseDate: new Date("2026-12-06"),
            amount: "2500.00",
            status: "CONFIRMED",
            requiresCommitteeApproval: false,
            recordedByUserId: admin.id,
            confirmedAt: new Date("2026-12-06T10:00:00Z"),
          },
        });

        // POL-05: Expense > BDT 5,000 without approval evidence file fails CHECK
        await expectSavepointFailure(
          tx,
          "sp_expense_over_5000_no_evidence",
          () =>
            tx.expense.create({
              data: {
                fundId: regularFund.id,
                category: "OPERATIONAL",
                description: "Large expense missing approval evidence",
                expenseDate: new Date("2026-12-06"),
                amount: "6000.00",
                status: "CONFIRMED",
                requiresCommitteeApproval: true,
                committeeApprovalRef: "COMM-2026-01",
                committeeApprovalDate: new Date("2026-12-06"),
                approvalEvidenceFileId: null,
                recordedByUserId: admin.id,
              },
            }),
          /chk_expenses_amount_and_rules/i,
        );

        // C-01 patch: GATEWAY_FEE negative-balance override CANNOT bypass committee ref/evidence
        await expectSavepointFailure(
          tx,
          "sp_c01_gateway_fee_override_bypass",
          () =>
            tx.expense.create({
              data: {
                fundId: regularFund.id,
                category: "GATEWAY_FEE",
                description: "Gateway fee negative override without committee ref",
                expenseDate: new Date("2026-12-06"),
                amount: "100.00",
                status: "CONFIRMED",
                requiresCommitteeApproval: true,
                isNegativeBalanceOverride: true,
                negativeOverrideReason: "Settlement deficit",
                recordedByUserId: admin.id,
              },
            }),
          /chk_expenses_amount_and_rules/i,
        );

        // POL-06: 7-day Asia/Dhaka fund-level anti-splitting trigger (blocks >5,000 across OPERATIONAL+OTHER)
        await expectSavepointFailure(
          tx,
          "sp_pol06_anti_splitting",
          async () => {
            // routineExpense (2500.00 OPERATIONAL on 2026-12-06) + 2000.00 OTHER on 2026-12-09 = 4500.00 (ok)
            await tx.expense.create({
              data: {
                fundId: regularFund.id,
                category: "OTHER",
                description: "Second expense within 7-day window",
                expenseDate: new Date("2026-12-09"),
                amount: "2000.00",
                status: "PENDING",
                requiresCommitteeApproval: false,
                recordedByUserId: admin.id,
              },
            });
            // Adding 1000.00 on 2026-12-10 pushes 2026-12-06..2026-12-12 window to 5500.00 > 5000.00
            await tx.expense.create({
              data: {
                fundId: regularFund.id,
                category: "OPERATIONAL",
                description: "Split expense breaching POL-06",
                expenseDate: new Date("2026-12-10"),
                amount: "1000.00",
                status: "PENDING",
                requiresCommitteeApproval: false,
                recordedByUserId: admin.id,
              },
            });
          },
          /POL-06 anti-splitting violation/i,
        );

        // POL-04: AssistanceRecord cannot point to an OPERATIONAL expense
        await expectSavepointFailure(
          tx,
          "sp_assistance_wrong_cat",
          () =>
            tx.assistanceRecord.create({
              data: {
                beneficiaryId: beneficiary.id,
                expenseId: routineExpense.id,
                assistanceDate: new Date("2026-12-06"),
                purpose: "Invalid category test",
                recordedByUserId: admin.id,
              },
            }),
          /POL-04 violation/i,
        );

        // POL-04 DEFERRABLE: Confirmed BENEFICIARY_ASSISTANCE expense without AssistanceRecord fails
        await expectSavepointFailure(
          tx,
          "sp_confirmed_assistance_no_record",
          () =>
            tx.expense.create({
              data: {
                fundId: regularFund.id,
                category: "BENEFICIARY_ASSISTANCE",
                description: "Medical aid without record",
                expenseDate: new Date("2026-12-06"),
                amount: "3000.00",
                status: "CONFIRMED",
                requiresCommitteeApproval: true,
                committeeApprovalRef: "COMM-2026-02",
                committeeApprovalDate: new Date("2026-12-06"),
                approvalEvidenceFileId: evidenceFile.id,
                recordedByUserId: admin.id,
              },
            }),
          /POL-04 violation.*requires a linked assistance_records row/i,
        );

        // Valid POL-04 + POL-05 assistance expense + record + ASSISTANCE ledger posting
        const assistanceExpense = await tx.expense.create({
          data: {
            fundId: regularFund.id,
            category: "BENEFICIARY_ASSISTANCE",
            description: "Medical aid",
            expenseDate: new Date("2026-12-06"),
            amount: "3000.00",
            status: "CONFIRMED",
            requiresCommitteeApproval: true,
            committeeApprovalRef: "COMM-2026-03",
            committeeApprovalDate: new Date("2026-12-06"),
            approvalEvidenceFileId: evidenceFile.id,
            recordedByUserId: admin.id,
            confirmedAt: new Date("2026-12-06T10:00:00Z"),
          },
        });

        await tx.assistanceRecord.create({
          data: {
            beneficiaryId: beneficiary.id,
            expenseId: assistanceExpense.id,
            assistanceDate: new Date("2026-12-06"),
            purpose: "Medical treatment support",
            recordedByUserId: admin.id,
          },
        });

        // Posting ASSISTANCE expense as tx_type EXPENSE must fail
        await expectSavepointFailure(
          tx,
          "sp_assistance_wrong_tx_type",
          () =>
            tx.ledgerTransaction.create({
              data: {
                txType: "EXPENSE",
                expenseId: assistanceExpense.id,
              },
            }),
          /POL-04 violation.*tx_type ASSISTANCE/i,
        );

        const assistanceTx = await tx.ledgerTransaction.create({
          data: {
            txType: "ASSISTANCE",
            expenseId: assistanceExpense.id,
          },
        });
        await tx.ledgerEntry.create({
          data: {
            transactionId: assistanceTx.id,
            fundId: regularFund.id,
            direction: "DEBIT",
            amount: "3000.00",
          },
        });
      });
    }, 20_000);

    it("enforces Regular/Zakat separation, ledger states, non-negative balance guard, and refund caps", async () => {
      await withRollbackTx(async (tx) => {
        const { admin, evidenceFile, regularFund, secondaryFund, zakatFund } =
          await seedTestAdminAndFunds(tx);

        await tx.openingBalance.create({
          data: {
            fundId: regularFund.id,
            amount: "1000.00",
            effectiveDate: new Date("2026-01-01"),
            recordedByUserId: admin.id,
          },
        });

        const donor = await tx.donor.create({
          data: {
            donorNumber: "DNR-TEST-001",
            fullName: "Test Donor",
          },
        });

        const zakatCampaign = await tx.campaign.create({
          data: {
            slug: "test-zakat-winter-2026",
            title: "Test Zakat Campaign",
            description: "Zakat-linked campaign",
            fundId: zakatFund.id,
            status: "ACTIVE",
          },
        });

        // Zakat donation targeting non-Zakat fund fails
        await expectSavepointFailure(
          tx,
          "sp_zakat_wrong_fund",
          () =>
            tx.donation.create({
              data: {
                donorId: donor.id,
                fundId: regularFund.id,
                amount: "500.00",
                isZakat: true,
                method: "CASH",
                status: "VERIFIED",
                verifiedByUserId: admin.id,
                verifiedAt: new Date(),
              },
            }),
          /Zakat donations must target Zakat Fund/i,
        );

        // Campaign donation with mismatched fund_id fails
        await expectSavepointFailure(
          tx,
          "sp_campaign_fund_mismatch",
          () =>
            tx.donation.create({
              data: {
                donorId: donor.id,
                fundId: regularFund.id,
                campaignId: zakatCampaign.id,
                amount: "500.00",
                isZakat: true,
                method: "CASH",
                status: "VERIFIED",
                verifiedByUserId: admin.id,
                verifiedAt: new Date(),
              },
            }),
          /Campaign donation fund_id must match campaign.fund_id/i,
        );

        // Valid Zakat campaign donation targeting Zakat Fund succeeds
        const zakatDonation = await tx.donation.create({
          data: {
            donorId: donor.id,
            fundId: zakatFund.id,
            campaignId: zakatCampaign.id,
            amount: "700.00",
            isZakat: true,
            method: "CASH",
            status: "VERIFIED",
            verifiedByUserId: admin.id,
            verifiedAt: new Date(),
          },
        });
        expect(zakatDonation.isZakat).toBe(true);

        // C-04 patch: Non-Zakat donation targeting Zakat Fund fails
        await expectSavepointFailure(
          tx,
          "sp_c04_non_zakat_into_zakat_fund",
          () =>
            tx.donation.create({
              data: {
                donorId: donor.id,
                fundId: zakatFund.id,
                amount: "300.00",
                isZakat: false,
                method: "CASH",
                status: "VERIFIED",
                verifiedByUserId: admin.id,
                verifiedAt: new Date(),
              },
            }),
          /Non-Zakat donations cannot target Zakat Fund/i,
        );

        // Zakat fund cannot participate in transfers (BR-44)
        await expectSavepointFailure(
          tx,
          "sp_zakat_transfer",
          () =>
            tx.fundTransfer.create({
              data: {
                sourceFundId: zakatFund.id,
                destinationFundId: regularFund.id,
                amount: "100.00",
                reason: "Disallowed Zakat transfer",
                transferDate: new Date("2026-12-06"),
                recordedByUserId: admin.id,
              },
            }),
          /Zakat funds cannot participate in fund transfers/i,
        );

        // Unverified donation cannot post ledger transaction
        const pendingDonation = await tx.donation.create({
          data: {
            donorId: donor.id,
            fundId: regularFund.id,
            amount: "250.00",
            isZakat: false,
            method: "BANK_TRANSFER",
            status: "PENDING",
          },
        });
        await expectSavepointFailure(
          tx,
          "sp_unverified_donation_ledger",
          () =>
            tx.ledgerTransaction.create({
              data: {
                txType: "DONATION",
                donationId: pendingDonation.id,
              },
            }),
          /Cannot post ledger transaction for unverified donation/i,
        );

        // Valid verified donation + POL-14A receipt chain + immutability + refund cap
        const donation = await tx.donation.create({
          data: {
            donorId: donor.id,
            fundId: regularFund.id,
            amount: "500.00",
            isZakat: false,
            method: "CASH",
            status: "VERIFIED",
            verifiedByUserId: admin.id,
            verifiedAt: new Date(),
          },
        });

        // LedgerTransaction with 0 LedgerEntry rows fails DEFERRABLE trigger
        await expectSavepointFailure(
          tx,
          "sp_ledger_tx_zero_entries",
          () =>
            tx.ledgerTransaction.create({
              data: {
                txType: "DONATION",
                donationId: donation.id,
              },
            }),
          /must have at least one LedgerEntry/i,
        );

        const donationTx = await tx.ledgerTransaction.create({
          data: {
            txType: "DONATION",
            donationId: donation.id,
          },
        });
        const donationEntry = await tx.ledgerEntry.create({
          data: {
            transactionId: donationTx.id,
            fundId: regularFund.id,
            direction: "CREDIT",
            amount: "500.00",
          },
        });

        // LedgerTransaction & LedgerEntry immutability + Donation no-delete
        await expectSavepointFailure(
          tx,
          "sp_ledger_tx_immutable",
          () =>
            tx.ledgerTransaction.update({
              where: { id: donationTx.id },
              data: { description: "Mutated" },
            }),
          /append-only\/immutable/i,
        );
        await expectSavepointFailure(
          tx,
          "sp_ledger_entry_immutable",
          () => tx.ledgerEntry.delete({ where: { id: donationEntry.id } }),
          /append-only\/immutable/i,
        );
        await expectSavepointFailure(
          tx,
          "sp_donation_no_delete",
          () => tx.donation.delete({ where: { id: donation.id } }),
          /Physical deletion from donations is prohibited/i,
        );

        // POL-14A: at most 1 ACTIVE receipt per donation + linear chain + no delete
        const r1 = await tx.receipt.create({
          data: {
            receiptNumber: "TEST-RCPT-001",
            sourceType: "DONATION",
            donationId: donation.id,
            status: "ACTIVE",
            amount: "500.00",
            issuedByUserId: admin.id,
          },
        });

        await expectSavepointFailure(
          tx,
          "sp_second_active_receipt",
          () =>
            tx.receipt.create({
              data: {
                receiptNumber: "TEST-RCPT-002",
                sourceType: "DONATION",
                donationId: donation.id,
                status: "ACTIVE",
                amount: "500.00",
                issuedByUserId: admin.id,
              },
            }),
          /uq_active_receipt_donation|unique/i,
        );

        await tx.receipt.update({
          where: { id: r1.id },
          data: { status: "SUPERSEDED", supersededAt: new Date() },
        });
        const r2 = await tx.receipt.create({
          data: {
            receiptNumber: "TEST-RCPT-002",
            sourceType: "DONATION",
            donationId: donation.id,
            status: "ACTIVE",
            replacesReceiptId: r1.id,
            replacementReason: "Name correction",
            amount: "500.00",
            issuedByUserId: admin.id,
          },
        });
        expect(r2.replacesReceiptId).toBe(r1.id);

        // Refund cumulative cap: 300 succeeds, additional 250 (> 500) fails
        await tx.refund.create({
          data: {
            donationId: donation.id,
            amount: "300.00",
            reason: "Partial refund",
            status: "SUCCESSFUL",
            committeeApprovalRef: "COMM-REF-01",
            committeeApprovalDate: new Date("2026-12-06"),
            approvalEvidenceFileId: evidenceFile.id,
            recordedByUserId: admin.id,
            processedAt: new Date(),
          },
        });

        await expectSavepointFailure(
          tx,
          "sp_refund_exceeds_donation",
          () =>
            tx.refund.create({
              data: {
                donationId: donation.id,
                amount: "250.00",
                reason: "Excess refund",
                status: "SUCCESSFUL",
                committeeApprovalRef: "COMM-REF-02",
                committeeApprovalDate: new Date("2026-12-06"),
                approvalEvidenceFileId: evidenceFile.id,
                recordedByUserId: admin.id,
                processedAt: new Date(),
              },
            }),
          /Cumulative successful refunds .* exceed donation amount/i,
        );

        // Non-negative balance guard: regularFund balance is 1000 + 500 = 1500; debit 1600 fails
        const overExpense = await tx.expense.create({
          data: {
            fundId: regularFund.id,
            category: "OPERATIONAL",
            description: "Over-balance expense without override",
            expenseDate: new Date("2026-12-06"),
            amount: "1600.00",
            status: "CONFIRMED",
            requiresCommitteeApproval: false,
            isNegativeBalanceOverride: false,
            recordedByUserId: admin.id,
          },
        });

        await expectSavepointFailure(
          tx,
          "sp_negative_balance_blocked",
          async () => {
            const expTx = await tx.ledgerTransaction.create({
              data: {
                txType: "EXPENSE",
                expenseId: overExpense.id,
              },
            });
            await tx.ledgerEntry.create({
              data: {
                transactionId: expTx.id,
                fundId: regularFund.id,
                direction: "DEBIT",
                amount: "1600.00",
              },
            });
          },
          /Insufficient balance on fund/i,
        );

        // Unbalanced TRANSFER rejected; balanced non-Zakat TRANSFER accepted
        const badTransfer = await tx.fundTransfer.create({
          data: {
            sourceFundId: regularFund.id,
            destinationFundId: secondaryFund.id,
            amount: "200.00",
            reason: "Unbalanced transfer check",
            transferDate: new Date("2026-12-06"),
            recordedByUserId: admin.id,
          },
        });
        await expectSavepointFailure(
          tx,
          "sp_unbalanced_transfer",
          async () => {
            const badTx = await tx.ledgerTransaction.create({
              data: {
                txType: "TRANSFER",
                fundTransferId: badTransfer.id,
              },
            });
            await tx.ledgerEntry.create({
              data: {
                transactionId: badTx.id,
                fundId: regularFund.id,
                direction: "DEBIT",
                amount: "200.00",
              },
            });
          },
          /Transfer LedgerTransaction .* debits .* and credits .* must equal transfer amount/i,
        );

        const transfer = await tx.fundTransfer.create({
          data: {
            sourceFundId: regularFund.id,
            destinationFundId: secondaryFund.id,
            amount: "200.00",
            reason: "Operational allocation",
            transferDate: new Date("2026-12-06"),
            recordedByUserId: admin.id,
          },
        });
        const transferTx = await tx.ledgerTransaction.create({
          data: {
            txType: "TRANSFER",
            fundTransferId: transfer.id,
          },
        });
        await tx.ledgerEntry.createMany({
          data: [
            {
              transactionId: transferTx.id,
              fundId: regularFund.id,
              direction: "DEBIT",
              amount: "200.00",
            },
            {
              transactionId: transferTx.id,
              fundId: secondaryFund.id,
              direction: "CREDIT",
              amount: "200.00",
            },
          ],
        });
      });
    }, 20_000);

    it("enforces contribution same-member integrity, allocation caps, and full-reversal-only rules", async () => {
      await withRollbackTx(async (tx) => {
        const { admin, evidenceFile, regularFund } = await seedTestAdminAndFunds(tx);

        const user1 = await tx.user.create({
          data: {
            phone: "+8801700000010",
            fullName: "Member One",
            role: "MEMBER",
            status: "ACTIVE",
          },
        });
        const user2 = await tx.user.create({
          data: {
            phone: "+8801700000011",
            fullName: "Member Two",
            role: "MEMBER",
            status: "ACTIVE",
          },
        });

        const member1 = await tx.member.create({
          data: {
            userId: user1.id,
            membershipId: "KWOMS-M-001",
            fullName: "Member One",
            phone: user1.phone,
            status: "ACTIVE",
            approvedAt: new Date("2026-01-05T00:00:00Z"),
            obligationStartYear: 2026,
            obligationStartMonth: 1,
          },
        });
        const member2 = await tx.member.create({
          data: {
            userId: user2.id,
            membershipId: "KWOMS-M-002",
            fullName: "Member Two",
            phone: user2.phone,
            status: "ACTIVE",
            approvedAt: new Date("2026-01-05T00:00:00Z"),
            obligationStartYear: 2026,
            obligationStartMonth: 1,
          },
        });

        const obl1 = await tx.contributionObligation.create({
          data: {
            memberId: member1.id,
            obligationYear: 2026,
            obligationMonth: 1,
            amountDue: "500.00",
            amountPaid: "500.00",
            status: "PAID",
          },
        });
        const obl2 = await tx.contributionObligation.create({
          data: {
            memberId: member2.id,
            obligationYear: 2026,
            obligationMonth: 1,
            amountDue: "500.00",
            amountPaid: "0.00",
            status: "PENDING",
          },
        });

        const payment1 = await tx.contributionPayment.create({
          data: {
            memberId: member1.id,
            designatedFundId: regularFund.id,
            amount: "800.00",
            method: "CASH",
            status: "VERIFIED",
            verifiedByUserId: admin.id,
            verifiedAt: new Date(),
          },
        });

        const paymentTx = await tx.ledgerTransaction.create({
          data: {
            txType: "CONTRIBUTION",
            contributionPaymentId: payment1.id,
          },
        });
        await tx.ledgerEntry.create({
          data: {
            transactionId: paymentTx.id,
            fundId: regularFund.id,
            direction: "CREDIT",
            amount: "800.00",
          },
        });

        // Cross-member allocation fails composite FK
        await expectSavepointFailure(
          tx,
          "sp_cross_member_alloc",
          () =>
            tx.contributionAllocation.create({
              data: {
                memberId: member1.id,
                contributionPaymentId: payment1.id,
                obligationId: obl2.id,
                amount: "500.00",
              },
            }),
          /fk_contrib_alloc_member_obligation|foreign key/i,
        );

        const alloc1 = await tx.contributionAllocation.create({
          data: {
            memberId: member1.id,
            contributionPaymentId: payment1.id,
            obligationId: obl1.id,
            amount: "500.00",
          },
        });

        const credit1 = await tx.contributionCredit.create({
          data: {
            memberId: member1.id,
            sourcePaymentId: payment1.id,
            originalAmount: "300.00",
            remainingAmount: "300.00",
          },
        });

        // Partial allocation reversal fails full-reversal-only trigger
        await expectSavepointFailure(
          tx,
          "sp_partial_alloc_reversal",
          () =>
            tx.contributionAllocation.create({
              data: {
                memberId: member1.id,
                contributionPaymentId: payment1.id,
                obligationId: obl1.id,
                amount: "-250.00",
                reversesAllocationId: alloc1.id,
              },
            }),
          /Full-reversal-only violation/i,
        );

        // Full payment-level reversal fails if allocations or credit are not reversed
        await expectSavepointFailure(
          tx,
          "sp_unwound_payment_reversal",
          async () => {
            await tx.contributionPayment.update({
              where: { id: payment1.id },
              data: { isReversed: true, reversedAt: new Date() },
            });
            await tx.ledgerAdjustment.create({
              data: {
                fundId: regularFund.id,
                direction: "DEBIT",
                amount: "800.00",
                reason: "Attempt reversal without unwinding allocations",
                adjustmentDate: new Date("2026-12-06"),
                reversesTransactionId: paymentTx.id,
                reversesContributionPaymentId: payment1.id,
                evidenceFileId: evidenceFile.id,
                recordedByUserId: admin.id,
              },
            });
          },
          /All payment allocations for reversed contribution payment .* must be reversed/i,
        );

        // Atomic full reversal: reverse allocation, unwind credit, mark payment reversed, post adjustment + DEBIT entry
        await tx.contributionAllocation.create({
          data: {
            memberId: member1.id,
            contributionPaymentId: payment1.id,
            obligationId: obl1.id,
            amount: "-500.00",
            reversesAllocationId: alloc1.id,
          },
        });
        await tx.contributionObligation.update({
          where: { id: obl1.id },
          data: { amountPaid: "0.00", status: "PENDING" },
        });
        await tx.contributionCredit.update({
          where: { id: credit1.id },
          data: { remainingAmount: "0.00", isReversed: true, reversedAt: new Date() },
        });
        await tx.contributionPayment.update({
          where: { id: payment1.id },
          data: { isReversed: true, reversedAt: new Date() },
        });

        const adjustment = await tx.ledgerAdjustment.create({
          data: {
            fundId: regularFund.id,
            direction: "DEBIT",
            amount: "800.00",
            reason: "Full contribution payment reversal",
            adjustmentDate: new Date("2026-12-06"),
            reversesTransactionId: paymentTx.id,
            reversesContributionPaymentId: payment1.id,
            evidenceFileId: evidenceFile.id,
            recordedByUserId: admin.id,
          },
        });
        const adjTx = await tx.ledgerTransaction.create({
          data: {
            txType: "ADJUSTMENT",
            ledgerAdjustmentId: adjustment.id,
          },
        });
        await tx.ledgerEntry.create({
          data: {
            transactionId: adjTx.id,
            fundId: regularFund.id,
            direction: "DEBIT",
            amount: "800.00",
          },
        });
      });
    }, 20_000);

    it("disconnects cleanly from the Neon Prisma client", async () => {
      await expect(getPrismaClient().$disconnect()).resolves.toBeUndefined();
    });
  },
);
