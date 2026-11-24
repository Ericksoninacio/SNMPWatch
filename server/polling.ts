import {
  listDevicesForPolling,
  recordDeviceCheck,
  replaceDeviceMetrics,
  updateDevice,
} from "./db";
import { inferManufacturer, pollDevice } from "./snmp";

const running = new Set<number>();
const consecutiveFailures = new Map<number, number>();
const OFFLINE_RETRY_INTERVAL_SEC = 5;
const NETWORK_TRAFFIC_INTERVAL_SEC = 10;
const OFFLINE_CONFIRMATION_FAILURES = 2;

function isNetworkDevice(deviceType: string) {
  return ["network", "router", "access_point"].includes(deviceType);
}

async function checkDevice(
  device: Awaited<ReturnType<typeof listDevicesForPolling>>[number]
) {
  if (running.has(device.id)) return;
  if (device.snmpVersion === "v3") {
    await recordDeviceCheck(device.id, {
      online: false,
      error: "SNMPv3 ainda não é suportado pelo coletor",
    });
    return;
  }
  running.add(device.id);
  try {
    const result = await pollDevice(device);
    if (!device.manufacturer || !device.model) {
      const discoveredManufacturer = inferManufacturer(
        `${result.sysDescr ?? ""} ${result.sysName ?? ""}`
      );
      await updateDevice(device.id, {
        manufacturer: device.manufacturer ?? discoveredManufacturer,
        model: device.model ?? result.sysDescr?.slice(0, 160) ?? null,
      });
    }
    if (device.deviceType === "printer") {
      await replaceDeviceMetrics(
        device.id,
        "printerMetrics" in result ? result.printerMetrics : []
      );
    } else if (device.deviceType === "ups") {
      await replaceDeviceMetrics(device.id, result.upsMetrics ?? []);
    } else if (device.deviceType === "thermostat") {
      await replaceDeviceMetrics(device.id, result.environmentMetrics ?? []);
    } else if (
      ["network", "router", "access_point"].includes(device.deviceType)
    ) {
      await replaceDeviceMetrics(device.id, result.networkMetrics ?? []);
    }
    consecutiveFailures.delete(device.id);
    await recordDeviceCheck(device.id, { online: true });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Falha desconhecida na consulta SNMP";
    const failures = (consecutiveFailures.get(device.id) ?? 0) + 1;
    consecutiveFailures.set(device.id, failures);
    await recordDeviceCheck(device.id, {
      online: failures >= OFFLINE_CONFIRMATION_FAILURES ? false : null,
      error: message.slice(0, 1000),
    });
  } finally {
    running.delete(device.id);
  }
}

export async function runPollingCycle() {
  const devices = await listDevicesForPolling();
  const now = Date.now();
  await Promise.all(
    devices
      .filter(device => {
        const intervalSec =
          device.status === "offline"
            ? OFFLINE_RETRY_INTERVAL_SEC
            : isNetworkDevice(device.deviceType)
              ? NETWORK_TRAFFIC_INTERVAL_SEC
              : device.monitoringIntervalSec;
        return (
          !device.lastCheckedAt ||
          now - device.lastCheckedAt.getTime() >= intervalSec * 1000
        );
      })
      .map(checkDevice)
  );
}

export function startPollingWorker() {
  const cycle = () =>
    void runPollingCycle().catch(error =>
      console.error("[Polling] Cycle failed:", error)
    );
  setTimeout(cycle, 3000);
  setInterval(cycle, OFFLINE_RETRY_INTERVAL_SEC * 1000);
  console.log("[Polling] Worker started");
}
