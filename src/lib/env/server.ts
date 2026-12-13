import "server-only";

import { z } from "zod";

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1, "Must be a non-empty PostgreSQL connection string")
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === "postgresql:" || parsed.protocol === "postgres:";
      } catch {
        return false;
      }
    },
    { message: "Must be a valid postgres:// or postgresql:// URL" },
  );

const httpUrlSchema = z
  .string()
  .trim()
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Must be a valid http:// or https:// URL" },
  );

const optionalSecretSchema = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : undefined));

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["development", "preview", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: httpUrlSchema,
  DATABASE_URL: postgresUrlSchema,
  DATABASE_URL_UNPOOLED: postgresUrlSchema,
  AUTH_COOKIE_SECRET: z.string().trim().min(32, "Must be at least 32 characters long"),
  OTP_HMAC_SECRET: optionalSecretSchema,
  OTP_HMAC_SECRET_PREVIOUS: optionalSecretSchema,
  CSRF_SIGNING_SECRET: optionalSecretSchema,
  ALLOWED_ORIGINS: optionalSecretSchema,
  SMS_PROVIDER_MODE: z.enum(["sandbox", "disabled"]).optional(),
  INITIAL_ADMIN_FULL_NAME: optionalSecretSchema,
  INITIAL_ADMIN_PHONE: optionalSecretSchema,
  CRON_SECRET: optionalSecretSchema,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export interface AuthSecurityEnv {
  nodeEnv: ServerEnv["NODE_ENV"];
  appEnv: ServerEnv["APP_ENV"];
  appOrigin: string;
  allowedOrigins: string[];
  authCookieSecret: string;
  otpHmacSecret: string;
  otpHmacSecretPrevious?: string;
  csrfSigningSecret: string;
  smsProviderMode: "sandbox" | "disabled";
  cronSecret?: string;
}

export interface EnvValidationResult {
  valid: boolean;
  data?: ServerEnv;
  issues: Array<{ key: string; message: string }>;
}

/**
 * Validates raw environment input without ever echoing secret values in error messages.
 */
export function validateServerEnv(raw: Record<string, string | undefined>): EnvValidationResult {
  const result = serverEnvSchema.safeParse(raw);
  if (result.success) {
    return { valid: true, data: result.data, issues: [] };
  }

  return {
    valid: false,
    issues: result.error.issues.map((issue) => ({
      key: issue.path.join(".") || "env",
      message: issue.message,
    })),
  };
}

export function parseServerEnv(raw: Record<string, string | undefined> = process.env): ServerEnv {
  const result = validateServerEnv(raw);
  if (!result.valid || !result.data) {
    const summary = result.issues.map((issue) => `${issue.key}: ${issue.message}`).join("; ");
    throw new Error(`Invalid server environment configuration (${summary})`);
  }
  return result.data;
}

/**
 * Checks whether database connection strings appear configured with non-placeholder values.
 * Does not open a network connection or leak credentials.
 */
export function isDatabaseConfigured(
  raw: Record<string, string | undefined> = process.env,
): boolean {
  const pooled = raw.DATABASE_URL?.trim() ?? "";
  const unpooled = raw.DATABASE_URL_UNPOOLED?.trim() ?? "";
  if (!pooled || !unpooled) {
    return false;
  }
  if (pooled.includes("PLACEHOLDER_") || unpooled.includes("PLACEHOLDER_")) {
    return false;
  }
  return (
    postgresUrlSchema.safeParse(pooled).success && postgresUrlSchema.safeParse(unpooled).success
  );
}

/**
 * Resolves and strictly validates Milestone 2 authentication, CSRF, origin, and SMS runtime secrets.
 * In `preview` and `production`, dedicated OTP_HMAC_SECRET and CSRF_SIGNING_SECRET (>=32 chars)
 * and HTTPS origins are mandatory, and sandbox SMS is strictly disallowed.
 */
export function parseAuthSecurityEnv(
  raw: Record<string, string | undefined> = process.env,
): AuthSecurityEnv {
  const base = parseServerEnv(raw);
  const isDeployed = base.APP_ENV === "preview" || base.APP_ENV === "production";

  const appUrl = new URL(base.NEXT_PUBLIC_APP_URL);
  const appOrigin = appUrl.origin;

  if (isDeployed && appUrl.protocol !== "https:") {
    throw new Error("NEXT_PUBLIC_APP_URL must use https:// in preview and production environments");
  }

  const rawOrigins = base.ALLOWED_ORIGINS
    ? base.ALLOWED_ORIGINS.split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [appOrigin];

  const allowedOrigins = Array.from(
    new Set(
      rawOrigins.map((originCandidate) => {
        if (originCandidate === "*") {
          throw new Error("Wildcard origin '*' is prohibited in ALLOWED_ORIGINS");
        }
        const parsed = new URL(originCandidate);
        if (isDeployed && parsed.protocol !== "https:") {
          throw new Error("All ALLOWED_ORIGINS must use https:// in preview and production");
        }
        return parsed.origin;
      }),
    ),
  );

  if (!allowedOrigins.includes(appOrigin)) {
    allowedOrigins.unshift(appOrigin);
  }

  const otpHmacSecret = base.OTP_HMAC_SECRET ?? (isDeployed ? undefined : base.AUTH_COOKIE_SECRET);
  if (!otpHmacSecret || otpHmacSecret.length < 32) {
    throw new Error("OTP_HMAC_SECRET must be configured with at least 32 characters");
  }

  if (base.OTP_HMAC_SECRET_PREVIOUS && base.OTP_HMAC_SECRET_PREVIOUS.length < 32) {
    throw new Error("OTP_HMAC_SECRET_PREVIOUS must be at least 32 characters when provided");
  }

  const csrfSigningSecret =
    base.CSRF_SIGNING_SECRET ?? (isDeployed ? undefined : base.AUTH_COOKIE_SECRET);
  if (!csrfSigningSecret || csrfSigningSecret.length < 32) {
    throw new Error("CSRF_SIGNING_SECRET must be configured with at least 32 characters");
  }

  const smsProviderMode = base.SMS_PROVIDER_MODE ?? (isDeployed ? "disabled" : "sandbox");
  if (isDeployed && smsProviderMode === "sandbox") {
    throw new Error("Sandbox SMS provider is strictly prohibited in preview and production");
  }

  return {
    nodeEnv: base.NODE_ENV,
    appEnv: base.APP_ENV,
    appOrigin,
    allowedOrigins,
    authCookieSecret: base.AUTH_COOKIE_SECRET,
    otpHmacSecret,
    otpHmacSecretPrevious: base.OTP_HMAC_SECRET_PREVIOUS,
    csrfSigningSecret,
    smsProviderMode,
    cronSecret: base.CRON_SECRET,
  };
}
