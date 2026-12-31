import { router } from "../_core/trpc";
import { createNetworkRange, deleteNetworkRange, listNetworkRanges, updateNetworkRange } from "../infrastructure/repositories/network";

import { z } from "zod";
import { auditMiddleware, ipv4CidrSchema, localProcedure } from "./shared";

export const networkRangesRouter = router({
  list: localProcedure.query(async () => (await listNetworkRanges()) ?? []),
  create: localProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        cidr: ipv4CidrSchema,
        name: z.string().trim().max(120).optional(),
        description: z.string().trim().max(500).optional(),
        scope: z.enum(["local", "remoto"]).default("local"),
      })
    )
    .mutation(async ({ input }) =>
      createNetworkRange({
        cidr: input.cidr,
        name: input.name || null,
        description: input.description || null,
        scope: input.scope,
      })
    ),
  update: localProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        id: z.number().int().positive(),
        cidr: ipv4CidrSchema,
        name: z.string().trim().max(120).optional(),
        description: z.string().trim().max(500).optional(),
        scope: z.enum(["local", "remoto"]).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const { id, ...values } = input;
      return updateNetworkRange(id, {
        cidr: values.cidr,
        name: values.name || null,
        description: values.description || null,
        ...(values.scope ? { scope: values.scope } : {}),
      });
    }),
  delete: localProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => deleteNetworkRange(input.id)),
});
