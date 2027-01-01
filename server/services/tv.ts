/**
 * Dados públicos para o modo TV (wallboard). Nada aqui exige autenticação,
 * então as respostas são intencionalmente sanitizadas: apenas o necessário
 * para exibir o painel, sem IP, credenciais, detalhes internos ou nomes de
 * usuário. As interfaces afetadas (rótulo + quantidade) são mantidas porque
 * são informação operacional não sensível e ajudam a identificar o problema.
 */
import { asc, eq, inArray } from "drizzle-orm";
import { deviceMetrics, devices } from "../../drizzle/schema";
import { getDb } from "../infrastructure/repositories/core";
import { getEnvironmentAlertSettings, listEnvironmentReadings } from "../infrastructure/repositories/environment";

import {
  parseAlertInterfaces,
  type AlertInterfaceDetail,
} from "@shared/alertDetails";

export type TvAlertSeverity = "critical" | "warning" | "info";

export type TvAlert = {
  id: number;
  deviceName: string | null;
  deviceType: string | null;
  type: string;
  severity: TvAlertSeverity;
  description: string;
  status: string;
  occurrenceCount: number;
  firstSeenAt: Date | null;
  lastSeenAt: Date | null;
  location: string | null;
  department: string | null;
  /** Interfaces afetadas (ex.: erros/descartes), já sanitizadas. */
  interfaces: AlertInterfaceDetail[];
};

export type RawAlert = {
  id: number;
  deviceName: string | null;
  deviceType: string | null;
  type?: string | null;
  severity: string;
  description: string;
  status: string;
  occurrenceCount: number;
  firstSeenAt: Date | null;
  lastSeenAt: Date | null;
  location: string | null;
  department: string | null;
  detailsJson?: string | null;
};

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * Descrições de alerta que não devem aparecer no painel público da TV
 * (ficam disponíveis normalmente nas demais telas e na área administrativa —
 * este filtro é exclusivo da visualização /tv). Comparação sempre
 * case-insensitive, independente da quantidade citada na mensagem (ex.:
 * "3 bandeja(s) sem papel").
 */
const TV_HIDDEN_ALERT_PATTERNS = [
  /latência snmp acima do normal/i,
  /bandeja\(s\) sem papel/i,
  /suprimento\(s\) em nível baixo/i,
];

function isHiddenFromTv(description: string): boolean {
  return TV_HIDDEN_ALERT_PATTERNS.some(pattern => pattern.test(description));
}

/**
 * Seleciona os alertas ativos (não resolvidos), sanitiza os campos para o
 * painel público e ordena: gravidade primeiro (critical → warning → info) e,
 * dentro da mesma gravidade, o mais recente primeiro. Alertas de baixa
 * relevância para o wallboard (latência SNMP alta, bandeja sem papel e
 * suprimento em nível baixo) são omitidos apenas nesta visualização.
 */
export function selectActiveAlertsForTv(alerts: RawAlert[]): TvAlert[] {
  return alerts
    .filter(
      alert => alert.status !== "resolved" && !isHiddenFromTv(alert.description)
    )
    .map(alert => ({
      id: alert.id,
      deviceName: alert.deviceName,
      deviceType: alert.deviceType,
      type: alert.type ?? "",
      severity: (SEVERITY_ORDER[alert.severity] !== undefined
        ? alert.severity
        : "info") as TvAlertSeverity,
      description: alert.description,
      status: alert.status,
      occurrenceCount: alert.occurrenceCount,
      firstSeenAt: alert.firstSeenAt,
      lastSeenAt: alert.lastSeenAt,
      location: alert.location,
      department: alert.department,
      interfaces: parseAlertInterfaces(alert.detailsJson),
    }))
    .sort((left, right) => {
      const severityDiff =
        (SEVERITY_ORDER[left.severity] ?? 9) -
        (SEVERITY_ORDER[right.severity] ?? 9);
      if (severityDiff !== 0) return severityDiff;
      return (
        new Date(right.lastSeenAt ?? 0).getTime() -
        new Date(left.lastSeenAt ?? 0).getTime()
      );
    });
}

export type TvMetrics = {
  total: number;
  online: number;
  offline: number;
  unknown: number;
  availability: number | null;
  openAlerts: number;
  computersOnline: number;
  computersTotal: number;
};

export type TvShiftEntry = {
  userId: number;
  name: string;
  shiftId: number | null;
  shiftName: string;
  shiftHours: string;
  status: "work" | "home" | "off" | "vacation";
  onVacation: boolean;
  vacationReturn: string | null;
  coverageNeeded: boolean;
  covering: string[];
  coveredBy: string[];
};

export type TvShift = {
  dateLabel: string;
  weekday: number;
  currentShiftIds: number[];
  shifts: Array<{
    id: number;
    name: string;
    startTime: string | null;
    endTime: string | null;
    hoursLabel: string;
  }>;
  entries: TvShiftEntry[];
};

/** Estado sanitizado de um nobreak (UPS) para o painel da TV. */
export type TvUps = {
  deviceId: number;
  name: string;
  /** Status SNMP do equipamento: online | offline | unknown. */
  deviceStatus: string;
  reachable: boolean;
  /** true quando o nobreak está operando em bateria (queda de energia). */
  onBattery: boolean;
  source: string | null;
  batteryStatus: string | null;
  loadPercent: number | null;
  chargePercent: number | null;
  /** Autonomia estimada em minutos (tempo restante de bateria). */
  runtimeMinutes: number | null;
  secondsOnBattery: number | null;
};

type UpsMetricRow = {
  deviceId: number;
  metricKey: string;
  valueNumeric: number | null;
  valueText: string | null;
};

const UNREADABLE_SOURCES = [
  "",
  "não informado",
  "nao informado",
  "sem leitura",
  "desconhecido",
];

/**
 * Determina se o nobreak está em bateria. A fonte de saída é a indicação mais
 * confiável; alguns equipamentos a mantêm como "Não informado" mesmo em
 * bateria, então recorremos ao estado da bateria nesse caso.
 */
export function isUpsOnBattery(
  source: string | null | undefined,
  batteryStatus: string | null | undefined
): boolean {
  const normalizedSource = (source ?? "").trim().toLocaleLowerCase("pt-BR");
  if (!UNREADABLE_SOURCES.includes(normalizedSource))
    return normalizedSource.includes("bateria");
  const normalizedBattery = (batteryStatus ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR");
  return (
    normalizedBattery === "em bateria" || normalizedBattery === "bateria baixa"
  );
}

/**
 * Monta o estado de cada nobreak a partir do equipamento e das métricas
 * coletadas (carga, bateria, autonomia). Função pura e testável.
 */
export function buildTvUpsStatus(
  deviceRows: Array<{ id: number; name: string; status: string }>,
  metricRows: UpsMetricRow[]
): TvUps[] {
  const byDevice = new Map<
    number,
    Map<string, { valueNumeric: number | null; valueText: string | null }>
  >();
  for (const metric of metricRows) {
    let map = byDevice.get(metric.deviceId);
    if (!map) {
      map = new Map();
      byDevice.set(metric.deviceId, map);
    }
    map.set(metric.metricKey, {
      valueNumeric: metric.valueNumeric,
      valueText: metric.valueText,
    });
  }
  return deviceRows.map(device => {
    const map = byDevice.get(device.id) ?? new Map();
    const numeric = (key: string) => map.get(key)?.valueNumeric ?? null;
    const text = (key: string) => map.get(key)?.valueText ?? null;
    const source = text("ups_output_source");
    const batteryStatus = text("ups_battery_status");
    return {
      deviceId: device.id,
      name: device.name,
      deviceStatus: device.status,
      reachable: device.status === "online",
      onBattery: isUpsOnBattery(source, batteryStatus),
      source,
      batteryStatus,
      loadPercent: numeric("ups_output_load"),
      chargePercent: numeric("ups_charge"),
      runtimeMinutes: numeric("ups_runtime"),
      secondsOnBattery: numeric("ups_seconds_on_battery"),
    } satisfies TvUps;
  });
}

/** Consulta os nobreaks cadastrados e suas métricas de energia/bateria. */
export async function getTvUpsStatus(): Promise<TvUps[]> {
  const db = await getDb();
  if (!db) return [];
  const deviceRows = await db
    .select({ id: devices.id, name: devices.name, status: devices.status })
    .from(devices)
    .where(eq(devices.deviceType, "ups"))
    .orderBy(asc(devices.id));
  if (deviceRows.length === 0) return [];
  const metricRows = await db
    .select({
      deviceId: deviceMetrics.deviceId,
      metricKey: deviceMetrics.metricKey,
      valueNumeric: deviceMetrics.valueNumeric,
      valueText: deviceMetrics.valueText,
    })
    .from(deviceMetrics)
    .where(
      inArray(
        deviceMetrics.deviceId,
        deviceRows.map(row => row.id)
      )
    );
  return buildTvUpsStatus(deviceRows, metricRows);
}

/** Condição ambiental do datacenter para o topo do painel da TV. */
export type TvEnvironment = {
  /** Maior temperatura lida entre os sensores (°C); null sem leitura. */
  temperature: number | null;
  /** Maior umidade lida entre os sensores (%); null sem leitura. */
  humidity: number | null;
  /** Maior ponto de orvalho lido entre os sensores (°C); null sem leitura. */
  dewPoint: number | null;
  /** Limiares configurados para alerta ambiental. */
  temperatureHigh: number;
  humidityHigh: number;
  /** Quantidade de sensores com ao menos uma leitura. */
  sensorCount: number;
  /** true quando temperatura ou umidade atingiram/ultrapassaram o limite. */
  alert: boolean;
};

/**
 * Agrega as leituras dos termostatos em um retrato do ambiente: mostra o
 * pior caso (maior temperatura, maior umidade e maior ponto de orvalho) e
 * indica alerta quando algum valor atinge o limite configurado. Função pura
 * e testável.
 */
export function buildTvEnvironment(
  readings: Array<{
    temperature: number | null;
    humidity: number | null;
    dewPoint?: number | null;
  }>,
  settings: { temperatureHigh: number; humidityHigh: number } | undefined
): TvEnvironment {
  const temperatureHigh = settings?.temperatureHigh ?? 29;
  const humidityHigh = settings?.humidityHigh ?? 70;
  const temperatures = readings
    .map(read => read.temperature)
    .filter((value): value is number => value !== null);
  const humidities = readings
    .map(read => read.humidity)
    .filter((value): value is number => value !== null);
  const dewPoints = readings
    .map(read => read.dewPoint)
    .filter((value): value is number => value !== null && value !== undefined);
  const temperature = temperatures.length ? Math.max(...temperatures) : null;
  const humidity = humidities.length ? Math.max(...humidities) : null;
  const dewPoint = dewPoints.length ? Math.max(...dewPoints) : null;
  const sensorCount = readings.filter(
    read => read.temperature !== null || read.humidity !== null
  ).length;
  const alert =
    (temperature !== null && temperature >= temperatureHigh) ||
    (humidity !== null && humidity >= humidityHigh);
  return {
    temperature,
    humidity,
    dewPoint,
    temperatureHigh,
    humidityHigh,
    sensorCount,
    alert,
  };
}

/** Consulta os termostatos e monta o retrato ambiental para a TV. */
export async function getTvEnvironment(): Promise<TvEnvironment> {
  const [readings, settings] = await Promise.all([
    listEnvironmentReadings(),
    getEnvironmentAlertSettings(),
  ]);
  return buildTvEnvironment(readings, settings);
}

/** Contadores agregados de conectividade dos computadores GLPI (sem
 *  hostnames, IPs, seriais ou usuários — apenas números). */
export type TvComputersSummary = {
  localNetwork: number;
  vpn: number;
};

export type TvSummaryInput = {
  now: Date;
  overview: { connected: false } | ({ connected: true } & TvMetrics);
  alerts: RawAlert[];
  shift: TvShift;
  ups: TvUps[];
  environment: TvEnvironment;
  computers: TvComputersSummary;
};

export type TvSummary = {
  serverTime: Date;
  summary: TvMetrics | null;
  alerts: TvAlert[];
  shift: TvShift;
  ups: TvUps[];
  environment: TvEnvironment;
  computers: TvComputersSummary;
};

/**
 * Monta a resposta pública do modo TV a partir dos dados já carregados no
 * servidor. O resumo fica nulo quando o banco está indisponível.
 */
export function buildTvSummary(input: TvSummaryInput): TvSummary {
  const { now, overview, alerts, shift, ups, environment, computers } = input;
  return {
    serverTime: now,
    environment,
    computers,
    summary:
      overview.connected === true
        ? {
            total: overview.total,
            online: overview.online,
            offline: overview.offline,
            unknown: overview.unknown,
            availability: overview.availability,
            openAlerts: overview.openAlerts,
            computersOnline: overview.computersOnline,
            computersTotal: overview.computersTotal,
          }
        : null,
    alerts: selectActiveAlertsForTv(alerts),
    shift,
    ups,
  };
}
