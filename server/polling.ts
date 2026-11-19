import {
  listDevicesForPolling,
  recordDeviceCheck,
  replaceDeviceMetrics,
} from "./db";
import { pollDevice } from "./snmp";

const running = new Set<number>();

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
    if (device.deviceType === "printer") {
      await replaceDeviceMetrics(
        device.id,
        "printerMetrics" in result ? result.printerMetrics : []
      );
    } else if (device.deviceType === "ups") {
      await replaceDeviceMetrics(
        device.id,
        result.upsMetrics ?? []
      );
    }
    await recordDeviceCheck(device.id, { online: true });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Falha desconhecida na consulta SNMP";
    await recordDeviceCheck(device.id, {
      online: false,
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
      .filter(
        device =>
          !device.lastCheckedAt ||
          now - device.lastCheckedAt.getTime() >=
            device.monitoringIntervalSec * 1000
      )
      .map(checkDevice)
  );
}

export function startPollingWorker() {
  const cycle = () =>
    void runPollingCycle().catch(error =>
      console.error("[Polling] Cycle failed:", error)
    );
  setTimeout(cycle, 3000);
  setInterval(cycle, 15000);
  console.log("[Polling] Worker started");
}
