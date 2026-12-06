import { existsSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

export interface LoadLocalEnvOptions {
  cwd?: string;
  targetEnv?: Record<string, string | undefined>;
}

/**
 * Loads `.env.local` (higher priority) and `.env` (fallback) without overriding
 * variables already provided in the target environment. Suppresses dotenv stdout/stderr
 * banners so environment variable details are never exposed in terminal logs.
 */
export function loadLocalEnv(options: LoadLocalEnvOptions = {}): void {
  const cwd = options.cwd ?? process.cwd();
  const targetEnv = options.targetEnv ?? process.env;
  const candidateFiles = [".env.local", ".env"]
    .map((fileName) => path.resolve(cwd, fileName))
    .filter((filePath) => existsSync(filePath));

  if (candidateFiles.length === 0) {
    return;
  }

  dotenv.config({
    path: candidateFiles,
    processEnv: targetEnv,
    override: false,
    quiet: true,
  });
}
