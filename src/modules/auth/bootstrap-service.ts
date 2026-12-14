import "server-only";

import type { PrismaClient } from "@/generated/prisma";
import { AppHttpError } from "@/lib/http/responses";
import { hashPassword, normalizeEmailAddress, normalizePhoneNumber } from "@/lib/security/crypto";
import { recordAuditEvent } from "@/modules/audit/audit-service";

export interface BootstrapInitialAdminInput {
  fullName: string;
  phone: string;
  email?: string;
  password?: string;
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

  let normalizedEmail: string | undefined;
  if (input.email?.trim()) {
    try {
      normalizedEmail = normalizeEmailAddress(input.email);
    } catch {
      throw new AppHttpError(
        400,
        "VALIDATION_ERROR",
        "INITIAL_ADMIN_EMAIL must be a valid email address",
      );
    }
  }

  let initialPasswordHash: string | undefined;
  if (input.password) {
    try {
      initialPasswordHash = await hashPassword(input.password);
    } catch (err) {
      throw new AppHttpError(
        400,
        "VALIDATION_ERROR",
        err instanceof Error ? err.message : "Invalid INITIAL_ADMIN_PASSWORD",
      );
    }
  }

  const now = new Date();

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
        email: true,
        passwordHash: true,
      },
    });

    if (existingActiveAdmin) {
      if (existingActiveAdmin.phone === normalizedPhone) {
        if (
          (normalizedEmail && existingActiveAdmin.email !== normalizedEmail) ||
          (initialPasswordHash && !existingActiveAdmin.passwordHash)
        ) {
          await tx.user.update({
            where: { id: existingActiveAdmin.id },
            data: {
              ...(normalizedEmail ? { email: normalizedEmail } : {}),
              ...(initialPasswordHash
                ? { passwordHash: initialPasswordHash, passwordUpdatedAt: now }
                : {}),
            },
          });
        }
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
        ...(normalizedEmail ? { email: normalizedEmail } : {}),
        ...(initialPasswordHash
          ? { passwordHash: initialPasswordHash, passwordUpdatedAt: now }
          : {}),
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
