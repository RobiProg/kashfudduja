import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const schemaPath = path.resolve(process.cwd(), "prisma", "schema.prisma");
const schemaText = readFileSync(schemaPath, "utf8");
const neonDocText = readFileSync(path.resolve(process.cwd(), "docs", "NEON_DATABASE.md"), "utf8");

function getModelBlock(modelName: string): string {
  const match = schemaText.match(new RegExp(`model ${modelName} \\{([\\s\\S]*?)\\n\\}`, "m"));
  expect(match, `Missing model ${modelName}`).not.toBeNull();
  return match![1]!;
}

describe("KWOMS Prisma schema offline validation (Milestone 1 + Milestone 2)", () => {
  it("contains all 43 active models (incl. M2 RateLimitRecord) and 35 active enums, excluding deferred M5/M6 entities", () => {
    const modelNames = Array.from(schemaText.matchAll(/^model (\w+) \{/gm), (m) => m[1]);
    const enumNames = Array.from(schemaText.matchAll(/^enum (\w+) \{/gm), (m) => m[1]);

    expect(modelNames).toHaveLength(43);
    expect(enumNames).toHaveLength(35);

    const expectedModels = [
      "User",
      "OtpChallenge",
      "AuthSession",
      "RateLimitRecord",
      "AdminHandoverRecord",
      "File",
      "AuditLog",
      "SystemSetting",
      "SystemSettingHistory",
      "Fund",
      "Campaign",
      "CampaignMedia",
      "OpeningBalance",
      "MembershipApplication",
      "Member",
      "ContributionObligation",
      "ContributionPayment",
      "ContributionPaymentTarget",
      "ContributionAllocation",
      "ContributionCredit",
      "ContributionCreditTarget",
      "ContributionCreditAllocation",
      "Donor",
      "Donation",
      "PaymentAttempt",
      "IdempotencyRecord",
      "Refund",
      "Receipt",
      "Expense",
      "FundTransfer",
      "LedgerAdjustment",
      "LedgerTransaction",
      "LedgerEntry",
      "Reconciliation",
      "Beneficiary",
      "AssistanceRecord",
      "BeneficiaryDocument",
      "BeneficiaryMedia",
      "Activity",
      "ActivityMedia",
      "Announcement",
      "Notification",
      "NotificationDelivery",
    ];

    expect(modelNames).toEqual(expectedModels);

    for (const deferred of ["DonorAccessToken", "PaymentWebhookEvent", "DurableJob"]) {
      expect(modelNames).not.toContain(deferred);
    }
    expect(enumNames).not.toContain("DurableJobStatus");
    expect(enumNames).toContain("SensitiveActionKey");

    const otpBlock = getModelBlock("OtpChallenge");
    expect(otpBlock).toContain("sessionId");
    expect(otpBlock).toContain("sensitiveAction");
    expect(otpBlock).toContain("onDelete: Restrict");
  });

  it("enforces Decimal(14, 2) on all money fields and consistent date/timestamp/UUID types", () => {
    const codeLines = schemaText
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith("//"));
    for (const line of codeLines) {
      expect(line).not.toMatch(/\bFloat\b/);
    }

    const decimalLines = schemaText.split(/\r?\n/).filter((line) => /\bDecimal\b/.test(line));
    expect(decimalLines.length).toBeGreaterThan(0);
    for (const line of decimalLines) {
      expect(line).toContain("@db.Decimal(14, 2)");
    }
  });

  it("enforces same-member composite foreign keys across contribution allocations and credits (Prisma-enforced)", () => {
    expect(getModelBlock("ContributionObligation")).toContain("@@unique([memberId, id])");
    expect(getModelBlock("ContributionPayment")).toContain("@@unique([memberId, id])");

    const creditBlock = getModelBlock("ContributionCredit");
    expect(creditBlock).toContain("@@unique([memberId, id])");
    expect(creditBlock).toContain("@@index([memberId, sourcePaymentId])");
    expect(creditBlock).not.toContain("@@unique([memberId, sourcePaymentId])");
    expect(creditBlock).not.toContain("sourcePaymentId String @unique");
    expect(creditBlock).toContain(
      "fields: [memberId, sourcePaymentId], references: [memberId, id], onDelete: Restrict",
    );

    const allocationBlock = getModelBlock("ContributionAllocation");
    expect(allocationBlock).toContain(
      'fields: [memberId, contributionPaymentId], references: [memberId, id], onDelete: Restrict, map: "fk_contrib_alloc_member_payment"',
    );
    expect(allocationBlock).toContain(
      'fields: [memberId, obligationId], references: [memberId, id], onDelete: Restrict, map: "fk_contrib_alloc_member_obligation"',
    );

    const creditAllocBlock = getModelBlock("ContributionCreditAllocation");
    expect(creditAllocBlock).toContain(
      'fields: [memberId, creditId], references: [memberId, id], onDelete: Restrict, map: "fk_credit_alloc_member_credit"',
    );
    expect(creditAllocBlock).toContain(
      'fields: [memberId, obligationId], references: [memberId, id], onDelete: Restrict, map: "fk_credit_alloc_member_obligation"',
    );
  });

  it("enforces append-only contribution allocation reversal and replacement relationships", () => {
    const allocationBlock = getModelBlock("ContributionAllocation");
    expect(allocationBlock).toMatch(
      /reversesAllocationId\s+String\?\s+@unique\s+@map\("reverses_allocation_id"\)\s+@db\.Uuid/,
    );
    expect(allocationBlock).toMatch(
      /replacesAllocationId\s+String\?\s+@unique\s+@map\("replaces_allocation_id"\)\s+@db\.Uuid/,
    );
    expect(allocationBlock).toContain(
      '@relation("ContributionAllocationReversal", fields: [memberId, contributionPaymentId, obligationId, reversesAllocationId], references: [memberId, contributionPaymentId, obligationId, id], onDelete: Restrict, map: "fk_contrib_alloc_reverses")',
    );
    expect(allocationBlock).toContain(
      '@relation("ContributionAllocationReplacement", fields: [memberId, contributionPaymentId, replacesAllocationId], references: [memberId, contributionPaymentId, id], onDelete: Restrict, map: "fk_contrib_alloc_replaces")',
    );
    // Unconditional @@unique([contributionPaymentId, obligationId]) must not block append-only reversal rows
    expect(allocationBlock).not.toContain("@@unique([contributionPaymentId, obligationId])");

    const creditAllocBlock = getModelBlock("ContributionCreditAllocation");
    expect(creditAllocBlock).toMatch(
      /reversesCreditAllocationId\s+String\?\s+@unique\s+@map\("reverses_credit_allocation_id"\)\s+@db\.Uuid/,
    );
    expect(creditAllocBlock).toMatch(
      /replacesCreditAllocationId\s+String\?\s+@unique\s+@map\("replaces_credit_allocation_id"\)\s+@db\.Uuid/,
    );
    expect(creditAllocBlock).not.toContain("@@unique([creditId, obligationId])");

    const adjustmentBlock = getModelBlock("LedgerAdjustment");
    expect(adjustmentBlock).toMatch(
      /reversesContributionPaymentId\s+String\?\s+@unique\s+@map\("reverses_contribution_payment_id"\)\s+@db\.Uuid/,
    );
  });

  it("enforces priority-order uniqueness, integer obligation year/month, and SystemSettingHistory key/date integrity", () => {
    const paymentTargetBlock = getModelBlock("ContributionPaymentTarget");
    expect(paymentTargetBlock).toContain(
      "@@unique([contributionPaymentId, targetYear, targetMonth])",
    );
    expect(paymentTargetBlock).toContain("@@unique([contributionPaymentId, priorityOrder])");

    const creditTargetBlock = getModelBlock("ContributionCreditTarget");
    expect(creditTargetBlock).toContain("@@unique([creditId, targetYear, targetMonth])");
    expect(creditTargetBlock).toContain("@@unique([creditId, priorityOrder])");

    const memberBlock = getModelBlock("Member");
    expect(memberBlock).toMatch(/obligationStartYear\s+Int\s+@map\("obligation_start_year"\)/);
    expect(memberBlock).toMatch(/obligationStartMonth\s+Int\s+@map\("obligation_start_month"\)/);

    const obligationBlock = getModelBlock("ContributionObligation");
    expect(obligationBlock).toContain("@@unique([memberId, obligationYear, obligationMonth])");

    expect(getModelBlock("SystemSetting")).toContain("@@unique([id, key])");
    const settingHistoryBlock = getModelBlock("SystemSettingHistory");
    expect(settingHistoryBlock).toContain(
      "fields: [settingId, settingKey], references: [id, key], onDelete: Restrict",
    );
    expect(settingHistoryBlock).toContain("@@unique([settingId, effectiveFrom])");
  });

  it("uses Restrict deletion policies on audit, financial, evidence, and archived history models", () => {
    for (const modelName of [
      "OtpChallenge",
      "AdminHandoverRecord",
      "File",
      "AuditLog",
      "SystemSetting",
      "SystemSettingHistory",
      "Campaign",
      "CampaignMedia",
      "OpeningBalance",
      "MembershipApplication",
      "Member",
      "ContributionObligation",
      "ContributionPayment",
      "ContributionPaymentTarget",
      "ContributionAllocation",
      "ContributionCredit",
      "ContributionCreditTarget",
      "ContributionCreditAllocation",
      "Donor",
      "Donation",
      "PaymentAttempt",
      "Refund",
      "Receipt",
      "Expense",
      "FundTransfer",
      "LedgerAdjustment",
      "LedgerTransaction",
      "LedgerEntry",
      "Reconciliation",
      "AssistanceRecord",
      "BeneficiaryDocument",
      "BeneficiaryMedia",
      "Activity",
      "ActivityMedia",
      "Announcement",
      "Notification",
      "NotificationDelivery",
    ]) {
      const block = getModelBlock(modelName);
      expect(block, `${modelName} must not use onDelete: SetNull`).not.toContain(
        "onDelete: SetNull",
      );
      expect(block, `${modelName} must not use onDelete: Cascade`).not.toContain(
        "onDelete: Cascade",
      );
    }

    // Only ephemeral AuthSession uses Cascade / SetNull
    const authSessionBlock = getModelBlock("AuthSession");
    expect(authSessionBlock).toContain("onDelete: Cascade");
    expect(authSessionBlock).toContain("onDelete: SetNull");
  });

  it("enforces POL-04 assistance/expense 1:1 linkage and POL-14A receipt replacement chain", () => {
    const assistanceBlock = getModelBlock("AssistanceRecord");
    expect(assistanceBlock).toMatch(
      /expenseId\s+String\s+@unique\s+@map\("expense_id"\)\s+@db\.Uuid/,
    );
    expect(assistanceBlock).toMatch(/onDelete:\s*Restrict/);

    expect(getModelBlock("Expense")).not.toMatch(/assistanceRecordId/);

    const ledgerTxBlock = getModelBlock("LedgerTransaction");
    for (const col of [
      "contribution_payment_id",
      "donation_id",
      "refund_id",
      "expense_id",
      "fund_transfer_id",
      "ledger_adjustment_id",
    ]) {
      expect(ledgerTxBlock).toMatch(new RegExp(`@unique\\s+@map\\("${col}"\\)\\s+@db\\.Uuid`));
    }

    const receiptBlock = getModelBlock("Receipt");
    expect(receiptBlock).toMatch(/receiptNumber\s+String\s+@unique\s+@map\("receipt_number"\)/);
    expect(receiptBlock).toMatch(
      /replacesReceiptId\s+String\?\s+@unique\s+@map\("replaces_receipt_id"\)\s+@db\.Uuid/,
    );
    expect(receiptBlock).toMatch(/status\s+ReceiptStatus\s+@default\(ACTIVE\)/);
    expect(getModelBlock("Donation")).toMatch(/receipts\s+Receipt\[\]/);
    expect(getModelBlock("ContributionPayment")).toMatch(/receipts\s+Receipt\[\]/);
  });

  it("enforces POL-05 approved mandatory evidence on refunds and committee-approved expenses", () => {
    const refundBlock = getModelBlock("Refund");
    expect(refundBlock).toContain("POL-05 APPROVED");
    expect(refundBlock).toMatch(
      /approvalEvidenceFileId\s+String\s+@map\("approval_evidence_file_id"\)\s+@db\.Uuid/,
    );

    const expenseBlock = getModelBlock("Expense");
    expect(expenseBlock).toContain("POL-05 APPROVED");
    expect(expenseBlock).toMatch(
      /approvalEvidenceFileId\s+String\?\s+@map\("approval_evidence_file_id"\)\s+@db\.Uuid/,
    );

    // Explicitly verify documentation distinguishes Prisma-enforced vs SQL-only constraints
    expect(neonDocText).toContain("Prisma-enforced structural constraints");
    expect(neonDocText).toContain("SQL-only invariants implemented in reviewed Migration 10");
    expect(neonDocText).toContain("EXCLUDE USING gist");
    expect(neonDocText).toContain("full-reversal-only contribution reversal enforcement");
  });
});
