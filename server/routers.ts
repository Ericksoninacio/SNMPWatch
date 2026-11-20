import { COOKIE_NAME } from "@shared/const";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import {
  createDevice,
  deleteDevice,
  createNetworkRange,
  getDeviceById,
  getOverview,
  listDeviceMetrics,
  listNetworkTrafficSummaries,
  listDevices,
  listNetworkRanges,
  recordDeviceCheck,
  replaceDeviceMetrics,
  updateDevice,
  updateNetworkRangeDiscovery,
} from "./db";
import { isAuthDisabled } from "./_core/authMode";
import {
  discoverHost,
  expandIpv4Cidr,
  inferManufacturer,
  pollDevice,
  testSnmpConnection,
} from "./snmp";

const deviceTypeSchema = z.enum([
  "printer",
  "network",
  "router",
  "access_point",
  "ups",
  "server",
  "facial",
  "thermostat",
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
    networkTraffic: localProcedure
      .input(
        z.object({ deviceIds: z.array(z.number().int().positive()).max(500) })
      )
      .query(({ input }) => listNetworkTrafficSummaries(input.deviceIds)),
    refresh: localProcedure
      .input(z.object({ deviceId: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        const device = await getDeviceById(input.deviceId);
        if (!device) throw new Error("Dispositivo não encontrado");
        if (device.snmpVersion === "v3")
          throw new Error("SNMPv3 ainda não é suportado pelo coletor");
        const result = await pollDevice(device);
        if (!device.manufacturer || !device.model)
          await updateDevice(device.id, {
            manufacturer:
              device.manufacturer ??
              inferManufacturer(
                `${result.sysDescr ?? ""} ${result.sysName ?? ""}`
              ),
            model: device.model ?? result.sysDescr?.slice(0, 160) ?? null,
          });
        if (device.deviceType === "printer")
          await replaceDeviceMetrics(
            device.id,
            "printerMetrics" in result ? (result.printerMetrics ?? []) : []
          );
        else if (device.deviceType === "ups")
          await replaceDeviceMetrics(device.id, result.upsMetrics ?? []);
        else if (
          ["network", "router", "access_point"].includes(device.deviceType)
        )
          await replaceDeviceMetrics(device.id, result.networkMetrics ?? []);
        await recordDeviceCheck(device.id, { online: true });
        return { success: true, checkedAt: new Date() };
      }),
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
    delete: localProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => deleteDevice(input.id)),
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

  discovery: router({
    scan: localProcedure
      .input(
        z.object({
          networkRangeId: z.number().int().positive(),
          community: z.string().trim().min(1).max(160),
          snmpVersion: z.enum(["v1", "v2c"]),
          port: z.number().int().min(1).max(65535),
          timeoutMs: z.number().int().min(250).max(10000).default(1200),
          retries: z.number().int().min(0).max(3).default(0),
        })
      )
      .mutation(async ({ input }) => {
        const ranges = (await listNetworkRanges()) ?? [];
        const range = ranges.find(
          item => item.id === input.networkRangeId && item.enabled === 1
        );
        if (!range)
          throw new Error(
            "A rede selecionada não está cadastrada ou está desativada"
          );
        const existingIps = new Set(
          ((await listDevices()) ?? []).map(device => device.ipAddress)
        );
        const ips = expandIpv4Cidr(range.cidr);
        const results: Awaited<ReturnType<typeof discoverHost>>[] = [];
        const concurrency = 16;
        for (let index = 0; index < ips.length; index += concurrency) {
          const batch = await Promise.all(
            ips.slice(index, index + concurrency).map(ip =>
              discoverHost({
                ipAddress: ip,
                port: input.port,
                snmpVersion: input.snmpVersion,
                community: input.community,
                timeoutMs: input.timeoutMs,
                retries: input.retries,
              })
            )
          );
          results.push(...batch);
        }
        await updateNetworkRangeDiscovery(range.id);
        const uniqueResults = Array.from(
          new Map(
            results
              .filter((item): item is NonNullable<typeof item> => Boolean(item))
              .filter(item => !existingIps.has(item.ipAddress))
              .map(item => [item.ipAddress, item])
          ).values()
        );
        return {
          cidr: range.cidr,
          scanned: ips.length,
          skippedExisting: results.filter(
            (item): item is NonNullable<typeof item> =>
              item !== null && existingIps.has(item.ipAddress)
          ).length,
          results: uniqueResults,
        };
      }),
    register: localProcedure
      .input(
        z.object({
          devices: z
            .array(
              z.object({
                ipAddress: z
                  .string()
                  .regex(/^(?:\d{1,3}\.){3}\d{1,3}$/, "IP IPv4 inválido"),
                name: z.string().trim().min(1).max(160),
                deviceType: deviceTypeSchema,
                manufacturer: z.string().max(120).nullable(),
                model: z.string().max(160).nullable(),
                port: z.number().int().min(1).max(65535),
                snmpVersion: z.enum(["v1", "v2c"]),
                snmpCommunity: z.string().min(1).max(160),
                location: z.string().max(200).nullable().optional(),
              })
            )
            .min(1)
            .max(4096),
        })
      )
      .mutation(async ({ input }) => {
        const existingIps = new Set(
          ((await listDevices()) ?? []).map(device => device.ipAddress)
        );
        const submittedIps = new Set<string>();
        let count = 0;
        let skipped = 0;
        for (const item of input.devices) {
          if (
            existingIps.has(item.ipAddress) ||
            submittedIps.has(item.ipAddress)
          ) {
            skipped += 1;
            continue;
          }
          submittedIps.add(item.ipAddress);
          await createDevice({
            name: item.name,
            ipAddress: item.ipAddress,
            port: item.port,
            deviceType: item.deviceType,
            manufacturer: item.manufacturer,
            model: item.model,
            location: item.location ?? null,
            department: null,
            groupName: null,
            snmpVersion: item.snmpVersion,
            snmpCommunity: item.snmpCommunity,
            monitoringIntervalSec: 300,
            status: "online",
          });
          count += 1;
        }
        return { count, skipped };
      }),
  }),
});

export type AppRouter = typeof appRouter;
