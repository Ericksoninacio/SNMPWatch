import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { alertOccurrences, alerts, devices } from "../../../drizzle/schema";
import { getDb } from "./core";
import { deletingDeviceIds } from "./deletingDevices";

export type OperationalAlertSeverity = "info" | "warning" | "critical";

export async function listAlerts() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: alerts.id,
      deviceId: alerts.deviceId,
      deviceName: devices.name,
      deviceType: devices.deviceType,
      ipAddress: devices.ipAddress,
      location: devices.location,
      department: devices.department,
      type: alerts.type,
      severity: alerts.severity,
      description: alerts.description,
      status: alerts.status,
      openedAt: alerts.openedAt,
      firstSeenAt: alerts.firstSeenAt,
      lastSeenAt: alerts.lastSeenAt,
      occurrenceCount: alerts.occurrenceCount,
      detailsJson: alerts.detailsJson,
      acknowledgedAt: alerts.acknowledgedAt,
      resolvedAt: alerts.resolvedAt,
      updatedAt: alerts.updatedAt,
    })
    .from(alerts)
    .innerJoin(devices, eq(devices.id, alerts.deviceId))
    .orderBy(asc(alerts.id));
}

export async function getAlertById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(alerts).where(eq(alerts.id, id)).limit(1);
  return rows[0];
}

export async function listAlertOccurrences(alertId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(alertOccurrences)
    .where(eq(alertOccurrences.alertId, alertId))
    .orderBy(asc(alertOccurrences.id));
}

export async function openOperationalAlert(input: {
  deviceId: number;
  type: string;
  severity: OperationalAlertSeverity;
  description: string;
  details?: Record<string, unknown>;
  recordOccurrence?: boolean;
}) {
  const db = await getDb();
  if (!db) return undefined;
  if (deletingDeviceIds.has(input.deviceId)) return undefined;
  const device = await db
    .select({ source: devices.source, ignoreAlerts: devices.ignoreAlerts })
    .from(devices)
    .where(eq(devices.id, input.deviceId))
    .limit(1);
  // O equipamento continua sendo coletado e exibido, mas não gera incidentes,
  // ocorrências ou notificações enquanto esta opção estiver ativa.
  if (
    !device[0] ||
    device[0].ignoreAlerts ||
    deletingDeviceIds.has(input.deviceId)
  )
    return undefined;
  const now = new Date();
  const detailsJson = input.details ? JSON.stringify(input.details) : null;
  const existing = await db
    .select()
    .from(alerts)
    .where(
      and(
        eq(alerts.deviceId, input.deviceId),
        eq(alerts.type, input.type),
        inArray(alerts.status, ["open", "acknowledged", "resolved"])
      )
    )
    .orderBy(desc(alerts.lastSeenAt))
    .limit(1);

  if (existing[0]) {
    if (deletingDeviceIds.has(input.deviceId)) return undefined;
    const current = existing[0];
    const reopensResolvedIncident = current.status === "resolved";
    const shouldRecordOccurrence = Boolean(
      input.recordOccurrence || reopensResolvedIncident
    );
    const occurrenceCount =
      current.occurrenceCount + (shouldRecordOccurrence ? 1 : 0);
    await db
      .update(alerts)
      .set({
        severity: input.severity,
        description: input.description,
        status: reopensResolvedIncident ? "open" : current.status,
        lastSeenAt: now,
        resolvedAt: reopensResolvedIncident ? null : current.resolvedAt,
        acknowledgedAt: reopensResolvedIncident ? null : current.acknowledgedAt,
        openedAt: reopensResolvedIncident ? now : current.openedAt,
        detailsJson,
        occurrenceCount,
      })
      .where(eq(alerts.id, current.id));
    if (shouldRecordOccurrence)
      await db.insert(alertOccurrences).values({
        alertId: current.id,
        deviceId: input.deviceId,
        type: input.type,
        severity: input.severity,
        description: input.description,
        detailsJson,
        observedAt: now,
      });
    return {
      ...current,
      status: reopensResolvedIncident ? "open" : current.status,
      openedAt: reopensResolvedIncident ? now : current.openedAt,
      lastSeenAt: now,
      occurrenceCount,
    };
  }

  if (deletingDeviceIds.has(input.deviceId)) return undefined;
  const inserted = await db.insert(alerts).values({
    deviceId: input.deviceId,
    type: input.type,
    severity: input.severity,
    description: input.description,
    status: "open",
    openedAt: now,
    firstSeenAt: now,
    lastSeenAt: now,
    occurrenceCount: 1,
    detailsJson,
  });
  const id = Number(inserted.lastInsertRowid);
  await db.insert(alertOccurrences).values({
    alertId: id,
    deviceId: input.deviceId,
    type: input.type,
    severity: input.severity,
    description: input.description,
    detailsJson,
    observedAt: now,
  });
  return (await db.select().from(alerts).where(eq(alerts.id, id)).limit(1))[0];
}

export async function resolveOperationalAlert(deviceId: number, type: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(alerts)
    .set({ status: "resolved", resolvedAt: new Date(), lastSeenAt: new Date() })
    .where(
      and(
        eq(alerts.deviceId, deviceId),
        eq(alerts.type, type),
        inArray(alerts.status, ["open", "acknowledged"])
      )
    );
}

export async function acknowledgeAlert(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(alerts)
    .set({ status: "acknowledged", acknowledgedAt: new Date() })
    .where(and(eq(alerts.id, id), eq(alerts.status, "open")));
  return { id };
}

export async function resolveAlertById(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(alerts)
    .set({ status: "resolved", resolvedAt: new Date() })
    .where(eq(alerts.id, id));
  return { id };
}

export async function countRecentAlerts(
  deviceId: number,
  type: string,
  since: Date
) {
  const db = await getDb();
  if (!db) return 0;
  const rows = await db
    .select({ id: alerts.id })
    .from(alerts)
    .where(
      and(
        eq(alerts.deviceId, deviceId),
        eq(alerts.type, type),
        gte(alerts.openedAt, since)
      )
    );
  return rows.length;
}
