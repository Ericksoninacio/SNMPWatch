import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "./infrastructure/repositories/core";
import { expireStaleAgentDevices, listDevices, recordDeviceCheck } from "./infrastructure/repositories/devices";

import { devices, type InsertDevice } from "../drizzle/schema";

const testDatabasePath = `/tmp/snmpwatch-offline-since-test-${process.pid}.sqlite`;
const previousDatabasePath = process.env.SQLITE_DATABASE_PATH;

beforeAll(async () => {
  process.env.SQLITE_DATABASE_PATH = testDatabasePath;
  const db = await getDb();
  if (!db) throw new Error("Test database did not initialize");
  migrate(db, { migrationsFolder: resolve(process.cwd(), "drizzle-sqlite") });
});

afterAll(() => {
  closeDb();
  if (previousDatabasePath === undefined)
    delete process.env.SQLITE_DATABASE_PATH;
  else process.env.SQLITE_DATABASE_PATH = previousDatabasePath;
  for (const suffix of ["", "-shm", "-wal"])
    rmSync(`${testDatabasePath}${suffix}`, { force: true });
});

async function createDevice(values: Partial<InsertDevice>) {
  const db = await getDb();
  if (!db) throw new Error("Test database did not initialize");
  const inserted = await db
    .insert(devices)
    .values({ name: "Dispositivo teste", ipAddress: "10.0.0.1", ...values });
  return Number(inserted.lastInsertRowid);
}

async function getDevice(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Test database did not initialize");
  const rows = await db.select().from(devices).where(eq(devices.id, id));
  return rows[0];
}

const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));

describe("offlineSince · fonte de verdade do downtime", () => {
  it("marca o início na transição para offline e preserva nos retries", async () => {
    const id = await createDevice({ name: "SW-RETRY" });
    await recordDeviceCheck(id, { online: false, error: "timeout" });
    const first = await getDevice(id);
    expect(first.status).toBe("offline");
    expect(first.offlineSince).toBeInstanceOf(Date);
    const firstSince = first.offlineSince!.getTime();
    const firstChecked = first.lastCheckedAt!.getTime();

    await sleep(5);
    await recordDeviceCheck(id, { online: false, error: "timeout" });
    const second = await getDevice(id);
    // O retry não sobrescreve o início real do downtime…
    expect(second.offlineSince!.getTime()).toBe(firstSince);
    // …mas a última tentativa continua sendo registrada.
    expect(second.lastCheckedAt!.getTime()).toBeGreaterThanOrEqual(
      firstChecked
    );
  });

  it("limpa o período offline quando o dispositivo volta", async () => {
    const id = await createDevice({ name: "SW-RECOVERY" });
    await recordDeviceCheck(id, { online: false, error: "timeout" });
    await recordDeviceCheck(id, { online: true });
    const row = await getDevice(id);
    expect(row.status).toBe("online");
    expect(row.offlineSince).toBeNull();
    expect(row.lastSeenAt).toBeInstanceOf(Date);
    expect(row.lastError).toBeNull();
  });

  it("não marca nada durante a carência de falhas (online null)", async () => {
    const id = await createDevice({ name: "SW-GRACE" });
    await recordDeviceCheck(id, { online: null, error: "timeout" });
    const row = await getDevice(id);
    expect(row.status).toBe("unknown");
    expect(row.offlineSince).toBeNull();
    expect(row.lastCheckedAt).toBeInstanceOf(Date);
  });

  it("marca offlineSince uma única vez para agente GLPI sem heartbeat", async () => {
    const id = await createDevice({
      name: "PC-GLPI",
      source: "glpi",
      status: "online",
      agentLastSeenAt: new Date(Date.now() - 20 * 60 * 1000),
    });
    const expired = await expireStaleAgentDevices();
    expect(expired).toBeGreaterThanOrEqual(1);
    const first = await getDevice(id);
    expect(first.status).toBe("offline");
    expect(first.offlineSince).toBeInstanceOf(Date);

    await sleep(5);
    await expireStaleAgentDevices();
    const second = await getDevice(id);
    expect(second.offlineSince!.getTime()).toBe(first.offlineSince!.getTime());
  });

  it("listDevices expõe offlineSince para a interface", async () => {
    const id = await createDevice({ name: "SW-LIST" });
    await recordDeviceCheck(id, { online: false, error: "timeout" });
    const rows = (await listDevices()) ?? [];
    const row = rows.find(item => item.id === id);
    expect(row?.offlineSince).toBeInstanceOf(Date);
  });
});
