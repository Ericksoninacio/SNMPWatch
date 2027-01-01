import {
  countRecentAlerts,
  openOperationalAlert,
  resolveOperationalAlert,
} from "../repositories/alerts";
import { getDeviceConnectionLabel } from "../repositories/glpi";
import {
  getDeviceIdentitySettings,
  expireStaleAgentDevices,
  getStpSnapshot,
  listDevicesForPolling,
  recordDeviceCheck,
  recordEnvironmentMetricHistory,
  recordInterfaceMetricHistory,
  replaceDeviceMetrics,
  replaceTopology,
  upsertPrinterCollectionState,
  updateDevice,
  setDeviceLastReachableAt,
} from "../repositories/devices";

import { notifyOwner } from "../../_core/notification";
import {
  inferDeviceIdentity,
  pollDevice,
  type TopologyCollection,
} from "../integrations/snmp/snmp";
import {
  checkHostReachable,
  type HostReachability,
} from "../integrations/reachability";
import { notifyWhatsAppUsers } from "../integrations/whatsapp/alerts";
import {
  evaluateMetricAlerts,
  evaluateTopologyAlert,
  type CollectedMetric,
} from "../../domain/alertRules";

const running = new Set<number>();
const consecutiveFailures = new Map<number, number>();
const OFFLINE_RETRY_INTERVAL_SEC = 5;
const NETWORK_TRAFFIC_INTERVAL_SEC = 10;
const OFFLINE_CONFIRMATION_FAILURES = 3;
const FLAPPING_WINDOW_MS = 10 * 60 * 1000;
/** Pings de reavaliação para equipamentos já offline (evita rajadas de processos). */
const RE_PING_INTERVAL_MS = 30_000;
const lastReachablePingAt = new Map<number, number>();

function shouldRepollPing(deviceId: number) {
  const last = lastReachablePingAt.get(deviceId) ?? 0;
  return Date.now() - last >= RE_PING_INTERVAL_MS;
}
export const DEFAULT_POLLING_CONCURRENCY = 16;
const MAX_POLLING_CONCURRENCY = 64;
let cycleInFlight: Promise<void> | null = null;

export function getPollingConcurrency(raw = process.env.POLLING_CONCURRENCY) {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_POLLING_CONCURRENCY;
  }
  return Math.min(MAX_POLLING_CONCURRENCY, Math.trunc(parsed));
}

export async function runWithConcurrencyLimit<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
) {
  if (items.length === 0) return;
  const limit = Math.max(
    1,
    Math.min(Math.trunc(concurrency) || 1, items.length)
  );
  let nextIndex = 0;
  const runners = Array.from({ length: limit }, async () => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex++;
      await worker(items[currentIndex]);
    }
  });
  await Promise.all(runners);
}

function isNetworkDevice(device: {
  deviceType: string;
  manufacturer: string | null;
  model: string | null;
  name: string;
}) {
  if (["network", "router", "access_point"].includes(device.deviceType))
    return true;
  if (
    ["printer", "ups", "server", "facial", "thermostat"].includes(
      device.deviceType
    )
  )
    return false;
  const text = [device.manufacturer, device.model, device.name]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase();
  return (
    /\b(?:sg[- ]?\d+|n[12]\d{3}|c1300)\b/.test(text) ||
    (/cisco|catalyst|dell(?: networking)?|intelbras/.test(text) &&
      /switch|catalyst/.test(text))
  );
}

async function notifyStatusChange(
  device: Awaited<ReturnType<typeof listDevicesForPolling>>[number],
  status: "online" | "offline",
  error?: string
) {
  if (device.ignoreAlerts) return;
  const location =
    device.location || device.department || "Local não informado";
  // Informa se o equipamento está na rede local ou via VPN quando for possível
  // classificar (faixas cadastradas ou tipo de conexão informado pelo agente).
  const connection = await getDeviceConnectionLabel(device).catch(() => null);
  const title =
    status === "offline"
      ? `SNMPWatch — equipamento offline: ${device.name}`
      : `SNMPWatch — equipamento online novamente: ${device.name}`;
  const content = [
    `Equipamento: ${device.name}`,
    `IP: ${device.ipAddress}`,
    `Localização: ${location}`,
    connection ? `Conexão: ${connection}` : null,
    `Status: ${status === "offline" ? "Offline" : "Online novamente"}`,
    `Data/hora: ${new Date().toLocaleString("pt-BR")}`,
    error ? `Motivo: ${error.slice(0, 500)}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  // notifyOwner dispatches the configured e-mail channel. A delivery failure
  // must not stop polling.
  void notifyOwner({ title, content }).catch(notificationError => {
    console.warn(
      `[Polling] Could not notify ${status} transition for ${device.name}:`,
      notificationError instanceof Error
        ? notificationError.message
        : notificationError
    );
  });

  if (status === "offline") {
    void notifyWhatsAppUsers(content).catch(notificationError => {
      console.warn(
        `[Polling] Could not notify WhatsApp transition for ${device.name}:`,
        notificationError instanceof Error
          ? notificationError.message
          : notificationError
      );
    });
  }
}

type PollableDevice = Awaited<ReturnType<typeof listDevicesForPolling>>[number];

/**
 * Fallback de ping quando o SNMP falhou: o host está alcançável, mas o SNMP
 * está desativado, sem comunidade válida ou com a porta bloqueada. Marca a
 * alcançabilidade e mantém um único alerta por incidente (a deduplicação de
 * openOperationalAlert preserva o openedAt e evita duplicar a cada ciclo).
 */
async function markSnmpUnreachable(
  device: PollableDevice,
  snmpError: string,
  reachability: HostReachability
) {
  await setDeviceLastReachableAt(device.id, new Date());
  if (device.ignoreAlerts) return;
  await openOperationalAlert({
    deviceId: device.id,
    type: "device_snmp_unreachable",
    severity: "warning",
    description:
      "Host alcançável via ping, mas o SNMP está indisponível (desativado, comunidade inválida ou porta bloqueada)",
    details: {
      ipAddress: device.ipAddress,
      port: device.port,
      snmpError: snmpError.slice(0, 500),
      pingLatencyMs: reachability.latencyMs,
      pingedAt: new Date().toLocaleString("pt-BR"),
    },
  });
}

/** Notificação do canal owner apenas na transição (não a cada ciclo). */
async function notifySnmpUnreachable(
  device: PollableDevice,
  snmpError: string
) {
  if (device.ignoreAlerts) return;
  const location =
    device.location || device.department || "Local não informado";
  const connection = await getDeviceConnectionLabel(device).catch(() => null);
  const content = [
    `Equipamento: ${device.name}`,
    `IP: ${device.ipAddress}:${device.port}`,
    `Localização: ${location}`,
    connection ? `Conexão: ${connection}` : null,
    `Diagnóstico: o host respondeu ao ping, mas a consulta SNMP falhou — verifique se o SNMP está desativado, a comunidade SNMP ou a porta 161.`,
    `Motivo SNMP: ${snmpError.slice(0, 500)}`,
    `Data/hora: ${new Date().toLocaleString("pt-BR")}`,
  ]
    .filter(Boolean)
    .join("\n");
  void notifyOwner({
    title: `SNMPWatch — SNMP indisponível (host alcançável): ${device.name}`,
    content,
  }).catch(notificationError => {
    console.warn(
      `[Polling] Could not notify SNMP-unreachable transition for ${device.name}:`,
      notificationError instanceof Error
        ? notificationError.message
        : notificationError
    );
  });
}

/**
 * O host voltou a falhar também no ping: encerra o diagnóstico de "SNMP
 * indisponível" e assume o tratamento de queda total de rede, sem misturar os
 * dois incidentes. Só age quando havia alcançabilidade marcada (evita escrita
 * a cada ciclo de retry).
 */
async function clearSnmpUnreachable(device: PollableDevice, snmpError: string) {
  if (!device.lastReachableAt) return;
  await resolveOperationalAlert(device.id, "device_snmp_unreachable");
  await setDeviceLastReachableAt(device.id, null);
  if (device.ignoreAlerts) return;
  await notifyStatusChange(device, "offline", snmpError);
  await openOperationalAlert({
    deviceId: device.id,
    type: "device_offline",
    severity: "critical",
    description: `Equipamento sem resposta SNMP: ${snmpError.slice(0, 300)}`,
    details: { error: snmpError.slice(0, 500) },
    recordOccurrence: true,
  });
}

async function checkDevice(
  device: Awaited<ReturnType<typeof listDevicesForPolling>>[number],
  autoUpdateIdentity = true
) {
  if (running.has(device.id)) return;
  // Computadores importados do GLPI são monitorados pelo heartbeat do agente
  // Windows, não por consultas SNMP nem pela lógica de offline do coletor.
  if (device.source === "glpi") return;
  if (device.snmpVersion === "v3") {
    await recordDeviceCheck(device.id, {
      online: false,
      error: "SNMPv3 ainda não é suportado pelo coletor",
    });
    if (device.status !== "offline")
      await notifyStatusChange(
        device,
        "offline",
        "SNMPv3 ainda não é suportado pelo coletor"
      );
    await openOperationalAlert({
      deviceId: device.id,
      type: "device_offline",
      severity: "critical",
      description:
        "Equipamento indisponível: SNMPv3 ainda não é suportado pelo coletor",
      details: { error: "SNMPv3 ainda não é suportado pelo coletor" },
    });
    return;
  }
  running.add(device.id);
  const collectionStartedAt = Date.now();
  const collectionAttemptedAt = new Date(collectionStartedAt);
  try {
    const result = await pollDevice(device);
    let collectedMetrics: CollectedMetric[] = [];
    if (autoUpdateIdentity) {
      const identity = inferDeviceIdentity({
        sysDescr: result.sysDescr,
        sysName: result.sysName,
        sysObjectID: result.sysObjectID,
      });
      const identityChanges: {
        manufacturer?: string;
        model?: string;
      } = {};
      if (
        identity.manufacturer &&
        identity.manufacturer !== device.manufacturer
      )
        identityChanges.manufacturer = identity.manufacturer;
      if (identity.model && identity.model !== device.model)
        identityChanges.model = identity.model;
      if (Object.keys(identityChanges).length > 0)
        await updateDevice(device.id, identityChanges);
    }
    const latencyMetric: CollectedMetric | null =
      result.snmpLatencyMs !== undefined
        ? {
            category: "health",
            metricKey: "device_snmp_latency",
            label: "Latência SNMP",
            valueNumeric: result.snmpLatencyMs,
            valueText: `${result.snmpLatencyMs} ms`,
            unit: " ms",
          }
        : null;
    if (device.deviceType === "printer") {
      const printerMetrics =
        "printerMetrics" in result ? (result.printerMetrics ?? []) : [];
      collectedMetrics = printerMetrics as CollectedMetric[];
      const printerCollectionStatus =
        "printerCollectionStatus" in result
          ? (result.printerCollectionStatus ?? "not_reported")
          : "not_reported";
      if (printerCollectionStatus === "ok")
        await replaceDeviceMetrics(device.id, printerMetrics);
      await upsertPrinterCollectionState({
        deviceId: device.id,
        status: printerCollectionStatus,
        lastAttemptAt: collectionAttemptedAt,
        lastSuccessAt: new Date(),
        errorCode: null,
        errorMessage:
          "printerCollectionError" in result
            ? (result.printerCollectionError ?? null)
            : null,
        durationMs: Date.now() - collectionStartedAt,
      });
      if (latencyMetric) collectedMetrics.push(latencyMetric);
    } else if (device.deviceType === "ups") {
      collectedMetrics = (result.upsMetrics ?? []) as CollectedMetric[];
      await replaceDeviceMetrics(device.id, collectedMetrics);
      if (latencyMetric) collectedMetrics.push(latencyMetric);
    } else if (device.deviceType === "thermostat") {
      collectedMetrics = (result.environmentMetrics ?? []) as CollectedMetric[];
      await replaceDeviceMetrics(device.id, collectedMetrics);
      await recordEnvironmentMetricHistory(
        device.id,
        collectedMetrics,
        collectionAttemptedAt
      );
      if (latencyMetric) collectedMetrics.push(latencyMetric);
    } else if ("networkMetrics" in result) {
      collectedMetrics = (result.networkMetrics ?? []) as CollectedMetric[];
      if (latencyMetric) collectedMetrics.push(latencyMetric);
      await replaceDeviceMetrics(device.id, collectedMetrics);
      await recordInterfaceMetricHistory(
        device.id,
        collectedMetrics,
        collectionAttemptedAt
      );
    } else if ("systemHealthMetrics" in result) {
      collectedMetrics = (result.systemHealthMetrics ??
        []) as CollectedMetric[];
      if (latencyMetric) collectedMetrics.push(latencyMetric);
      await replaceDeviceMetrics(device.id, collectedMetrics);
    } else if (latencyMetric) {
      collectedMetrics.push(latencyMetric);
    }
    await evaluateMetricAlerts(device, collectedMetrics);
    const previousStp =
      "topology" in result && result.topology
        ? await getStpSnapshot(device.id)
        : undefined;
    if ("topology" in result && result.topology) {
      await evaluateTopologyAlert(device, result.topology, previousStp);
      await replaceTopology(device.id, result.topology);
    }
    consecutiveFailures.delete(device.id);
    await recordDeviceCheck(device.id, { online: true });
    if (device.status === "offline") {
      await notifyStatusChange(device, "online");
      await resolveOperationalAlert(device.id, "device_offline");
      await resolveOperationalAlert(device.id, "device_flapping");
      await resolveOperationalAlert(device.id, "device_snmp_unreachable");
      lastReachablePingAt.delete(device.id);
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Falha desconhecida na consulta SNMP";
    const failures = (consecutiveFailures.get(device.id) ?? 0) + 1;
    consecutiveFailures.set(device.id, failures);
    await recordDeviceCheck(device.id, {
      online: failures >= OFFLINE_CONFIRMATION_FAILURES ? false : null,
      error: message.slice(0, 1000),
    });
    if (failures >= OFFLINE_CONFIRMATION_FAILURES) {
      const isTransition = device.status !== "offline";
      // O ping de reavaliação para equipamentos já offline é limitado a cada
      // 30s para não disparar processos em excesso a cada retry de 5s.
      if (isTransition || shouldRepollPing(device.id)) {
        const reachability = await checkHostReachable(device.ipAddress);
        lastReachablePingAt.set(device.id, Date.now());
        if (reachability.reachable) {
          // Host vivo com SNMP quebrado: não é perda total de rede.
          await markSnmpUnreachable(device, message, reachability);
          if (isTransition) await notifySnmpUnreachable(device, message);
        } else if (isTransition) {
          await notifyStatusChange(device, "offline", message);
          await openOperationalAlert({
            deviceId: device.id,
            type: "device_offline",
            severity: "critical",
            description: `Equipamento sem resposta SNMP: ${message.slice(0, 300)}`,
            details: { error: message.slice(0, 500), failures },
            recordOccurrence: true,
          });
          const recentOfflineIncidents = await countRecentAlerts(
            device.id,
            "device_offline",
            new Date(Date.now() - FLAPPING_WINDOW_MS)
          );
          if (recentOfflineIncidents >= 3)
            await openOperationalAlert({
              deviceId: device.id,
              type: "device_flapping",
              severity: "critical",
              description: `Equipamento instável: ${recentOfflineIncidents} quedas em 10 minutos`,
              details: { recentOfflineIncidents, windowMinutes: 10 },
            });
        } else {
          await clearSnmpUnreachable(device, message);
        }
      }
    }
    if (device.deviceType === "printer")
      await upsertPrinterCollectionState({
        deviceId: device.id,
        status: "stale",
        lastAttemptAt: collectionAttemptedAt,
        errorCode: "communication_error",
        errorMessage: message.slice(0, 500),
        durationMs: Date.now() - collectionStartedAt,
      });
  } finally {
    running.delete(device.id);
  }
}

export async function runPollingCycle(options?: { concurrency?: number }) {
  if (cycleInFlight) return cycleInFlight;
  cycleInFlight = (async () => {
    await expireStaleAgentDevices();
    const devices = await listDevicesForPolling();
    const identitySettings = await getDeviceIdentitySettings();
    const autoUpdateIdentity = identitySettings.autoUpdate;
    const now = Date.now();
    const dueDevices = devices.filter(device => {
      const intervalSec =
        device.status === "offline"
          ? OFFLINE_RETRY_INTERVAL_SEC
          : isNetworkDevice(device)
            ? NETWORK_TRAFFIC_INTERVAL_SEC
            : device.monitoringIntervalSec;
      return (
        !device.lastCheckedAt ||
        now - device.lastCheckedAt.getTime() >= intervalSec * 1000
      );
    });
    const concurrency = getPollingConcurrency(
      options?.concurrency !== undefined
        ? String(options.concurrency)
        : undefined
    );
    await runWithConcurrencyLimit(dueDevices, concurrency, device =>
      checkDevice(device, autoUpdateIdentity)
    );
  })().finally(() => {
    cycleInFlight = null;
  });
  return cycleInFlight;
}

export function startPollingWorker() {
  const cycle = () =>
    void runPollingCycle().catch(error =>
      console.error("[Polling] Cycle failed:", error)
    );
  setTimeout(cycle, 3000);
  setInterval(cycle, OFFLINE_RETRY_INTERVAL_SEC * 1000);
  console.log("[Polling] Worker started");
}
