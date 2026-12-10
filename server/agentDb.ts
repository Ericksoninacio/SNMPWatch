import crypto from "node:crypto";
import { desc, eq, lt } from "drizzle-orm";
import {
  deviceAuditSnapshots,
  deviceMetricSnapshots,
  deviceMetrics,
  devices,
  InsertDeviceMetric,
} from "../drizzle/schema";
import { getDb } from "./db";

export function hashAgentToken(token: string) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function verifyAgentToken(token: string, expectedHash: string | null) {
  if (!expectedHash) return false;
  const actual = Buffer.from(hashAgentToken(token), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export async function findGlpiDeviceByName(name: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(devices).where(eq(devices.name, name)).limit(1);
  return rows[0];
}

export async function saveAgentToken(deviceId: number, tokenHash: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.update(devices).set({ agentTokenHash: tokenHash }).where(eq(devices.id, deviceId));
}

export async function recordAgentHeartbeat(input: {
  deviceId: number;
  hostname: string;
  ipAddress?: string;
  domainName?: string;
  osName?: string;
  osVersion?: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  metrics: Omit<InsertDeviceMetric, "deviceId">[];
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const observedAt = new Date();
  const textMetric = (metricKey: string) => {
    const metric = input.metrics.find(item => item.metricKey === metricKey);
    return metric?.valueText?.trim() || null;
  };
  const currentUser = textMetric("current_interactive_user");
  const lastUser = textMetric("last_interactive_user");
  const previousSnapshot = await db
    .select({ id: deviceMetricSnapshots.id, currentUser: deviceMetricSnapshots.currentUser })
    .from(deviceMetricSnapshots)
    .where(eq(deviceMetricSnapshots.deviceId, input.deviceId))
    .orderBy(desc(deviceMetricSnapshots.observedAt))
    .limit(1);
  const snapshotJson = JSON.stringify({
    computer: {
      deviceId: input.deviceId,
      hostname: input.hostname,
      ipAddress: input.ipAddress ?? null,
      domainName: input.domainName ?? null,
      osName: input.osName ?? null,
      osVersion: input.osVersion ?? null,
      manufacturer: input.manufacturer ?? null,
      model: input.model ?? null,
      serialNumber: input.serialNumber ?? null,
    },
    metrics: input.metrics,
  });
  const insertedSnapshot = await db
    .insert(deviceMetricSnapshots)
    .values({
      deviceId: input.deviceId,
      currentUser,
      lastUser,
      snapshotJson,
      observedAt,
    })
    .returning({ id: deviceMetricSnapshots.id });
  const previousUser = previousSnapshot[0]?.currentUser ?? null;
  if (previousSnapshot[0] && currentUser && previousUser !== currentUser) {
    await db.insert(deviceAuditSnapshots).values({
      deviceId: input.deviceId,
      snapshotId: insertedSnapshot[0]?.id ?? null,
      previousUser,
      newUser: currentUser,
      snapshotJson,
      observedAt,
    });
  }
  await db.update(devices).set({
    name: input.hostname,
    ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
    ...(input.domainName ? { domainName: input.domainName } : {}),
    ...(input.osName ? { osName: input.osName } : {}),
    ...(input.osVersion ? { osVersion: input.osVersion } : {}),
    ...(input.manufacturer ? { manufacturer: input.manufacturer } : {}),
    ...(input.model ? { model: input.model } : {}),
    ...(input.serialNumber ? { serialNumber: input.serialNumber } : {}),
    agentLastSeenAt: observedAt,
    lastSeenAt: observedAt,
    lastCheckedAt: observedAt,
    lastError: null,
    status: "online",
  }).where(eq(devices.id, input.deviceId));
  if (input.metrics.length > 0) {
    await db.delete(deviceMetrics).where(eq(deviceMetrics.deviceId, input.deviceId));
    const uniqueMetrics = [...new Map(input.metrics.map(metric => [metric.metricKey, metric])).values()];
    await db.insert(deviceMetrics).values(uniqueMetrics.map(metric => ({ ...metric, deviceId: input.deviceId, observedAt })));
  }
  const retentionDays = Math.min(183, Math.max(30, Number(process.env.AGENT_HISTORY_RETENTION_DAYS || 183)));
  const cutoff = new Date(Date.now() - retentionDays * 86400000);
  await db
    .delete(deviceMetricSnapshots)
    .where(lt(deviceMetricSnapshots.observedAt, cutoff));
  await db
    .delete(deviceAuditSnapshots)
    .where(lt(deviceAuditSnapshots.observedAt, cutoff));
  return observedAt;
}

function parseSnapshot(snapshotJson: string) {
  try {
    const parsed = JSON.parse(snapshotJson) as unknown;
    if (Array.isArray(parsed)) return { computer: null, metrics: parsed };
    if (parsed && typeof parsed === "object") return parsed as { computer: unknown; metrics: unknown[] };
    return { computer: null, metrics: [] };
  } catch {
    return { computer: null, metrics: [] };
  }
}

export async function listDeviceMetricSnapshots(deviceId: number, limit = 200) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select()
    .from(deviceMetricSnapshots)
    .where(eq(deviceMetricSnapshots.deviceId, deviceId))
    .orderBy(desc(deviceMetricSnapshots.observedAt))
    .limit(limit);
  return rows.map(row => ({ ...row, snapshot: parseSnapshot(row.snapshotJson) }));
}

export async function listDeviceAuditSnapshots(deviceId: number, limit = 100) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select()
    .from(deviceAuditSnapshots)
    .where(eq(deviceAuditSnapshots.deviceId, deviceId))
    .orderBy(desc(deviceAuditSnapshots.observedAt))
    .limit(limit);
  return rows.map(row => ({ ...row, snapshot: parseSnapshot(row.snapshotJson) }));
}
