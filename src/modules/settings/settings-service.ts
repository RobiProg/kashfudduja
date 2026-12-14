import "server-only";

import type { Prisma, PrismaClient } from "@/generated/prisma";
import { getDhakaTodayDateString, parseIsoCalendarDate } from "@/lib/dates/dhaka";
import type { AuthSecurityEnv } from "@/lib/env/server";
import { formatMoney, parseMoney } from "@/lib/finance/money";
import { AppHttpError } from "@/lib/http/responses";
import { type ActiveAdminActor, recordAuditEvent } from "@/modules/audit/audit-service";
import { consumeActionBoundFreshOtp } from "@/modules/auth/fresh-otp-guard";

export interface SmsSettingPayload {
  providerMode: "sandbox" | "disabled";
  senderIdConfigured: boolean;
  notes?: string;
}

export interface UpdateSmsSettingInput {
  challengeId: string;
  providerMode: "sandbox" | "disabled";
  senderIdConfigured?: boolean;
  notes?: string;
  changeReason: string;
  requestId: string;
}

function assertActiveAdmin(actor: ActiveAdminActor): void {
  if (actor.role !== "ADMIN" || actor.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN_ADMIN_ONLY", "Active administrator access is required");
  }
}

function sanitizeSettingValue(value: unknown, isSensitive: boolean): unknown {
  if (isSensitive) {
    return { redacted: true };
  }
  return value;
}

export const SMS_SETTING_KEY = "sms.provider.config";
export const CONTRIBUTION_SETTING_KEY = "contributions.config";

export interface ContributionConfigPayload {
  designatedFundId: string;
  monthlyRate: string;
}

export interface UpdateContributionConfigInput {
  challengeId: string;
  designatedFundId: string;
  monthlyRate: string | number;
  changeReason: string;
  requestId: string;
}

function parseContributionConfig(value: unknown): ContributionConfigPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AppHttpError(
      500,
      "INVALID_CONTRIBUTION_CONFIG",
      "Stored contribution configuration is invalid",
    );
  }

  const record = value as Record<string, unknown>;
  if (
    typeof record.designatedFundId !== "string" ||
    !record.designatedFundId ||
    typeof record.monthlyRate !== "string"
  ) {
    throw new AppHttpError(
      500,
      "INVALID_CONTRIBUTION_CONFIG",
      "Stored contribution configuration is incomplete",
    );
  }

  const monthlyRate = parseMoney(record.monthlyRate, {
    allowZero: false,
    fieldName: "monthlyRate",
  });
  return {
    designatedFundId: record.designatedFundId,
    monthlyRate: formatMoney(monthlyRate),
  };
}

function firstDayOfMonth(year: number, month: number): Date {
  return new Date(Date.UTC(year, month - 1, 1));
}

function nextCalendarMonth(year: number, month: number): { year: number; month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

export async function resolveContributionConfigAt(
  prisma: PrismaClient | Prisma.TransactionClient,
  targetYear: number,
  targetMonth: number,
): Promise<ContributionConfigPayload & { effectiveFrom: Date }> {
  const monthStart = firstDayOfMonth(targetYear, targetMonth);
  const setting = await prisma.systemSetting.findUnique({
    where: { key: CONTRIBUTION_SETTING_KEY },
    include: {
      history: {
        orderBy: { effectiveFrom: "desc" },
      },
    },
  });

  if (!setting) {
    throw new AppHttpError(
      409,
      "CONTRIBUTION_CONFIG_MISSING",
      "Contribution fund and monthly rate must be configured before generating obligations",
    );
  }

  const history = setting.history.find((item) => item.effectiveFrom <= monthStart);
  const value = history ? history.value : setting.value;
  const effectiveFrom = history?.effectiveFrom ?? setting.createdAt;
  const config = parseContributionConfig(value);

  const fund = await prisma.fund.findUnique({
    where: { id: config.designatedFundId },
    select: { id: true, status: true, isZakat: true },
  });
  if (!fund || fund.status !== "ACTIVE" || fund.isZakat) {
    throw new AppHttpError(
      409,
      "CONTRIBUTION_FUND_UNAVAILABLE",
      "The configured contribution fund must be an ACTIVE non-Zakat permanent fund",
    );
  }

  return { ...config, effectiveFrom };
}

export async function getContributionConfigForAdmin(prisma: PrismaClient, actor: ActiveAdminActor) {
  assertActiveAdmin(actor);
  const setting = await prisma.systemSetting.findUnique({
    where: { key: CONTRIBUTION_SETTING_KEY },
    include: {
      history: {
        orderBy: { effectiveFrom: "desc" },
        take: 5,
      },
    },
  });

  if (!setting) {
    return { configured: false as const, value: null, recentHistory: [] };
  }

  const value = parseContributionConfig(setting.value);
  return {
    configured: true as const,
    value,
    updatedAt: setting.updatedAt,
    recentHistory: setting.history.map((item) => ({
      id: item.id,
      effectiveFrom: item.effectiveFrom,
      effectiveTo: item.effectiveTo,
      changeReason: item.changeReason,
      value: parseContributionConfig(item.value),
    })),
  };
}

export async function updateContributionConfigForAdmin(
  prisma: PrismaClient,
  actor: ActiveAdminActor,
  sessionId: string,
  input: UpdateContributionConfigInput,
) {
  assertActiveAdmin(actor);

  const monthlyRate = parseMoney(input.monthlyRate, {
    allowZero: false,
    fieldName: "monthlyRate",
  });
  const trimmedReason = input.changeReason.trim();
  if (!trimmedReason) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "changeReason is required");
  }

  const now = new Date();
  const dhakaDate = parseIsoCalendarDate(getDhakaTodayDateString(now), "currentDate");
  const currentYear = dhakaDate.getUTCFullYear();
  const currentMonth = dhakaDate.getUTCMonth() + 1;
  const nextMonth = nextCalendarMonth(currentYear, currentMonth);

  return prisma.$transaction(async (tx) => {
    await consumeActionBoundFreshOtp(tx, {
      userId: actor.id,
      sessionId,
      challengeId: input.challengeId,
      sensitiveAction: "CONTRIBUTION_CONFIG_UPDATE",
      now,
    });

    const fund = await tx.fund.findUnique({
      where: { id: input.designatedFundId },
      select: { id: true, status: true, isZakat: true },
    });
    if (!fund || fund.status !== "ACTIVE" || fund.isZakat) {
      throw new AppHttpError(
        422,
        "CONTRIBUTION_FUND_INVALID",
        "Contribution fund must be an ACTIVE non-Zakat permanent fund",
      );
    }

    const existing = await tx.systemSetting.findUnique({
      where: { key: CONTRIBUTION_SETTING_KEY },
      select: { id: true, key: true, createdAt: true },
    });
    const effectiveFrom = existing
      ? firstDayOfMonth(nextMonth.year, nextMonth.month)
      : firstDayOfMonth(currentYear, currentMonth);
    const nextValue: ContributionConfigPayload = {
      designatedFundId: fund.id,
      monthlyRate: formatMoney(monthlyRate),
    };

    const setting = existing
      ? await tx.systemSetting.update({
          where: { id: existing.id },
          data: {
            value: nextValue as unknown as Prisma.InputJsonValue,
            description: "Designated contribution fund and monthly rate (POL-01/POL-02)",
            isSensitive: false,
            updatedByUserId: actor.id,
          },
        })
      : await tx.systemSetting.create({
          data: {
            key: CONTRIBUTION_SETTING_KEY,
            value: nextValue as unknown as Prisma.InputJsonValue,
            description: "Designated contribution fund and monthly rate (POL-01/POL-02)",
            isSensitive: false,
            updatedByUserId: actor.id,
          },
        });

    await tx.systemSettingHistory.updateMany({
      where: {
        settingId: setting.id,
        effectiveTo: null,
      },
      data: {
        effectiveTo: now,
      },
    });

    const history = await tx.systemSettingHistory.create({
      data: {
        settingId: setting.id,
        settingKey: setting.key,
        value: nextValue as unknown as Prisma.InputJsonValue,
        effectiveFrom,
        effectiveTo: null,
        changeReason: trimmedReason,
        changedByUserId: actor.id,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      actorRoleSnapshot: actor.role,
      action: "CONTRIBUTION_CONFIG_UPDATED",
      entityType: "SystemSetting",
      entityId: setting.id,
      requestId: input.requestId,
      metadata: {
        settingKey: setting.key,
        designatedFundId: fund.id,
        monthlyRate: nextValue.monthlyRate,
        effectiveFrom: effectiveFrom.toISOString(),
        historyId: history.id,
      },
    });

    return {
      value: nextValue,
      effectiveFrom,
      historyId: history.id,
    };
  });
}

/**
 * Lists system settings for the active administrator, masking any `isSensitive` values
 * so secrets are never returned to clients (`FR-18-04`, `NFR-6-03`).
 */
export async function listSettingsForAdmin(
  prisma: PrismaClient,
  actor: ActiveAdminActor,
  env: AuthSecurityEnv,
) {
  assertActiveAdmin(actor);

  const settings = await prisma.systemSetting.findMany({
    orderBy: { key: "asc" },
    include: {
      history: {
        orderBy: { effectiveFrom: "desc" },
        take: 5,
      },
    },
  });

  return {
    runtimeSmsMode: env.smsProviderMode,
    liveSmsVendorConfigured: false,
    items: settings.map((setting) => ({
      id: setting.id,
      key: setting.key,
      description: setting.description,
      isSensitive: setting.isSensitive,
      value: sanitizeSettingValue(setting.value, setting.isSensitive),
      updatedAt: setting.updatedAt,
      recentHistory: setting.history.map((h) => ({
        id: h.id,
        effectiveFrom: h.effectiveFrom,
        effectiveTo: h.effectiveTo,
        changeReason: h.changeReason,
        value: sanitizeSettingValue(h.value, setting.isSensitive),
      })),
    })),
  };
}

/**
 * Updates SMS provider configuration (`SETTINGS_SMS_UPDATE`, `FR-18-04`, `FR-18-05`, `FR-18-06`):
 * - Requires single-use fresh OTP bound to `SETTINGS_SMS_UPDATE`.
 * - Enforces `POL-12` environment rule (sandbox disallowed in `preview` / `production`).
 * - Records effective-dated `SystemSettingHistory` and immutable `AuditLog` without secrets.
 */
export async function updateSmsSettingsForAdmin(
  prisma: PrismaClient,
  env: AuthSecurityEnv,
  actor: ActiveAdminActor,
  sessionId: string,
  input: UpdateSmsSettingInput,
) {
  assertActiveAdmin(actor);

  const isDeployed = env.appEnv === "preview" || env.appEnv === "production";
  if (isDeployed && input.providerMode === "sandbox") {
    throw new AppHttpError(
      400,
      "SANDBOX_PROHIBITED_IN_DEPLOYED_ENV",
      "Sandbox SMS mode is strictly prohibited in preview and production (POL-12)",
    );
  }

  const trimmedReason = input.changeReason.trim();
  if (!trimmedReason) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "changeReason is required");
  }

  const now = new Date();
  const nextValue: SmsSettingPayload = {
    providerMode: input.providerMode,
    senderIdConfigured: Boolean(input.senderIdConfigured),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
  };

  return prisma.$transaction(async (tx) => {
    await consumeActionBoundFreshOtp(tx, {
      userId: actor.id,
      sessionId,
      challengeId: input.challengeId,
      sensitiveAction: "SETTINGS_SMS_UPDATE",
      now,
    });

    const existing = await tx.systemSetting.findUnique({
      where: { key: SMS_SETTING_KEY },
      select: { id: true },
    });

    const setting = existing
      ? await tx.systemSetting.update({
          where: { id: existing.id },
          data: {
            value: nextValue as unknown as Prisma.InputJsonValue,
            description: "SMS transport mode and non-secret provider metadata (POL-12)",
            isSensitive: false,
            updatedByUserId: actor.id,
          },
        })
      : await tx.systemSetting.create({
          data: {
            key: SMS_SETTING_KEY,
            value: nextValue as unknown as Prisma.InputJsonValue,
            description: "SMS transport mode and non-secret provider metadata (POL-12)",
            isSensitive: false,
            updatedByUserId: actor.id,
          },
        });

    await tx.systemSettingHistory.updateMany({
      where: {
        settingId: setting.id,
        effectiveTo: null,
      },
      data: {
        effectiveTo: now,
      },
    });

    const history = await tx.systemSettingHistory.create({
      data: {
        settingId: setting.id,
        settingKey: setting.key,
        value: nextValue as unknown as Prisma.InputJsonValue,
        effectiveFrom: now,
        effectiveTo: null,
        changeReason: trimmedReason,
        changedByUserId: actor.id,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      actorRoleSnapshot: actor.role,
      action: "SETTINGS_SMS_UPDATED",
      entityType: "SystemSetting",
      entityId: setting.id,
      requestId: input.requestId,
      metadata: {
        settingKey: setting.key,
        providerMode: nextValue.providerMode,
        senderIdConfigured: nextValue.senderIdConfigured,
        historyId: history.id,
      },
    });

    return {
      setting: {
        id: setting.id,
        key: setting.key,
        value: nextValue,
        updatedAt: setting.updatedAt,
      },
      historyId: history.id,
    };
  });
}
