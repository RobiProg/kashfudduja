import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "prisma", "migrations");

const expectedMigrationDirs = [
  "20261206000001_01_enums_and_identity",
  "20261206000002_02_files_and_audit",
  "20261206000003_03_system_settings",
  "20261206000004_04_funds_and_campaigns",
  "20261206000005_05_membership_and_contributions",
  "20261206000006_06_donors_donations_payments_receipts",
  "20261206000007_07_expenses_transfers_ledger_reconciliations",
  "20261206000008_08_beneficiaries_and_assistance",
  "20261206000009_09_cms_and_notifications",
  "20261206000010_10_indexes_checks_and_triggers",
  "20261207000011_11_milestone2_rate_limits_and_action_otp",
  "20261213000012_12_milestone3_sql_fixes_and_anti_splitting",
  "20261213000013_13_email_password_auth",
  "20261215000014_14_contribution_credit_multi_source",
];

function readMigration(dirName: string): string {
  return readFileSync(path.join(migrationsDir, dirName, "migration.sql"), "utf8");
}

describe("KWOMS SQL migrations offline verification (Migrations 01-13)", () => {
  it("contains migration_lock.toml for postgresql and all 13 ordered migration directories", () => {
    const lockContent = readFileSync(path.join(migrationsDir, "migration_lock.toml"), "utf8");
    expect(lockContent).toContain('provider = "postgresql"');

    const dirs = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    expect(dirs).toEqual(expectedMigrationDirs);
  });

  it("creates 42 tables, 34 enums, and receipt_number_seq across M01-M09 with zero forward FK references", () => {
    const createdTables = new Set<string>();
    let totalEnums = 0;

    for (const dir of expectedMigrationDirs.slice(0, 9)) {
      const sql = readMigration(dir);
      totalEnums += Array.from(sql.matchAll(/CREATE TYPE "([^"]+)" AS ENUM/g)).length;

      for (const match of sql.matchAll(/CREATE TABLE "([^"]+)"/g)) {
        createdTables.add(match[1]!);
      }
      for (const refMatch of sql.matchAll(/REFERENCES "([^"]+)"/g)) {
        const refTable = refMatch[1]!;
        expect(
          createdTables.has(refTable),
          `${dir} references ${refTable} before it is created`,
        ).toBe(true);
      }
    }

    expect(createdTables.size).toBe(42);
    expect(totalEnums).toBe(34);
    expect(readMigration(expectedMigrationDirs[5]!)).toContain(
      'CREATE SEQUENCE "receipt_number_seq"',
    );

    // POL-04 separation: M07 expenses has zero references to assistance_records
    expect(readMigration(expectedMigrationDirs[6]!)).not.toContain("assistance_records");
    expect(readMigration(expectedMigrationDirs[7]!)).toContain('REFERENCES "expenses"("id")');

    // POL-05 mandatory approval evidence file on refunds (NOT NULL in M06)
    expect(readMigration(expectedMigrationDirs[5]!)).toContain(
      '"approval_evidence_file_id" UUID NOT NULL',
    );
  });

  it("excludes all deferred M5/M6 tables and enums across Migrations 01-12", () => {
    const allSql = expectedMigrationDirs.map(readMigration).join("\n");
    for (const deferred of [
      "donor_access_tokens",
      "payment_webhook_events",
      "durable_jobs",
      "DurableJobStatus",
    ]) {
      expect(allSql).not.toContain(deferred);
    }

    const m1Sql = expectedMigrationDirs.slice(0, 10).map(readMigration).join("\n");
    expect(m1Sql).not.toContain("rate_limit_records");

    const m11 = readMigration(expectedMigrationDirs[10]!);
    expect(m11).toContain('CREATE TYPE "SensitiveActionKey" AS ENUM');
    expect(m11).toContain('CREATE TABLE "rate_limit_records"');
    expect(m11).toContain("chk_otp_challenges_action_binding");
    expect(m11).toContain("chk_rate_limit_records_bounds");
  });

  it("enforces all required partial unique indexes, exclusion constraints, CHECKs, and triggers in Migration 10", () => {
    const m10 = readMigration(expectedMigrationDirs[9]!);

    for (const requiredObject of [
      "CREATE EXTENSION IF NOT EXISTS btree_gist",
      "excl_system_setting_history_non_overlapping",
      "uq_single_active_admin",
      "uq_active_receipt_donation",
      "uq_active_receipt_contribution",
      "uq_expense_gateway_fee_donation",
      "uq_expense_gateway_fee_contribution",
      "uq_payment_attempt_provider_session",
      "uq_notification_deliveries_reminder_dedupe",
      "chk_payment_attempts_amount_and_xor",
      "chk_refunds_amount_and_pol05",
      "chk_receipts_integrity",
      "chk_expenses_amount_and_rules",
      "chk_ledger_transactions_source_xor",
      "trg_audit_logs_immutable",
      "trg_ledger_transactions_immutable",
      "trg_ledger_entries_immutable",
      "trg_contribution_allocations_immutable",
      "trg_contribution_credit_allocations_immutable",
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
      "trg_contribution_credit_allocations_before_insert",
      "trg_contribution_credit_allocations_caps",
      "trg_ledger_adjustments_payment_reversal",
    ]) {
      expect(m10).toContain(requiredObject);
    }

    // POL-05: committee-approved expenses require approval_evidence_file_id IS NOT NULL
    expect(m10).toContain('"approval_evidence_file_id" IS NOT NULL');

    // Milestone 3 Migration 12: C-01, C-04, POL-06, AUD-01
    const m12 = readMigration(expectedMigrationDirs[11]!);
    expect(m12).toContain("chk_expenses_amount_and_rules");
    expect(m12).toContain("kwoms_validate_donation_fund_campaign");
    expect(m12).toContain("trg_expenses_pol06_anti_splitting");
    expect(m12).toContain("chk_ledger_adjustments_reason_non_empty");

    // Migration 13: POL-20 Email + Password Auth
    const m13 = readMigration(expectedMigrationDirs[12]!);
    expect(m13).toContain("uq_users_email_lower");
    expect(m13).toContain("chk_users_password_hash_pair");

    const m14 = readMigration(expectedMigrationDirs[13]!);
    expect(m14).toContain('DROP INDEX "contribution_credits_source_payment_id_key"');
    expect(m14).toContain('CREATE INDEX "contribution_credits_member_id_source_payment_id_idx"');
  });
});
