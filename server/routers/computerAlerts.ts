import { z } from "zod";
import { router } from "../_core/trpc";
import {
  computerAlertChecks,
  computerAlertGroups,
  normalizeComputerAlertChecks,
} from "../domain/computerAlertRules";
import {
  getComputerAlertSettings,
  saveComputerAlertSettings,
} from "../infrastructure/repositories/computerAlerts";
import { auditMiddleware, localAdminProcedure, localProcedure } from "./shared";

export const computerAlertsRouter = router({
  config: localProcedure.query(async () => {
    const { checks, updatedAt, updatedBy } = await getComputerAlertSettings();
    return {
      groups: computerAlertGroups.map(group => ({
        id: group.id,
        label: group.label,
        description: group.description,
        checks: computerAlertChecks
          .filter(check => check.group === group.id)
          .map(check => ({
            id: check.id,
            label: check.label,
            description: check.description,
            enabled: checks[check.id],
          })),
      })),
      updatedAt,
      updatedBy,
    };
  }),
  save: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ checks: z.record(z.string(), z.boolean()) }))
    .mutation(async ({ input, ctx }) => {
      const checks = normalizeComputerAlertChecks(input.checks);
      await saveComputerAlertSettings(checks, ctx.user?.username ?? null);
      return { success: true as const, checks };
    }),
});
