import {
  listDevicesForPolling,
  recordDeviceCheck,
  replaceDeviceMetrics,
  replaceTopology,
  upsertPrinterCollectionState,
  updateDevice,
} from "./db";
import { notifyOwner } from "./_core/notification";
import { inferManufacturer, pollDevice } from "./snmp";

const running = new Set<number>();
const consecutiveFailures = new Map<number, number>();
const OFFLINE_RETRY_INTERVAL_SEC = 5;
const NETWORK_TRAFFIC_INTERVAL_SEC = 10;
const OFFLINE_CONFIRMATION_FAILURES = 3;

function isNetworkDevice(device: {
  deviceType: string;
  manufacturer: string | null;
  model: string | null;
  name: string;
}) {
  if (["network", "router", "access_point"].includes(device.deviceType))
    return true;
  if (
    ["printer", "ups", "server", "facial", "thermostat"].includes(
      device.deviceType
    )
  )
    return false;
  const text = [device.manufacturer, device.model, device.name]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase();
  return (
    /\b(?:sg[- ]?\d+|n[12]\d{3}|c1300)\b/.test(text) ||
    (/cisco|catalyst|dell(?: networking)?|intelbras/.test(text) &&
      /switch|catalyst/.test(text))
  );
}

function notifyStatusChange(
  device: Awaited<ReturnType<typeof listDevicesForPolling>>[number],
  status: "online" | "offline",
  error?: string
) {
  const location =
    device.location || device.department || "Local não informado";
  const title =
    status === "offline"
      ? `SNMPWatch — equipamento offline: ${device.name}`
      : `SNMPWatch — equipamento online novamente: ${device.name}`;
  const content = [
    `Equipamento: ${device.name}`,
    `IP: ${device.ipAddress}`,
    `Localização: ${location}`,
    `Status: ${status === "offline" ? "Offline" : "Online novamente"}`,
    `Data/hora: ${new Date().toLocaleString("pt-BR")}`,
    error ? `Motivo: ${error.slice(0, 500)}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  // notifyOwner keeps the existing Manus channel and also dispatches the
  // optional Gmail channel. A delivery failure must not stop polling.
  void notifyOwner({ title, content }).catch(notificationError => {
    console.warn(
      `[Polling] Could not notify ${status} transition for ${device.name}:`,
      notificationError instanceof Error
        ? notificationError.message
        : notificationError
    );
  });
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
    if (device.status !== "offline")
      notifyStatusChange(
        device,
        "offline",
        "SNMPv3 ainda não é suportado pelo coletor"
      );
    return;
  }
  running.add(device.id);
  const collectionStartedAt = Date.now();
  const collectionAttemptedAt = new Date(collectionStartedAt);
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
      const printerMetrics =
        "printerMetrics" in result ? (result.printerMetrics ?? []) : [];
      const printerCollectionStatus =
        "printerCollectionStatus" in result
          ? (result.printerCollectionStatus ?? "not_reported")
          : "not_reported";
      if (printerCollectionStatus === "ok")
        await replaceDeviceMetrics(device.id, printerMetrics);
      await upsertPrinterCollectionState({
        deviceId: device.id,
        status: printerCollectionStatus,
        lastAttemptAt: collectionAttemptedAt,
        lastSuccessAt: new Date(),
        errorCode: null,
        errorMessage:
          "printerCollectionError" in result
            ? (result.printerCollectionError ?? null)
            : null,
        durationMs: Date.now() - collectionStartedAt,
      });
    } else if (device.deviceType === "ups") {
      await replaceDeviceMetrics(device.id, result.upsMetrics ?? []);
    } else if (device.deviceType === "thermostat") {
      await replaceDeviceMetrics(device.id, result.environmentMetrics ?? []);
    } else if ("networkMetrics" in result) {
      await replaceDeviceMetrics(device.id, result.networkMetrics ?? []);
    }
    if ("topology" in result && result.topology)
      await replaceTopology(device.id, result.topology);
    consecutiveFailures.delete(device.id);
    await recordDeviceCheck(device.id, { online: true });
    if (device.status === "offline") notifyStatusChange(device, "online");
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
    if (
      failures >= OFFLINE_CONFIRMATION_FAILURES &&
      device.status !== "offline"
    ) {
      notifyStatusChange(device, "offline", message);
    }
    if (device.deviceType === "printer")
      await upsertPrinterCollectionState({
        deviceId: device.id,
        status: "stale",
        lastAttemptAt: collectionAttemptedAt,
        errorCode: "communication_error",
        errorMessage: message.slice(0, 500),
        durationMs: Date.now() - collectionStartedAt,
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
            : isNetworkDevice(device)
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
