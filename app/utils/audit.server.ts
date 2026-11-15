import { Prisma } from "@prisma/client";

/**
 * Records an audit log entry within a Prisma transaction or direct client.
 *
 * @param tx - The Prisma transaction or PrismaClient instance
 * @param actorId - The user id performing the action
 * @param action - Action identifier (e.g. "AD_APPROVE", "USER_ROLE_CHANGE", etc.)
 * @param targetType - Type of target entity ("Ad", "User", "Organization", "Brand", "Report", etc.)
 * @param targetId - Target record ID (optional)
 * @param detail - Optional arbitrary metadata or JSON payload
 */
export async function logAudit(
  tx: Prisma.TransactionClient,
  actorId: string,
  action: string,
  targetType: string,
  targetId?: string | null,
  detail?: any
) {
  return tx.auditLog.create({
    data: {
      actorId,
      action,
      targetType,
      targetId: targetId ?? null,
      detail: detail !== undefined ? detail : Prisma.JsonNull,
    },
  });
}

