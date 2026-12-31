import { router } from "../_core/trpc";
import { authSessions, securityAuditLogs } from "../../drizzle/schema";
import { getDb } from "../infrastructure/repositories/core";

import { recordAudit } from "../services/security";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gte, like, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { localAdminProcedure } from "./shared";

export const securityRouter = router({
  audit: localAdminProcedure
    .input(
      z
        .object({
          userId: z.number().int().positive().optional(),
          actor: z.string().trim().max(120).optional(),
          eventType: z.string().max(60).optional(),
          result: z.string().max(20).optional(),
          from: z.coerce.date().optional(),
          to: z.coerce.date().optional(),
          limit: z.number().int().min(1).max(500).default(100),
        })
        .optional()
    )
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) return [];
      await recordAudit({
        eventType: "AUDIT_VIEWED",
        result: "SUCCESS",
        description: "Consulta da central de auditoria",
        userId: ctx.user.id,
        username: ctx.user.username,
      });
      const filters = [
        input?.userId
          ? eq(securityAuditLogs.userId, input.userId)
          : undefined,
        // Filtro por Usuário / IP: casa com o nome do usuário ou com o IP
        // de origem (parcial, case-insensitive no SQLite para ASCII).
        input?.actor
          ? or(
              like(securityAuditLogs.username, `%${input.actor}%`),
              like(securityAuditLogs.ipAddress, `%${input.actor}%`)
            )
          : undefined,
        input?.eventType
          ? eq(securityAuditLogs.eventType, input.eventType)
          : undefined,
        input?.result
          ? eq(securityAuditLogs.result, input.result)
          : undefined,
        input?.from
          ? gte(securityAuditLogs.occurredAt, input.from)
          : undefined,
        input?.to ? lte(securityAuditLogs.occurredAt, input.to) : undefined,
      ].filter(Boolean) as any[];
      return db
        .select()
        .from(securityAuditLogs)
        .where(filters.length ? and(...filters) : undefined)
        .orderBy(desc(securityAuditLogs.occurredAt))
        .limit(input?.limit ?? 100);
    }),
  sessions: localAdminProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];
    return db
      .select()
      .from(authSessions)
      .where(
        sql`${authSessions.revokedAt} IS NULL AND ${authSessions.expiresAt} > unixepoch() * 1000`
      )
      .orderBy(desc(authSessions.lastSeenAt));
  }),
  revokeSession: localAdminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      await db
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(eq(authSessions.id, input.id));
      await recordAudit({
        eventType: "SESSION_REVOKED",
        result: "SUCCESS",
        description: "Sessão revogada pelo administrador",
        userId: ctx.user.id,
        username: ctx.user.username,
        sessionId: input.id,
      });
      return { success: true as const };
    }),
});
