import "server-only";

import type { OtpPurpose } from "@/generated/prisma";
import type { AuthSecurityEnv } from "@/lib/env/server";

export interface SendOtpSmsInput {
  toPhone: string;
  purpose: OtpPurpose;
  code: string;
  expiresInMinutes: number;
  actionLabel?: string;
}

export interface SendOtpSmsResult {
  provider: string;
  messageId: string;
}

export interface SmsProvider {
  readonly name: string;
  sendOtpSms(input: SendOtpSmsInput): Promise<SendOtpSmsResult>;
}

/**
 * Renders the approved OTP SMS template for the given purpose (POL-12).
 */
export function renderOtpSmsMessage(input: SendOtpSmsInput): string {
  switch (input.purpose) {
    case "LOGIN":
      return `KWOMS: Your login verification code is ${input.code}. Valid for ${input.expiresInMinutes} minutes. Do not share this code with anyone.`;
    case "ADMIN_RECOVERY":
      return `KWOMS Security: Your administrator recovery code is ${input.code}. Valid for ${input.expiresInMinutes} minutes. Never share this code.`;
    case "SENSITIVE_ACTION":
    case "ADMIN_HANDOVER": {
      const action = input.actionLabel?.trim() || "sensitive operation";
      return `KWOMS Security: Your verification code for ${action} is ${input.code}. Valid for ${input.expiresInMinutes} minutes. Never share this code.`;
    }
  }
}

export interface SandboxCapturedSms {
  toPhone: string;
  purpose: OtpPurpose;
  code: string;
  message: string;
  sentAt: Date;
}

const testCapturedMessages: SandboxCapturedSms[] = [];

/**
 * Private test-harness accessor for OTP verification during automated tests.
 * Throws immediately outside `NODE_ENV === "test"` (POL-12).
 */
export function getTestCapturedSmsMessages(): readonly SandboxCapturedSms[] {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Test SMS capture buffer is strictly restricted to NODE_ENV=test");
  }
  return testCapturedMessages;
}

export function clearTestCapturedSmsMessages(): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Test SMS capture buffer is strictly restricted to NODE_ENV=test");
  }
  testCapturedMessages.length = 0;
}

/**
 * Development and automated-test-only SMS sandbox transport (POL-12 Option C1).
 * Hard-fails if initialized or invoked in `preview` or `production`.
 * Never logs OTP values to stdout/stderr.
 */
export class SandboxSmsProvider implements SmsProvider {
  public readonly name = "sandbox";

  constructor(private readonly appEnv: AuthSecurityEnv["appEnv"]) {
    if (appEnv === "preview" || appEnv === "production") {
      throw new Error("SandboxSmsProvider is strictly prohibited in preview and production");
    }
  }

  async sendOtpSms(input: SendOtpSmsInput): Promise<SendOtpSmsResult> {
    if (this.appEnv === "preview" || this.appEnv === "production") {
      throw new Error("SandboxSmsProvider cannot send messages in preview or production");
    }

    const message = renderOtpSmsMessage(input);
    const messageId = `sandbox-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    if (process.env.NODE_ENV === "test") {
      testCapturedMessages.push({
        toPhone: input.toPhone,
        purpose: input.purpose,
        code: input.code,
        message,
        sentAt: new Date(),
      });
    }

    return { provider: this.name, messageId };
  }
}

export function createSmsProvider(env: AuthSecurityEnv): SmsProvider {
  if (env.smsProviderMode === "sandbox") {
    return new SandboxSmsProvider(env.appEnv);
  }

  throw new Error(
    "Live SMS provider is not configured (POL-12 live vendor and sender ID remain deferred)",
  );
}
