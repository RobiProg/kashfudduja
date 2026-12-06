import "server-only";

import { neonConfig } from "@neondatabase/serverless";
import { PrismaNeon } from "@prisma/adapter-neon";
import ws from "ws";
import { PrismaClient } from "@/generated/prisma";
import { parseServerEnv } from "@/lib/env/server";

neonConfig.webSocketConstructor = ws;

const globalForPrisma = globalThis as unknown as {
  kwomsPrisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  const { DATABASE_URL } = parseServerEnv();
  const adapter = new PrismaNeon({ connectionString: DATABASE_URL });
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

/**
 * Returns the lazily instantiated Prisma client backed by Neon's serverless pool adapter.
 * Lazy creation ensures `next build` and non-DB routes do not open connections at import time.
 */
export function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.kwomsPrisma) {
    globalForPrisma.kwomsPrisma = createPrismaClient();
  }
  return globalForPrisma.kwomsPrisma;
}
