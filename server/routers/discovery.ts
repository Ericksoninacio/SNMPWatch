import { router } from "../_core/trpc";
import { createDevice, listDevices } from "../infrastructure/repositories/devices";
import { listNetworkRanges, updateNetworkRangeDiscovery } from "../infrastructure/repositories/network";

import { discoverHost, expandIpv4Cidr } from "../infrastructure/integrations/snmp/snmp";
import { z } from "zod";
import { auditMiddleware, deviceTypeSchema, localProcedure } from "./shared";

export const discoveryRouter = router({
  scan: localProcedure
    .use(auditMiddleware)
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
    .use(auditMiddleware)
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
});
