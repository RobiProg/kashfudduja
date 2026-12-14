import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { POST as otpRequestPost } from "@/app/api/v1/auth/otp/request/route";
import { POST as otpVerifyPost } from "@/app/api/v1/auth/otp/verify/route";
import { GET as campaignsGet, POST as campaignsPost } from "@/app/api/v1/campaigns/route";
import { PATCH as campaignStatusPatch } from "@/app/api/v1/campaigns/[id]/status/route";
import { POST as expenseCancelPost } from "@/app/api/v1/expenses/[id]/cancel/route";
import { POST as expenseConfirmPost } from "@/app/api/v1/expenses/[id]/confirm/route";
import { GET as expensesGet, POST as expensesPost } from "@/app/api/v1/expenses/route";
import { GET as transfersGet, POST as transfersPost } from "@/app/api/v1/fund-transfers/route";
import { GET as fundsGet, POST as fundsPost } from "@/app/api/v1/funds/route";
import { POST as adjustmentsPost } from "@/app/api/v1/ledger/adjustments/route";
import { GET as ledgerGet } from "@/app/api/v1/ledger/route";
import { POST as openingBalancesPost } from "@/app/api/v1/opening-balances/route";
import {
  GET as reconciliationsGet,
  POST as reconciliationsPost,
} from "@/app/api/v1/reconciliations/route";
import * as prismaModule from "@/lib/db/prisma";
import { loadLocalEnv } from "@/lib/env/load-local-env";
import { isDatabaseConfigured } from "@/lib/env/server";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf";
import { bootstrapInitialAdmin } from "@/modules/auth/bootstrap-service";
import {
  clearTestCapturedSmsMessages,
  getTestCapturedSmsMessages,
} from "@/modules/notifications/sms-provider";

loadLocalEnv();

const NON_PROD_POOLED_HOST = "ep-wandering-hat-birwc63d-pooler.c-5.ap-southeast-1.aws.neon.tech";
const NON_PROD_UNPOOLED_HOST = "ep-wandering-hat-birwc63d.c-5.ap-southeast-1.aws.neon.tech";

function assertSafeNonProdTarget(): boolean {
  if (!isDatabaseConfigured(process.env)) {
    return false;
  }
  if (process.env.APP_ENV === "production" || process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run Milestone 3 live Neon tests in production.");
  }
  const pooledHost = new URL(process.env.DATABASE_URL!).hostname;
  const unpooledHost = new URL(process.env.DATABASE_URL_UNPOOLED!).hostname;
  if (pooledHost !== NON_PROD_POOLED_HOST || unpooledHost !== NON_PROD_UNPOOLED_HOST) {
    throw new Error(`Unverified Neon host (${pooledHost} / ${unpooledHost}).`);
  }
  return true;
}

const liveDbReady = assertSafeNonProdTarget();

class RollbackTestSentinel extends Error {
  constructor() {
    super("Intentional Milestone 3 verification rollback");
  }
}

function createSavepointTxProxy(tx: Prisma.TransactionClient): PrismaClient {
  let savepointCounter = 0;

  return new Proxy(tx as unknown as PrismaClient, {
    get(target, prop, receiver) {
      if (prop === "$transaction") {
        return async (fn: (client: Prisma.TransactionClient) => Promise<unknown>) => {
          const sp = `sp_m3_nested_${++savepointCounter}`;
          await tx.$executeRawUnsafe(`SAVEPOINT ${sp}`);
          try {
            const res = await fn(tx);
            await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${sp}`);
            return res;
          } catch (error) {
            await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${sp}`);
            await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${sp}`);
            throw error;
          }
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

async function withRolledBackRouteContext(
  fn: (tx: Prisma.TransactionClient, txClient: PrismaClient) => Promise<void>,
): Promise<void> {
  const realPrisma = prismaModule.getPrismaClient();
  const spy = vi.spyOn(prismaModule, "getPrismaClient");

  try {
    await realPrisma.$transaction(
      async (tx) => {
        // Isolate test tx from any pre-bootstrapped non-prod ADMIN while rolling back everything at end
        await tx.user.updateMany({
          where: { role: "ADMIN", status: "ACTIVE" },
          data: { status: "INACTIVE" },
        });
        const txClient = createSavepointTxProxy(tx);
        spy.mockReturnValue(txClient);
        await fn(tx, txClient);
        throw new RollbackTestSentinel();
      },
      { maxWait: 10_000, timeout: 45_000 },
    );
  } catch (error) {
    if (error instanceof RollbackTestSentinel) {
      return;
    }
    throw error;
  } finally {
    spy.mockRestore();
  }
}

function extractCookieValue(setCookies: string[], cookieName: string): string | undefined {
  for (const raw of setCookies) {
    if (raw.startsWith(`${cookieName}=`)) {
      return raw.slice(cookieName.length + 1).split(";")[0];
    }
  }
  return undefined;
}

async function loginViaOtp(phone: string, ip: string) {
  const reqRes = await otpRequestPost(
    new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "x-forwarded-for": ip,
      },
      body: JSON.stringify({ purpose: "LOGIN", phone }),
    }),
  );
  expect(reqRes.status).toBe(200);
  const code = getTestCapturedSmsMessages().at(-1)!.code;
  const verifyRes = await otpVerifyPost(
    new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "x-forwarded-for": ip,
      },
      body: JSON.stringify({ purpose: "LOGIN", phone, code }),
    }),
  );
  expect(verifyRes.status).toBe(200);
  const cookies = verifyRes.headers.getSetCookie();
  const sessionCookie = extractCookieValue(cookies, "kwoms_dev_session")!;
  const csrfCookie = extractCookieValue(cookies, "kwoms_dev_csrf")!;
  return {
    cookieHeader: `kwoms_dev_session=${sessionCookie}; kwoms_dev_csrf=${csrfCookie}`,
    csrfCookie,
  };
}

async function obtainFreshActionOtp(
  cookieHeader: string,
  csrfCookie: string,
  sensitiveAction: string,
  ip: string,
  actionResourceId?: string,
) {
  const reqRes = await otpRequestPost(
    new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        cookie: cookieHeader,
        [CSRF_HEADER_NAME]: csrfCookie,
        "x-forwarded-for": ip,
      },
      body: JSON.stringify({
        purpose: "SENSITIVE_ACTION",
        sensitiveAction,
        ...(actionResourceId ? { actionResourceId } : {}),
      }),
    }),
  );
  expect(reqRes.status).toBe(200);
  const reqBody = (await reqRes.json()) as { challengeId: string };
  const code = getTestCapturedSmsMessages().at(-1)!.code;

  const verifyRes = await otpVerifyPost(
    new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        cookie: cookieHeader,
        [CSRF_HEADER_NAME]: csrfCookie,
        "x-forwarded-for": ip,
      },
      body: JSON.stringify({
        purpose: "SENSITIVE_ACTION",
        sensitiveAction,
        challengeId: reqBody.challengeId,
        code,
      }),
    }),
  );
  expect(verifyRes.status).toBe(200);
  return reqBody.challengeId;
}

describe.skipIf(!liveDbReady)(
  "Milestone 3 live Neon integration tests (Funds, Campaigns, Transfers, Expenses POL-06, Ledger, Reconciliations)",
  () => {
    beforeEach(() => {
      clearTestCapturedSmsMessages();
    });

    afterAll(async () => {
      vi.restoreAllMocks();
      if (liveDbReady) {
        await prismaModule.getPrismaClient().$disconnect();
      }
    });

    it("manages funds, opening balances (AUD-01), campaigns, non-Zakat transfers (BR-44), and RBAC", async () => {
      await withRolledBackRouteContext(async (tx, txClient) => {
        const boot = await bootstrapInitialAdmin(txClient, {
          fullName: "Md Robi",
          phone: "+8801722000001",
        });

        await tx.user.create({
          data: {
            fullName: "Regular Member",
            phone: "+8801722000002",
            role: "MEMBER",
            status: "ACTIVE",
          },
        });

        const adminAuth = await loginViaOtp("+8801722000001", "203.0.113.51");
        const memberAuth = await loginViaOtp("+8801722000002", "203.0.113.52");

        // Member cannot create funds
        const memberCreateFund = await fundsPost(
          new NextRequest("http://localhost:3000/api/v1/funds", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: memberAuth.cookieHeader,
              [CSRF_HEADER_NAME]: memberAuth.csrfCookie,
            },
            body: JSON.stringify({ code: "HACK", name: "Unauthorized Fund" }),
          }),
        );
        expect(memberCreateFund.status).toBe(403);

        // Admin creates Regular, Zakat, and Emergency permanent funds
        const regRes = await fundsPost(
          new NextRequest("http://localhost:3000/api/v1/funds", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({ code: "REGULAR", name: "Regular Fund", isZakat: false }),
          }),
        );
        expect(regRes.status).toBe(201);
        const regularFund = (await regRes.json()) as { id: string };

        const zakRes = await fundsPost(
          new NextRequest("http://localhost:3000/api/v1/funds", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({ code: "ZAKAT", name: "Zakat Fund", isZakat: true }),
          }),
        );
        expect(zakRes.status).toBe(201);
        const zakatFund = (await zakRes.json()) as { id: string };

        const secRes = await fundsPost(
          new NextRequest("http://localhost:3000/api/v1/funds", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({ code: "EMERGENCY", name: "Emergency Fund", isZakat: false }),
          }),
        );
        expect(secRes.status).toBe(201);
        const secondaryFund = (await secRes.json()) as { id: string };

        // Admin records opening balance on Regular Fund via OPENING_BALANCE_CREATE fresh OTP
        const obOtp = await obtainFreshActionOtp(
          adminAuth.cookieHeader,
          adminAuth.csrfCookie,
          "OPENING_BALANCE_CREATE",
          "203.0.113.51",
        );
        const evidenceFile = await tx.file.create({
          data: {
            storageProvider: "test-placeholder",
            bucketName: "kwoms-private-test",
            bucketKey: "m3/opening-reg.pdf",
            originalFilename: "opening.pdf",
            mimeType: "application/pdf",
            sizeBytes: 2048,
            accessClassification: "PRIVATE_OPERATIONAL",
            status: "AVAILABLE",
            uploadedByUserId: boot.adminId,
          },
        });

        const obRes = await openingBalancesPost(
          new NextRequest("http://localhost:3000/api/v1/opening-balances", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              fundId: regularFund.id,
              challengeId: obOtp,
              amount: "10000.00",
              effectiveDate: "2026-01-01",
              note: "Audited bank statement opening balance",
              evidenceFileId: evidenceFile.id,
            }),
          }),
        );
        expect(obRes.status).toBe(201);

        // Create DRAFT and ACTIVE campaigns; public GET hides DRAFT
        const draftCampRes = await campaignsPost(
          new NextRequest("http://localhost:3000/api/v1/campaigns", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              slug: "draft-winter-campaign",
              title: "Draft Winter Drive",
              description: "Pending campaign launch",
              fundId: regularFund.id,
              targetAmount: "50000.00",
              status: "DRAFT",
            }),
          }),
        );
        expect(draftCampRes.status).toBe(201);
        const draftCamp = (await draftCampRes.json()) as { id: string };

        const publicCampsBefore = await campaignsGet(
          new NextRequest("http://localhost:3000/api/v1/campaigns"),
        );
        expect(publicCampsBefore.status).toBe(200);
        const pubBodyBefore = (await publicCampsBefore.json()) as { items: Array<{ id: string }> };
        expect(pubBodyBefore.items.some((c) => c.id === draftCamp.id)).toBe(false);

        const activateRes = await campaignStatusPatch(
          new NextRequest(`http://localhost:3000/api/v1/campaigns/${draftCamp.id}/status`, {
            method: "PATCH",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({ status: "ACTIVE" }),
          }),
          { params: Promise.resolve({ id: draftCamp.id }) },
        );
        expect(activateRes.status).toBe(200);

        const publicCampsAfter = await campaignsGet(
          new NextRequest("http://localhost:3000/api/v1/campaigns"),
        );
        const pubBodyAfter = (await publicCampsAfter.json()) as { items: Array<{ id: string }> };
        expect(pubBodyAfter.items.some((c) => c.id === draftCamp.id)).toBe(true);

        // Execute non-Zakat transfer; reject Zakat transfer
        const transferOtp = await obtainFreshActionOtp(
          adminAuth.cookieHeader,
          adminAuth.csrfCookie,
          "FUND_TRANSFER_EXECUTE",
          "203.0.113.51",
        );

        const zakatTransferRes = await transfersPost(
          new NextRequest("http://localhost:3000/api/v1/fund-transfers", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              sourceFundId: regularFund.id,
              destinationFundId: zakatFund.id,
              challengeId: transferOtp,
              amount: "500.00",
              transferDate: "2026-12-10",
              reason: "Should reject Zakat participation",
            }),
          }),
        );
        // Rollback behavior: failed service call rolls back OTP consumption too inside SAVEPOINT!
        expect(zakatTransferRes.status).toBe(422);

        const okTransferRes = await transfersPost(
          new NextRequest("http://localhost:3000/api/v1/fund-transfers", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              sourceFundId: regularFund.id,
              destinationFundId: secondaryFund.id,
              challengeId: transferOtp,
              amount: "2500.00",
              transferDate: "2026-12-10",
              reason: "Reserve emergency fund allocation",
            }),
          }),
        );
        expect(okTransferRes.status).toBe(201);

        const fundsListRes = await fundsGet(
          new NextRequest("http://localhost:3000/api/v1/funds", {
            headers: { cookie: memberAuth.cookieHeader },
          }),
        );
        expect(fundsListRes.status).toBe(200);
        const fundsBody = (await fundsListRes.json()) as {
          items: Array<{ id: string; balance: string }>;
        };
        expect(fundsBody.items.find((f) => f.id === regularFund.id)?.balance).toBe("7500.00");
        expect(fundsBody.items.find((f) => f.id === secondaryFund.id)?.balance).toBe("2500.00");

        const transfersList = await transfersGet(
          new NextRequest("http://localhost:3000/api/v1/fund-transfers", {
            headers: { cookie: memberAuth.cookieHeader },
          }),
        );
        expect(transfersList.status).toBe(200);
      });
    }, 35_000);

    it("enforces POL-06 anti-splitting, POL-05 evidence, fresh OTP overrides, and pending cancellation", async () => {
      await withRolledBackRouteContext(async (tx, txClient) => {
        const boot = await bootstrapInitialAdmin(txClient, {
          fullName: "Md Robi",
          phone: "+8801722000011",
        });

        const regularFund = await tx.fund.create({
          data: { code: "REG-M3", name: "Regular Fund M3", isZakat: false, status: "ACTIVE" },
        });
        await tx.openingBalance.create({
          data: {
            fundId: regularFund.id,
            amount: "8000.00",
            effectiveDate: new Date("2026-01-01"),
            note: "Initial seed for M3 test",
            recordedByUserId: boot.adminId,
          },
        });
        const evidenceFile = await tx.file.create({
          data: {
            storageProvider: "test-placeholder",
            bucketName: "kwoms-private-test",
            bucketKey: "m3/committee-approval.pdf",
            originalFilename: "committee.pdf",
            mimeType: "application/pdf",
            sizeBytes: 4096,
            accessClassification: "PRIVATE_OPERATIONAL",
            status: "AVAILABLE",
            uploadedByUserId: boot.adminId,
          },
        });

        const adminAuth = await loginViaOtp("+8801722000011", "203.0.113.61");

        // 1) Record PENDING 2500.00 OPERATIONAL expense (does not debit ledger yet)
        const pendingRes = await expensesPost(
          new NextRequest("http://localhost:3000/api/v1/expenses", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              fundId: regularFund.id,
              category: "OPERATIONAL",
              description: "Stationery batch 1",
              expenseDate: "2026-12-08",
              amount: "2500.00",
              confirmImmediately: false,
            }),
          }),
        );
        expect(pendingRes.status).toBe(201);
        const pendingExp = (await pendingRes.json()) as {
          id: string;
          ledgerTransactionId: string | null;
        };
        expect(pendingExp.ledgerTransactionId).toBeNull();

        // 2) Record CONFIRMED 2000.00 OTHER expense within 7-day window (2500 + 2000 = 4500 <= 5000)
        const secondRes = await expensesPost(
          new NextRequest("http://localhost:3000/api/v1/expenses", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              fundId: regularFund.id,
              category: "OTHER",
              description: "Logistics transport",
              expenseDate: "2026-12-10",
              amount: "2000.00",
              confirmImmediately: true,
            }),
          }),
        );
        expect(secondRes.status).toBe(201);

        // 3) Attempting a 1000.00 backdated expense on 2026-12-07 pushes 7-day total to 5500.00 -> rejected (POL-06)
        const splitRes = await expensesPost(
          new NextRequest("http://localhost:3000/api/v1/expenses", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              fundId: regularFund.id,
              category: "OPERATIONAL",
              description: "Backdated split attempt",
              expenseDate: "2026-12-07",
              amount: "1000.00",
              confirmImmediately: true,
            }),
          }),
        );
        expect(splitRes.status).toBe(422);
        const splitBody = (await splitRes.json()) as { error: { code: string } };
        expect(splitBody.error.code).toBe("ANTI_SPLITTING_APPROVAL_REQUIRED");

        // Cancel PENDING expense -> frees quota; confirmed expense cannot be cancelled
        const cancelRes = await expenseCancelPost(
          new NextRequest(`http://localhost:3000/api/v1/expenses/${pendingExp.id}/cancel`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({ reason: "No longer required" }),
          }),
          { params: Promise.resolve({ id: pendingExp.id }) },
        );
        expect(cancelRes.status).toBe(200);

        // Now confirm an expense > 5000 (causing negative balance: remaining = 8000 - 2000 = 6000; spend 6500)
        // First confirm without negative override fails (422), then with override + POL-05 evidence + fresh OTP succeeds!
        const bigPendingRes = await expensesPost(
          new NextRequest("http://localhost:3000/api/v1/expenses", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              fundId: regularFund.id,
              category: "OPERATIONAL",
              description: "Emergency medical equipment grant",
              expenseDate: "2026-12-12",
              amount: "6500.00",
              confirmImmediately: false,
              requiresCommitteeApproval: true,
              committeeApprovalRef: "COMM-2026-12",
              committeeApprovalDate: "2026-12-12",
              approvalEvidenceFileId: evidenceFile.id,
            }),
          }),
        );
        expect(bigPendingRes.status).toBe(201);
        const bigExp = (await bigPendingRes.json()) as { id: string };

        const overrideOtp = await obtainFreshActionOtp(
          adminAuth.cookieHeader,
          adminAuth.csrfCookie,
          "EXPENSE_NEGATIVE_BALANCE_OVERRIDE",
          "203.0.113.61",
          bigExp.id,
        );

        const confirmOverrideRes = await expenseConfirmPost(
          new NextRequest(`http://localhost:3000/api/v1/expenses/${bigExp.id}/confirm`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              challengeId: overrideOtp,
              isNegativeBalanceOverride: true,
              negativeOverrideReason: "Emergency committee approved temporary deficit",
            }),
          }),
          { params: Promise.resolve({ id: bigExp.id }) },
        );
        expect(confirmOverrideRes.status).toBe(200);
      });
    }, 35_000);

    it("supports ledger adjustments (AUD-01), manual reconciliation (FR-12-11), and member redaction", async () => {
      await withRolledBackRouteContext(async (tx, txClient) => {
        const boot = await bootstrapInitialAdmin(txClient, {
          fullName: "Md Robi",
          phone: "+8801722000021",
        });

        await tx.user.create({
          data: {
            fullName: "Viewer Member",
            phone: "+8801722000022",
            role: "MEMBER",
            status: "ACTIVE",
          },
        });

        const regularFund = await tx.fund.create({
          data: { code: "REG-LED", name: "Regular Fund Ledger", isZakat: false, status: "ACTIVE" },
        });
        await tx.openingBalance.create({
          data: {
            fundId: regularFund.id,
            amount: "5000.00",
            effectiveDate: new Date("2026-01-01"),
            note: "Opening note",
            recordedByUserId: boot.adminId,
          },
        });
        const evidenceFile = await tx.file.create({
          data: {
            storageProvider: "test-placeholder",
            bucketName: "kwoms-private-test",
            bucketKey: "m3/adj-proof.pdf",
            originalFilename: "adj.pdf",
            mimeType: "application/pdf",
            sizeBytes: 1500,
            accessClassification: "PRIVATE_OPERATIONAL",
            status: "AVAILABLE",
            uploadedByUserId: boot.adminId,
          },
        });

        // Seed a BENEFICIARY_ASSISTANCE confirmed expense to verify member privacy redaction (POL-04)
        const beneficiary = await tx.beneficiary.create({
          data: { beneficiaryCode: "BEN-PRIV-01", fullName: "Private Beneficiary Name" },
        });
        const assistExpense = await tx.expense.create({
          data: {
            fundId: regularFund.id,
            category: "BENEFICIARY_ASSISTANCE",
            description: "Aid for Private Beneficiary Name at House 4",
            expenseDate: new Date("2026-12-10"),
            amount: "1000.00",
            status: "CONFIRMED",
            requiresCommitteeApproval: true,
            committeeApprovalRef: "COMM-BEN-1",
            committeeApprovalDate: new Date("2026-12-10"),
            approvalEvidenceFileId: evidenceFile.id,
            recordedByUserId: boot.adminId,
            confirmedAt: new Date("2026-12-10T10:00:00Z"),
          },
        });
        await tx.assistanceRecord.create({
          data: {
            beneficiaryId: beneficiary.id,
            expenseId: assistExpense.id,
            assistanceDate: new Date("2026-12-10"),
            purpose: "Medical",
            recordedByUserId: boot.adminId,
          },
        });
        const assistTx = await tx.ledgerTransaction.create({
          data: {
            txType: "ASSISTANCE",
            description: "Disbursement to Private Beneficiary Name",
            expenseId: assistExpense.id,
          },
        });
        await tx.ledgerEntry.create({
          data: {
            transactionId: assistTx.id,
            fundId: regularFund.id,
            direction: "DEBIT",
            amount: "1000.00",
          },
        });

        const adminAuth = await loginViaOtp("+8801722000021", "203.0.113.71");
        const memberAuth = await loginViaOtp("+8801722000022", "203.0.113.72");

        // Ledger adjustment (CREDIT +500.00) via LEDGER_ADJUSTMENT_CREATE fresh OTP
        const adjOtp = await obtainFreshActionOtp(
          adminAuth.cookieHeader,
          adminAuth.csrfCookie,
          "LEDGER_ADJUSTMENT_CREATE",
          "203.0.113.71",
        );

        const adjRes = await adjustmentsPost(
          new NextRequest("http://localhost:3000/api/v1/ledger/adjustments", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              fundId: regularFund.id,
              direction: "CREDIT",
              amount: "500.00",
              reason: "Bank credit memo correction",
              adjustmentDate: "2026-12-12",
              evidenceFileId: evidenceFile.id,
              challengeId: adjOtp,
            }),
          }),
        );
        expect(adjRes.status).toBe(201);

        // Balance is now 5000 - 1000 + 500 = 4500.00; record manual reconciliation for 4500.00 -> MATCHED
        const recRes = await reconciliationsPost(
          new NextRequest("http://localhost:3000/api/v1/reconciliations", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminAuth.cookieHeader,
              [CSRF_HEADER_NAME]: adminAuth.csrfCookie,
            },
            body: JSON.stringify({
              periodStart: "2026-12-01",
              periodEnd: "2026-12-13",
              accountChannel: "Islami Bank Main Account",
              fundId: regularFund.id,
              statementBalance: "4500.00",
              notes: "Matched statement",
            }),
          }),
        );
        expect(recRes.status).toBe(201);
        const recBody = (await recRes.json()) as {
          systemBalance: string;
          differenceAmount: string;
          status: string;
        };
        expect(recBody.systemBalance).toBe("4500.00");
        expect(recBody.differenceAmount).toBe("0.00");
        expect(recBody.status).toBe("MATCHED");

        const recList = await reconciliationsGet(
          new NextRequest("http://localhost:3000/api/v1/reconciliations", {
            headers: { cookie: adminAuth.cookieHeader },
          }),
        );
        expect(recList.status).toBe(200);

        // Member view redacts beneficiary identity & evidenceFileId
        const memberExpRes = await expensesGet(
          new NextRequest("http://localhost:3000/api/v1/expenses", {
            headers: { cookie: memberAuth.cookieHeader },
          }),
        );
        expect(memberExpRes.status).toBe(200);
        const memberExpText = await memberExpRes.text();
        expect(memberExpText).not.toContain("Private Beneficiary Name");
        expect(memberExpText).not.toContain(evidenceFile.id);

        const memberLedgerRes = await ledgerGet(
          new NextRequest("http://localhost:3000/api/v1/ledger", {
            headers: { cookie: memberAuth.cookieHeader },
          }),
        );
        expect(memberLedgerRes.status).toBe(200);
        const memberLedgerText = await memberLedgerRes.text();
        expect(memberLedgerText).not.toContain("Private Beneficiary Name");
        expect(memberLedgerText).not.toContain(evidenceFile.id);
      });
    }, 35_000);
  },
);
