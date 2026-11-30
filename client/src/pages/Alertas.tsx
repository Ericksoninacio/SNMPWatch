import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  RadioTower,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";

type AlertFilter = "all" | "open" | "acknowledged" | "resolved";

const severityConfig = {
  critical: { label: "Crítico", className: "border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300" },
  warning: { label: "Atenção", className: "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300" },
  info: { label: "Informativo", className: "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300" },
} as const;

const statusConfig = {
  open: { label: "Aberto", className: "border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300" },
  acknowledged: { label: "Reconhecido", className: "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300" },
  resolved: { label: "Resolvido", className: "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300" },
} as const;

function formatDate(value: Date | string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function devicePath(deviceType: string, deviceId?: number) {
  const path =
    deviceType === "printer"
      ? "/impressoras"
      : deviceType === "ups"
        ? "/nobreaks"
        : ["network", "router", "access_point"].includes(deviceType)
          ? "/rede"
          : deviceType === "server"
            ? "/servidores"
            : deviceType === "facial"
              ? "/facial"
              : deviceType === "thermostat"
                ? "/termostatos"
                : "/dispositivos";
  return deviceId === undefined ? path : `${path}?deviceId=${deviceId}`;
}

export default function Alertas() {
  const [, setLocation] = useLocation();
  const [filter, setFilter] = useState<AlertFilter>("open");
  const alertsQuery = trpc.alerts.list.useQuery(undefined, { refetchInterval: 30_000 });
  const utils = trpc.useUtils();
  const acknowledge = trpc.alerts.acknowledge.useMutation({
    onSuccess: () => void utils.alerts.list.invalidate(),
  });
  const resolve = trpc.alerts.resolve.useMutation({
    onSuccess: () => void utils.alerts.list.invalidate(),
  });
  const alerts = alertsQuery.data ?? [];
  const filteredAlerts = useMemo(
    () => filter === "all" ? alerts : alerts.filter(alert => alert.status === filter),
    [alerts, filter]
  );
  const counts = {
    open: alerts.filter(alert => alert.status === "open").length,
    critical: alerts.filter(alert => alert.severity === "critical" && alert.status !== "resolved").length,
    recurring: alerts.filter(alert => alert.occurrenceCount > 1 && alert.status !== "resolved").length,
    resolved: alerts.filter(alert => alert.status === "resolved").length,
  };

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1440px] px-5 py-7 lg:px-9 lg:py-9">
        <header className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-primary">Eventos operacionais</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">Alertas</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Incidentes persistidos de disponibilidade, reincidência, saúde dos dispositivos e alterações da topologia.
            </p>
          </div>
          <Button variant="outline" className="rounded-xl" onClick={() => void alertsQuery.refetch()} disabled={alertsQuery.isFetching}>
            <RefreshCw className={`mr-2 h-4 w-4 ${alertsQuery.isFetching ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard label="Críticos abertos" value={counts.critical} icon={ShieldAlert} tone="red" />
          <SummaryCard label="Alertas abertos" value={counts.open} icon={AlertTriangle} tone="amber" />
          <SummaryCard label="Reincidentes" value={counts.recurring} icon={Clock3} tone="violet" />
          <SummaryCard label="Resolvidos" value={counts.resolved} icon={CheckCircle2} tone="green" />
        </section>

        <Card className="mt-5 rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
          <CardHeader className="gap-4 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-lg">Linha de incidentes</CardTitle>
            <div className="flex flex-wrap gap-2">
              {(["all", "open", "acknowledged", "resolved"] as AlertFilter[]).map(item => (
                <Button key={item} variant={filter === item ? "default" : "outline"} size="sm" className="rounded-xl" onClick={() => setFilter(item)}>
                  {item === "all" ? "Todos" : statusConfig[item].label}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {alertsQuery.isLoading ? (
              <div className="flex min-h-56 items-center justify-center text-sm text-muted-foreground">Carregando eventos persistidos…</div>
            ) : filteredAlerts.length === 0 ? (
              <div className="flex min-h-56 flex-col items-center justify-center px-6 text-center">
                <CheckCircle2 className="h-8 w-8 text-emerald-600" />
                <p className="mt-3 font-semibold text-foreground">Nenhum alerta nesta visão</p>
                <p className="mt-1 text-sm text-muted-foreground">As próximas ocorrências detectadas pelo polling aparecerão aqui.</p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filteredAlerts.map(alert => {
                  const severity = severityConfig[alert.severity];
                  const status = statusConfig[alert.status];
                  return (
                    <article key={alert.id} className="p-5 transition hover:bg-muted/20">
                      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                        <div className="flex min-w-0 gap-3">
                          <div className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${alert.severity === "critical" ? "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300" : "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"}`}>
                            {alert.severity === "critical" ? <AlertCircle className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="font-semibold text-foreground">{alert.description}</h2>
                              <Badge variant="outline" className={`rounded-full ${severity.className}`}>{severity.label}</Badge>
                              <Badge variant="outline" className={`rounded-full ${status.className}`}>{status.label}</Badge>
                            </div>
                            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                              <button className="font-medium text-primary hover:underline" onClick={() => setLocation(devicePath(alert.deviceType ?? "other", alert.deviceId))}>{alert.deviceName ?? `Dispositivo ${alert.deviceId}`}</button>
                              <span>·</span><span>{alert.location || alert.department || "Local não informado"}</span>
                              <span>·</span><span className="font-mono text-xs">{alert.ipAddress ?? "IP não informado"}</span>
                            </p>
                            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                              <span>Aberto: {formatDate(alert.firstSeenAt)}</span>
                              <span>Última ocorrência: {formatDate(alert.lastSeenAt)}</span>
                              <span>{alert.occurrenceCount} ocorrência(s)</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2 xl:justify-end">
                          {alert.status === "open" && <Button size="sm" variant="outline" className="rounded-xl" onClick={() => acknowledge.mutate({ id: alert.id })}>Reconhecer</Button>}
                          {alert.status !== "resolved" && <Button size="sm" variant="outline" className="rounded-xl" onClick={() => resolve.mutate({ id: alert.id })}>Resolver</Button>}
                          <Button size="sm" variant="ghost" className="rounded-xl" onClick={() => setLocation(devicePath(alert.deviceType ?? "other", alert.deviceId))}><RadioTower className="mr-1.5 h-4 w-4" />Equipamento</Button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}

function SummaryCard({ label, value, icon: Icon, tone }: { label: string; value: number; icon: typeof AlertTriangle; tone: "red" | "amber" | "violet" | "green" }) {
  const styles = {
    red: "border-red-200 bg-red-50 text-red-700 dark:border-red-950 dark:bg-red-950/30 dark:text-red-300",
    amber: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-950 dark:bg-amber-950/30 dark:text-amber-300",
    violet: "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-950 dark:bg-violet-950/30 dark:text-violet-300",
    green: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-300",
  }[tone];
  return (
    <Card className={`rounded-2xl border shadow-[0_12px_40px_rgba(28,46,49,0.04)] ${styles}`}>
      <CardContent className="flex items-center justify-between p-5">
        <div><p className="text-xs font-medium opacity-80">{label}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p></div>
        <Icon className="h-7 w-7 opacity-80" />
      </CardContent>
    </Card>
  );
}
