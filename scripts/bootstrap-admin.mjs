import { existsSync } from "node:fs";
import path from "node:path";
import { neonConfig } from "@neondatabase/serverless";
import { PrismaNeon } from "@prisma/adapter-neon";
import dotenv from "dotenv";
import ws from "ws";
import { PrismaClient } from "../src/generated/prisma/index.js";

neonConfig.webSocketConstructor = ws;

const candidateFiles = [".env.local", ".env"]
  .map((fileName) => path.resolve(process.cwd(), fileName))
  .filter((filePath) => existsSync(filePath));

if (candidateFiles.length > 0) {
  dotenv.config({ path: candidateFiles, override: false, quiet: true });
}

function normalizePhone(rawPhone) {
  const cleaned = String(rawPhone ?? "")
    .replace(/[\s\-()]/g, "")
    .trim();
  if (/^01[3-9]\d{8}$/.test(cleaned)) return `+88${cleaned}`;
  if (/^8801[3-9]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  if (/^\+8801[3-9]\d{8}$/.test(cleaned)) return cleaned;
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return cleaned;
  throw new Error("INITIAL_ADMIN_PHONE must be a valid phone number");
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const fullName = process.env.INITIAL_ADMIN_FULL_NAME?.trim();
  const rawPhone = process.env.INITIAL_ADMIN_PHONE?.trim();

  if (!databaseUrl || databaseUrl.includes("PLACEHOLDER_")) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (!fullName || !rawPhone) {
    throw new Error("INITIAL_ADMIN_FULL_NAME and INITIAL_ADMIN_PHONE must be set in environment");
  }

  const phone = normalizePhone(rawPhone);
  const adapter = new PrismaNeon({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const existingAdmin = await tx.user.findFirst({
        where: { role: "ADMIN", status: "ACTIVE" },
        select: { id: true, fullName: true, phone: true },
      });

      if (existingAdmin) {
        if (existingAdmin.phone === phone) {
          return { created: false, adminId: existingAdmin.id, fullName: existingAdmin.fullName };
        }
        throw new Error("Refusing to create a second active administrator (BR-04)");
      }

      const existingPhone = await tx.user.findUnique({
        where: { phone },
        select: { id: true },
      });
      if (existingPhone) {
        throw new Error("INITIAL_ADMIN_PHONE is already assigned to an existing user");
      }

      const created = await tx.user.create({
        data: {
          fullName,
          phone,
          role: "ADMIN",
          status: "ACTIVE",
        },
        select: { id: true, fullName: true },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: created.id,
          actorRoleSnapshot: "ADMIN",
          action: "INITIAL_ADMIN_BOOTSTRAPPED",
          entityType: "User",
          entityId: created.id,
          requestId: "cli-bootstrap",
          metadata: { bootstrapMode: "ENV_SECRET" },
        },
      });

      return { created: true, adminId: created.id, fullName: created.fullName };
    });

    console.log(
      JSON.stringify({
        ok: true,
        created: result.created,
        adminId: result.adminId,
        fullName: result.fullName,
      }),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Bootstrap failed");
  process.exit(1);
});
