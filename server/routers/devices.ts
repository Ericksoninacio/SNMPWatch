import { router } from "../_core/trpc";
import { getComputerAnalytics, listDeviceAuditSnapshots, listDeviceMetricSnapshots } from "../infrastructure/integrations/agent/agentDb";
import { createDevice, deleteDevice, getDeviceById, getPrinterCollectionState, listDeviceMetrics, listDevices, listEnvironmentMetricHistory, listInterfaceMetricHistory, listTopologyGraph, recordDeviceCheck, replaceDeviceMetrics, replaceTopology, updateDevice, upsertPrinterCollectionState } from "../infrastructure/repositories/devices";
import { getWindowsComputerOverview } from "../infrastructure/repositories/core";
import { listNetworkTrafficSummaries } from "../infrastructure/repositories/network";
import { resolveOperationalAlert } from "../infrastructure/repositories/alerts";

import { runDiagnostic } from "../infrastructure/integrations/diagnostics";
import { parseGlpiHardwareJson } from "../infrastructure/integrations/glpi/glpiHardware";
import { inferManufacturer, pollDevice, testSnmpConnection } from "../infrastructure/integrations/snmp/snmp";
import { collectNetworkLocator } from "../infrastructure/integrations/snmp/snmpLocator";
import { BUILTIN_SNMP_PROFILES } from "../domain/snmpProfiles";
import { buildTemperaturePoints } from "../domain/thermostatHistory";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { auditMiddleware, deviceTypeSchema, localProcedure, snmpProfileModeSchema, snmpVersionSchema } from "./shared";

export const devicesRouter = router({
  profiles: localProcedure.query(() =>
    BUILTIN_SNMP_PROFILES.map(profile => ({
      key: profile.key,
      name: profile.name,
      manufacturer: profile.manufacturer,
      model: profile.model,
      deviceType: profile.deviceType,
      builtIn: profile.builtIn,
    }))
  ),
  list: localProcedure.query(async () => {
    const result = await listDevices();
    return result ?? [];
  }),
  windowsOverview: localProcedure.query(() => getWindowsComputerOverview()),
  metrics: localProcedure
    .input(z.object({ deviceId: z.number().int().positive() }))
    .query(({ input }) => listDeviceMetrics(input.deviceId)),
  hardware: localProcedure
    .input(z.object({ deviceId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const device = await getDeviceById(input.deviceId);
      if (!device)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Dispositivo não encontrado",
        });
      return parseGlpiHardwareJson(device.glpiHardwareJson);
    }),
  temperatureHistory: localProcedure
    .input(
      z.object({
        deviceId: z.number().int().positive(),
        hours: z.number().min(1).max(168).default(12),
      })
    )
    .query(async ({ input }) => {
      const device = await getDeviceById(input.deviceId);
      if (!device)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Dispositivo não encontrado",
        });
      const since = new Date(Date.now() - input.hours * 3_600_000);
      const rows = await listEnvironmentMetricHistory(input.deviceId, since);
      const points = buildTemperaturePoints(
        rows.map(row => ({
          metricKey: row.metricKey,
          valueNumeric: row.valueNumeric,
          observedAt: row.observedAt,
        }))
      );
      return {
        device: {
          id: device.id,
          name: device.name,
          ipAddress: device.ipAddress,
        },
        hours: input.hours,
        points,
      };
    }),
  investigateInterface: localProcedure
    .input(
      z.object({
        deviceId: z.number().int().positive(),
        ifIndex: z.number().int().positive(),
        windowMinutes: z
          .enum(["15", "60", "360", "1440", "10080"])
          .default("60"),
      })
    )
    .mutation(async ({ input }) => {
      const device = await getDeviceById(input.deviceId);
      if (!device)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Dispositivo não encontrado",
        });
      if (!["network", "router", "access_point"].includes(device.deviceType))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "O dispositivo não possui coleta de interfaces SNMP",
        });
      if (device.snmpVersion === "v3")
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "SNMPv3 ainda não é suportado pelo coletor",
        });
      const prefix = `port_${input.ifIndex}_`;
      const since = new Date(
        Date.now() - Number(input.windowMinutes) * 60_000
      );
      const history = await listInterfaceMetricHistory(input.deviceId, since);
      try {
        const result = await pollDevice(device);
        const live = (result.networkMetrics ?? []).filter(metric =>
          metric.metricKey.startsWith(prefix)
        );
        const points = history
          .filter(row => row.metricKey.startsWith(prefix))
          .map(row => ({
            metricKey: row.metricKey,
            label: row.label,
            valueNumeric: row.valueNumeric,
            valueText: row.valueText,
            unit: row.unit,
            observedAt: row.observedAt,
          }));
        const current = live.map(metric => ({
          metricKey: metric.metricKey,
          label: metric.label,
          valueNumeric: metric.valueNumeric,
          valueText: metric.valueText,
          unit: metric.unit,
          state:
            metric.valueNumeric === null && !metric.valueText
              ? "unsupported"
              : "available",
        }));
        const currentByKey = new Map(
          current.map(metric => [metric.metricKey, metric])
        );
        const numericCurrent = (key: string) =>
          currentByKey.get(key)?.valueNumeric ?? null;
        const selectedName =
          currentByKey.get(`${prefix}status`)?.label.split(" · ")[0] ??
          `Interface ${input.ifIndex}`;
        const selectedHistory = points.filter(point =>
          /_(in_errors|out_discards)$/.test(point.metricKey)
        );
        const samplesByTime = new Map<
          number,
          Map<string, (typeof selectedHistory)[number]>
        >();
        for (const point of selectedHistory) {
          const time = new Date(point.observedAt).getTime();
          const sample =
            samplesByTime.get(time) ?? new Map<string, typeof point>();
          sample.set(point.metricKey, point);
          samplesByTime.set(time, sample);
        }
        const orderedSamples = [...samplesByTime.entries()].sort(
          ([left], [right]) => left - right
        );
        const previousCounters = new Map<string, number>();
        const counterTotals = new Map<
          string,
          {
            label: string;
            first: number | null;
            latest: number | null;
            increase: number;
            peakRate: number;
          }
        >();
        const trend = orderedSamples.map(([time, sample], sampleIndex) => {
          const elapsedMinutes =
            sampleIndex > 0
              ? Math.max(
                  (time - orderedSamples[sampleIndex - 1][0]) / 60_000,
                  1 / 60
                )
              : null;
          let errorDelta = 0;
          let discardDelta = 0;
          let errorRate = 0;
          let discardRate = 0;
          for (const [metricKey, point] of sample) {
            if (point.valueNumeric === null) continue;
            const total = counterTotals.get(metricKey) ?? {
              label: point.label,
              first: point.valueNumeric,
              latest: point.valueNumeric,
              increase: 0,
              peakRate: 0,
            };
            total.latest = point.valueNumeric;
            const previous = previousCounters.get(metricKey);
            const delta =
              previous === undefined || point.valueNumeric < previous
                ? 0
                : point.valueNumeric - previous;
            const rate = elapsedMinutes ? delta / elapsedMinutes : 0;
            total.increase += delta;
            total.peakRate = Math.max(total.peakRate, rate);
            counterTotals.set(metricKey, total);
            previousCounters.set(metricKey, point.valueNumeric);
            if (metricKey.endsWith("_in_errors")) {
              errorDelta += delta;
              errorRate += rate;
            } else if (metricKey.endsWith("_out_discards")) {
              discardDelta += delta;
              discardRate += rate;
            }
          }
          return {
            observedAt: new Date(time),
            errorDelta,
            discardDelta,
            errorRatePerMinute: errorRate,
            discardRatePerMinute: discardRate,
          };
        });
        const resets: Array<{ metricKey: string; observedAt: Date }> = [];
        const counters = new Map<string, number>();
        for (const point of selectedHistory) {
          if (point.valueNumeric === null) continue;
          const previous = counters.get(point.metricKey);
          if (previous !== undefined && point.valueNumeric < previous)
            resets.push({
              metricKey: point.metricKey,
              observedAt: point.observedAt,
            });
          counters.set(point.metricKey, point.valueNumeric);
        }
        const groups = new Map<number, typeof current>();
        for (const metric of current) {
          const match = metric.metricKey.match(/^port_(\d+)_/);
          if (!match) continue;
          const index = Number(match[1]);
          groups.set(index, [...(groups.get(index) ?? []), metric]);
        }
        const neighbors = [...groups.entries()]
          .filter(
            ([index, metrics]) =>
              index !== input.ifIndex &&
              Math.abs(index - input.ifIndex) <= 2 &&
              metrics.some(metric => metric.metricKey.endsWith("_status"))
          )
          .sort(
            ([left], [right]) =>
              Math.abs(left - input.ifIndex) - Math.abs(right - input.ifIndex)
          )
          .slice(0, 4)
          .map(([index, metrics]) => ({
            ifIndex: index,
            name:
              metrics
                .find(metric => metric.metricKey.endsWith("_status"))
                ?.label.split(" · ")[0] ?? `Interface ${index}`,
            status:
              metrics.find(metric => metric.metricKey.endsWith("_status"))
                ?.valueText ?? null,
            speed:
              metrics.find(metric => metric.metricKey.endsWith("_speed"))
                ?.valueNumeric ?? null,
            utilization:
              metrics.find(metric =>
                metric.metricKey.endsWith("_utilization")
              )?.valueNumeric ?? null,
            errorRatePerMinute:
              metrics.find(metric =>
                metric.metricKey.endsWith("_in_errors_rate")
              )?.valueNumeric ?? null,
            discardRatePerMinute:
              metrics.find(metric =>
                metric.metricKey.endsWith("_out_discards_rate")
              )?.valueNumeric ?? null,
          }));
        const selectedErrorRate =
          numericCurrent(`${prefix}in_errors_rate`) ??
          trend.at(-1)?.errorRatePerMinute ??
          0;
        const selectedDiscardRate =
          numericCurrent(`${prefix}out_discards_rate`) ??
          trend.at(-1)?.discardRatePerMinute ??
          0;
        const neighborRates = neighbors
          .flatMap(neighbor => [
            neighbor.errorRatePerMinute,
            neighbor.discardRatePerMinute,
          ])
          .filter((value): value is number => value !== null);
        const neighborMaxRate = neighborRates.length
          ? Math.max(...neighborRates)
          : 0;
        const hasErrors =
          selectedErrorRate > 0 ||
          selectedDiscardRate > 0 ||
          trend.some(
            sample => sample.errorDelta > 0 || sample.discardDelta > 0
          );
        const concentrated =
          hasErrors &&
          (neighborMaxRate === 0 ||
            selectedErrorRate + selectedDiscardRate > neighborMaxRate * 2);
        const utilization = numericCurrent(`${prefix}utilization`);
        const diagnosis = hasErrors
          ? {
              problem: concentrated
                ? `Crescimento de erros concentrado na ${selectedName}`
                : `A ${selectedName} apresenta crescimento de erros ou descartes`,
              evidence: [
                `Taxa atual: ${selectedErrorRate.toFixed(2)} erros/min e ${selectedDiscardRate.toFixed(2)} descartes/min`,
                `No intervalo: ${trend.reduce((sum, sample) => sum + sample.errorDelta, 0)} novos erros e ${trend.reduce((sum, sample) => sum + sample.discardDelta, 0)} novos descartes`,
                neighbors.length
                  ? `Comparação local: maior taxa nas vizinhas ${neighborMaxRate.toFixed(2)} /min`
                  : "Não há leitura comparável de porta vizinha",
                ...(utilization !== null
                  ? [`Utilização atual: ${utilization.toFixed(1)}%`]
                  : []),
              ],
              hypotheses:
                utilization !== null && utilization >= 80
                  ? [
                      "congestionamento ou fila de saída",
                      "incompatibilidade de negociação duplex",
                      "problema físico no enlace",
                    ]
                  : [
                      "incompatibilidade ou falha física no enlace",
                      "problema no equipamento conectado",
                      "negociação duplex ou transceptor instável",
                    ],
              confidence:
                concentrated && trend.length >= 2
                  ? "alta"
                  : trend.length >= 2
                    ? "moderada"
                    : "baixa",
              recommendations: [
                "Validar cabos, transceptores e negociação duplex",
                neighbors.length
                  ? "Comparar a taxa e o estado com as interfaces vizinhas exibidas"
                  : "Consultar LLDP e validar a porta no equipamento conectado",
                "Acompanhar a evolução antes de substituir o equipamento",
              ],
            }
          : {
              problem:
                "Nenhuma evidência atual de crescimento de erros ou descartes",
              evidence: [
                "A leitura atual não apresentou taxa positiva",
                `Foram analisadas ${trend.length} amostras no intervalo`,
              ],
              hypotheses: [],
              confidence: trend.length >= 2 ? "moderada" : "baixa",
              recommendations: [
                "Manter o acompanhamento histórico",
                "Não concluir causalidade somente por contador acumulado",
              ],
            };
        return {
          device: {
            id: device.id,
            name: device.name,
            ipAddress: device.ipAddress,
          },
          ifIndex: input.ifIndex,
          collectedAt: new Date(),
          collectionState: live.length ? "available" : "unsupported",
          current,
          history: points,
          resets,
          trend: trend.slice(-24),
          counters: [...counterTotals.values()],
          neighbors,
          topology:
            "topology" in result
              ? (result.topology?.lldp?.filter(
                  (link: { localPort?: number | null }) =>
                    link.localPort === input.ifIndex
                ) ?? [])
              : [],
          diagnosis,
        };
      } catch (error) {
        throw new TRPCError({
          code: "TIMEOUT",
          message: `Falha na consulta SNMP da interface: ${error instanceof Error ? error.message : "erro desconhecido"}`,
        });
      }
    }),
  history: localProcedure
    .input(
      z.object({
        deviceId: z.number().int().positive(),
        limit: z.number().int().min(1).max(1000).default(200),
      })
    )
    .query(({ input }) =>
      listDeviceMetricSnapshots(input.deviceId, input.limit)
    ),
  audit: localProcedure
    .input(
      z.object({
        deviceId: z.number().int().positive(),
        limit: z.number().int().min(1).max(500).default(100),
      })
    )
    .query(({ input }) =>
      listDeviceAuditSnapshots(input.deviceId, input.limit)
    ),
  analysis: localProcedure
    .input(
      z.object({
        deviceId: z.number().int().positive(),
        limit: z.number().int().min(2).max(1000).default(1000),
      })
    )
    .query(({ input }) => getComputerAnalytics(input.deviceId, input.limit)),
  diagnostic: localProcedure
    .input(
      z.object({
        deviceId: z.number().int().positive(),
        kind: z.enum(["ping", "traceroute", "mtr"]),
      })
    )
    .mutation(async ({ input }) => {
      const device = await getDeviceById(input.deviceId);
      if (!device)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Dispositivo não encontrado",
        });
      return runDiagnostic(input.kind, device.ipAddress);
    }),
  locate: localProcedure
    .input(z.object({ query: z.string().trim().min(2).max(64) }))
    .query(async ({ input }) => {
      const needle = input.query.toLowerCase().replace(/[^0-9a-f:.]/g, "");
      const devices = ((await listDevices()) ?? []).filter(
        item =>
          ["network", "router", "access_point"].includes(item.deviceType) &&
          item.snmpVersion !== "v3"
      );
      const results = [] as Array<{
        device: string;
        ip: string;
        mac: string;
        port: number | null;
        source: string;
      }>;
      for (const device of devices) {
        try {
          const data = await collectNetworkLocator({
            ...device,
            snmpVersion: device.snmpVersion as "v1" | "v2c",
          });
          const arp = data.arp.filter(
            row =>
              row.ip === input.query ||
              row.mac.replace(/:/g, "") === needle.replace(/:/g, "")
          );
          const wanted = new Set(arp.map(row => row.mac));
          for (const row of data.fdb)
            if (
              wanted.has(row.mac) ||
              row.mac.replace(/:/g, "") === needle.replace(/:/g, "")
            )
              results.push({
                device: device.name,
                ip: arp.find(a => a.mac === row.mac)?.ip ?? input.query,
                mac: row.mac,
                port: row.port,
                source: wanted.has(row.mac)
                  ? "ARP + tabela MAC"
                  : "somente tabela MAC",
              });
        } catch {
          /* um switch sem MIB ARP/FDB não interrompe os demais */
        }
      }
      return results;
    }),
  networkTraffic: localProcedure
    .input(
      z.object({ deviceIds: z.array(z.number().int().positive()).max(500) })
    )
    .query(({ input }) => listNetworkTrafficSummaries(input.deviceIds)),
  topology: localProcedure.query(() => listTopologyGraph()),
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
      if (device.deviceType === "printer") {
        const collectionStatus =
          "printerCollectionStatus" in result
            ? (result.printerCollectionStatus ?? "not_reported")
            : "not_reported";
        const printerMetrics =
          "printerMetrics" in result ? (result.printerMetrics ?? []) : [];
        if (collectionStatus === "ok")
          await replaceDeviceMetrics(device.id, printerMetrics);
        await upsertPrinterCollectionState({
          deviceId: device.id,
          status: collectionStatus,
          lastAttemptAt: new Date(),
          lastSuccessAt: collectionStatus === "ok" ? new Date() : undefined,
          errorCode:
            collectionStatus === "communication_error"
              ? "communication_error"
              : null,
          errorMessage:
            "printerCollectionError" in result
              ? (result.printerCollectionError ?? null)
              : null,
          durationMs: null,
        });
      } else if (device.deviceType === "ups") {
        if ((result.upsMetrics ?? []).length > 0)
          await replaceDeviceMetrics(device.id, result.upsMetrics ?? []);
      } else if (device.deviceType === "thermostat") {
        if ((result.environmentMetrics ?? []).length > 0)
          await replaceDeviceMetrics(
            device.id,
            result.environmentMetrics ?? []
          );
      } else if (
        "networkMetrics" in result &&
        (result.networkMetrics ?? []).length > 0
      ) {
        await replaceDeviceMetrics(device.id, result.networkMetrics ?? []);
      }
      if ("topology" in result && result.topology) {
        await replaceTopology(device.id, result.topology);
      }
      await recordDeviceCheck(device.id, { online: true });
      // Mesma lógica do ciclo de polling automático (server/polling.ts):
      // sem isso, um teste manual bem-sucedido vira o status do dispositivo
      // para "online" mas deixa os alertas de indisponibilidade órfãos,
      // porque o polling só os resolve na transição offline → online.
      if (device.status === "offline") {
        await resolveOperationalAlert(device.id, "device_offline");
        await resolveOperationalAlert(device.id, "device_flapping");
        await resolveOperationalAlert(device.id, "device_snmp_unreachable");
      }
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
        snmpProfileMode: device.snmpProfileMode,
        manualSnmpProfileKey: device.manualSnmpProfileKey,
        communityConfigured: Boolean(device.snmpCommunity),
        collectionState:
          device.deviceType === "printer"
            ? await getPrinterCollectionState(device.id)
            : null,
      };
    }),
  create: localProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        name: z.string().trim().min(2).max(160),
        ipAddress: z.string().trim().min(1).max(45),
        port: z.number().int().min(1).max(65535).default(161),
        deviceType: deviceTypeSchema,
        snmpVersion: snmpVersionSchema,
        snmpCommunity: z.string().trim().min(1).max(160),
        snmpProfileMode: snmpProfileModeSchema.default("automatic"),
        manualSnmpProfileKey: z
          .string()
          .trim()
          .max(160)
          .nullable()
          .optional(),
        ignoreAlerts: z.boolean().default(false),
        manufacturer: z.string().trim().max(120).optional(),
        model: z.string().trim().max(160).optional(),
        location: z.string().trim().max(200).optional(),
        department: z.string().trim().max(120).optional(),
        groupName: z.string().trim().max(120).optional(),
        topologyRole: z
          .enum(["automatic", "core", "access_point", "wireless_client"])
          .default("automatic"),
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
      if (!device) throw new Error("Dispositivo não foi criado");
      return {
        id: device.id,
        name: device.name,
        ipAddress: device.ipAddress,
        port: device.port,
        deviceType: device.deviceType,
        snmpVersion: device.snmpVersion,
        communityConfigured: Boolean(device.snmpCommunity),
      };
    }),
  update: localProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        id: z.number().int().positive(),
        name: z.string().trim().min(2).max(160),
        ipAddress: z.string().trim().min(1).max(45).optional(),
        port: z.number().int().min(1).max(65535),
        deviceType: deviceTypeSchema,
        snmpVersion: z.enum(["v1", "v2c"]),
        snmpCommunity: z.string().trim().min(1).max(160).optional(),
        snmpProfileMode: snmpProfileModeSchema,
        manualSnmpProfileKey: z
          .string()
          .trim()
          .max(160)
          .nullable()
          .optional(),
        ignoreAlerts: z.boolean().default(false),
        manufacturer: z.string().trim().max(120).optional(),
        model: z.string().trim().max(160).optional(),
        location: z.string().trim().max(200).optional(),
        department: z.string().trim().max(120).optional(),
        topologyRole: z.enum([
          "automatic",
          "core",
          "access_point",
          "wireless_client",
        ]),
        monitoringIntervalSec: z.number().int().min(30).max(86400),
      })
    )
    .mutation(async ({ input }) => {
      const { id, snmpCommunity, ...values } = input;
      await updateDevice(id, {
        ...values,
        ...(snmpCommunity ? { snmpCommunity } : {}),
        manufacturer: values.manufacturer || null,
        model: values.model || null,
        location: values.location || null,
        department: values.department || null,
      });
      return { id };
    }),
  delete: localProcedure
    .use(auditMiddleware)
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
      testSnmpConnection({
        ...input,
        community: input.snmpCommunity,
        tolerateMalformed: true,
      })
    ),
});
