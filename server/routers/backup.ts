import { router } from "../_core/trpc";
import { exportApplicationBackup, restoreApplicationBackup } from "../infrastructure/repositories/backup";
import { getDb } from "../infrastructure/repositories/core";

import { z } from "zod";
import { auditMiddleware, localAdminProcedure } from "./shared";

export const backupRouter = router({
  export: localAdminProcedure.query(() => exportApplicationBackup()),
  restore: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        version: z.union([
          z.literal(1),
          z.literal(2),
          z.literal(3),
          z.literal(4),
        ]),
        exportedAt: z.string().optional(),
        tables: z.object({
          devices: z.array(z.record(z.string(), z.any())),
          deviceMetrics: z.array(z.record(z.string(), z.any())),
          printerCollectionStates: z.array(z.record(z.string(), z.any())),
          alerts: z.array(z.record(z.string(), z.any())),
          alertOccurrences: z
            .array(z.record(z.string(), z.any()))
            .optional()
            .default([]),
          emailNotificationSettings: z.array(z.record(z.string(), z.any())),
          emailNotificationRecipients: z.array(z.record(z.string(), z.any())),
          networkRanges: z.array(z.record(z.string(), z.any())),
          weatherSettings: z.array(z.record(z.string(), z.any())),
          deviceIdentitySettings: z
            .array(z.record(z.string(), z.any()))
            .optional()
            .default([]),
          snmpProfiles: z
            .array(z.record(z.string(), z.any()))
            .optional()
            .default([]),
          glpiComputerTypes: z
            .array(z.record(z.string(), z.any()))
            .optional()
            .default([]),
        }),
      })
    )
    .mutation(async ({ input }) => restoreApplicationBackup(input)),
  
  // Limpeza de dados antigos
  cleanup: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        metricsRetentionDays: z.number().int().min(1).max(365).default(90),
        alertsRetentionDays: z.number().int().min(1).max(365).default(30),
        occurrencesRetentionDays: z.number().int().min(1).max(365).default(90),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");
      
      const results = {
        metricsDeleted: 0,
        alertsDeleted: 0,
        occurrencesDeleted: 0,
      };
      
      // Remove métricas antigas
      const metricsResult = db.run(
        `DELETE FROM deviceMetrics WHERE observedAt < datetime('now', '-${input.metricsRetentionDays} days')`
      );
      results.metricsDeleted = metricsResult.changes;
      
      // Remove alertas resolvidos antigos
      const alertsResult = db.run(
        `DELETE FROM alerts WHERE status = 'resolved' AND resolvedAt < datetime('now', '-${input.alertsRetentionDays} days')`
      );
      results.alertsDeleted = alertsResult.changes;
      
      // Remove ocorrências de alertas antigas
      const occurrencesResult = db.run(
        `DELETE FROM alertOccurrences WHERE occurredAt < datetime('now', '-${input.occurrencesRetentionDays} days')`
      );
      results.occurrencesDeleted = occurrencesResult.changes;
      
      return results;
    }),
  
  // Compacta o banco de dados
  vacuum: localAdminProcedure
    .use(auditMiddleware)
    .mutation(async () => {
      const db = await getDb();
      if (!db) throw new Error("Database not available");
      
      db.run("VACUUM");
      
      return { success: true };
    }),
  
  // Retorna o tamanho do banco de dados
  size: localAdminProcedure.query(async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    
    const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";
    const resolvedPath = path.resolve(dbPath);
    
    if (!fs.existsSync(resolvedPath)) {
      return { sizeBytes: 0, sizeFormatted: "0 B" };
    }
    
    const stats = fs.statSync(resolvedPath);
    const sizeBytes = stats.size;
    
    // Formata o tamanho
    const units = ["B", "KB", "MB", "GB"];
    let size = sizeBytes;
    let unitIndex = 0;
    
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    
    const sizeFormatted = `${size.toFixed(2)} ${units[unitIndex]}`;
    
    return { sizeBytes, sizeFormatted };
  }),
});
