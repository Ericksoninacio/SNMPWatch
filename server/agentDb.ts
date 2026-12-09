import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { deviceMetrics, devices, InsertDeviceMetric } from "../drizzle/schema";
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
  return observedAt;
}
