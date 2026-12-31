import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_POLLING_CONCURRENCY,
  getPollingConcurrency,
  runWithConcurrencyLimit,
} from "./polling";

describe("polling concurrency helpers", () => {
  it("resolves default and bounded polling concurrency values", () => {
    expect(getPollingConcurrency(undefined)).toBe(DEFAULT_POLLING_CONCURRENCY);
    expect(getPollingConcurrency("12")).toBe(12);
    expect(getPollingConcurrency("120")).toBe(64);
    expect(getPollingConcurrency("0")).toBe(DEFAULT_POLLING_CONCURRENCY);
    expect(getPollingConcurrency("invalid")).toBe(DEFAULT_POLLING_CONCURRENCY);
  });

  it("caps active workers to the configured concurrency and drains all items", async () => {
    const items = Array.from({ length: 25 }, (_, index) => index + 1);
    let active = 0;
    let peak = 0;
    const processed: number[] = [];

    await runWithConcurrencyLimit(items, 5, async item => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, item === 1 ? 30 : 5));
      processed.push(item);
      active -= 1;
    });

    expect(peak).toBeLessThanOrEqual(5);
    expect(peak).toBeGreaterThan(1);
    expect(processed.sort((a, b) => a - b)).toEqual(items);
  });

  it("handles empty queues without invoking the worker", async () => {
    const worker = vi.fn(async () => undefined);
    await runWithConcurrencyLimit([], 10, worker);
    expect(worker).not.toHaveBeenCalled();
  });
});

describe("replaceDeviceMetrics transaction", () => {
  let temporaryDirectory: string;
  let databasePath: string;
  let replaceDeviceMetrics: typeof import("../../infrastructure/repositories/devices").replaceDeviceMetrics;
  let listDeviceMetrics: typeof import("../../infrastructure/repositories/devices").listDeviceMetrics;
  let closeDb: typeof import("../../infrastructure/repositories/core").closeDb;

  beforeAll(async () => {
    temporaryDirectory = mkdtempSync(join(tmpdir(), "snmpwatch-metrics-test-"));
    databasePath = join(temporaryDirectory, "metrics.sqlite");
    process.env.SQLITE_DATABASE_PATH = databasePath;

    const fixture = new Database(databasePath);
    fixture.exec(`
      CREATE TABLE deviceMetrics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        deviceId INTEGER NOT NULL,
        category TEXT NOT NULL,
        metricKey TEXT NOT NULL,
        label TEXT NOT NULL,
        valueNumeric REAL,
        valueText TEXT,
        unit TEXT,
        observedAt INTEGER NOT NULL DEFAULT 0
      );
      CREATE UNIQUE INDEX deviceMetrics_device_metric_key
        ON deviceMetrics (deviceId, metricKey);
    `);
    fixture.close();

    vi.resetModules();
    ({ replaceDeviceMetrics, listDeviceMetrics } = await import("../../infrastructure/repositories/devices"));
    ({ closeDb } = await import("../../infrastructure/repositories/core"));
  });

  afterAll(() => {
    closeDb();
    delete process.env.SQLITE_DATABASE_PATH;
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await replaceDeviceMetrics(1, []);
  });

  it("deduplicates metric keys and replaces device metrics cleanly", async () => {
    await replaceDeviceMetrics(1, [
      {
        category: "health",
        metricKey: "cpu",
        label: "CPU",
        valueNumeric: 20,
        valueText: "20%",
        unit: "%",
      },
      {
        category: "health",
        metricKey: "cpu",
        label: "CPU",
        valueNumeric: 35,
        valueText: "35%",
        unit: "%",
      },
      {
        category: "health",
        metricKey: "mem",
        label: "Memória",
        valueNumeric: 60,
        valueText: "60%",
        unit: "%",
      },
    ]);

    const rows = await listDeviceMetrics(1);
    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.metricKey === "cpu")?.valueNumeric).toBe(35);
    expect(rows.find(row => row.metricKey === "mem")?.valueNumeric).toBe(60);
  });

  it("rolls back the delete if inserting new metrics fails", async () => {
    await replaceDeviceMetrics(1, [
      {
        category: "health",
        metricKey: "cpu",
        label: "CPU",
        valueNumeric: 42,
        valueText: "42%",
        unit: "%",
      },
    ]);

    await expect(
      replaceDeviceMetrics(1, [
        {
          category: null as unknown as string,
          metricKey: "broken",
          label: "Broken",
          valueNumeric: 1,
          valueText: null,
          unit: null,
        },
      ])
    ).rejects.toThrow();

    const rows = await listDeviceMetrics(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.metricKey).toBe("cpu");
    expect(rows[0]?.valueNumeric).toBe(42);
  });
});

describe("runPollingCycle concurrency and cycle guard", () => {
  it("limits simultaneous device polls and deduplicates overlapping cycles", async () => {
    vi.resetModules();

    let active = 0;
    let peak = 0;
    const polledIds: number[] = [];

    const mockDevices = Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      name: `Switch ${index + 1}`,
      ipAddress: `192.0.2.${index + 1}`,
      source: "manual",
      port: 161,
      deviceType: index === 0 ? "facial" : "network",
      manufacturer: "Dell",
      model: "N2048",
      location: null,
      department: null,
      groupName: null,
      topologyRole: "automatic",
      snmpVersion: "v2c",
      snmpCommunity: "public",
      snmpProfileMode: "automatic",
      manualSnmpProfileKey: null,
      ignoreAlerts: false,
      monitoringIntervalSec: 300,
      status: "online",
      lastCheckedAt: null,
    }));

    const replaceDeviceMetricsMock = vi.fn(async () => undefined);
    const listDevicesForPollingMock = vi.fn(async () => mockDevices);
    const updateDeviceMock = vi.fn(async () => undefined);

    vi.doMock("../../infrastructure/repositories/alerts", () => ({
      countRecentAlerts: vi.fn(async () => 0),
      openOperationalAlert: vi.fn(async () => undefined),
      resolveOperationalAlert: vi.fn(async () => undefined),
    }));

    vi.doMock("../../infrastructure/repositories/devices", () => ({
      getDeviceIdentitySettings: vi.fn(async () => ({ autoUpdate: true })),
      expireStaleAgentDevices: vi.fn(async () => 0),
      getStpSnapshot: vi.fn(async () => undefined),
      listDevicesForPolling: listDevicesForPollingMock,
      recordDeviceCheck: vi.fn(async () => undefined),
      recordInterfaceMetricHistory: vi.fn(async () => undefined),
      replaceDeviceMetrics: replaceDeviceMetricsMock,
      replaceTopology: vi.fn(async () => undefined),
      upsertPrinterCollectionState: vi.fn(async () => undefined),
      updateDevice: updateDeviceMock,
    }));

    vi.doMock("../integrations/snmp/snmp", () => ({
      inferDeviceIdentity: vi.fn(() => ({
        manufacturer: "Dell",
        model: "Dell Switch",
        deviceType: "network",
      })),
      inferManufacturer: vi.fn(() => "Dell"),
      pollDevice: vi.fn(async (device: { id: number }) => {
        active += 1;
        peak = Math.max(peak, active);
        polledIds.push(device.id);
        await new Promise(resolve => setTimeout(resolve, 15));
        active -= 1;
        return {
          sysDescr: "Dell Switch",
          sysName: `Switch-${device.id}`,
          snmpLatencyMs: 12,
          networkMetrics: [
            {
              category: "traffic",
              metricKey: "network_interfaces_up",
              label: "Interfaces ativas",
              valueNumeric: 4,
              valueText: "4",
              unit: null,
            },
          ],
        };
      }),
    }));

    vi.doMock("../../_core/notification", () => ({
      notifyOwner: vi.fn(async () => true),
    }));

    const { runPollingCycle } = await import("./polling");

    await Promise.all([
      runPollingCycle({ concurrency: 3 }),
      runPollingCycle({ concurrency: 3 }),
    ]);

    expect(listDevicesForPollingMock).toHaveBeenCalledTimes(1);
    expect(peak).toBeLessThanOrEqual(3);
    expect(polledIds.sort((a, b) => a - b)).toEqual(mockDevices.map(d => d.id));
    expect(replaceDeviceMetricsMock).toHaveBeenCalledTimes(mockDevices.length);
    expect(updateDeviceMock).toHaveBeenCalledWith(1, { model: "Dell Switch" });
    for (const [, changes] of updateDeviceMock.mock.calls)
      expect(changes).not.toHaveProperty("deviceType");
  });
});
