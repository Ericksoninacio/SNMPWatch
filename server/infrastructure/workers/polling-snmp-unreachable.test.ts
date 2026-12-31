import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ReachabilityResult = { reachable: boolean; latencyMs: number | null };

// Estado mutável consumido pelos mocks de módulo.
let mockDeviceStatus = "online";
let mockIgnoreAlerts = false;
let mockLastReachableAt: Date | null = null;
let pollShouldFail = true;
let reachability: ReachabilityResult = { reachable: true, latencyMs: 1 };

const openAlertCalls: Array<Record<string, unknown>> = [];
const resolveAlertCalls: Array<[number, string]> = [];
const setReachableCalls: Array<[number, Date | null]> = [];
const notifyOwnerCalls: Array<{ title: string; content: string }> = [];

function baseDevice() {
  return {
    id: 42,
    name: "SW-TESTE",
    ipAddress: "192.0.2.42",
    source: "manual",
    port: 161,
    deviceType: "network",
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
    ignoreAlerts: mockIgnoreAlerts,
    monitoringIntervalSec: 300,
    status: mockDeviceStatus,
    lastSeenAt: null,
    lastCheckedAt: null,
    offlineSince: null,
    lastReachableAt: mockLastReachableAt,
    lastError: null,
  };
}

async function loadPolling() {
  vi.resetModules();
  vi.doMock("../../infrastructure/repositories/alerts", () => ({
    countRecentAlerts: vi.fn(async () => 0),
    openOperationalAlert: vi.fn(async (input: Record<string, unknown>) => {
      openAlertCalls.push(input);
      return undefined;
    }),
    resolveOperationalAlert: vi.fn(async (deviceId: number, type: string) => {
      resolveAlertCalls.push([deviceId, type]);
    }),
  }));

  vi.doMock("../../infrastructure/repositories/devices", () => ({
    getDeviceIdentitySettings: vi.fn(async () => ({ autoUpdate: true })),
    expireStaleAgentDevices: vi.fn(async () => 0),
    getStpSnapshot: vi.fn(async () => undefined),
    listDevicesForPolling: vi.fn(async () => [baseDevice()]),
    recordDeviceCheck: vi.fn(async () => undefined),
    recordInterfaceMetricHistory: vi.fn(async () => undefined),
    replaceDeviceMetrics: vi.fn(async () => undefined),
    replaceTopology: vi.fn(async () => undefined),
    upsertPrinterCollectionState: vi.fn(async () => undefined),
    updateDevice: vi.fn(async () => undefined),
    setDeviceLastReachableAt: vi.fn(
      async (deviceId: number, value: Date | null) => {
        setReachableCalls.push([deviceId, value]);
      }
    ),
  }));

  vi.doMock("../../infrastructure/repositories/users", () => ({
    listUsers: vi.fn(async () => []),
  }));
  vi.doMock("../integrations/snmp/snmp", () => ({
    inferDeviceIdentity: vi.fn(() => ({
      manufacturer: "Dell",
      model: "Dell Switch",
      deviceType: "network",
    })),
    pollDevice: vi.fn(async () => {
      if (pollShouldFail) throw new Error("SNMP timeout");
      return {
        sysDescr: "Dell Switch",
        sysName: "SW-TESTE",
        snmpLatencyMs: 10,
        networkMetrics: [],
      };
    }),
  }));
  vi.doMock("../../_core/notification", () => ({
    notifyOwner: vi.fn(async (input: { title: string; content: string }) => {
      notifyOwnerCalls.push(input);
      return true;
    }),
  }));
  vi.doMock("../integrations/reachability", () => ({
    checkHostReachable: vi.fn(async () => reachability),
  }));
  return await import("./polling");
}

beforeEach(() => {
  mockDeviceStatus = "online";
  mockIgnoreAlerts = false;
  mockLastReachableAt = null;
  pollShouldFail = true;
  reachability = { reachable: true, latencyMs: 1 };
  openAlertCalls.length = 0;
  resolveAlertCalls.length = 0;
  setReachableCalls.length = 0;
  notifyOwnerCalls.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetModules();
});

describe("fallback de ping na falha SNMP", () => {
  it("classifica como SNMP indisponível quando o ping responde na falha confirmada", async () => {
    const { runPollingCycle } = await loadPolling();
    await runPollingCycle();
    await runPollingCycle();
    await runPollingCycle();

    expect(
      openAlertCalls.some(call => call.type === "device_snmp_unreachable")
    ).toBe(true);
    // Não mistura com a queda total de rede.
    expect(openAlertCalls.some(call => call.type === "device_offline")).toBe(
      false
    );
    expect(
      setReachableCalls.some(
        ([id, value]) => id === 42 && value instanceof Date
      )
    ).toBe(true);
    expect(
      notifyOwnerCalls.some(call => call.title.includes("SNMP indisponível"))
    ).toBe(true);
    // Notificação apenas na transição, não a cada ciclo.
    expect(notifyOwnerCalls.length).toBe(1);
  });

  it("mantém o tratamento de offline quando o ping também falha", async () => {
    reachability = { reachable: false, latencyMs: null };
    const { runPollingCycle } = await loadPolling();
    await runPollingCycle();
    await runPollingCycle();
    await runPollingCycle();

    expect(openAlertCalls.some(call => call.type === "device_offline")).toBe(
      true
    );
    expect(
      openAlertCalls.some(call => call.type === "device_snmp_unreachable")
    ).toBe(false);
    expect(setReachableCalls.length).toBe(0);
    expect(
      notifyOwnerCalls.some(call => call.title.includes("equipamento offline"))
    ).toBe(true);
  });

  it("encerra o alerta de SNMP indisponível quando o host cai de vez", async () => {
    vi.useFakeTimers();
    // Transição com ping respondendo.
    const { runPollingCycle } = await loadPolling();
    await runPollingCycle();
    await runPollingCycle();
    await runPollingCycle();
    expect(
      openAlertCalls.some(call => call.type === "device_snmp_unreachable")
    ).toBe(true);

    // Equipamento já offline e marcado como alcançável; 30s depois o ping falha.
    mockDeviceStatus = "offline";
    mockLastReachableAt = new Date();
    reachability = { reachable: false, latencyMs: null };
    vi.advanceTimersByTime(31_000);
    await runPollingCycle();

    expect(resolveAlertCalls).toContainEqual([42, "device_snmp_unreachable"]);
    expect(setReachableCalls).toContainEqual([42, null]);
    expect(
      openAlertCalls.filter(call => call.type === "device_offline").length
    ).toBe(1);
    expect(
      notifyOwnerCalls.some(call => call.title.includes("equipamento offline"))
    ).toBe(true);
  });

  it("resolve o alerta específico quando o equipamento volta", async () => {
    pollShouldFail = false;
    mockDeviceStatus = "offline";
    const { runPollingCycle } = await loadPolling();
    await runPollingCycle();

    expect(resolveAlertCalls).toContainEqual([42, "device_offline"]);
    expect(resolveAlertCalls).toContainEqual([42, "device_flapping"]);
    expect(resolveAlertCalls).toContainEqual([42, "device_snmp_unreachable"]);
  });

  it("respeita alertas ignorados: sem alerta nem notificação, mas marca a alcançabilidade", async () => {
    mockIgnoreAlerts = true;
    const { runPollingCycle } = await loadPolling();
    await runPollingCycle();
    await runPollingCycle();
    await runPollingCycle();

    expect(openAlertCalls.length).toBe(0);
    expect(notifyOwnerCalls.length).toBe(0);
    expect(
      setReachableCalls.some(
        ([id, value]) => id === 42 && value instanceof Date
      )
    ).toBe(true);
  });
});
