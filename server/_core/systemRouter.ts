import { z } from "zod";
import { notifyOwner } from "./notification";
import {
  adminProcedure,
  protectedProcedure,
  publicProcedure,
  router,
} from "./trpc";
import { getPublicIpv4, listLocalIpv4Addresses } from "../networkInfo";

export const systemRouter = router({
  health: publicProcedure
    .input(
      z.object({
        timestamp: z.number().min(0, "timestamp cannot be negative"),
      })
    )
    .query(() => ({
      ok: true,
    })),

  /**
   * Endereços de rede do próprio servidor: IP público (consultado em serviço
   * externo, com cache de 5 minutos) e IPs privados das interfaces locais.
   * `refresh: true` força nova consulta do IP público.
   */
  networkInfo: protectedProcedure
    .input(z.object({ refresh: z.boolean().optional() }).optional().default({}))
    .query(async ({ input }) => {
      const publicIp = await getPublicIpv4({ refresh: input.refresh });
      return {
        publicIp: publicIp.ip,
        publicIpSource: "source" in publicIp ? publicIp.source : null,
        publicIpError: "error" in publicIp ? publicIp.error : null,
        localAddresses: listLocalIpv4Addresses(),
        checkedAt: Date.now(),
      };
    }),

  notifyOwner: adminProcedure
    .input(
      z.object({
        title: z.string().min(1, "title is required"),
        content: z.string().min(1, "content is required"),
      })
    )
    .mutation(async ({ input }) => {
      const delivered = await notifyOwner(input);
      return {
        success: delivered,
      } as const;
    }),
});
