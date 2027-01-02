import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import {
  alerts,
  deviceMetrics,
  devices,
} from "../../../drizzle/schema";
import { listDevices } from "./devices";
import { listActiveNetworkScopes } from "./network";
import { classifyGlpiConnectivity } from "./glpi";
import {
  parseGlpiHardwareJson,
  summarizeGlpiHardware,
  type GlpiHardwareSummary,
} from "../integrations/glpi/glpiHardware";

let _db: ReturnType<typeof drizzle> | null = null;
let _sqlite: Database.Database | null = null;

export async function getDb() {
  if (!_db) {
    try {
      const databasePath = resolve(
        process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite"
      );
      mkdirSync(dirname(databasePath), { recursive: true });
      const sqlite = new Database(databasePath);
      sqlite.pragma("journal_mode = WAL");
      sqlite.pragma("busy_timeout = 5000");
      _sqlite = sqlite;
      _db = drizzle(sqlite);
    } catch (error) {
      console.warn("[Database] Falha ao abrir o SQLite:", error);
      _sqlite = null;
      _db = null;
    }
  }
  return _db;
}

export function closeDb() {
  if (_sqlite) {
    _sqlite.close();
    _sqlite = null;
  }
  _db = null;
}

export async function getWindowsComputerOverview() {
  const db = await getDb();
  if (!db)
    return {
      summary: {
        imported: 0,
        online: 0,
        offlineOrPending: 0,
        localNetwork: 0,
        vpn: 0,
      },
      computers: [],
    };
  const computers = ((await listDevices()) ?? []).filter(
    device => device.source === "glpi"
  );
  const ids = computers.map(device => device.id);
  if (ids.length === 0)
    return {
      summary: {
        imported: 0,
        online: 0,
        offlineOrPending: 0,
        localNetwork: 0,
        vpn: 0,
      },
      computers: [],
    };
  const hardwareRows = await db
    .select({
      id: devices.id,
      glpiHardwareJson: devices.glpiHardwareJson,
    })
    .from(devices)
    .where(inArray(devices.id, ids));
  const hardwareByDevice = new Map<number, GlpiHardwareSummary | null>();
  for (const row of hardwareRows) {
    const inventory = parseGlpiHardwareJson(row.glpiHardwareJson);
    hardwareByDevice.set(
      row.id,
      inventory ? summarizeGlpiHardware(inventory) : null
    );
  }
  const currentMetrics = await db
    .select({
      deviceId: deviceMetrics.deviceId,
      category: deviceMetrics.category,
      metricKey: deviceMetrics.metricKey,
      valueNumeric: deviceMetrics.valueNumeric,
      valueText: deviceMetrics.valueText,
    })
    .from(deviceMetrics)
    .where(
      and(
        inArray(deviceMetrics.deviceId, ids),
        inArray(deviceMetrics.category, ["cpu", "memory", "disk", "network"])
      )
    );
  const byDevice = new Map<number, typeof currentMetrics>();
  for (const metric of currentMetrics) {
    const current = byDevice.get(metric.deviceId) ?? [];
    current.push(metric);
    byDevice.set(metric.deviceId, current);
  }
  const activeRanges = await listActiveNetworkScopes();
  let localNetwork = 0;
  let vpn = 0;
  const connectivityByDevice = new Map<number, "local" | "vpn" | "other">();
  for (const device of computers) {
    const values = byDevice.get(device.id) ?? [];
    const connection =
      values.find(metric => metric.metricKey === "network_connection_type")
        ?.valueText ?? "";
    const classification = classifyGlpiConnectivity({
      ipAddress: device.ipAddress,
      status: device.status,
      agentLastSeenAt: device.agentLastSeenAt,
      connectionType: connection,
      ranges: activeRanges,
    });
    connectivityByDevice.set(device.id, classification);
    if (classification === "local") localNetwork += 1;
    else if (classification === "vpn") vpn += 1;
  }
  const online = computers.filter(
    device => device.status === "online" && Boolean(device.agentLastSeenAt)
  ).length;
  const rows = computers.map(device => {
    const values = byDevice.get(device.id) ?? [];
    const numeric = (key: string) =>
      values.find(metric => metric.metricKey === key)?.valueNumeric ?? null;
    const diskMetric =
      values.find(metric => metric.metricKey === "disk_C_used_percent") ??
      values.find(
        metric =>
          metric.category === "disk" &&
          metric.metricKey.endsWith("_used_percent")
      );
    const networkConnectionType =
      values.find(metric => metric.metricKey === "network_connection_type")
        ?.valueText ?? null;
    return {
      ...device,
      resourceMetrics: {
        cpu: numeric("cpu_usage_percent"),
        memory: numeric("memory_used_percent"),
        disk: diskMetric?.valueNumeric ?? null,
      },
      networkConnectionType,
      connectivity: connectivityByDevice.get(device.id) ?? "other",
      hardware: hardwareByDevice.get(device.id) ?? null,
    };
  });
  return {
    summary: {
      imported: computers.length,
      online,
      offlineOrPending: computers.length - online,
      localNetwork,
      vpn,
    },
    computers: rows,
  };
}

export async function getOverview() {
  const db = await getDb();
  if (!db) return { connected: false as const };

  const deviceRows = await db
    .select({
      status: devices.status,
      source: devices.source,
      agentLastSeenAt: devices.agentLastSeenAt,
    })
    .from(devices);
  const openAlertRows = await db
    .select({ id: alerts.id })
    .from(alerts)
    .leftJoin(devices, eq(devices.id, alerts.deviceId))
    .where(eq(alerts.status, "open"));

  const total = deviceRows.length;
  const operationalRows = deviceRows.filter(row => row.source !== "glpi");
  const computerRows = deviceRows.filter(row => row.source === "glpi");
  const online = operationalRows.filter(row => row.status === "online").length;
  const computersOnline = computerRows.filter(
    row => row.status === "online" && Boolean(row.agentLastSeenAt)
  ).length;
  const offline = operationalRows.filter(
    row => row.status === "offline"
  ).length;
  const printers = operationalRows.filter(
    row => row.status !== "unknown"
  ).length;

  return {
    connected: true as const,
    total,
    online,
    computersTotal: computerRows.length,
    computersOnline,
    offline,
    unknown: operationalRows.length - online - offline,
    printersWithAlerts: 0,
    lowSupplies: 0,
    equipmentFailures: offline,
    openAlerts: openAlertRows.length,
    availability:
      total > 0 ? Math.round(((online + computersOnline) / total) * 100) : null,
    knownStatuses: printers,
  };
}