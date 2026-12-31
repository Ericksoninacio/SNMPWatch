import { getEnvironmentAlertSettings, listEnvironmentReadings, updateEnvironmentAlertDeliveryState } from "../repositories/environment";
import { listUsers } from "../repositories/users";
import { listWhatsAppGroupConversationIds } from "../repositories/whatsapp";

import {
  normalizeWhatsAppConversationId,
  whatsappService,
} from "../integrations/whatsapp/service";

export type EnvironmentReadingInput = {
  deviceName: string | null;
  temperature: number | null;
  humidity: number | null;
};

export type EnvironmentAlertPolicy = {
  enabled: boolean;
  temperatureHigh: number;
  humidityHigh: number;
  repeatIntervalMinutes: number;
};

export type EnvironmentAlertDecision =
  | { action: "none" }
  | { action: "alert"; message: string }
  | { action: "normalized"; message: string };

export function formatEnvironmentValue(value: number | null, unit: string) {
  if (value === null) return "sem leitura";
  return `${Number(value.toFixed(1))}${unit}`;
}

export function isReadingOutOfRange(
  reading: EnvironmentReadingInput,
  policy: EnvironmentAlertPolicy
) {
  return (
    (reading.temperature !== null &&
      reading.temperature >= policy.temperatureHigh) ||
    (reading.humidity !== null && reading.humidity >= policy.humidityHigh)
  );
}

function describeReadingWithLimits(
  reading: EnvironmentReadingInput,
  policy: EnvironmentAlertPolicy
) {
  const name = reading.deviceName?.trim() || "Termostato";
  const parts: string[] = [];
  if (reading.temperature !== null) {
    parts.push(
      `temperatura ${formatEnvironmentValue(reading.temperature, " °C")} (limite ${policy.temperatureHigh} °C)`
    );
  }
  if (reading.humidity !== null) {
    parts.push(
      `umidade ${formatEnvironmentValue(reading.humidity, " %")} (limite ${policy.humidityHigh} %)`
    );
  }
  return `${name}: ${parts.join(" · ")}`;
}

function describeReadingValues(reading: EnvironmentReadingInput) {
  const name = reading.deviceName?.trim() || "Termostato";
  const parts: string[] = [];
  if (reading.temperature !== null) {
    parts.push(
      `temperatura ${formatEnvironmentValue(reading.temperature, " °C")}`
    );
  }
  if (reading.humidity !== null) {
    parts.push(`umidade ${formatEnvironmentValue(reading.humidity, " %")}`);
  }
  return `${name}: ${parts.join(" · ")}`;
}

export function buildEnvironmentAlertMessage(input: {
  readings: EnvironmentReadingInput[];
  policy: EnvironmentAlertPolicy;
  now: Date;
}) {
  const lines = [
    "SNMPWatch — Alerta de ambiente",
    ...input.readings.map(reading =>
      describeReadingWithLimits(reading, input.policy)
    ),
    `Data/hora: ${input.now.toLocaleString("pt-BR")}`,
    `Repetição: a cada ${input.policy.repeatIntervalMinutes} min enquanto o ambiente estiver fora do limite.`,
  ];
  return lines.join("\n");
}

export function buildEnvironmentNormalizedMessage(input: {
  readings: EnvironmentReadingInput[];
  now: Date;
}) {
  const lines = [
    "SNMPWatch — Ambiente normalizado",
    ...input.readings.map(describeReadingValues),
    "Voltaram aos limites configurados; podem ficar calmos.",
    `Data/hora: ${input.now.toLocaleString("pt-BR")}`,
  ];
  return lines.join("\n");
}

export function evaluateEnvironmentAlert(input: {
  policy: EnvironmentAlertPolicy;
  readings: EnvironmentReadingInput[];
  alertActive: boolean;
  lastAlertAt: number | null;
  now?: number;
}): EnvironmentAlertDecision {
  const now = input.now ?? Date.now();
  if (!input.policy.enabled) return { action: "none" };
  if (input.readings.length === 0) return { action: "none" };
  const outOfRange = input.readings.filter(reading =>
    isReadingOutOfRange(reading, input.policy)
  );
  if (outOfRange.length > 0) {
    const repeatDue =
      !input.alertActive ||
      input.lastAlertAt === null ||
      now - input.lastAlertAt >= input.policy.repeatIntervalMinutes * 60_000;
    if (!repeatDue) return { action: "none" };
    return {
      action: "alert",
      message: buildEnvironmentAlertMessage({
        readings: outOfRange,
        policy: input.policy,
        now: new Date(now),
      }),
    };
  }
  if (input.alertActive) {
    return {
      action: "normalized",
      message: buildEnvironmentNormalizedMessage({
        readings: input.readings,
        now: new Date(now),
      }),
    };
  }
  return { action: "none" };
}

export function normalizeEnvironmentAlertTarget(value: string): string {
  return normalizeWhatsAppConversationId(value);
}

function maskConversationTarget(value: string) {
  if (value.length <= 6) return "***";
  return `${value.slice(0, 4)}***${value.slice(-2)}`;
}

export type EnvironmentAlertTarget = {
  conversationId: string;
  label: string;
  isGroup: boolean;
};

export async function listEnvironmentAlertTargets(): Promise<
  EnvironmentAlertTarget[]
> {
  const targets: EnvironmentAlertTarget[] = [];
  const groupIds = await listWhatsAppGroupConversationIds();
  for (const groupId of groupIds) {
    let label = "Grupo do WhatsApp";
    try {
      const profile = await whatsappService.getContactProfile({
        conversationId: groupId,
      });
      label =
        profile.group?.subject?.trim() ||
        profile.name?.trim() ||
        "Grupo do WhatsApp";
    } catch {
      // Sem perfil disponível; mantém o rótulo genérico.
    }
    targets.push({ conversationId: groupId, label, isGroup: true });
  }
  const contacts = await whatsappService.listContacts();
  for (const contact of contacts.slice(0, 500)) {
    const label =
      contact.name?.trim() || contact.notify?.trim() || contact.phone;
    targets.push({ conversationId: contact.phone, label, isGroup: false });
  }
  return targets;
}

let checkInFlight = false;

export async function runEnvironmentAlertCheck(): Promise<void> {
  if (checkInFlight) return;
  checkInFlight = true;
  try {
    const settings = await getEnvironmentAlertSettings();
    if (!settings || settings.enabled !== 1) return;
    const target = settings.targetConversationId.trim();
    if (!target) return;
    // O envio só existe com o WhatsApp habilitado e conectado.
    if (whatsappService.getStatus().status !== "connected") return;
    const readings = await listEnvironmentReadings();
    const decision = evaluateEnvironmentAlert({
      policy: {
        enabled: true,
        temperatureHigh: settings.temperatureHigh,
        humidityHigh: settings.humidityHigh,
        repeatIntervalMinutes: settings.repeatIntervalMinutes,
      },
      readings,
      alertActive: settings.alertActive === 1,
      lastAlertAt: settings.lastAlertAt
        ? new Date(settings.lastAlertAt).getTime()
        : null,
      now: Date.now(),
    });
    if (decision.action === "none") return;
    const users = await listUsers();
    const sender = users.find(user => user.role === "admin") ?? users[0];
    if (!sender) return;
    try {
      await whatsappService.sendMessage({
        phoneNumber: target,
        message: decision.message,
        userId: sender.id,
        userName: "SNMPWatch",
        signed: false,
      });
    } catch (error) {
      // Sem avançar o estado: a próxima verificação tenta novamente.
      console.warn(
        "[EnvironmentAlerts] Falha ao enviar mensagem:",
        error instanceof Error ? error.message : error
      );
      return;
    }
    const sentAt = new Date();
    if (decision.action === "alert") {
      await updateEnvironmentAlertDeliveryState({
        alertActive: true,
        lastAlertAt: sentAt,
      });
    } else {
      await updateEnvironmentAlertDeliveryState({
        alertActive: false,
        lastNormalizedAt: sentAt,
      });
    }
    console.info(
      `[EnvironmentAlerts] ${decision.action === "alert" ? "Alerta" : "Normalização"} enviado para ${maskConversationTarget(target)}`
    );
  } finally {
    checkInFlight = false;
  }
}

const ENVIRONMENT_ALERT_CHECK_INTERVAL_MS = 15_000;

export function startEnvironmentAlertWorker() {
  const tick = () => {
    void runEnvironmentAlertCheck().catch(error =>
      console.warn(
        "[EnvironmentAlerts] Falha na verificação:",
        error instanceof Error ? error.message : error
      )
    );
  };
  setTimeout(tick, 20_000);
  setInterval(tick, ENVIRONMENT_ALERT_CHECK_INTERVAL_MS);
  console.log("[EnvironmentAlerts] Worker iniciado");
}
