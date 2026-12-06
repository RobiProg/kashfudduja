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

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["development", "preview", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: httpUrlSchema,
  DATABASE_URL: postgresUrlSchema,
  DATABASE_URL_UNPOOLED: postgresUrlSchema,
  AUTH_COOKIE_SECRET: z.string().trim().min(32, "Must be at least 32 characters long"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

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
