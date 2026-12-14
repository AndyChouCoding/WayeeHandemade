import { auditLogs } from './db/schema.ts';
import type { Tx } from './db/client.ts';

/** Who acts: an admin user, or null for the customer through the public API (and system jobs). */
export interface Ctx {
  tx: Tx;
  userId: string | null;
}

export interface AuditTarget {
  type: string;
  id: string;
}

/** Appends an audit entry in the caller's transaction, so it commits or rolls back with the change. */
export async function audit(ctx: Ctx, action: string, target?: AuditTarget, metadata: Record<string, unknown> = {}): Promise<void> {
  await ctx.tx.insert(auditLogs).values({
    actorUserId: ctx.userId,
    action,
    targetType: target?.type ?? null,
    targetId: target?.id ?? null,
    metadata,
  });
}
