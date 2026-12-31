import {
  alertOccurrences,
  alerts,
  deviceIdentitySettings,
  deviceMetrics,
  devices,
  emailNotificationRecipients,
  emailNotificationSettings,
  glpiComputerTypes,
  networkRanges,
  printerCollectionStates,
  snmpProfiles,
  weatherSettings,
} from "../../../drizzle/schema";
import { getDb } from "./core";

export async function exportApplicationBackup() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const [
    deviceRows,
    metricRows,
    printerStateRows,
    alertRows,
    alertOccurrenceRows,
    emailSettingsRows,
    recipientRows,
    networkRows,
    weatherRows,
    deviceIdentitySettingRows,
    profileRows,
    glpiComputerTypeRows,
  ] = await Promise.all([
    db.select().from(devices),
    db.select().from(deviceMetrics),
    db.select().from(printerCollectionStates),
    db.select().from(alerts),
    db.select().from(alertOccurrences),
    db.select().from(emailNotificationSettings),
    db.select().from(emailNotificationRecipients),
    db.select().from(networkRanges),
    db.select().from(weatherSettings),
    db.select().from(deviceIdentitySettings),
    db.select().from(snmpProfiles),
    db.select().from(glpiComputerTypes),
  ]);
  return {
    version: 4 as const,
    exportedAt: new Date().toISOString(),
    tables: {
      devices: deviceRows,
      deviceMetrics: metricRows,
      printerCollectionStates: printerStateRows,
      alerts: alertRows,
      alertOccurrences: alertOccurrenceRows,
      emailNotificationSettings: emailSettingsRows.map(
        ({ appPasswordEncrypted: _secret, ...settings }) => settings
      ),
      emailNotificationRecipients: recipientRows,
      networkRanges: networkRows,
      weatherSettings: weatherRows,
      deviceIdentitySettings: deviceIdentitySettingRows,
      snmpProfiles: profileRows,
      glpiComputerTypes: glpiComputerTypeRows,
    },
  };
}

type BackupRow = Record<string, unknown>;
type ApplicationBackup = {
  version: 1 | 2 | 3 | 4;
  tables: Record<string, BackupRow[]>;
};

function restoreDate(value: unknown) {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
      throw new Error("O backup contém uma data inválida");
    return date;
  }
  if (value && typeof value === "object" && "$date" in value) {
    return restoreDate((value as { $date: unknown }).$date);
  }
  return value;
}

function normalizeRows(rows: BackupRow[]) {
  return rows.map(row => {
    const normalized = { ...row };
    for (const field of Object.keys(normalized)) {
      if (
        field.endsWith("At") &&
        normalized[field] !== null &&
        normalized[field] !== undefined
      ) {
        normalized[field] = restoreDate(normalized[field]);
      }
    }
    return normalized;
  });
}

function normalizeDeviceRows(rows: BackupRow[]) {
  return normalizeRows(rows).map(row => ({
    ...row,
    // Backups v1 predate the profile columns. Keep restored devices automatic.
    snmpProfileMode: row.snmpProfileMode ?? "automatic",
    manualSnmpProfileKey: row.manualSnmpProfileKey ?? null,
    ignoreAlerts: row.ignoreAlerts ?? false,
  }));
}

export async function restoreApplicationBackup(backup: ApplicationBackup) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const tables = backup.tables;
  const currentEmailSettings = await db
    .select({
      appPasswordEncrypted: emailNotificationSettings.appPasswordEncrypted,
    })
    .from(emailNotificationSettings)
    .limit(1);
  const preservedAppPassword = currentEmailSettings[0]?.appPasswordEncrypted;
  db.transaction(tx => {
    tx.delete(deviceMetrics).run();
    tx.delete(printerCollectionStates).run();
    tx.delete(alertOccurrences).run();
    tx.delete(alerts).run();
    tx.delete(devices).run();
    tx.delete(emailNotificationRecipients).run();
    tx.delete(emailNotificationSettings).run();
    tx.delete(networkRanges).run();
    tx.delete(weatherSettings).run();
    tx.delete(deviceIdentitySettings).run();
    tx.delete(snmpProfiles).run();
    tx.delete(glpiComputerTypes).run();
    if (tables.devices?.length)
      tx.insert(devices)
        .values(normalizeDeviceRows(tables.devices) as never)
        .run();
    if (tables.deviceMetrics?.length)
      tx.insert(deviceMetrics)
        .values(normalizeRows(tables.deviceMetrics) as never)
        .run();
    if (tables.printerCollectionStates?.length)
      tx.insert(printerCollectionStates)
        .values(normalizeRows(tables.printerCollectionStates) as never)
        .run();
    if (tables.alerts?.length)
      tx.insert(alerts)
        .values(normalizeRows(tables.alerts) as never)
        .run();
    if (tables.alertOccurrences?.length)
      tx.insert(alertOccurrences)
        .values(normalizeRows(tables.alertOccurrences) as never)
        .run();
    if (tables.emailNotificationSettings?.length) {
      const rows = normalizeRows(tables.emailNotificationSettings).map(row => ({
        ...row,
        appPasswordEncrypted: preservedAppPassword ?? "",
      }));
      if (rows.length && rows[0].appPasswordEncrypted)
        tx.insert(emailNotificationSettings)
          .values(rows as never)
          .run();
    }
    if (tables.emailNotificationRecipients?.length)
      tx.insert(emailNotificationRecipients)
        .values(normalizeRows(tables.emailNotificationRecipients) as never)
        .run();
    if (tables.networkRanges?.length)
      tx.insert(networkRanges)
        .values(normalizeRows(tables.networkRanges) as never)
        .run();
    if (tables.weatherSettings?.length)
      tx.insert(weatherSettings)
        .values(normalizeRows(tables.weatherSettings) as never)
        .run();
    if (tables.deviceIdentitySettings?.length)
      tx.insert(deviceIdentitySettings)
        .values(normalizeRows(tables.deviceIdentitySettings) as never)
        .run();
    if (tables.snmpProfiles?.length)
      tx.insert(snmpProfiles)
        .values(normalizeRows(tables.snmpProfiles) as never)
        .run();
    if (tables.glpiComputerTypes?.length)
      tx.insert(glpiComputerTypes)
        .values(normalizeRows(tables.glpiComputerTypes) as never)
        .run();
  });
  return { success: true as const };
}
