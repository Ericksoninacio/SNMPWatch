import { and, eq } from "drizzle-orm";
import {
  deviceMetrics,
  devices,
  environmentAlertSettings,
} from "../../../drizzle/schema";
import { getDb } from "./core";

export type EnvironmentReadingSnapshot = {
  deviceName: string | null;
  temperature: number | null;
  humidity: number | null;
  dewPoint: number | null;
  observedAt: Date | null;
};

export async function getEnvironmentAlertSettings() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(environmentAlertSettings).limit(1);
  return rows[0];
}

export async function saveEnvironmentAlertSettings(input: {
  enabled: boolean;
  targetConversationId: string;
  targetLabel?: string | null;
  temperatureHigh: number;
  humidityHigh: number;
  repeatIntervalMinutes: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const values = {
    enabled: input.enabled ? 1 : 0,
    targetConversationId: input.targetConversationId,
    targetLabel: input.targetLabel || null,
    temperatureHigh: input.temperatureHigh,
    humidityHigh: input.humidityHigh,
    repeatIntervalMinutes: input.repeatIntervalMinutes,
  } as const;
  const current = await db.select().from(environmentAlertSettings).limit(1);
  if (current[0]) {
    await db
      .update(environmentAlertSettings)
      .set(values)
      .where(eq(environmentAlertSettings.id, current[0].id));
    return { id: current[0].id };
  }
  const result = await db.insert(environmentAlertSettings).values(values);
  return { id: Number(result.lastInsertRowid) };
}

export async function updateEnvironmentAlertDeliveryState(patch: {
  alertActive?: boolean;
  lastAlertAt?: Date | null;
  lastNormalizedAt?: Date | null;
}) {
  const db = await getDb();
  if (!db) return;
  const current = await db
    .select({ id: environmentAlertSettings.id })
    .from(environmentAlertSettings)
    .limit(1);
  if (!current[0]) return;
  await db
    .update(environmentAlertSettings)
    .set({
      ...(patch.alertActive !== undefined
        ? { alertActive: patch.alertActive ? 1 : 0 }
        : {}),
      ...(patch.lastAlertAt !== undefined
        ? { lastAlertAt: patch.lastAlertAt }
        : {}),
      ...(patch.lastNormalizedAt !== undefined
        ? { lastNormalizedAt: patch.lastNormalizedAt }
        : {}),
    })
    .where(eq(environmentAlertSettings.id, current[0].id));
}

export async function listEnvironmentReadings(): Promise<
  EnvironmentReadingSnapshot[]
> {
  const db = await getDb();
  if (!db) return [];
  const thermostatDevices = await db
    .select({ id: devices.id, name: devices.name })
    .from(devices)
    .where(eq(devices.deviceType, "thermostat"));
  const readings: EnvironmentReadingSnapshot[] = [];
  for (const device of thermostatDevices) {
    const metrics = await db
      .select()
      .from(deviceMetrics)
      .where(
        and(
          eq(deviceMetrics.deviceId, device.id),
          eq(deviceMetrics.category, "environment")
        )
      );
    if (metrics.length === 0) continue;
    const temperature =
      metrics.find(
        metric =>
          /temperature|temperatura/i.test(
            `${metric.metricKey} ${metric.label}`
          ) && metric.valueNumeric !== null
      )?.valueNumeric ?? null;
    const humidity =
      metrics.find(
        metric =>
          /humidity|umidade/i.test(`${metric.metricKey} ${metric.label}`) &&
          metric.valueNumeric !== null
      )?.valueNumeric ?? null;
    const dewPoint =
      metrics.find(
        metric =>
          /dew.*point|orvalho/i.test(`${metric.metricKey} ${metric.label}`) &&
          metric.valueNumeric !== null
      )?.valueNumeric ?? null;
    if (temperature === null && humidity === null) continue;
    const observedAt = metrics.reduce<Date | null>((latest, metric) => {
      if (!latest || metric.observedAt > latest) return metric.observedAt;
      return latest;
    }, null);
    readings.push({
      deviceName: device.name,
      temperature,
      humidity,
      dewPoint,
      observedAt,
    });
  }
  return readings;
}
