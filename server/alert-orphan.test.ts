import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let databasePath: string;
let temporaryDirectory: string;
let openOperationalAlert: typeof import("./infrastructure/repositories/alerts").openOperationalAlert;
let listAlerts: typeof import("./infrastructure/repositories/alerts").listAlerts;
let closeDb: typeof import("./infrastructure/repositories/core").closeDb;

beforeAll(async () => {
  temporaryDirectory = mkdtempSync(join(tmpdir(), "snmpwatch-alert-test-"));
  databasePath = join(temporaryDirectory, "alerts.sqlite");
  process.env.SQLITE_DATABASE_PATH = databasePath;

  const fixture = new Database(databasePath);
  fixture.exec(`
    CREATE TABLE devices (
      id INTEGER PRIMARY KEY,
      name TEXT,
      deviceType TEXT,
      ipAddress TEXT,
      location TEXT,
      department TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      ignoreAlerts INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deviceId INTEGER NOT NULL,
      type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'warning',
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      openedAt INTEGER NOT NULL DEFAULT 0,
      firstSeenAt INTEGER NOT NULL DEFAULT 0,
      lastSeenAt INTEGER NOT NULL DEFAULT 0,
      occurrenceCount INTEGER NOT NULL DEFAULT 1,
      detailsJson TEXT,
      acknowledgedAt INTEGER,
      resolvedAt INTEGER,
      createdAt INTEGER NOT NULL DEFAULT 0,
      updatedAt INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE alertOccurrences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alertId INTEGER NOT NULL,
      deviceId INTEGER NOT NULL,
      type TEXT NOT NULL,
      severity TEXT NOT NULL,
      description TEXT NOT NULL,
      detailsJson TEXT,
      observedAt INTEGER NOT NULL DEFAULT 0
    );
  `);
  fixture.close();

  ({ openOperationalAlert, listAlerts } = await import("./infrastructure/repositories/alerts"));
  ({ closeDb } = await import("./infrastructure/repositories/core"));
});

afterAll(() => {
  closeDb();
  delete process.env.SQLITE_DATABASE_PATH;
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

describe("alertas de dispositivos removidos", () => {
  it("não cria alerta nem ocorrência quando o dispositivo não existe", async () => {
    const result = await openOperationalAlert({
      deviceId: 55,
      type: "latency_high",
      severity: "critical",
      description: "Latência SNMP acima do normal: 2711 ms",
    });

    const fixture = new Database(databasePath, { readonly: true });
    try {
      const alerts = fixture
        .prepare("SELECT COUNT(*) AS total FROM alerts")
        .get() as { total: number };
      const occurrences = fixture
        .prepare("SELECT COUNT(*) AS total FROM alertOccurrences")
        .get() as { total: number };
      expect(result).toBeUndefined();
      expect(alerts.total).toBe(0);
      expect(occurrences.total).toBe(0);
    } finally {
      fixture.close();
    }
  });

  it("omite alertas órfãos, mas mantém alertas ligados a dispositivos existentes", async () => {
    const fixture = new Database(databasePath);
    try {
      fixture
        .prepare(
          "INSERT INTO devices (id, name, deviceType, ipAddress, location, department) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .run(
          12,
          "Switch principal",
          "network",
          "192.0.2.12",
          "Sala técnica",
          "TI"
        );
      const insertAlert = fixture.prepare(`
        INSERT INTO alerts (deviceId, type, severity, description, status)
        VALUES (?, 'latency_high', 'critical', 'Latência alta', 'open')
      `);
      insertAlert.run(55);
      insertAlert.run(12);
    } finally {
      fixture.close();
    }

    const alerts = await listAlerts();
    expect(alerts.map(alert => alert.deviceId)).toEqual([12]);
  });
});
