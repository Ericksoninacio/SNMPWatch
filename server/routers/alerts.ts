import { router } from "../_core/trpc";
import { explainWithAi } from "../infrastructure/integrations/aiProviders";
import { acknowledgeAlert, getAlertById, listAlertOccurrences, listAlerts, resolveAlertById } from "../infrastructure/repositories/alerts";

import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { auditMiddleware, localAdminProcedure, localProcedure } from "./shared";

export const alertsRouter = router({
  list: localProcedure.query(() => listAlerts()),
  occurrences: localProcedure
    .input(z.object({ alertId: z.number().int().positive() }))
    .query(({ input }) => listAlertOccurrences(input.alertId)),
  acknowledge: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => acknowledgeAlert(input.id)),
  resolve: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => resolveAlertById(input.id)),
  explain: localProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const alert = await getAlertById(input.id);
      if (!alert)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Alerta não encontrado",
        });
      const explanation = await explainWithAi({
        alerta: {
          id: alert.id,
          tipo: alert.type,
          severidade: alert.severity,
          descricaoOriginal: alert.description,
          status: alert.status,
          abertoEm: alert.openedAt,
          ultimaOcorrencia: alert.lastSeenAt,
          ocorrencias: alert.occurrenceCount,
          detalhes: alert.detailsJson ? JSON.parse(alert.detailsJson) : null,
        },
      });
      if (!explanation)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "A integração de IA está desabilitada",
        });
      return explanation;
    }),
});
