import {
  countRecentAlerts,
  getDeviceIdentitySettings,
  expireStaleAgentDevices,
  getStpSnapshot,
  listDevicesForPolling,
  openOperationalAlert,
  recordDeviceCheck,
  recordEnvironmentMetricHistory,
  recordInterfaceMetricHistory,
  replaceDeviceMetrics,
  replaceTopology,
  upsertPrinterCollectionState,
  updateDevice,
  resolveOperationalAlert,
  setDeviceLastReachableAt,
} from "./db";
import { notifyOwner } from "./_core/notification";
import {
  inferDeviceIdentity,
  pollDevice,
  type TopologyCollection,
} from "./snmp";
import { checkHostReachable, type HostReachability } from "./reachability";
import { notifyWhatsAppUsers } from "./whatsapp/alerts";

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
const interfaceSamples = new Map<number, Map<string, string>>();
const interfaceTransitions = new Map<string, number[]>();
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

function notifyStatusChange(
  device: Awaited<ReturnType<typeof listDevicesForPolling>>[number],
  status: "online" | "offline",
  error?: string
) {
  if (device.ignoreAlerts) return;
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
function notifySnmpUnreachable(device: PollableDevice, snmpError: string) {
  if (device.ignoreAlerts) return;
  const location =
    device.location || device.department || "Local não informado";
  const content = [
    `Equipamento: ${device.name}`,
    `IP: ${device.ipAddress}:${device.port}`,
    `Localização: ${location}`,
    `Diagnóstico: o host respondeu ao ping, mas a consulta SNMP falhou — verifique se o SNMP está desativado, a comunidade SNMP ou a porta 161.`,
    `Motivo SNMP: ${snmpError.slice(0, 500)}`,
    `Data/hora: ${new Date().toLocaleString("pt-BR")}`,
  ].join("\n");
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
  notifyStatusChange(device, "offline", snmpError);
  await openOperationalAlert({
    deviceId: device.id,
    type: "device_offline",
    severity: "critical",
    description: `Equipamento sem resposta SNMP: ${snmpError.slice(0, 300)}`,
    details: { error: snmpError.slice(0, 500) },
    recordOccurrence: true,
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
  const counterDeltas = metrics.filter(
    metric =>
      metric.category === "traffic" &&
      /_(in_errors_delta|out_discards_delta)$/.test(metric.metricKey) &&
      (metric.valueNumeric ?? 0) > 0
  );
  const hasCounterDeltaMetrics = metrics.some(
    metric =>
      metric.category === "traffic" &&
      /_(in_errors_delta|out_discards_delta)$/.test(metric.metricKey)
  );
  const networkProblems = (hasCounterDeltaMetrics ? counterDeltas : []).slice(
    0,
    24
  );
  const hasNetworkMetrics = metrics.some(
    metric => metric.category === "traffic"
  );
  if (networkProblems.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "network_interface_errors",
      severity: "warning",
      description: `${networkProblems.length} interface(s) com novos erros ou descartes`,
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

  const utilizationProblems = metrics.filter(
    metric =>
      metric.metricKey.endsWith("_utilization") &&
      (metric.valueNumeric ?? 0) >= 80
  );
  if (utilizationProblems.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "interface_high_traffic",
      severity: "warning",
      description: `${utilizationProblems.length} interface(s) acima de 80% de utilização`,
      details: {
        interfaces: utilizationProblems.slice(0, 12).map(metric => ({
          label: metric.label,
          value: metric.valueNumeric,
        })),
      },
    });
  } else if (hasNetworkMetrics) {
    await resolveOperationalAlert(device.id, "interface_high_traffic");
  }

  const cpu = metrics.find(
    metric => metric.metricKey === "device_cpu_usage"
  )?.valueNumeric;
  if (cpu !== undefined && cpu !== null && cpu >= 80) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "device_cpu_high",
      severity: cpu >= 95 ? "critical" : "warning",
      description: `CPU acima do limite: ${cpu.toFixed(1)}%`,
      details: { value: cpu, threshold: 80 },
    });
  } else if (cpu !== undefined) {
    await resolveOperationalAlert(device.id, "device_cpu_high");
  }

  const memory = metrics.find(
    metric => metric.metricKey === "device_memory_usage"
  )?.valueNumeric;
  if (memory !== undefined && memory !== null && memory >= 85) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "device_memory_high",
      severity: memory >= 95 ? "critical" : "warning",
      description: `Memória acima do limite: ${memory.toFixed(1)}%`,
      details: { value: memory, threshold: 85 },
    });
  } else if (memory !== undefined) {
    await resolveOperationalAlert(device.id, "device_memory_high");
  }

  const fanFailures = metrics.filter(
    metric =>
      metric.metricKey.startsWith("device_fan_rpm_") &&
      (metric.valueNumeric ?? 0) <= 0
  );
  if (fanFailures.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "device_fan_failure",
      severity: "critical",
      description: `${fanFailures.length} sensor(es) de ventoinha indicam falha`,
      details: {
        sensors: fanFailures.map(metric => ({
          label: metric.label,
          value: metric.valueNumeric,
        })),
      },
    });
  } else if (
    metrics.some(metric => metric.metricKey.startsWith("device_fan_rpm_"))
  ) {
    await resolveOperationalAlert(device.id, "device_fan_failure");
  }

  const powerFailures = metrics.filter(
    metric =>
      metric.metricKey.startsWith("device_power_voltage_") &&
      (metric.valueNumeric ?? 0) <= 0
  );
  if (powerFailures.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "device_power_supply_failure",
      severity: "critical",
      description: `${powerFailures.length} sensor(es) de fonte indicam falha`,
      details: {
        sensors: powerFailures.map(metric => ({
          label: metric.label,
          value: metric.valueNumeric,
        })),
      },
    });
  } else if (
    metrics.some(metric => metric.metricKey.startsWith("device_power_voltage_"))
  ) {
    await resolveOperationalAlert(device.id, "device_power_supply_failure");
  }

  const temperatureMetrics = metrics.filter(
    metric =>
      !metric.metricKey.startsWith("mikrotik_") &&
      /temperature|temperatura/i.test(`${metric.metricKey} ${metric.label}`)
  );
  const highTemperatures = temperatureMetrics.filter(
    metric => (metric.valueNumeric ?? 0) >= 35
  );
  if (highTemperatures.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "device_temperature_high",
      severity: highTemperatures.some(
        metric => (metric.valueNumeric ?? 0) >= 45
      )
        ? "critical"
        : "warning",
      description: `${highTemperatures.length} sensor(es) com temperatura elevada`,
      details: {
        sensors: highTemperatures.map(metric => ({
          label: metric.label,
          value: metric.valueNumeric,
        })),
      },
    });
  } else if (temperatureMetrics.length) {
    await resolveOperationalAlert(device.id, "device_temperature_high");
  }

  const mikrotikTemperatures = metrics.filter(metric =>
    /^mikrotik_(?:cpu_temperature|board_temperature|sensor_temperature|temperature|processor_temperature)$/.test(
      metric.metricKey
    )
  );
  const highMikrotikTemperatures = mikrotikTemperatures.filter(
    metric => (metric.valueNumeric ?? 0) >= 70
  );
  if (highMikrotikTemperatures.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "mikrotik_temperature_high",
      severity: highMikrotikTemperatures.some(
        metric => (metric.valueNumeric ?? 0) >= 85
      )
        ? "critical"
        : "warning",
      description: `${highMikrotikTemperatures.length} sensor(es) MikroTik acima de 70 °C`,
      details: {
        sensors: highMikrotikTemperatures.map(metric => ({
          label: metric.label,
          value: metric.valueNumeric,
          unit: metric.unit,
        })),
        warningThreshold: 70,
        criticalThreshold: 85,
      },
    });
  } else if (mikrotikTemperatures.length) {
    await resolveOperationalAlert(device.id, "mikrotik_temperature_high");
  }

  const mikrotikVoltage = metrics.find(
    metric => metric.metricKey === "mikrotik_voltage"
  )?.valueNumeric;
  if (
    mikrotikVoltage !== undefined &&
    mikrotikVoltage !== null &&
    (mikrotikVoltage < 10 || mikrotikVoltage > 60)
  ) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "mikrotik_voltage_out_of_range",
      severity:
        mikrotikVoltage < 8 || mikrotikVoltage > 65 ? "critical" : "warning",
      description: `Tensão principal MikroTik fora da faixa segura: ${mikrotikVoltage.toFixed(1)} V`,
      details: { value: mikrotikVoltage, minimum: 10, maximum: 60 },
    });
  } else if (mikrotikVoltage !== undefined) {
    await resolveOperationalAlert(device.id, "mikrotik_voltage_out_of_range");
  }

  const mikrotikLinkDowns = metrics.filter(
    metric =>
      metric.metricKey.startsWith("mikrotik_interface_stats_") &&
      metric.metricKey.endsWith("_linkDowns") &&
      (metric.valueNumeric ?? 0) > 0
  );
  if (mikrotikLinkDowns.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "mikrotik_link_down",
      severity: "warning",
      description: `${mikrotikLinkDowns.length} interface(s) MikroTik registraram link down`,
      details: {
        interfaces: mikrotikLinkDowns.map(metric => ({
          label: metric.label,
          value: metric.valueNumeric,
        })),
      },
    });
  } else if (
    metrics.some(metric =>
      metric.metricKey.startsWith("mikrotik_interface_stats_")
    )
  ) {
    await resolveOperationalAlert(device.id, "mikrotik_link_down");
  }

  const mikrotikErrors = metrics.filter(
    metric =>
      metric.metricKey.startsWith("mikrotik_interface_stats_") &&
      /_(?:rxFcsErrors|rxAlignErrors|rxDrop|txDrop|txCollisions)$/.test(
        metric.metricKey
      ) &&
      (metric.valueNumeric ?? 0) > 0
  );
  if (mikrotikErrors.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "mikrotik_interface_errors",
      severity: "warning",
      description: `${mikrotikErrors.length} contador(es) MikroTik de erros ou descartes acima de zero`,
      details: {
        interfaces: mikrotikErrors
          .slice(0, 24)
          .map(metric => ({ label: metric.label, value: metric.valueNumeric })),
      },
    });
  } else if (
    metrics.some(metric =>
      metric.metricKey.startsWith("mikrotik_interface_stats_")
    )
  ) {
    await resolveOperationalAlert(device.id, "mikrotik_interface_errors");
  }

  const latency = metrics.find(
    metric => metric.metricKey === "device_snmp_latency"
  )?.valueNumeric;
  if (latency !== undefined && latency !== null && latency >= 500) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "latency_high",
      severity: latency >= 1500 ? "critical" : "warning",
      description: `Latência SNMP acima do normal: ${Math.round(latency)} ms`,
      details: { valueMs: latency, thresholdMs: 500 },
    });
  } else if (latency !== undefined) {
    await resolveOperationalAlert(device.id, "latency_high");
  }

  const currentInterfaces = new Map<string, string>();
  for (const metric of metrics) {
    const match = metric.metricKey.match(/^(port_\d+)_(status|speed|duplex)$/);
    if (!match) continue;
    const value =
      metric.valueText ??
      (metric.valueNumeric === null ? "" : String(metric.valueNumeric));
    currentInterfaces.set(metric.metricKey, value);
  }
  const previousInterfaces = interfaceSamples.get(device.id);
  const linkChanges = [...currentInterfaces.keys()]
    .filter(
      key =>
        previousInterfaces &&
        /_(speed|duplex)$/.test(key) &&
        previousInterfaces.get(key) !== currentInterfaces.get(key)
    )
    .map(key => ({
      key,
      previous: previousInterfaces?.get(key) ?? null,
      current: currentInterfaces.get(key) ?? null,
    }));
  const now = Date.now();
  let flappingPorts: string[] = [];
  for (const [key, current] of currentInterfaces) {
    if (
      !key.endsWith("_status") ||
      !previousInterfaces ||
      previousInterfaces.get(key) === current
    )
      continue;
    const historyKey = `${device.id}:${key}`;
    const recent = (interfaceTransitions.get(historyKey) ?? []).filter(
      time => now - time <= FLAPPING_WINDOW_MS
    );
    recent.push(now);
    interfaceTransitions.set(historyKey, recent);
    if (recent.length >= 4) flappingPorts.push(key.replace(/_status$/, ""));
  }
  interfaceSamples.set(device.id, currentInterfaces);
  if (flappingPorts.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "interface_flapping",
      severity: "critical",
      description: `${flappingPorts.length} interface(s) oscilando constantemente`,
      details: { ports: flappingPorts, windowMinutes: 10, transitions: 4 },
    });
  } else if (currentInterfaces.size) {
    await resolveOperationalAlert(device.id, "interface_flapping");
  }
  if (linkChanges.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "interface_link_change",
      severity: "warning",
      description: `${linkChanges.length} interface(s) mudou velocidade ou duplex`,
      details: { changes: linkChanges.slice(0, 12) },
      recordOccurrence: true,
    });
  } else if (currentInterfaces.size) {
    await resolveOperationalAlert(device.id, "interface_link_change");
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

  const trayLevels = metrics.filter(
    metric =>
      metric.category === "trays" &&
      /_level$/.test(metric.metricKey) &&
      metric.valueNumeric !== null
  );
  const printerErrorText =
    metrics.find(metric => metric.metricKey === "printer_errors")?.valueText ??
    "";
  // Bandeja manual/bypass costuma ficar em 0 com a impressora normal; só
  // alerta quando todas as bandejas com leitura estão vazias ou quando o
  // próprio equipamento informa "sem papel".
  const allTraysEmpty =
    trayLevels.length > 0 &&
    trayLevels.every(metric => (metric.valueNumeric ?? 0) <= 0);
  const reportsNoPaper = /Sem papel|Bandeja de entrada vazia/.test(
    printerErrorText
  );
  if (allTraysEmpty || reportsNoPaper) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "printer_no_paper",
      severity: "warning",
      description: reportsNoPaper
        ? "Impressora informa falta de papel"
        : `${trayLevels.length} bandeja(s) sem papel`,
      details: { trays: trayLevels.map(metric => metric.label) },
    });
  } else if (device.deviceType === "printer") {
    await resolveOperationalAlert(device.id, "printer_no_paper");
  }

  if (
    device.deviceType === "printer" &&
    metrics.some(m => m.metricKey === "printer_status")
  ) {
    const faults = printerErrorText
      .split(" · ")
      .filter(item =>
        /atolado|porta aberta|sem toner|offline|manuten/i.test(item)
      );
    if (faults.length) {
      await openOperationalAlert({
        deviceId: device.id,
        type: "printer_fault",
        severity: "critical",
        description: `Impressora com falha: ${faults.join(", ")}`,
        details: { faults },
      });
    } else {
      await resolveOperationalAlert(device.id, "printer_fault");
    }
  }

  if (device.deviceType === "ups") {
    const source = metrics.find(
      metric => metric.metricKey === "ups_output_source"
    )?.valueText;
    const batteryStatus = metrics.find(
      metric => metric.metricKey === "ups_battery_status"
    )?.valueText;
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
        details: {
          source: source ?? null,
          batteryStatus: batteryStatus ?? null,
        },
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
    (temperature !== undefined &&
      temperature !== null &&
      (temperature > 35 || temperature < 5)) ||
    (humidity !== undefined &&
      humidity !== null &&
      (humidity > 80 || humidity < 20));
  if (environmentOutOfRange) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "environment_out_of_range",
      severity:
        temperature !== null && temperature !== undefined && temperature > 45
          ? "critical"
          : "warning",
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
  } else {
    await resolveOperationalAlert(device.id, "stp_topology_change");
  }
  if (blockedPorts.length) {
    await openOperationalAlert({
      deviceId: device.id,
      type: "stp_blocked_port",
      severity: "info",
      description: `${blockedPorts.length} porta(s) STP em Blocking/Discarding`,
      details: {
        ports: blockedPorts.map(port => ({
          portIndex: port.portIndex,
          state: port.state,
          role: port.role,
        })),
      },
    });
  } else {
    await resolveOperationalAlert(device.id, "stp_blocked_port");
  }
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
      notifyStatusChange(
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
      notifyStatusChange(device, "online");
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
          if (isTransition) notifySnmpUnreachable(device, message);
        } else if (isTransition) {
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
