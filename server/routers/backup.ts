import { router } from "../_core/trpc";
import { exportApplicationBackup, restoreApplicationBackup } from "../infrastructure/repositories/backup";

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
});
