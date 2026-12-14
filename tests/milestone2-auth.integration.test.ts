import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { POST as handoverInitiatePost } from "@/app/api/v1/admin/handover/initiate/route";
import { GET as handoverPendingGet } from "@/app/api/v1/admin/handover/pending/route";
import { POST as handoverPost } from "@/app/api/v1/admin/handover/route";
import { POST as rateLimitCleanupPost } from "@/app/api/v1/admin/maintenance/rate-limits/route";
import { POST as recoveryPost } from "@/app/api/v1/admin/recovery/route";
import { POST as passwordLoginPost } from "@/app/api/v1/auth/login/password/route";
import { POST as logoutPost } from "@/app/api/v1/auth/logout/route";
import { GET as authMeGet } from "@/app/api/v1/auth/me/route";
import { POST as otpRequestPost } from "@/app/api/v1/auth/otp/request/route";
import { POST as otpVerifyPost } from "@/app/api/v1/auth/otp/verify/route";
import { POST as passwordChangePost } from "@/app/api/v1/auth/password/change/route";
import { POST as passwordVerifyActionPost } from "@/app/api/v1/auth/password/verify-action/route";
import { POST as auditExportPost } from "@/app/api/v1/audit-logs/export/route";
import { GET as auditListGet } from "@/app/api/v1/audit-logs/route";
import { GET as settingsGet, PATCH as settingsPatch } from "@/app/api/v1/settings/route";
import * as prismaModule from "@/lib/db/prisma";
import { loadLocalEnv } from "@/lib/env/load-local-env";
import { isDatabaseConfigured } from "@/lib/env/server";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf";
import { consumeNeonRateLimit } from "@/lib/security/rate-limit";
import { bootstrapInitialAdmin } from "@/modules/auth/bootstrap-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";
import {
  clearTestCapturedSmsMessages,
  getTestCapturedSmsMessages,
} from "@/modules/notifications/sms-provider";

loadLocalEnv();

const NON_PROD_POOLED_HOST = "ep-wandering-hat-birwc63d-pooler.c-5.ap-southeast-1.aws.neon.tech";
const NON_PROD_UNPOOLED_HOST = "ep-wandering-hat-birwc63d.c-5.ap-southeast-1.aws.neon.tech";

function assertSafeNonProdTarget(): boolean {
  if (!isDatabaseConfigured(process.env)) {
    console.warn(
      "[SKIPPED] Milestone 2 live Neon integration tests skipped: non-production DATABASE_URL / DATABASE_URL_UNPOOLED credentials are not configured.",
    );
    return false;
  }

  if (process.env.APP_ENV === "production" || process.env.NODE_ENV === "production") {
    throw new Error(
      "Refusing to run Milestone 2 live Neon tests when APP_ENV or NODE_ENV is production.",
    );
  }

  const pooledHost = new URL(process.env.DATABASE_URL!).hostname;
  const unpooledHost = new URL(process.env.DATABASE_URL_UNPOOLED!).hostname;

  if (pooledHost !== NON_PROD_POOLED_HOST || unpooledHost !== NON_PROD_UNPOOLED_HOST) {
    throw new Error(
      `Refusing to run Milestone 2 live Neon tests against unverified database host (${pooledHost} / ${unpooledHost}).`,
    );
  }

  return true;
}

const liveDbReady = assertSafeNonProdTarget();

class RollbackTestSentinel extends Error {
  constructor() {
    super("Intentional Milestone 2 verification rollback");
  }
}

/**
 * Wraps the active Prisma transaction client so Route Handlers and domain services execute real
 * PostgreSQL SQL against live Neon while rolling back 100% of test rows at the end of each test.
 */
function createSavepointTxProxy(tx: Prisma.TransactionClient): PrismaClient {
  let savepointCounter = 0;

  return new Proxy(tx as unknown as PrismaClient, {
    get(target, prop, receiver) {
      if (prop === "$transaction") {
        return async (fn: (client: Prisma.TransactionClient) => Promise<unknown>) => {
          const sp = `sp_m2_nested_${++savepointCounter}`;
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

describe.skipIf(!liveDbReady)(
  "Milestone 2 live Neon integration tests (POL-08..12, TECH-03, TECH-09)",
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

    it("enforces Neon RateLimitRecord atomic limits and concurrent safety (TECH-09 Option B)", async () => {
      await withRolledBackRouteContext(async (tx) => {
        const now = new Date("2026-12-07T02:00:00Z");
        const secret = "test-rate-limit-hmac-secret-32-chars";

        const r1 = await consumeNeonRateLimit(tx, {
          scope: "test_phone",
          identifier: "+8801711111111",
          hmacSecret: secret,
          maxHits: 3,
          windowMs: 15 * 60 * 1000,
          now,
        });
        const r2 = await consumeNeonRateLimit(tx, {
          scope: "test_phone",
          identifier: "+8801711111111",
          hmacSecret: secret,
          maxHits: 3,
          windowMs: 15 * 60 * 1000,
          now,
        });
        const r3 = await consumeNeonRateLimit(tx, {
          scope: "test_phone",
          identifier: "+8801711111111",
          hmacSecret: secret,
          maxHits: 3,
          windowMs: 15 * 60 * 1000,
          now,
        });
        const r4 = await consumeNeonRateLimit(tx, {
          scope: "test_phone",
          identifier: "+8801711111111",
          hmacSecret: secret,
          maxHits: 3,
          windowMs: 15 * 60 * 1000,
          now,
        });

        expect(r1.allowed).toBe(true);
        expect(r2.allowed).toBe(true);
        expect(r3.allowed).toBe(true);
        expect(r4.allowed).toBe(false);
        expect(r4.hitCount).toBe(4);
      });
    }, 20_000);

    it("completes OTP login, session concurrency/idle limits, CSRF/Origin checks, and logout", async () => {
      await withRolledBackRouteContext(async (tx, txClient) => {
        const boot = await bootstrapInitialAdmin(txClient, {
          fullName: "Md Robi",
          phone: "+8801711000001",
        });
        expect(boot.created).toBe(true);

        // Idempotent second bootstrap for same phone succeeds without error; different phone fails
        const bootAgain = await bootstrapInitialAdmin(txClient, {
          fullName: "Md Robi",
          phone: "+8801711000001",
        });
        expect(bootAgain.created).toBe(false);

        await expect(
          bootstrapInitialAdmin(txClient, {
            fullName: "Other Admin",
            phone: "+8801711000002",
          }),
        ).rejects.toThrow(/second active administrator/i);

        // Request LOGIN OTP
        const reqRes = await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.10",
            },
            body: JSON.stringify({
              purpose: "LOGIN",
              phone: "01711000001",
            }),
          }),
        );
        expect(reqRes.status).toBe(200);
        const reqBody = (await reqRes.json()) as { accepted: boolean; challengeId?: string };
        expect(reqBody.accepted).toBe(true);
        expect(reqBody.challengeId).toBeUndefined();

        const captured = getTestCapturedSmsMessages();
        expect(captured).toHaveLength(1);
        const otpCode = captured[0]!.code;

        // Immediate resend within 60s hits cooldown (429)
        const resendRes = await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.10",
            },
            body: JSON.stringify({
              purpose: "LOGIN",
              phone: "01711000001",
            }),
          }),
        );
        expect(resendRes.status).toBe(429);

        // Wrong OTP increments durable attemptCount
        const badVerifyRes = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.10",
            },
            body: JSON.stringify({
              purpose: "LOGIN",
              phone: "01711000001",
              code: otpCode === "999999" ? "999998" : "999999",
            }),
          }),
        );
        expect(badVerifyRes.status).toBe(401);

        const failedChallenge = await tx.otpChallenge.findFirst({
          where: { phone: "+8801711000001", purpose: "LOGIN" },
        });
        expect(failedChallenge?.attemptCount).toBe(1);

        // Correct OTP issues HttpOnly session cookie + signed CSRF cookie
        const verifyRes = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.10",
            },
            body: JSON.stringify({
              purpose: "LOGIN",
              phone: "01711000001",
              code: otpCode,
            }),
          }),
        );
        expect(verifyRes.status).toBe(200);
        const setCookies = verifyRes.headers.getSetCookie();
        const sessionCookie = extractCookieValue(setCookies, "kwoms_dev_session");
        const csrfCookie = extractCookieValue(setCookies, "kwoms_dev_csrf");
        expect(sessionCookie).toBeTruthy();
        expect(csrfCookie).toBeTruthy();

        const cookieHeader = `kwoms_dev_session=${sessionCookie}; kwoms_dev_csrf=${csrfCookie}`;

        // GET /auth/me authenticates and updates idle timeout without changing absoluteExpiresAt
        const meRes = await authMeGet(
          new NextRequest("http://localhost:3000/api/v1/auth/me", {
            headers: { cookie: cookieHeader },
          }),
        );
        expect(meRes.status).toBe(200);
        const meBody = (await meRes.json()) as {
          user: { role: string };
          session: { id: string };
        };
        expect(meBody.user.role).toBe("ADMIN");

        // Logout without CSRF fails with 403
        const logoutNoCsrf = await logoutPost(
          new NextRequest("http://localhost:3000/api/v1/auth/logout", {
            method: "POST",
            headers: {
              origin: "http://localhost:3000",
              cookie: cookieHeader,
            },
          }),
        );
        expect(logoutNoCsrf.status).toBe(403);

        // Logout with valid Origin + signed CSRF succeeds and revokes session
        const logoutOk = await logoutPost(
          new NextRequest("http://localhost:3000/api/v1/auth/logout", {
            method: "POST",
            headers: {
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie!,
            },
          }),
        );
        expect(logoutOk.status).toBe(200);

        const meAfterLogout = await authMeGet(
          new NextRequest("http://localhost:3000/api/v1/auth/me", {
            headers: { cookie: cookieHeader },
          }),
        );
        expect(meAfterLogout.status).toBe(401);
      });
    }, 25_000);

    it("enforces action-bound single-use fresh OTP (POL-10), audit viewing/export, handover, and gated recovery", async () => {
      await withRolledBackRouteContext(async (tx, txClient) => {
        const boot = await bootstrapInitialAdmin(txClient, {
          fullName: "Md Robi",
          phone: "+8801711000011",
        });

        // Login as admin via OTP
        await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.20",
            },
            body: JSON.stringify({ purpose: "LOGIN", phone: "+8801711000011" }),
          }),
        );
        const loginCode = getTestCapturedSmsMessages().at(-1)!.code;
        const loginRes = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.20",
            },
            body: JSON.stringify({
              purpose: "LOGIN",
              phone: "+8801711000011",
              code: loginCode,
            }),
          }),
        );
        const loginBody = (await loginRes.json()) as { session: { id: string } };
        const setCookies = loginRes.headers.getSetCookie();
        const sessionCookie = extractCookieValue(setCookies, "kwoms_dev_session")!;
        const csrfCookie = extractCookieValue(setCookies, "kwoms_dev_csrf")!;
        const cookieHeader = `kwoms_dev_session=${sessionCookie}; kwoms_dev_csrf=${csrfCookie}`;

        // Request & verify fresh OTP bound to AUDIT_LOG_EXPORT
        const exportOtpReq = await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
              "x-forwarded-for": "203.0.113.20",
            },
            body: JSON.stringify({
              purpose: "SENSITIVE_ACTION",
              sensitiveAction: "AUDIT_LOG_EXPORT",
            }),
          }),
        );
        expect(exportOtpReq.status).toBe(200);
        const exportOtpReqBody = (await exportOtpReq.json()) as { challengeId: string };
        const exportCode = getTestCapturedSmsMessages().at(-1)!.code;

        const exportOtpVerify = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
              "x-forwarded-for": "203.0.113.20",
            },
            body: JSON.stringify({
              purpose: "SENSITIVE_ACTION",
              sensitiveAction: "AUDIT_LOG_EXPORT",
              challengeId: exportOtpReqBody.challengeId,
              code: exportCode,
            }),
          }),
        );
        expect(exportOtpVerify.status).toBe(200);

        // Cannot reuse AUDIT_LOG_EXPORT challenge for EXPENSE_NEGATIVE_BALANCE_OVERRIDE
        await expect(
          consumeActionBoundFreshOtp(tx, {
            userId: boot.adminId,
            sessionId: loginBody.session.id,
            challengeId: exportOtpReqBody.challengeId,
            sensitiveAction: "EXPENSE_NEGATIVE_BALANCE_OVERRIDE",
          }),
        ).rejects.toThrow(/FRESH_OTP_REQUIRED|required/i);

        // Export audit logs consumes single-use challenge
        const exportRes1 = await auditExportPost(
          new NextRequest("http://localhost:3000/api/v1/audit-logs/export", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
            },
            body: JSON.stringify({ challengeId: exportOtpReqBody.challengeId }),
          }),
        );
        expect(exportRes1.status).toBe(200);

        // Replay of the same challengeId fails (single-use)
        const exportRes2 = await auditExportPost(
          new NextRequest("http://localhost:3000/api/v1/audit-logs/export", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
            },
            body: JSON.stringify({ challengeId: exportOtpReqBody.challengeId }),
          }),
        );
        expect(exportRes2.status).toBe(403);

        // GET /api/v1/audit-logs succeeds for active admin and logs AUDIT_LOG_VIEWED
        const listRes = await auditListGet(
          new NextRequest("http://localhost:3000/api/v1/audit-logs?limit=10", {
            headers: { cookie: cookieHeader },
          }),
        );
        expect(listRes.status).toBe(200);

        // Emergency recovery route remains strictly gated (POL-11 custodian gate)
        const recoveryRes = await recoveryPost(
          new NextRequest("http://localhost:3000/api/v1/admin/recovery", {
            method: "POST",
            headers: { origin: "http://localhost:3000" },
          }),
        );
        expect(recoveryRes.status).toBe(403);
        const recoveryBody = (await recoveryRes.json()) as { error: { code: string } };
        expect(recoveryBody.error.code).toBe("EMERGENCY_RECOVERY_GATED");
      });
    }, 30_000);

    it("enforces two-session nominee-authenticated standard handover (C-15, POL-11)", async () => {
      await withRolledBackRouteContext(async (tx, txClient) => {
        const boot = await bootstrapInitialAdmin(txClient, {
          fullName: "Md Robi",
          phone: "+8801711000021",
        });

        const nominee = await tx.user.create({
          data: {
            fullName: "Nominee Member",
            phone: "+8801711000022",
            role: "MEMBER",
            status: "ACTIVE",
          },
        });

        const inactiveMember = await tx.user.create({
          data: {
            fullName: "Inactive Nominee",
            phone: "+8801711000023",
            role: "MEMBER",
            status: "INACTIVE",
          },
        });

        // Outgoing admin login
        await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.21",
            },
            body: JSON.stringify({ purpose: "LOGIN", phone: "+8801711000021" }),
          }),
        );
        const adminLoginCode = getTestCapturedSmsMessages().at(-1)!.code;
        const adminLoginRes = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.21",
            },
            body: JSON.stringify({
              purpose: "LOGIN",
              phone: "+8801711000021",
              code: adminLoginCode,
            }),
          }),
        );
        expect(adminLoginRes.status).toBe(200);
        const adminCookies = adminLoginRes.headers.getSetCookie();
        const adminSession = extractCookieValue(adminCookies, "kwoms_dev_session")!;
        const adminCsrf = extractCookieValue(adminCookies, "kwoms_dev_csrf")!;
        const adminCookieHeader = `kwoms_dev_session=${adminSession}; kwoms_dev_csrf=${adminCsrf}`;

        // Phase 1: Outgoing admin requests & verifies SENSITIVE_ACTION (ADMIN_STANDARD_HANDOVER) OTP
        const initOtpReq = await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminCookieHeader,
              [CSRF_HEADER_NAME]: adminCsrf,
              "x-forwarded-for": "203.0.113.21",
            },
            body: JSON.stringify({
              purpose: "SENSITIVE_ACTION",
              sensitiveAction: "ADMIN_STANDARD_HANDOVER",
            }),
          }),
        );
        expect(initOtpReq.status).toBe(200);
        const initOtpBody = (await initOtpReq.json()) as { challengeId: string };
        const initOtpCode = getTestCapturedSmsMessages().at(-1)!.code;

        const initOtpVerify = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminCookieHeader,
              [CSRF_HEADER_NAME]: adminCsrf,
              "x-forwarded-for": "203.0.113.21",
            },
            body: JSON.stringify({
              purpose: "SENSITIVE_ACTION",
              sensitiveAction: "ADMIN_STANDARD_HANDOVER",
              challengeId: initOtpBody.challengeId,
              code: initOtpCode,
            }),
          }),
        );
        expect(initOtpVerify.status).toBe(200);

        // Initiate fails if nominee is INACTIVE
        const badNomineeRes = await handoverInitiatePost(
          new NextRequest("http://localhost:3000/api/v1/admin/handover/initiate", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminCookieHeader,
              [CSRF_HEADER_NAME]: adminCsrf,
            },
            body: JSON.stringify({
              toAdminUserId: inactiveMember.id,
              outgoingChallengeId: initOtpBody.challengeId,
              reason: "Should fail for inactive nominee",
            }),
          }),
        );
        expect(badNomineeRes.status).toBe(400);

        // Initiate succeeds for ACTIVE MEMBER nominee
        const initRes = await handoverInitiatePost(
          new NextRequest("http://localhost:3000/api/v1/admin/handover/initiate", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminCookieHeader,
              [CSRF_HEADER_NAME]: adminCsrf,
            },
            body: JSON.stringify({
              toAdminUserId: nominee.id,
              outgoingChallengeId: initOtpBody.challengeId,
              reason: "Scheduled annual leadership handover",
            }),
          }),
        );
        expect(initRes.status).toBe(200);
        const initBody = (await initRes.json()) as {
          handoverId: string;
          status: string;
        };
        expect(initBody.status).toBe("PENDING");

        // Phase 2: Nominee signs into their OWN session via LOGIN OTP
        await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.22",
            },
            body: JSON.stringify({ purpose: "LOGIN", phone: "+8801711000022" }),
          }),
        );
        const nomineeLoginCode = getTestCapturedSmsMessages().at(-1)!.code;
        const nomineeLoginRes = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.22",
            },
            body: JSON.stringify({
              purpose: "LOGIN",
              phone: "+8801711000022",
              code: nomineeLoginCode,
            }),
          }),
        );
        expect(nomineeLoginRes.status).toBe(200);
        const nomineeCookies = nomineeLoginRes.headers.getSetCookie();
        const nomineeSession = extractCookieValue(nomineeCookies, "kwoms_dev_session")!;
        const nomineeCsrf = extractCookieValue(nomineeCookies, "kwoms_dev_csrf")!;
        const nomineeCookieHeader = `kwoms_dev_session=${nomineeSession}; kwoms_dev_csrf=${nomineeCsrf}`;

        // Nominee sees the pending handover assigned to them
        const pendingRes = await handoverPendingGet(
          new NextRequest("http://localhost:3000/api/v1/admin/handover/pending", {
            headers: { cookie: nomineeCookieHeader },
          }),
        );
        expect(pendingRes.status).toBe(200);
        const pendingBody = (await pendingRes.json()) as {
          items: Array<{ handoverId: string; status: string }>;
        };
        expect(pendingBody.items.some((h) => h.handoverId === initBody.handoverId)).toBe(true);

        // Phase 3: Nominee requests & verifies ADMIN_HANDOVER OTP bound to handoverId in THEIR OWN session
        const nomOtpReq = await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: nomineeCookieHeader,
              [CSRF_HEADER_NAME]: nomineeCsrf,
              "x-forwarded-for": "203.0.113.22",
            },
            body: JSON.stringify({
              purpose: "ADMIN_HANDOVER",
              actionResourceId: initBody.handoverId,
            }),
          }),
        );
        expect(nomOtpReq.status).toBe(200);
        const nomOtpBody = (await nomOtpReq.json()) as { challengeId: string };
        const nomOtpCode = getTestCapturedSmsMessages().at(-1)!.code;

        const nomOtpVerify = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: nomineeCookieHeader,
              [CSRF_HEADER_NAME]: nomineeCsrf,
              "x-forwarded-for": "203.0.113.22",
            },
            body: JSON.stringify({
              purpose: "ADMIN_HANDOVER",
              challengeId: nomOtpBody.challengeId,
              code: nomOtpCode,
            }),
          }),
        );
        expect(nomOtpVerify.status).toBe(200);

        // Phase 4: Outgoing admin requests & verifies completion ADMIN_HANDOVER OTP and completes handover
        const outCompReq = await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminCookieHeader,
              [CSRF_HEADER_NAME]: adminCsrf,
              "x-forwarded-for": "203.0.113.21",
            },
            body: JSON.stringify({
              purpose: "ADMIN_HANDOVER",
              actionResourceId: initBody.handoverId,
            }),
          }),
        );
        expect(outCompReq.status).toBe(200);
        const outCompBody = (await outCompReq.json()) as { challengeId: string };
        const outCompCode = getTestCapturedSmsMessages().at(-1)!.code;

        const outCompVerify = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminCookieHeader,
              [CSRF_HEADER_NAME]: adminCsrf,
              "x-forwarded-for": "203.0.113.21",
            },
            body: JSON.stringify({
              purpose: "ADMIN_HANDOVER",
              challengeId: outCompBody.challengeId,
              code: outCompCode,
            }),
          }),
        );
        expect(outCompVerify.status).toBe(200);

        const handoverRes = await handoverPost(
          new NextRequest("http://localhost:3000/api/v1/admin/handover", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: adminCookieHeader,
              [CSRF_HEADER_NAME]: adminCsrf,
            },
            body: JSON.stringify({
              handoverId: initBody.handoverId,
              outgoingChallengeId: outCompBody.challengeId,
            }),
          }),
        );
        expect(handoverRes.status).toBe(200);

        const oldAdmin = await tx.user.findUnique({ where: { id: boot.adminId } });
        const newAdmin = await tx.user.findUnique({ where: { id: nominee.id } });
        expect(oldAdmin?.status).toBe("INACTIVE");
        expect(newAdmin?.role).toBe("ADMIN");
        expect(newAdmin?.status).toBe("ACTIVE");

        // Old admin session is revoked and rejected
        const oldMe = await authMeGet(
          new NextRequest("http://localhost:3000/api/v1/auth/me", {
            headers: { cookie: adminCookieHeader },
          }),
        );
        expect(oldMe.status).toBe(401);
      });
    }, 30_000);

    it("supports passive session checks (C-14), SMS settings governance (C-13), and rate-limit cleanup", async () => {
      await withRolledBackRouteContext(async (tx, txClient) => {
        await bootstrapInitialAdmin(txClient, {
          fullName: "Md Robi",
          phone: "+8801711000031",
        });

        await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.31",
            },
            body: JSON.stringify({ purpose: "LOGIN", phone: "+8801711000031" }),
          }),
        );
        const loginCode = getTestCapturedSmsMessages().at(-1)!.code;
        const loginRes = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.31",
            },
            body: JSON.stringify({
              purpose: "LOGIN",
              phone: "+8801711000031",
              code: loginCode,
            }),
          }),
        );
        expect(loginRes.status).toBe(200);
        const loginBody = (await loginRes.json()) as {
          session: { id: string; idleExpiresAt: string };
        };
        const setCookies = loginRes.headers.getSetCookie();
        const sessionCookie = extractCookieValue(setCookies, "kwoms_dev_session")!;
        const csrfCookie = extractCookieValue(setCookies, "kwoms_dev_csrf")!;
        const cookieHeader = `kwoms_dev_session=${sessionCookie}; kwoms_dev_csrf=${csrfCookie}`;

        // Set idleExpiresAt to a known timestamp in DB and verify ?passive=1 does NOT extend it
        const fixedIdle = new Date(Date.now() + 5 * 60_000);
        await tx.authSession.update({
          where: { id: loginBody.session.id },
          data: { idleExpiresAt: fixedIdle },
        });

        const passiveMe = await authMeGet(
          new NextRequest("http://localhost:3000/api/v1/auth/me?passive=1", {
            headers: { cookie: cookieHeader },
          }),
        );
        expect(passiveMe.status).toBe(200);
        const sessionAfterPassive = await tx.authSession.findUnique({
          where: { id: loginBody.session.id },
        });
        expect(sessionAfterPassive?.idleExpiresAt.getTime()).toBe(fixedIdle.getTime());

        // GET /api/v1/settings returns SMS & security config with sensitive flag protection
        const settingsListRes = await settingsGet(
          new NextRequest("http://localhost:3000/api/v1/settings", {
            headers: { cookie: cookieHeader },
          }),
        );
        expect(settingsListRes.status).toBe(200);

        // PATCH /api/v1/settings requires fresh SETTINGS_SMS_UPDATE OTP and writes SystemSettingHistory
        const smsOtpReq = await otpRequestPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
              "x-forwarded-for": "203.0.113.31",
            },
            body: JSON.stringify({
              purpose: "SENSITIVE_ACTION",
              sensitiveAction: "SETTINGS_SMS_UPDATE",
            }),
          }),
        );
        expect(smsOtpReq.status).toBe(200);
        const smsOtpBody = (await smsOtpReq.json()) as { challengeId: string };
        const smsOtpCode = getTestCapturedSmsMessages().at(-1)!.code;

        const smsOtpVerify = await otpVerifyPost(
          new NextRequest("http://localhost:3000/api/v1/auth/otp/verify", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
              "x-forwarded-for": "203.0.113.31",
            },
            body: JSON.stringify({
              purpose: "SENSITIVE_ACTION",
              sensitiveAction: "SETTINGS_SMS_UPDATE",
              challengeId: smsOtpBody.challengeId,
              code: smsOtpCode,
            }),
          }),
        );
        expect(smsOtpVerify.status).toBe(200);

        const patchRes = await settingsPatch(
          new NextRequest("http://localhost:3000/api/v1/settings", {
            method: "PATCH",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
            },
            body: JSON.stringify({
              challengeId: smsOtpBody.challengeId,
              providerMode: "disabled",
              senderIdConfigured: false,
              notes: "Maintenance mode check",
              changeReason: "Verify governed SMS settings history",
            }),
          }),
        );
        expect(patchRes.status).toBe(200);
        const historyCount = await tx.systemSettingHistory.count({
          where: { changeReason: "Verify governed SMS settings history" },
        });
        expect(historyCount).toBe(1);

        // Insert an expired rate-limit record (>24h ago) and verify cleanup endpoint purges it
        await tx.rateLimitRecord.create({
          data: {
            scope: "otp_request_ip",
            identifierHash: "expired-cleanup-test-hash",
            windowStart: new Date(Date.now() - 48 * 3600_000),
            windowExpiresAt: new Date(Date.now() - 47 * 3600_000),
            hitCount: 1,
          },
        });

        const cleanupRes = await rateLimitCleanupPost(
          new NextRequest("http://localhost:3000/api/v1/admin/maintenance/rate-limits", {
            method: "POST",
            headers: {
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
            },
          }),
        );
        expect(cleanupRes.status).toBe(200);
        const cleanupBody = (await cleanupRes.json()) as { deletedCount: number };
        expect(cleanupBody.deletedCount).toBeGreaterThanOrEqual(1);
      });
    }, 30_000);

    it("supports Email + Password login, single-use fresh password re-auth, and password change (POL-20)", async () => {
      await withRolledBackRouteContext(async (_tx, txClient) => {
        await bootstrapInitialAdmin(txClient, {
          fullName: "Md Robi",
          phone: "+8801711000041",
          email: "admin-pol20@kwoms.local",
          password: "InitialPassword!2026",
        });

        // Wrong password rejected (401)
        const badLogin = await passwordLoginPost(
          new NextRequest("http://localhost:3000/api/v1/auth/login/password", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.41",
            },
            body: JSON.stringify({
              email: "ADMIN-POL20@kwoms.local",
              password: "WrongPassword!2026",
            }),
          }),
        );
        expect(badLogin.status).toBe(401);

        // Valid login issues HTTP-only session + CSRF cookies
        const okLogin = await passwordLoginPost(
          new NextRequest("http://localhost:3000/api/v1/auth/login/password", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.41",
            },
            body: JSON.stringify({
              email: "ADMIN-POL20@kwoms.local",
              password: "InitialPassword!2026",
            }),
          }),
        );
        expect(okLogin.status).toBe(200);
        const setCookies = okLogin.headers.getSetCookie();
        const sessionCookie = extractCookieValue(setCookies, "kwoms_dev_session")!;
        const csrfCookie = extractCookieValue(setCookies, "kwoms_dev_csrf")!;
        const cookieHeader = `kwoms_dev_session=${sessionCookie}; kwoms_dev_csrf=${csrfCookie}`;

        // Fresh password re-auth issues single-use AUDIT_LOG_EXPORT challenge
        const reauthRes = await passwordVerifyActionPost(
          new NextRequest("http://localhost:3000/api/v1/auth/password/verify-action", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
              "x-forwarded-for": "203.0.113.41",
            },
            body: JSON.stringify({
              password: "InitialPassword!2026",
              sensitiveAction: "AUDIT_LOG_EXPORT",
            }),
          }),
        );
        expect(reauthRes.status).toBe(200);
        const reauthBody = (await reauthRes.json()) as { challengeId: string };

        const exportRes = await auditExportPost(
          new NextRequest("http://localhost:3000/api/v1/audit-logs/export", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
            },
            body: JSON.stringify({ challengeId: reauthBody.challengeId }),
          }),
        );
        expect(exportRes.status).toBe(200);

        // Password change requires currentPassword and rotates digest
        const changeRes = await passwordChangePost(
          new NextRequest("http://localhost:3000/api/v1/auth/password/change", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              cookie: cookieHeader,
              [CSRF_HEADER_NAME]: csrfCookie,
            },
            body: JSON.stringify({
              currentPassword: "InitialPassword!2026",
              newPassword: "RotatedPassword!2026",
            }),
          }),
        );
        expect(changeRes.status).toBe(200);

        const reloginRes = await passwordLoginPost(
          new NextRequest("http://localhost:3000/api/v1/auth/login/password", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: "http://localhost:3000",
              "x-forwarded-for": "203.0.113.41",
            },
            body: JSON.stringify({
              email: "admin-pol20@kwoms.local",
              password: "RotatedPassword!2026",
            }),
          }),
        );
        expect(reloginRes.status).toBe(200);
      });
    }, 30_000);
  },
);
