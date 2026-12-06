import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadLocalEnv } from "../src/lib/env/load-local-env";
import { isDatabaseConfigured, parseServerEnv, validateServerEnv } from "../src/lib/env/server";

const validEnv = {
  NODE_ENV: "development",
  APP_ENV: "development",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://user:pass@ep-pooler.aws.neon.tech/kwoms_dev?sslmode=require",
  DATABASE_URL_UNPOOLED: "postgresql://user:pass@ep-direct.aws.neon.tech/kwoms_dev?sslmode=require",
  AUTH_COOKIE_SECRET: "a-sufficiently-long-32-character-secret-value",
};

describe("server environment validation", () => {
  it("accepts a complete valid Neon + Next.js configuration", () => {
    const parsed = parseServerEnv(validEnv);
    expect(parsed.APP_ENV).toBe("development");
    expect(parsed.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
    expect(isDatabaseConfigured(validEnv)).toBe(true);
  });

  it("rejects missing required values without leaking secret input in error text", () => {
    const secretLike = "super-secret-value-not-to-be-logged";
    const result = validateServerEnv({
      ...validEnv,
      DATABASE_URL: "not-a-url",
      AUTH_COOKIE_SECRET: secretLike.slice(0, 10),
    });

    expect(result.valid).toBe(false);
    expect(result.issues.map((item) => item.key)).toContain("DATABASE_URL");
    expect(result.issues.map((item) => item.key)).toContain("AUTH_COOKIE_SECRET");
    expect(JSON.stringify(result.issues)).not.toContain(secretLike.slice(0, 10));
  });

  it("treats placeholder Neon URLs as not configured", () => {
    expect(
      isDatabaseConfigured({
        DATABASE_URL:
          "postgresql://PLACEHOLDER_USER:PLACEHOLDER_PASSWORD@ep-placeholder.neon.tech/kwoms_dev",
        DATABASE_URL_UNPOOLED:
          "postgresql://PLACEHOLDER_USER:PLACEHOLDER_PASSWORD@ep-placeholder.neon.tech/kwoms_dev",
      }),
    ).toBe(false);
  });

  it("loads .env.local over .env without overriding explicit environment variables", () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "kwoms-env-test-"));
    try {
      writeFileSync(
        path.join(tmpDir, ".env"),
        'FROM_ENV="from-dot-env"\nSHARED_KEY="from-dot-env"\nEXPLICIT_KEY="from-dot-env"\n',
      );
      writeFileSync(
        path.join(tmpDir, ".env.local"),
        'FROM_LOCAL="from-dot-env-local"\nSHARED_KEY="from-dot-env-local"\nEXPLICIT_KEY="from-dot-env-local"\n',
      );

      const targetEnv: Record<string, string | undefined> = {
        EXPLICIT_KEY: "from-shell",
      };

      loadLocalEnv({ cwd: tmpDir, targetEnv });

      expect(targetEnv.EXPLICIT_KEY).toBe("from-shell");
      expect(targetEnv.SHARED_KEY).toBe("from-dot-env-local");
      expect(targetEnv.FROM_LOCAL).toBe("from-dot-env-local");
      expect(targetEnv.FROM_ENV).toBe("from-dot-env");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
