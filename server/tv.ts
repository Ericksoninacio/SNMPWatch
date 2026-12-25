/**
 * Dados públicos para o modo TV (wallboard). Nada aqui exige autenticação,
 * então as respostas são intencionalmente sanitizadas: apenas o necessário
 * para exibir o painel, sem IP, credenciais, detalhes internos ou nomes de
 * usuário. As interfaces afetadas (rótulo + quantidade) são mantidas porque
 * são informação operacional não sensível e ajudam a identificar o problema.
 */
import {
  parseAlertInterfaces,
  type AlertInterfaceDetail,
} from "@shared/alertDetails";

export type TvAlertSeverity = "critical" | "warning" | "info";

export type TvAlert = {
  id: number;
  deviceName: string | null;
  deviceType: string | null;
  severity: TvAlertSeverity;
  description: string;
  status: string;
  occurrenceCount: number;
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
  severity: string;
  description: string;
  status: string;
  occurrenceCount: number;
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
 * Seleciona os alertas ativos (não resolvidos), sanitiza os campos para o
 * painel público e ordena: gravidade primeiro (critical → warning → info) e,
 * dentro da mesma gravidade, o mais recente primeiro.
 */
export function selectActiveAlertsForTv(alerts: RawAlert[]): TvAlert[] {
  return alerts
    .filter(alert => alert.status !== "resolved")
    .map(alert => ({
      id: alert.id,
      deviceName: alert.deviceName,
      deviceType: alert.deviceType,
      severity: (SEVERITY_ORDER[alert.severity] !== undefined
        ? alert.severity
        : "info") as TvAlertSeverity,
      description: alert.description,
      status: alert.status,
      occurrenceCount: alert.occurrenceCount,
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
  status: "work" | "home" | "off";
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

export type TvSummaryInput = {
  now: Date;
  overview: { connected: false } | ({ connected: true } & TvMetrics);
  alerts: RawAlert[];
  shift: TvShift;
};

export type TvSummary = {
  serverTime: Date;
  summary: TvMetrics | null;
  alerts: TvAlert[];
  shift: TvShift;
};

/**
 * Monta a resposta pública do modo TV a partir dos dados já carregados no
 * servidor. O resumo fica nulo quando o banco está indisponível.
 */
export function buildTvSummary(input: TvSummaryInput): TvSummary {
  const { now, overview, alerts, shift } = input;
  return {
    serverTime: now,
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
  };
}
