import "server-only";

import type { Prisma, PrismaClient, UserRole } from "@/generated/prisma";
import { AppHttpError } from "@/lib/http/responses";

export type AuditDbClient = PrismaClient | Prisma.TransactionClient;

const FORBIDDEN_METADATA_KEY_PATTERN =
  /(otp|code|token|secret|password|authorization|cookie|hash|key)/i;

function sanitizeMetadataValue(value: unknown, depth = 0): unknown {
  if (depth > 5) {
    return "[TRUNCATED]";
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMetadataValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_METADATA_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitizeMetadataValue(entry, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export interface RecordAuditEventInput {
  actorUserId?: string | null;
  actorRoleSnapshot?: UserRole | string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Appends an immutable record to `audit_logs` while stripping any secret/OTP/token fields (FR-17-01..02, BR-58).
 */
export async function recordAuditEvent(db: AuditDbClient, input: RecordAuditEventInput) {
  const sanitized =
    input.metadata !== undefined && input.metadata !== null
      ? (sanitizeMetadataValue(input.metadata) as Prisma.InputJsonValue)
      : undefined;

  return db.auditLog.create({
    data: {
      actorUserId: input.actorUserId ?? null,
      actorRoleSnapshot: input.actorRoleSnapshot ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      requestId: input.requestId ?? null,
      metadata: sanitized,
    },
  });
}

export interface ActiveAdminActor {
  id: string;
  role: UserRole;
  status: string;
}

function assertActiveAdmin(actor: ActiveAdminActor): void {
  if (actor.role !== "ADMIN" || actor.status !== "ACTIVE") {
    throw new AppHttpError(403, "FORBIDDEN_ADMIN_ONLY", "Active administrator access is required");
  }
}

export interface ListAuditLogsQuery {
  cursor?: string;
  limit?: number;
  action?: string;
  entityType?: string;
}

/**
 * Lists audit logs for the active administrator and records an `AUDIT_LOG_VIEWED` audit event (FR-17-03, FR-17-05, BR-59).
 */
export async function listAuditLogsForAdmin(
  prisma: PrismaClient,
  actor: ActiveAdminActor,
  requestId: string,
  query: ListAuditLogsQuery = {},
) {
  assertActiveAdmin(actor);
  const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);

  return prisma.$transaction(async (tx) => {
    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      actorRoleSnapshot: actor.role,
      action: "AUDIT_LOG_VIEWED",
      entityType: "AuditLog",
      requestId,
      metadata: {
        filterAction: query.action ?? null,
        filterEntityType: query.entityType ?? null,
        limit,
      },
    });

    const where: Prisma.AuditLogWhereInput = {
      ...(query.action ? { action: query.action } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
    };

    const items = await tx.auditLog.findMany({
      where,
      take: limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    });

    const hasMore = items.length > limit;
    const pageItems = hasMore ? items.slice(0, limit) : items;
    const nextCursor = hasMore ? (pageItems[pageItems.length - 1]?.id ?? null) : null;

    return {
      items: pageItems,
      nextCursor,
    };
  });
}

/**
 * Exports audit logs for the active administrator (must be called only after consuming single-use AUDIT_LOG_EXPORT fresh OTP)
 * and records an `AUDIT_LOG_EXPORTED` audit event (FR-17-03, FR-17-05, POL-10).
 */
export async function exportAuditLogsForAdmin(
  tx: Prisma.TransactionClient,
  actor: ActiveAdminActor,
  requestId: string,
  query: { action?: string; entityType?: string; limit?: number } = {},
) {
  assertActiveAdmin(actor);
  const limit = Math.min(Math.max(query.limit ?? 500, 1), 2000);

  const items = await tx.auditLog.findMany({
    where: {
      ...(query.action ? { action: query.action } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
    },
    take: limit,
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
  });

  await recordAuditEvent(tx, {
    actorUserId: actor.id,
    actorRoleSnapshot: actor.role,
    action: "AUDIT_LOG_EXPORTED",
    entityType: "AuditLog",
    requestId,
    metadata: {
      exportedCount: items.length,
      filterAction: query.action ?? null,
      filterEntityType: query.entityType ?? null,
    },
  });

  return {
    exportedAt: new Date().toISOString(),
    count: items.length,
    items,
  };
}
