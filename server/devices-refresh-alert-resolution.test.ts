import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";
import { devices, type InsertDevice } from "../drizzle/schema";
import type { TrpcContext } from "./_core/context";

// A SNMPWatch não deve de fato falar com a rede nos testes: o módulo de
// coleta é mockado para simular um dispositivo que volta a responder.
vi.mock("./infrastructure/integrations/snmp/snmp", () => ({
  pollDevice: vi.fn().mockResolvedValue({
    sysDescr: "Printer test",
    sysName: "printer-test",
    printerCollectionStatus: "ok",
    printerMetrics: [],
  }),
  discoverHost: vi.fn(),
  expandIpv4Cidr: vi.fn(),
  inferManufacturer: vi.fn().mockReturnValue(null),
  testSnmpConnection: vi.fn(),
}));

const testDatabasePath = `/tmp/snmpwatch-refresh-alert-test-${process.pid}.sqlite`;
const previousDatabasePath = process.env.SQLITE_DATABASE_PATH;

let appRouter: typeof import("./routers").appRouter;
let getDb: typeof import("./infrastructure/repositories/core").getDb;
let openOperationalAlert: typeof import("./infrastructure/repositories/alerts").openOperationalAlert;
let listAlerts: typeof import("./infrastructure/repositories/alerts").listAlerts;
let closeDb: typeof import("./infrastructure/repositories/core").closeDb;

beforeAll(async () => {
  process.env.SQLITE_DATABASE_PATH = testDatabasePath;
  ({ appRouter } = await import("./routers"));
  ({ getDb, closeDb } = await import("./infrastructure/repositories/core"));
  ({ openOperationalAlert, listAlerts } = await import(
    "./infrastructure/repositories/alerts"
  ));
  const db = await getDb();
  if (!db) throw new Error("Test database did not initialize");
  migrate(db, { migrationsFolder: resolve(process.cwd(), "drizzle-sqlite") });
});

afterEach(() => {
  vi.clearAllMocks();
});

afterAll(() => {
  closeDb();
  if (previousDatabasePath === undefined)
    delete process.env.SQLITE_DATABASE_PATH;
  else process.env.SQLITE_DATABASE_PATH = previousDatabasePath;
  for (const suffix of ["", "-shm", "-wal"])
    rmSync(`${testDatabasePath}${suffix}`, { force: true });
});

async function createOfflineDevice() {
  const db = await getDb();
  if (!db) throw new Error("Test database did not initialize");
  const inserted = await db.insert(devices).values({
    name: "Impressora GX7000",
    ipAddress: "172.15.20.3",
    deviceType: "printer",
    status: "offline",
    snmpVersion: "v2c",
    snmpCommunity: "public",
  } satisfies Partial<InsertDevice> as InsertDevice);
  return Number(inserted.lastInsertRowid);
}

describe("devices.refresh · resolução de alertas ao recuperar manualmente", () => {
  it("resolve o alerta device_offline quando um teste manual tem sucesso", async () => {
    const deviceId = await createOfflineDevice();
    await openOperationalAlert({
      deviceId,
      type: "device_offline",
      severity: "critical",
      description: "Equipamento sem resposta SNMP: Request timed out",
    });

    const ctx: TrpcContext = {
      user: {
        id: 1,
        openId: "sample-user",
        email: "sample@example.com",
        name: "Sample User",
        loginMethod: "local",
        role: "user",
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      },
      req: { protocol: "https", headers: {} } as TrpcContext["req"],
      res: {} as TrpcContext["res"],
    };
    const caller = appRouter.createCaller(ctx);
    await caller.devices.refresh({ deviceId });

    const alerts = await listAlerts();
    const alert = alerts.find(
      item => item.deviceId === deviceId && item.type === "device_offline"
    );
    expect(alert?.status).toBe("resolved");

    const db = await getDb();
    const [device] = await db!
      .select()
      .from(devices)
      .where(eq(devices.id, deviceId));
    expect(device.status).toBe("online");
  });
});
