import "server-only";

import type { PrismaClient } from "@/generated/prisma";
import { AppHttpError } from "@/lib/http/responses";
import { normalizePhoneNumber } from "@/lib/security/crypto";
import { recordAuditEvent } from "@/modules/audit/audit-service";

export interface BootstrapInitialAdminInput {
  fullName: string;
  phone: string;
  requestId?: string;
}

export interface BootstrapInitialAdminResult {
  created: boolean;
  adminId: string;
  fullName: string;
}

/**
 * Idempotently provisions the single initial ACTIVE ADMIN from environment/deployment secrets (POL-11).
 * Refuses to create a second active administrator if a different active admin already exists.
 */
export async function bootstrapInitialAdmin(
  prisma: PrismaClient,
  input: BootstrapInitialAdminInput,
): Promise<BootstrapInitialAdminResult> {
  const fullName = input.fullName.trim();
  if (!fullName) {
    throw new AppHttpError(400, "VALIDATION_ERROR", "INITIAL_ADMIN_FULL_NAME is required");
  }

  let normalizedPhone: string;
  try {
    normalizedPhone = normalizePhoneNumber(input.phone);
  } catch {
    throw new AppHttpError(
      400,
      "VALIDATION_ERROR",
      "INITIAL_ADMIN_PHONE must be a valid phone number",
    );
  }

  return prisma.$transaction(async (tx) => {
    const existingActiveAdmin = await tx.user.findFirst({
      where: {
        role: "ADMIN",
        status: "ACTIVE",
      },
      select: {
        id: true,
        fullName: true,
        phone: true,
      },
    });

    if (existingActiveAdmin) {
      if (existingActiveAdmin.phone === normalizedPhone) {
        return {
          created: false,
          adminId: existingActiveAdmin.id,
          fullName: existingActiveAdmin.fullName,
        };
      }
      throw new AppHttpError(
        409,
        "ACTIVE_ADMIN_ALREADY_EXISTS",
        "Refusing to create a second active administrator (BR-04)",
      );
    }

    const existingByPhone = await tx.user.findUnique({
      where: { phone: normalizedPhone },
      select: { id: true, role: true },
    });

    if (existingByPhone) {
      throw new AppHttpError(
        409,
        "PHONE_ALREADY_REGISTERED",
        "Initial administrator phone is already assigned to another user",
      );
    }

    const admin = await tx.user.create({
      data: {
        fullName,
        phone: normalizedPhone,
        role: "ADMIN",
        status: "ACTIVE",
      },
      select: {
        id: true,
        fullName: true,
      },
    });

    await recordAuditEvent(tx, {
      actorUserId: admin.id,
      actorRoleSnapshot: "ADMIN",
      action: "INITIAL_ADMIN_BOOTSTRAPPED",
      entityType: "User",
      entityId: admin.id,
      requestId: input.requestId ?? "cli-bootstrap",
      metadata: {
        bootstrapMode: "ENV_SECRET",
      },
    });

    return {
      created: true,
      adminId: admin.id,
      fullName: admin.fullName,
    };
  });
}
