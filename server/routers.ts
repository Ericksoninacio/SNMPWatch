import { COOKIE_NAME } from "@shared/const";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import {
  createDevice,
  createNetworkRange,
  getDeviceById,
  getOverview,
  listDeviceMetrics,
  listDevices,
  listNetworkRanges,
  updateDevice,
} from "./db";
import { isAuthDisabled } from "./_core/authMode";
import { testSnmpConnection } from "./snmp";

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
const ipv4CidrSchema = z
  .string()
  .trim()
  .regex(
    /^(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/,
    "Use o formato IPv4/CIDR, como 192.168.1.0/24"
  )
  .refine(value => {
    const [ip, prefix] = value.split("/");
    const octets = ip.split(".").map(Number);
    return (
      octets.every(octet => octet >= 0 && octet <= 255) && Number(prefix) <= 32
    );
  }, "Informe uma rede IPv4 válida com prefixo entre /0 e /32");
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
    metrics: localProcedure
      .input(z.object({ deviceId: z.number().int().positive() }))
      .query(({ input }) => listDeviceMetrics(input.deviceId)),
    config: localProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .query(async ({ input }) => {
        const device = await getDeviceById(input.id);
        if (!device) throw new Error("Dispositivo não encontrado");
        return {
          id: device.id,
          snmpVersion: device.snmpVersion,
          snmpCommunity: device.snmpCommunity,
        };
      }),
    create: localProcedure
      .input(
        z.object({
          name: z.string().trim().min(2).max(160),
          ipAddress: z.string().trim().min(1).max(45),
          port: z.number().int().min(1).max(65535).default(161),
          deviceType: deviceTypeSchema,
          snmpVersion: snmpVersionSchema,
          snmpCommunity: z.string().trim().min(1).max(160),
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
    update: localProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          name: z.string().trim().min(2).max(160),
          ipAddress: z.string().trim().min(1).max(45),
          port: z.number().int().min(1).max(65535),
          deviceType: deviceTypeSchema,
          snmpVersion: z.enum(["v1", "v2c"]),
          snmpCommunity: z.string().trim().min(1).max(160),
          manufacturer: z.string().trim().max(120).optional(),
          model: z.string().trim().max(160).optional(),
          location: z.string().trim().max(200).optional(),
          department: z.string().trim().max(120).optional(),
          monitoringIntervalSec: z.number().int().min(30).max(86400),
        })
      )
      .mutation(async ({ input }) => {
        const { id, ...values } = input;
        await updateDevice(id, {
          ...values,
          manufacturer: values.manufacturer || null,
          model: values.model || null,
          location: values.location || null,
          department: values.department || null,
        });
        return { id };
      }),
    test: localProcedure
      .input(
        z.object({
          ipAddress: z.string().trim().min(1).max(45),
          port: z.number().int().min(1).max(65535),
          snmpVersion: z.enum(["v1", "v2c"]),
          snmpCommunity: z.string().trim().min(1).max(160),
        })
      )
      .mutation(({ input }) =>
        testSnmpConnection({ ...input, community: input.snmpCommunity })
      ),
  }),

  networkRanges: router({
    list: localProcedure.query(async () => (await listNetworkRanges()) ?? []),
    create: localProcedure
      .input(
        z.object({
          cidr: ipv4CidrSchema,
          name: z.string().trim().max(120).optional(),
          description: z.string().trim().max(500).optional(),
        })
      )
      .mutation(async ({ input }) =>
        createNetworkRange({
          cidr: input.cidr,
          name: input.name || null,
          description: input.description || null,
        })
      ),
  }),
});

export type AppRouter = typeof appRouter;
