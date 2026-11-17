import { COOKIE_NAME } from "@shared/const";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { createDevice, getOverview, listDevices } from "./db";
import { isAuthDisabled } from "./_core/authMode";

const deviceTypeSchema = z.enum([
  "printer",
  "network",
  "router",
  "access_point",
  "ups",
  "server",
  "other",
]);
const snmpVersionSchema = z.enum(["v1", "v2c", "v3"]);
const localProcedure = isAuthDisabled ? publicProcedure : protectedProcedure;

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  overview: router({
    summary: localProcedure.query(() => getOverview()),
  }),

  devices: router({
    list: localProcedure.query(async () => {
      const result = await listDevices();
      return result ?? [];
    }),
    create: localProcedure
      .input(
        z.object({
          name: z.string().trim().min(2).max(160),
          ipAddress: z.string().trim().min(1).max(45),
          port: z.number().int().min(1).max(65535).default(161),
          deviceType: deviceTypeSchema,
          snmpVersion: snmpVersionSchema,
          manufacturer: z.string().trim().max(120).optional(),
          model: z.string().trim().max(160).optional(),
          location: z.string().trim().max(200).optional(),
          department: z.string().trim().max(120).optional(),
          groupName: z.string().trim().max(120).optional(),
          monitoringIntervalSec: z
            .number()
            .int()
            .min(30)
            .max(86400)
            .default(300),
        })
      )
      .mutation(async ({ input }) => {
        const device = await createDevice({
          ...input,
          manufacturer: input.manufacturer || null,
          model: input.model || null,
          location: input.location || null,
          department: input.department || null,
          groupName: input.groupName || null,
        });
        return device;
      }),
  }),
});

export type AppRouter = typeof appRouter;
