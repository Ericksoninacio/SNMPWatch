import { router } from "../_core/trpc";
import { getEnvironmentAlertSettings, saveEnvironmentAlertSettings } from "../infrastructure/repositories/environment";

import { listEnvironmentAlertTargets, normalizeEnvironmentAlertTarget } from "../infrastructure/workers/environmentAlerts";
import { whatsappService } from "../infrastructure/integrations/whatsapp/service";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { auditMiddleware, localAdminProcedure, localProcedure } from "./shared";

export const environmentAlertsRouter = router({
  config: localProcedure.query(async () => {
    const settings = await getEnvironmentAlertSettings();
    return {
      enabled: settings?.enabled === 1,
      targetConversationId: settings?.targetConversationId ?? "",
      targetLabel: settings?.targetLabel ?? null,
      temperatureHigh: settings?.temperatureHigh ?? 29,
      humidityHigh: settings?.humidityHigh ?? 70,
      repeatIntervalMinutes: settings?.repeatIntervalMinutes ?? 10,
      alertActive: settings?.alertActive === 1,
      lastAlertAt: settings?.lastAlertAt ?? null,
      lastNormalizedAt: settings?.lastNormalizedAt ?? null,
      whatsappConnected: whatsappService.getStatus().status === "connected",
    };
  }),
  targets: localProcedure.query(async () => {
    try {
      return await listEnvironmentAlertTargets();
    } catch (error) {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "Não foi possível listar os destinos",
      });
    }
  }),
  save: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        enabled: z.boolean(),
        targetConversationId: z.string().trim().max(64).optional(),
        targetLabel: z.string().trim().max(120).optional(),
        temperatureHigh: z.number().min(-50).max(150),
        humidityHigh: z.number().min(0).max(100),
        repeatIntervalMinutes: z.number().int().min(1).max(720),
      })
    )
    .mutation(async ({ input }) => {
      const current = await getEnvironmentAlertSettings();
      let targetConversationId = current?.targetConversationId ?? "";
      let targetLabel = current?.targetLabel ?? null;
      if (input.enabled) {
        const rawTarget = input.targetConversationId?.trim() ?? "";
        if (!rawTarget)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "Escolha para quem enviar os alertas (contato ou grupo do WhatsApp).",
          });
        try {
          targetConversationId = normalizeEnvironmentAlertTarget(rawTarget);
        } catch {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "Destino inválido: informe um telefone com DDI ou um grupo do WhatsApp.",
          });
        }
        targetLabel = input.targetLabel?.trim() || null;
      }
      await saveEnvironmentAlertSettings({
        enabled: input.enabled,
        targetConversationId,
        targetLabel,
        temperatureHigh: input.temperatureHigh,
        humidityHigh: input.humidityHigh,
        repeatIntervalMinutes: input.repeatIntervalMinutes,
      });
      return { success: true } as const;
    }),
});
