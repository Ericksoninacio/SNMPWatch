import {
  countRecentAlerts,
  getStpSnapshot,
  listDevicesForPolling,
  openOperationalAlert,
  recordDeviceCheck,
  replaceDeviceMetrics,
  replaceTopology,
  upsertPrinterCollectionState,
  updateDevice,
  resolveOperationalAlert,
} from "./db";
import { notifyOwner } from "./_core/notification";
import { inferManufacturer, pollDevice, type TopologyCollection } from "./snmp";

const running = new Set<number>();
const consecutiveFailures = new Map<number, number>();
const OFFLINE_RETRY_INTERVAL_SEC = 5;
const NETWORK_TRAFFIC_INTERVAL_SEC = 10;
const OFFLINE_CONFIRMATION_FAILURES = 3;
const FLAPPING_WINDOW_MS = 10 * 60 * 1000;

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

function notifyStatusChange(
  device: Awaited<ReturnType<typeof listDevicesForPolling>>[number],
  status: "online" | "offline",
  error?: string
) {
  const location =
    device.location || device.department || "Local não informado";
  const title =
    status === "offline"
      ? `SNMPWatch — equipamento offline: ${device.name}`
      : `SNMPWatch — equipamento online novamente: ${device.name}`;
  const content = [
    `Equipamento: ${device.name}`,
    `IP: ${device.ipAddress}`,
    `Localização: ${location}`,
    `Status: ${status === "offline" ? "Offline" : "Online novamente"}`,
    `Data/hora: ${new Date().toLocaleString("pt-BR")}`,
    error ? `Motivo: ${error.slice(0, 500)}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  // notifyOwner keeps the existing Manus channel and also dispatches the
  // optional Gmail channel. A delivery failure must not stop polling.
  void notifyOwner({ title, content }).catch(notificationError => {
    console.warn(
      `[Polling] Could not notify ${status} transition for ${device.name}:`,
      notificationError instanceof Error
        ? notificationError.message
        : notificationError
    );
  });
}

type CollectedMetric = {
  category: string;
  metricKey: string;
  label: string;
  valueNumeric: number | null;
  valueText: string | null;
  unit: string | null;
};

async function evaluateMetricAlerts(
  device: Awaited<ReturnType<typeof listDevicesForPolling>>[number],
  metrics: CollectedMetric[]
) {
  const networkProblems = metrics.filter(
    metric =>
      metric.category === "traffic" &&
      /_(in_errors|out_discards)$/.test(metric.metricKey) &&
      (metric.valueNumeric ?? 0) > 0
  );
  const hasNetworkMetrics = metrics.some(metric => metric.category === "traffic");
  if (networkProblems.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "network_interface_errors",
      severity: "warning",
      description: `${networkProblems.length} interface(s) com erros ou descartes`,
      details: {
        interfaces: networkProblems.slice(0, 12).map(metric => ({
          label: metric.label,
          value: metric.valueNumeric,
          metricKey: metric.metricKey,
        })),
      },
    });
  } else if (hasNetworkMetrics) {
    await resolveOperationalAlert(device.id, "network_interface_errors");
  }

  const lowSupplies = metrics.filter(
    metric =>
      metric.category === "supplies" &&
      metric.valueNumeric !== null &&
      metric.valueNumeric <= 10
  );
  if (lowSupplies.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "printer_low_supply",
      severity: "warning",
      description: `${lowSupplies.length} suprimento(s) em nível baixo`,
      details: {
        supplies: lowSupplies.map(metric => ({
          label: metric.label,
          value: metric.valueNumeric,
          unit: metric.unit,
        })),
      },
    });
  } else if (device.deviceType === "printer") {
    await resolveOperationalAlert(device.id, "printer_low_supply");
  }

  const emptyTrays = metrics.filter(
    metric =>
      metric.category === "trays" &&
      /_level$/.test(metric.metricKey) &&
      metric.valueNumeric !== null &&
      metric.valueNumeric <= 0
  );
  if (emptyTrays.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "printer_no_paper",
      severity: "warning",
      description: `${emptyTrays.length} bandeja(s) sem papel`,
      details: { trays: emptyTrays.map(metric => metric.label) },
    });
  } else if (device.deviceType === "printer") {
    await resolveOperationalAlert(device.id, "printer_no_paper");
  }

  if (device.deviceType === "ups") {
    const source = metrics.find(metric => metric.metricKey === "ups_output_source")?.valueText;
    const batteryStatus = metrics.find(metric => metric.metricKey === "ups_battery_status")?.valueText;
    const hasUpsMetrics = source !== undefined || batteryStatus !== undefined;
    const sourceKnown = Boolean(source?.trim());
    const onBattery = sourceKnown
      ? /bateria/i.test(source ?? "")
      : /bateria/i.test(batteryStatus ?? "");
    if (onBattery) {
      await openOperationalAlert({
        deviceId: device.id,
        type: "ups_on_battery",
        severity: "warning",
        description: "Nobreak operando em bateria",
        details: { source: source ?? null, batteryStatus: batteryStatus ?? null },
      });
    } else if (hasUpsMetrics) {
      await resolveOperationalAlert(device.id, "ups_on_battery");
    }
  }

  const temperature = metrics.find(metric =>
    /temperature|temperatura/i.test(`${metric.metricKey} ${metric.label}`)
  )?.valueNumeric;
  const humidity = metrics.find(metric =>
    /humidity|umidade/i.test(`${metric.metricKey} ${metric.label}`)
  )?.valueNumeric;
  const environmentOutOfRange =
    (temperature !== undefined && temperature !== null && (temperature > 35 || temperature < 5)) ||
    (humidity !== undefined && humidity !== null && (humidity > 80 || humidity < 20));
  if (environmentOutOfRange) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "environment_out_of_range",
      severity: temperature !== null && temperature !== undefined && temperature > 45 ? "critical" : "warning",
      description: "Métrica ambiental fora da faixa operacional",
      details: { temperature: temperature ?? null, humidity: humidity ?? null },
    });
  } else if (temperature !== undefined || humidity !== undefined) {
    await resolveOperationalAlert(device.id, "environment_out_of_range");
  }
}

async function evaluateTopologyAlert(
  device: Awaited<ReturnType<typeof listDevicesForPolling>>[number],
  topology: TopologyCollection,
  previous: Awaited<ReturnType<typeof getStpSnapshot>>
) {
  const previousChanges = previous?.topologyChanges ?? null;
  const currentChanges = topology.stp.topologyChanges;
  const rootChanged = Boolean(
    previous?.rootBridgeId &&
      topology.stp.rootBridgeId &&
      previous.rootBridgeId !== topology.stp.rootBridgeId
  );
  const changesIncreased =
    previousChanges !== null &&
    currentChanges !== null &&
    currentChanges > previousChanges;
  const blockedPorts = topology.stp.ports.filter(port =>
    /blocking|discarding|broken/i.test(port.state)
  );
  if (rootChanged || changesIncreased) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "stp_topology_change",
      severity: rootChanged ? "critical" : "warning",
      description: rootChanged
        ? "Root Bridge diferente do snapshot anterior"
        : "Contador de mudanças do Spanning Tree aumentou",
      details: {
        previousRootBridgeId: previous?.rootBridgeId ?? null,
        currentRootBridgeId: topology.stp.rootBridgeId,
        previousTopologyChanges: previousChanges,
        currentTopologyChanges: currentChanges,
      },
      recordOccurrence: true,
    });
  }
  if (blockedPorts.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "stp_blocked_port",
      severity: "info",
      description: `${blockedPorts.length} porta(s) STP em Blocking/Discarding`,
      details: { ports: blockedPorts.map(port => ({ portIndex: port.portIndex, state: port.state, role: port.role })) },
    });
  } else {
    await resolveOperationalAlert(device.id, "stp_blocked_port");
  }
}

async function checkDevice(
  device: Awaited<ReturnType<typeof listDevicesForPolling>>[number]
) {
  if (running.has(device.id)) return;
  if (device.snmpVersion === "v3") {
    await recordDeviceCheck(device.id, {
      online: false,
      error: "SNMPv3 ainda não é suportado pelo coletor",
    });
    if (device.status !== "offline")
      notifyStatusChange(
        device,
        "offline",
        "SNMPv3 ainda não é suportado pelo coletor"
      );
    await openOperationalAlert({
      deviceId: device.id,
      type: "device_offline",
      severity: "critical",
      description: "Equipamento indisponível: SNMPv3 ainda não é suportado pelo coletor",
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
    if (!device.manufacturer || !device.model) {
      const discoveredManufacturer = inferManufacturer(
        `${result.sysDescr ?? ""} ${result.sysName ?? ""}`
      );
      await updateDevice(device.id, {
        manufacturer: device.manufacturer ?? discoveredManufacturer,
        model: device.model ?? result.sysDescr?.slice(0, 160) ?? null,
      });
    }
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
    } else if (device.deviceType === "ups") {
      collectedMetrics = (result.upsMetrics ?? []) as CollectedMetric[];
      await replaceDeviceMetrics(device.id, collectedMetrics);
    } else if (device.deviceType === "thermostat") {
      collectedMetrics = (result.environmentMetrics ?? []) as CollectedMetric[];
      await replaceDeviceMetrics(device.id, collectedMetrics);
    } else if ("networkMetrics" in result) {
      collectedMetrics = (result.networkMetrics ?? []) as CollectedMetric[];
      await replaceDeviceMetrics(device.id, collectedMetrics);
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
      notifyStatusChange(device, "online");
      await resolveOperationalAlert(device.id, "device_offline");
      await resolveOperationalAlert(device.id, "device_flapping");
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
    if (
      failures >= OFFLINE_CONFIRMATION_FAILURES &&
      device.status !== "offline"
    ) {
      notifyStatusChange(device, "offline", message);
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

export async function runPollingCycle() {
  const devices = await listDevicesForPolling();
  const now = Date.now();
  await Promise.all(
    devices
      .filter(device => {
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
      })
      .map(checkDevice)
  );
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
