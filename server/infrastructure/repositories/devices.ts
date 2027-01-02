import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import {
  alertOccurrences,
  alerts,
  deviceIdentitySettings,
  deviceMetrics,
  devices,
  interfaceMetricHistory,
  printerCollectionStates,
  stpPorts,
  stpSnapshots,
  topologyLinks,
  InsertDevice,
  InsertDeviceMetric,
} from "../../../drizzle/schema";
import { inferReverseNeighbors, mergeLldpLinks } from "../../domain/topologyInference";
import {
  GLPI_ONLINE_WINDOW_MS,
  parseGlpiDateTime,
} from "../../domain/deviceAvailability";
import { getDb } from "./core";
import { deletingDeviceIds } from "./deletingDevices";

export async function listDevices() {
  const db = await getDb();
  if (!db) return null;
  return db
    .select({
      id: devices.id,
      name: devices.name,
      ipAddress: devices.ipAddress,
      source: devices.source,
      glpiId: devices.glpiId,
      glpiTypeId: devices.glpiTypeId,
      glpiTypeName: devices.glpiTypeName,
      serialNumber: devices.serialNumber,
      osName: devices.osName,
      osVersion: devices.osVersion,
      domainName: devices.domainName,
      agentLastSeenAt: devices.agentLastSeenAt,
      port: devices.port,
      deviceType: devices.deviceType,
      manufacturer: devices.manufacturer,
      model: devices.model,
      location: devices.location,
      department: devices.department,
      groupName: devices.groupName,
      topologyRole: devices.topologyRole,
      snmpVersion: devices.snmpVersion,
      snmpProfileMode: devices.snmpProfileMode,
      manualSnmpProfileKey: devices.manualSnmpProfileKey,
      ignoreAlerts: devices.ignoreAlerts,
      monitoringIntervalSec: devices.monitoringIntervalSec,
      status: devices.status,
      lastSeenAt: devices.lastSeenAt,
      lastCheckedAt: devices.lastCheckedAt,
      offlineSince: devices.offlineSince,
      lastReachableAt: devices.lastReachableAt,
      lastError: devices.lastError,
      createdAt: devices.createdAt,
      updatedAt: devices.updatedAt,
      // GLPI user fallback fields
      glpiLastUser: devices.glpiLastUser,
      glpiCurrentUser: devices.glpiCurrentUser,
    })
    .from(devices)
    .orderBy(asc(devices.id));
}

export async function listDevicesForPolling() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(devices).orderBy(asc(devices.id));
}

export async function getDeviceById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(devices)
    .where(eq(devices.id, id))
    .limit(1);
  return result[0];
}

export async function createDevice(input: InsertDevice) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");

  if (input.topologyRole === "core") {
    await db
      .update(devices)
      .set({ topologyRole: "automatic" })
      .where(eq(devices.deviceType, "network"));
  }
  const result = await db.insert(devices).values(input);
  const insertedId = Number(result.lastInsertRowid);
  return getDeviceById(insertedId);
}

export async function updateDevice(id: number, input: Partial<InsertDevice>) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  if (input.topologyRole === "core") {
    await db
      .update(devices)
      .set({ topologyRole: "automatic" })
      .where(eq(devices.deviceType, "network"));
  }
  await db.update(devices).set(input).where(eq(devices.id, id));
  return { id };
}

export async function deleteDevice(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  deletingDeviceIds.add(id);
  try {
    const deviceAlerts = await db
      .select({ id: alerts.id })
      .from(alerts)
      .where(eq(alerts.deviceId, id));
    if (deviceAlerts.length)
      await db.delete(alertOccurrences).where(
        inArray(
          alertOccurrences.alertId,
          deviceAlerts.map(alert => alert.id)
        )
      );
    await db.delete(alerts).where(eq(alerts.deviceId, id));
    await db.delete(deviceMetrics).where(eq(deviceMetrics.deviceId, id));
    await db.delete(devices).where(eq(devices.id, id));
  } finally {
    deletingDeviceIds.delete(id);
  }
  return { id };
}

export async function getDeviceForPolling(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(devices)
    .where(eq(devices.id, id))
    .limit(1);
  return rows[0];
}

export async function listDeviceMetrics(deviceId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(deviceMetrics)
    .where(eq(deviceMetrics.deviceId, deviceId))
    .orderBy(deviceMetrics.category, deviceMetrics.id);
}

export async function recordInterfaceMetricHistory(
  deviceId: number,
  metrics: Array<Omit<InsertDeviceMetric, "deviceId">>,
  observedAt = new Date()
) {
  const db = await getDb();
  if (!db || metrics.length === 0) return;
  const networkMetrics = metrics.filter(metric =>
    /^port_\d+_/.test(metric.metricKey)
  );
  if (networkMetrics.length === 0) return;
  await db.insert(interfaceMetricHistory).values(
    networkMetrics.map(metric => ({
      deviceId,
      metricKey: metric.metricKey,
      label: metric.label,
      category: metric.category,
      valueNumeric: metric.valueNumeric ?? null,
      valueText: metric.valueText ?? null,
      unit: metric.unit ?? null,
      observedAt,
    }))
  );
}

export async function listInterfaceMetricHistory(
  deviceId: number,
  since: Date,
  metricPrefix?: string
) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(interfaceMetricHistory)
    .where(
      metricPrefix
        ? and(
            eq(interfaceMetricHistory.deviceId, deviceId),
            gte(interfaceMetricHistory.observedAt, since),
            eq(interfaceMetricHistory.metricKey, metricPrefix)
          )
        : and(
            eq(interfaceMetricHistory.deviceId, deviceId),
            gte(interfaceMetricHistory.observedAt, since)
          )
    )
    .orderBy(asc(interfaceMetricHistory.observedAt));
}

/**
 * Grava o histórico ambiental (temperatura/umidade) dos termostatos na tabela
 * de histórico, usando a categoria "environment". Sem isso só existe o
 * snapshot atual; com ele é possível desenhar séries temporais (ex.: últimas
 * 12 horas).
 */
export async function recordEnvironmentMetricHistory(
  deviceId: number,
  metrics: Array<Omit<InsertDeviceMetric, "deviceId">>,
  observedAt = new Date()
) {
  const db = await getDb();
  if (!db || metrics.length === 0) return;
  const environmentMetrics = metrics.filter(
    metric => metric.category === "environment" && metric.valueNumeric !== null
  );
  if (environmentMetrics.length === 0) return;
  await db.insert(interfaceMetricHistory).values(
    environmentMetrics.map(metric => ({
      deviceId,
      metricKey: metric.metricKey,
      label: metric.label,
      category: metric.category,
      valueNumeric: metric.valueNumeric ?? null,
      valueText: metric.valueText ?? null,
      unit: metric.unit ?? null,
      observedAt,
    }))
  );
}

/** Lista o histórico ambiental (categoria "environment") de um dispositivo. */
export async function listEnvironmentMetricHistory(
  deviceId: number,
  since: Date
) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(interfaceMetricHistory)
    .where(
      and(
        eq(interfaceMetricHistory.deviceId, deviceId),
        gte(interfaceMetricHistory.observedAt, since),
        eq(interfaceMetricHistory.category, "environment")
      )
    )
    .orderBy(asc(interfaceMetricHistory.observedAt));
}

export async function upsertPrinterCollectionState(input: {
  deviceId: number;
  status:
    | "ok"
    | "not_reported"
    | "unsupported"
    | "communication_error"
    | "stale";
  lastAttemptAt: Date;
  lastSuccessAt?: Date | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  durationMs?: number | null;
}) {
  const db = await getDb();
  if (!db) return;
  const values = {
    deviceId: input.deviceId,
    status: input.status,
    lastAttemptAt: input.lastAttemptAt,
    lastSuccessAt: input.lastSuccessAt ?? null,
    errorCode: input.errorCode ?? null,
    errorMessage: input.errorMessage ?? null,
    durationMs: input.durationMs ?? null,
  };
  await db
    .insert(printerCollectionStates)
    .values(values)
    .onConflictDoUpdate({
      target: printerCollectionStates.deviceId,
      set: {
        status: values.status,
        lastAttemptAt: values.lastAttemptAt,
        errorCode: values.errorCode,
        errorMessage: values.errorMessage,
        durationMs: values.durationMs,
        ...(input.lastSuccessAt !== undefined
          ? { lastSuccessAt: values.lastSuccessAt }
          : {}),
      },
    });
}

export async function getPrinterCollectionState(deviceId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(printerCollectionStates)
    .where(eq(printerCollectionStates.deviceId, deviceId))
    .limit(1);
  return rows[0];
}

export async function getDeviceIdentitySettings() {
  const db = await getDb();
  if (!db) return { autoUpdate: true };
  const rows = await db.select().from(deviceIdentitySettings).limit(1);
  return { autoUpdate: rows[0]?.autoUpdate ?? true };
}

export async function saveDeviceIdentitySettings(input: {
  autoUpdate: boolean;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await db
    .select({ id: deviceIdentitySettings.id })
    .from(deviceIdentitySettings)
    .limit(1);
  if (current[0]) {
    await db
      .update(deviceIdentitySettings)
      .set({ autoUpdate: input.autoUpdate })
      .where(eq(deviceIdentitySettings.id, current[0].id));
    return { id: current[0].id };
  }
  const result = await db.insert(deviceIdentitySettings).values(input);
  return { id: Number(result.lastInsertRowid) };
}

export async function setDeviceLastReachableAt(id: number, value: Date | null) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(devices)
    .set({ lastReachableAt: value })
    .where(eq(devices.id, id));
}

export async function replaceDeviceMetrics(
  deviceId: number,
  metrics: Omit<InsertDeviceMetric, "deviceId">[]
) {
  const db = await getDb();
  if (!db) return;
  // Alguns equipamentos devolvem a mesma métrica por mais de uma MIB.
  // A tabela possui uma chave única por dispositivo e metricKey; mantenha
  // a última leitura do lote para evitar falha na coleta inteira.
  const uniqueMetrics =
    metrics.length > 0
      ? [...new Map(metrics.map(metric => [metric.metricKey, metric])).values()]
      : [];
  db.transaction(tx => {
    tx.delete(deviceMetrics).where(eq(deviceMetrics.deviceId, deviceId)).run();
    if (uniqueMetrics.length > 0) {
      tx.insert(deviceMetrics)
        .values(uniqueMetrics.map(metric => ({ ...metric, deviceId })))
        .run();
    }
  });
}

export async function getStpSnapshot(deviceId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return (
    await db
      .select()
      .from(stpSnapshots)
      .where(eq(stpSnapshots.deviceId, deviceId))
      .limit(1)
  )[0];
}

export async function replaceTopology(
  deviceId: number,
  topology: {
    stp: {
      protocol: string;
      rootBridgeId: string | null;
      bridgeId: string | null;
      bridgePriority: number | null;
      bridgeMac: string | null;
      rootPort: number | null;
      rootPathCost: number | null;
      topologyChanges: number | null;
      lastTopologyChange: string | null;
      ports: Array<{
        portIndex: number;
        priority: number | null;
        state: string;
        role: string | null;
        pathCost: number | null;
        designatedBridge: string | null;
      }>;
    };
    lldp: Array<{
      localPort: number;
      remoteChassisId: string | null;
      remotePortId: string | null;
      remoteSystemName: string | null;
      remoteManagementAddress: string | null;
      capabilities: string | null;
    }>;
  }
) {
  const db = await getDb();
  if (!db) return;
  const observedAt = new Date();
  const { ports, ...snapshot } = topology.stp;
  const previousLinks = await db
    .select()
    .from(topologyLinks)
    .where(eq(topologyLinks.deviceId, deviceId));
  // Estabiliza o LLDP: uma leitura SNMP incompleta não pode apagar nem
  // "desidentificar" enlaces que estavam corretos há pouco tempo.
  const mergedLinks = mergeLldpLinks(previousLinks, topology.lldp, observedAt);
  db.transaction(tx => {
    tx.delete(stpSnapshots).where(eq(stpSnapshots.deviceId, deviceId)).run();
    tx.delete(stpPorts).where(eq(stpPorts.deviceId, deviceId)).run();
    tx.delete(topologyLinks).where(eq(topologyLinks.deviceId, deviceId)).run();
    tx.insert(stpSnapshots)
      .values({ deviceId, ...snapshot, observedAt })
      .run();
    if (ports.length)
      tx.insert(stpPorts)
        .values(ports.map(port => ({ deviceId, ...port, observedAt })))
        .run();
    if (mergedLinks.length)
      tx.insert(topologyLinks)
        .values(mergedLinks.map(link => ({ ...link, deviceId })))
        .run();
  });
}

function normalizeTopologyValue(value: string | null | undefined) {
  return (value ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function topologyIdentityKeys(value: string | null | undefined) {
  const raw = (value ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9._-]/g, "");
  if (!raw) return [];
  const keys = new Set([normalizeTopologyValue(raw)]);
  const hostname = raw.split(".")[0];
  if (hostname) keys.add(normalizeTopologyValue(hostname));
  return [...keys].filter(Boolean);
}

export async function listTopologyGraph() {
  const db = await getDb();
  if (!db) return { devices: [], stp: [], ports: [], links: [] };
  const [deviceRows, stpRows, portRows, linkRows, metricRows] =
    await Promise.all([
      db
        .select({
          id: devices.id,
          name: devices.name,
          ipAddress: devices.ipAddress,
          deviceType: devices.deviceType,
          manufacturer: devices.manufacturer,
          model: devices.model,
          topologyRole: devices.topologyRole,
          status: devices.status,
          lastCheckedAt: devices.lastCheckedAt,
        })
        .from(devices)
        .where(
          inArray(devices.deviceType, ["network", "router", "access_point"])
        ),
      db.select().from(stpSnapshots),
      db.select().from(stpPorts),
      db.select().from(topologyLinks),
      db
        .select({
          deviceId: deviceMetrics.deviceId,
          category: deviceMetrics.category,
          metricKey: deviceMetrics.metricKey,
          valueNumeric: deviceMetrics.valueNumeric,
          valueText: deviceMetrics.valueText,
        })
        .from(deviceMetrics),
    ]);
  const devicesByIp = new Map<string, (typeof deviceRows)[number]>();
  const devicesByName = new Map<string, (typeof deviceRows)[number]>();
  for (const device of deviceRows) {
    for (const key of topologyIdentityKeys(device.ipAddress))
      devicesByIp.set(key, device);
    for (const key of topologyIdentityKeys(device.name))
      devicesByName.set(key, device);
  }
  const devicesByMac = new Map<string, (typeof deviceRows)[number]>();
  for (const row of metricRows) {
    if (row.category !== "identification" || row.metricKey !== "network_mac")
      continue;
    const device = deviceRows.find(item => item.id === row.deviceId);
    if (device) {
      for (const key of topologyIdentityKeys(row.valueText))
        devicesByMac.set(key, device);
    }
  }
  for (const row of stpRows) {
    const device = deviceRows.find(item => item.id === row.deviceId);
    if (device) {
      for (const key of topologyIdentityKeys(row.bridgeMac))
        devicesByMac.set(key, device);
    }
  }

  const resolveTopologyRemote = (link: (typeof linkRows)[number]) => {
    for (const key of topologyIdentityKeys(link.remoteSystemName)) {
      const remote = devicesByName.get(key);
      if (remote) return { remote, matchMethod: "system-name" as const };
    }
    for (const key of topologyIdentityKeys(link.remoteManagementAddress)) {
      const remote = devicesByIp.get(key);
      if (remote) return { remote, matchMethod: "management-ip" as const };
    }
    for (const key of topologyIdentityKeys(link.remoteChassisId)) {
      const remote = devicesByMac.get(key);
      if (remote) return { remote, matchMethod: "chassis-mac" as const };
    }
    return { remote: undefined, matchMethod: null };
  };

  const neighborMetrics = new Map<
    string,
    Map<string, { valueNumeric: number | null; valueText: string | null }>
  >();
  for (const row of metricRows) {
    if (row.category !== "mikrotik_neighbors") continue;
    const match = /^mikrotik_neighbor_(\d+)_(ip|mac|identity|interface)$/.exec(
      row.metricKey
    );
    if (!match) continue;
    const groupKey = `${row.deviceId}:${match[1]}`;
    const fields = neighborMetrics.get(groupKey) ?? new Map();
    fields.set(match[2], {
      valueNumeric: row.valueNumeric,
      valueText: row.valueText,
    });
    neighborMetrics.set(groupKey, fields);
  }

  const syntheticLinks = [];
  let syntheticId = -1;
  for (const [groupKey, fields] of neighborMetrics) {
    const deviceId = Number(groupKey.split(":")[0]);
    const localDevice = deviceRows.find(device => device.id === deviceId);
    if (!localDevice) continue;
    const remoteIp = fields.get("ip")?.valueText;
    const remoteMac = fields.get("mac")?.valueText;
    const remoteIdentity = fields.get("identity")?.valueText;
    const remote =
      topologyIdentityKeys(remoteIp)
        .map(key => devicesByIp.get(key))
        .find(Boolean) ??
      topologyIdentityKeys(remoteMac)
        .map(key => devicesByMac.get(key))
        .find(Boolean) ??
      topologyIdentityKeys(remoteIdentity)
        .map(key => devicesByName.get(key))
        .find(Boolean);
    if (!remote || remote.id === localDevice.id) continue;
    const interfaceValue = fields.get("interface")?.valueNumeric;
    syntheticLinks.push({
      id: syntheticId--,
      deviceId: localDevice.id,
      localPort:
        interfaceValue !== null && interfaceValue !== undefined
          ? Math.max(0, Math.trunc(interfaceValue))
          : 0,
      localPortName: fields.get("interface")?.valueText ?? null,
      remoteChassisId: remoteMac || null,
      remotePortId: null,
      remoteSystemName: remote.name,
      remoteManagementAddress: remote.ipAddress,
      capabilities: null,
      source: "mikrotik-neighbor",
      observedAt: new Date(),
      remoteDeviceId: remote.id,
      matchMethod: "mikrotik-neighbor",
    });
  }
  const directLinks = linkRows.map(link => {
    const resolved = resolveTopologyRemote(link);
    return {
      ...link,
      remoteDeviceId: resolved.remote?.id ?? null,
      matchMethod: resolved.matchMethod as
        | "system-name"
        | "management-ip"
        | "chassis-mac"
        | "reverse-lldp"
        | null,
    };
  });
  // Switches que só informam o Port ID do vizinho: resolve pelo lado oposto.
  const reverseNeighbors = inferReverseNeighbors(directLinks);
  const resolvedLinks = directLinks.map(link => {
    const inferredId = reverseNeighbors.get(link.id);
    const remote =
      inferredId !== undefined
        ? deviceRows.find(device => device.id === inferredId)
        : undefined;
    if (!remote) return link;
    return {
      ...link,
      remoteSystemName: remote.name,
      remoteManagementAddress: remote.ipAddress,
      remoteDeviceId: remote.id,
      matchMethod: "reverse-lldp" as const,
    };
  });
  const macByDevice = new Map<number, string>();
  for (const row of metricRows) {
    if (row.metricKey !== "network_mac") continue;
    const macAddress = row.valueText?.trim();
    if (
      macAddress &&
      normalizeTopologyValue(macAddress) !== "naoinformadopeloequipamento"
    ) {
      macByDevice.set(row.deviceId, macAddress);
    }
  }
  for (const snapshot of stpRows) {
    if (!macByDevice.has(snapshot.deviceId) && snapshot.bridgeMac) {
      macByDevice.set(snapshot.deviceId, snapshot.bridgeMac);
    }
  }
  const latencyByDevice = new Map(
    metricRows
      .filter(row => row.metricKey === "device_snmp_latency")
      .map(row => [row.deviceId, row.valueNumeric])
  );
  return {
    devices: deviceRows.map(device => ({
      ...device,
      macAddress: macByDevice.get(device.id) ?? null,
      snmpLatencyMs: latencyByDevice.get(device.id) ?? null,
    })),
    stp: stpRows,
    ports: portRows,
    links: [...resolvedLinks, ...syntheticLinks],
  };
}

export async function recordDeviceCheck(
  id: number,
  result: { online: boolean | null; error?: string | null }
) {
  const db = await getDb();
  if (!db) return;
  const statusUpdate =
    result.online === null
      ? {}
      : result.online
        ? {
            status: "online" as const,
            lastSeenAt: new Date(),
            // Recuperação encerra o período offline ativo.
            offlineSince: null,
            lastReachableAt: null,
          }
        : {
            status: "offline" as const,
            // Retries consecutivos preservam o início real do downtime; o
            // timestamp só é gravado na transição para offline. O CASE é
            // avaliado com o valor antigo da linha (sem sobrescrever em
            // ciclos falhos subsequentes nem após restart do coletor).
            offlineSince: sql`CASE WHEN ${devices.status} = 'offline' THEN ${devices.offlineSince} ELSE ${Date.now()} END`,
          };
  await db
    .update(devices)
    .set({
      lastCheckedAt: new Date(),
      ...statusUpdate,
      lastError:
        result.online === true
          ? null
          : result.error || "Falha na consulta SNMP",
    })
    .where(eq(devices.id, id));
}

export async function expireStaleAgentDevices(maxAgeMs = 15 * 60 * 1000) {
  const db = await getDb();
  if (!db) return 0;
  const now = Date.now();
  const cutoff = new Date(now - maxAgeMs);
  const candidates = await db
    .select({
      id: devices.id,
      agentLastSeenAt: devices.agentLastSeenAt,
      glpiLastInventoryUpdate: devices.glpiLastInventoryUpdate,
    })
    .from(devices)
    .where(and(eq(devices.source, "glpi"), eq(devices.status, "online")));
  const stale = candidates.filter(device => {
    // Continua online com heartbeat recente do agente Windows OU contato do
    // GLPI dentro da janela maior (o inventário do GLPI chega com menos
    // frequência que o heartbeat do agente).
    if (device.agentLastSeenAt && device.agentLastSeenAt >= cutoff) return false;
    const glpiContact = parseGlpiDateTime(device.glpiLastInventoryUpdate);
    return !(
      glpiContact !== null &&
      now - glpiContact.getTime() <= GLPI_ONLINE_WINDOW_MS
    );
  });
  for (const device of stale) {
    await db
      .update(devices)
      .set({
        status: "offline",
        // O WHERE garante status anterior "online": transição única.
        offlineSince: new Date(),
        lastError: "Sem heartbeat do agente Windows",
      })
      .where(and(eq(devices.id, device.id), eq(devices.status, "online")));
  }
  return stale.length;
}
