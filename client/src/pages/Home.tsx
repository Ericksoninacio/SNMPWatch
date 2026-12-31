import DashboardLayout from "@/components/DashboardLayout";
import {
  blankDeviceForm,
  DeviceDialog,
} from "@/components/DeviceDialog";
import { ShiftTodayCard } from "@/components/ShiftTodayCard";
import { KPIStrip, StatusStrip } from "@/components/KPIStrip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/_core/hooks/useAuth";
import { useNowTick } from "@/hooks/useNowTick";
import {
  formatDowntime,
  isSnmpUnreachable,
  offlineDurationMs,
} from "@/lib/duration";
import { trpc } from "@/lib/trpc";
import {
  Activity as ActivityIcon,
  AlertTriangle,
  ArrowUpRight,
  BatteryWarning,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Cloud,
  CloudLightning,
  CloudRain,
  CloudSun,
  ExternalLink,
  type LucideIcon,
  Droplets,
  MapPin,
  MonitorCheck,
  Plus,
  RadioTower,
  RefreshCw,
  Repeat,
  ServerCog,
  Sun,
  Sunrise,
  Sunset,
  WifiOff,
  Wind,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

const deviceTypeLabel: Record<string, string> = {
  printer: "Impressora",
  network: "Switch",
  router: "Roteador",
  access_point: "Access point",
  ups: "Nobreak",
  server: "Servidor",
  hyper_v: "Hyper-V",
  vmware: "VMware",
  desktop: "Desktop",
  notebook: "Notebook",
  qemu: "QEMU",
  docking_station: "Docking Station",
  rack_mount_chassis: "Rack Mount Chassis",
  facial: "iDFace Facial",
  thermostat: "Termostato",
  other: "Outro dispositivo",
};

type WeatherForecast = {
  location: {
    latitude: number;
    longitude: number;
    name: string;
    displayName: string;
  };
  timezone: string;
  fetchedAt: string;
  current: {
    time: string;
    temperature: number;
    weatherCode: number;
    precipitationMm: number;
    precipitationProbability: number | null;
    windKmh: number;
    gustKmh: number;
  };
  daily: Array<{
    date: string;
    weatherCode: number;
    maxTemperature: number;
    minTemperature: number;
    precipitationProbability: number;
    precipitationMm: number;
    rainMm: number;
    showersMm: number;
    windKmh: number;
    gustKmh: number;
    sunrise: string;
    sunset: string;
  }>;
};

type OperationalPriorityItem = {
  id: string;
  deviceId: number;
  severity: "critical" | "attention";
  name: string;
  subtitle: string;
  reason: string;
  deviceType: string;
  ipAddress: string;
  lastCheckedAt: Date | string | null;
  offlineSince: Date | string | null;
  lastReachableAt: Date | string | null;
  status: string;
};

type RecurringAlertItem = {
  id: number;
  deviceId: number;
  deviceName: string | null;
  deviceType: string | null;
  ipAddress: string | null;
  location: string | null;
  type: string;
  severity: string;
  description: string;
  status: string;
  openedAt: Date | string | null;
  lastSeenAt: Date | string | null;
  occurrenceCount: number;
};

export default function Home() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [deviceDialogOpen, setDeviceDialogOpen] = useState(false);
  const now = useNowTick(10_000);
  const summaryQuery = trpc.overview.summary.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });
  const devicesQuery = trpc.devices.list.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });
  const alertsQuery = trpc.alerts.list.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const weatherConfigQuery = trpc.weather.config.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 60_000,
  });
  const weatherQuery = trpc.weather.forecast.useQuery(undefined, {
    enabled: Boolean(user) && weatherConfigQuery.data?.enabled === true,
    refetchInterval:
      (weatherConfigQuery.data?.refreshIntervalMinutes ?? 30) * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const summary = summaryQuery.data;
  const devices = devicesQuery.data ?? [];
  const operationalDevices = devices.filter(device => device.source !== "glpi");
  const computers = devices.filter(device => device.source === "glpi");
  const computersOnline = computers.filter(
    device => device.status === "online" && Boolean(device.agentLastSeenAt)
  ).length;
  const upsDevices = devices.filter(device => device.deviceType === "ups");
  const upsMetricQueries = trpc.useQueries(t =>
    upsDevices.map(device =>
      t.devices.metrics(
        { deviceId: device.id },
        {
          refetchInterval: 30_000,
          refetchIntervalInBackground: false,
          refetchOnWindowFocus: true,
        }
      )
    )
  );
  const batteryUps = upsDevices
    .map((device, index) => {
      const metrics = upsMetricQueries[index]?.data ?? [];
      const get = (metricKey: string) =>
        metrics.find(metric => metric.metricKey === metricKey);
      const source = get("ups_output_source")?.valueText;
      const batteryStatus = get("ups_battery_status")?.valueText;
      const onBattery = isUpsOnBattery(source, batteryStatus);
      if (!onBattery) return null;
      return {
        device,
        source: source || batteryStatus || "Em bateria",
        inputVoltage: get("ups_input_voltage"),
        outputVoltage: get("ups_output_voltage"),
        load: get("ups_output_load"),
        charge: get("ups_charge"),
        batteryVoltage: get("ups_battery_voltage"),
        runtime: get("ups_runtime"),
        elapsed: get("ups_seconds_on_battery"),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort(
      (left, right) =>
        (left.runtime?.valueNumeric ?? Number.POSITIVE_INFINITY) -
        (right.runtime?.valueNumeric ?? Number.POSITIVE_INFINITY)
    );
  const criticalDevices = operationalDevices.filter(
    device => device.status === "offline"
  );
  const unknownDevices = operationalDevices.filter(
    device => device.status === "unknown"
  );
  const batteryAttentionItems: OperationalPriorityItem[] = batteryUps
    .filter(item => item.device.status === "online")
    .map(item => ({
      id: `ups-battery-${item.device.id}`,
      deviceId: item.device.id,
      severity: "attention" as const,
      name: item.device.name,
      subtitle: `${deviceTypeLabel[item.device.deviceType] || "Dispositivo"} · ${item.device.location || item.device.department || "local não informado"}`,
      reason: `Operando em bateria · autonomia ${formatElapsed(item.runtime?.valueNumeric)}`,
      deviceType: item.device.deviceType,
      ipAddress: item.device.ipAddress,
      lastCheckedAt: item.device.lastCheckedAt,
      offlineSince: item.device.offlineSince,
      lastReachableAt: item.device.lastReachableAt,
      status: item.device.status,
    }));
  const operationalItems: OperationalPriorityItem[] = [
    ...criticalDevices.map(device => ({
      id: `offline-${device.id}`,
      deviceId: device.id,
      severity: "critical" as const,
      name: device.name,
      subtitle: `${deviceTypeLabel[device.deviceType] || "Dispositivo"} · ${device.location || device.department || "local não informado"}`,
      reason: device.lastError || "Sem resposta na última consulta SNMP",
      deviceType: device.deviceType,
      ipAddress: device.ipAddress,
      lastCheckedAt: device.lastCheckedAt,
      offlineSince: device.offlineSince,
      lastReachableAt: device.lastReachableAt,
      status: device.status,
    })),
    ...unknownDevices.map(device => ({
      id: `unknown-${device.id}`,
      deviceId: device.id,
      severity: "attention" as const,
      name: device.name,
      subtitle: `${deviceTypeLabel[device.deviceType] || "Dispositivo"} · ${device.location || device.department || "local não informado"}`,
      reason: device.lastError || "Coleta ainda não confirmada",
      deviceType: device.deviceType,
      ipAddress: device.ipAddress,
      lastCheckedAt: device.lastCheckedAt,
      offlineSince: device.offlineSince,
      lastReachableAt: device.lastReachableAt,
      status: device.status,
    })),
    ...batteryAttentionItems,
  ];
  const recentDevices = [...operationalDevices]
    .sort((left, right) => {
      const priority = (status: string) =>
        status === "offline" ? 0 : status === "unknown" ? 1 : 2;
      return priority(left.status) - priority(right.status);
    })
    .slice(0, 5);
  const statusSummary = [
    {
      label: "Normal",
      value: operationalDevices.filter(device => device.status === "online")
        .length,
      color: "#1fa98f",
    },
    {
      label: "Aviso",
      value: operationalDevices.filter(device => device.status === "unknown")
        .length,
      color: "#e6b52f",
    },
    {
      label: "Offline",
      value: operationalDevices.filter(device => device.status === "offline")
        .length,
      color: "#d9474f",
    },
  ];
  const latestCheck = devices.reduce<Date | string | null>((latest, device) => {
    if (!device.lastCheckedAt) return latest;
    if (!latest) return device.lastCheckedAt;
    return new Date(device.lastCheckedAt).getTime() > new Date(latest).getTime()
      ? device.lastCheckedAt
      : latest;
  }, null);
  const collectorActive = Boolean(
    latestCheck && Date.now() - new Date(latestCheck).getTime() < 5 * 60 * 1000
  );
  const recurringAlerts = (
    (alertsQuery.data ?? []) as unknown as RecurringAlertItem[]
  )
    .filter(item => item.status !== "resolved" && item.occurrenceCount > 1)
    .sort((left, right) => {
      if (right.occurrenceCount !== left.occurrenceCount) {
        return right.occurrenceCount - left.occurrenceCount;
      }
      const rightTime = right.lastSeenAt
        ? new Date(right.lastSeenAt).getTime()
        : 0;
      const leftTime = left.lastSeenAt
        ? new Date(left.lastSeenAt).getTime()
        : 0;
      return rightTime - leftTime;
    });

  return (
    <DashboardLayout>
      {/* Header minimalista - sem eyebrow ou descrição decorativa */}
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Estado operacional
        </h1>
        <StatusStrip
          label="Coletor"
          active={collectorActive}
          value={collectorActive ? formatLastContact(latestCheck) : formatLastContact(latestCheck)}
        />
      </header>

      {/* KPI Strip enxuto - hierarquia plana */}
      <KPIStrip
        loading={summaryQuery.isLoading}
        items={[
          {
            label: "Dispositivos cadastrados",
            value: summary?.total ?? 0,
            icon: ServerCog,
            onClick: () => setLocation("/dispositivos"),
          },
          {
            label: "Online agora",
            value: summary?.online ?? 0,
            tone: "success",
            icon: CheckCircle2,
            onClick: () => setLocation("/dispositivos"),
          },
          {
            label: "Computadores ativos",
            value: summary?.computersOnline ?? computersOnline,
            icon: MonitorCheck,
            onClick: () => setLocation("/computadores"),
          },
          {
            label: "Offline",
            value: summary?.offline ?? 0,
            tone: summary?.offline ? "destructive" : "default",
            icon: WifiOff,
            onClick: () => setLocation("/alertas"),
          },
          {
            label: "Disponibilidade",
            value:
              summary?.availability === null || summary?.availability === undefined
                ? "—"
                : `${summary.availability}%`,
            tone: "info",
            icon: ActivityIcon,
            onClick: () => setLocation("/dispositivos"),
          },
        ]}
      />

      {batteryUps.length > 0 && (
        <section className="rounded-2xl border border-[#b86f2a] bg-[#2a2119] p-[var(--card-padding)] shadow-[0_12px_40px_rgba(245,158,11,0.12)] dark:border-[#805d26] dark:bg-[#24211a]">
          <div className="mb-4 flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#5a3820] text-[#f4c56f]">
              <BatteryWarning className="h-5 w-5" />
            </div>
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#f4c56f]">
                Prioridade energética
              </p>
              <h2 className="mt-1 text-lg font-semibold text-[#fff4d6]">
                {batteryUps.length === 1
                  ? "Nobreak em modo bateria"
                  : `${batteryUps.length} nobreaks em modo bateria`}
              </h2>
              <p className="mt-1 text-sm text-[#e6cfa2]">
                A energia elétrica pode estar indisponível. Verifique os
                equipamentos abaixo.
              </p>
            </div>
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            {batteryUps.map(item => (
              <button
                key={item.device.id}
                type="button"
                onClick={() =>
                  setLocation(
                    devicePath(item.device.deviceType, item.device.id)
                  )
                }
                className="rounded-xl border border-[#805d26] bg-[#33291c] p-4 text-left transition hover:border-[#b88a3d] hover:bg-[#3a2e1e]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#fff4d6]">
                      {item.device.name}
                    </p>
                    <p className="mt-1 truncate text-xs text-[#e6cfa2]">
                      {item.device.location ||
                        item.device.department ||
                        "Local não informado"}{" "}
                      · <DeviceIpLink device={item.device} />
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#5a3820] px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-[#f4c56f]">
                    {item.source}
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                  <UpsHighlight
                    label="Entrada"
                    value={formatUpsMetric(item.inputVoltage, "V")}
                    icon={Zap}
                  />
                  <UpsHighlight
                    label="Saída"
                    value={formatUpsMetric(item.outputVoltage, "V")}
                    icon={Zap}
                  />
                  <UpsHighlight
                    label="Carga"
                    value={formatUpsMetric(item.load, "%")}
                    icon={ActivityIcon}
                  />
                  <UpsHighlight
                    label="Bateria"
                    value={formatUpsMetric(item.charge, "%")}
                    icon={BatteryWarning}
                  />
                  <UpsHighlight
                    label="Banco"
                    value={formatUpsMetric(item.batteryVoltage, "V")}
                    icon={BatteryWarning}
                  />
                  <UpsHighlight
                    label="Autonomia"
                    value={formatUpsMetric(item.runtime, "min")}
                    icon={Clock3}
                  />
                  <UpsHighlight
                    label="Em bateria"
                    value={formatElapsed(item.elapsed?.valueNumeric)}
                    icon={Clock3}
                  />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {summary?.connected === false && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#f2d7a4] bg-[#fff8e9] p-4 text-sm text-[#8a5d12] dark:border-[#453a22] dark:bg-[#24211a] dark:text-[#f1d38b]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Banco de dados indisponível</p>
            <p className="mt-1 text-[#9b761f] dark:text-[#d8bd78]">
              Os indicadores não foram carregados. Nenhum valor foi substituído
              por dados fictícios.
            </p>
          </div>
        </div>
      )}

      {/* Faixa principal assimétrica: 65% / 35% */}
      <section className="grid gap-[var(--card-gap)] xl:grid-cols-[1.85fr_1fr]">
        {/* Coluna principal: Prioridade operacional */}
        <Card className="flex flex-col overflow-hidden rounded-lg border-border bg-card shadow-sm">
          <CardHeader className="flex-row items-center justify-between gap-3 border-b border-border px-5 py-3.5">
            <div className="flex min-w-0 items-center gap-2">
              <CardTitle className="text-sm font-semibold text-foreground">
                Prioridade operacional
              </CardTitle>
              {operationalItems.length > 0 && (
                <Badge
                  variant="outline"
                  className="rounded-full border-destructive/30 bg-destructive/10 px-2 py-0 font-mono text-[10px] font-semibold text-destructive"
                >
                  {operationalItems.length}
                </Badge>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation("/alertas")}
              className="-mr-2 h-7 shrink-0 px-2 text-xs"
            >
              Alertas <ArrowUpRight className="ml-1 h-3 w-3" />
            </Button>
          </CardHeader>
          <CardContent className="flex-1 p-0">
            {operationalItems.length === 0 ? (
              <div className="flex h-full min-h-[140px] items-center justify-center px-5 py-8 text-sm text-muted-foreground">
                <CheckCircle2 className="mr-2 h-4 w-4 text-success" />
                <span>Nenhum equipamento requer atenção neste momento.</span>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {operationalItems.slice(0, 6).map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      setLocation(devicePath(item.deviceType, item.deviceId))
                    }
                    className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-accent/30"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${
                          item.severity === "critical"
                            ? "bg-destructive/10"
                            : "bg-warning/10"
                        }`}
                      >
                        {item.severity === "critical" ? (
                          <AlertTriangle className="h-4 w-4 text-destructive" />
                        ) : (
                          <BatteryWarning className="h-4 w-4 text-warning" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="flex items-baseline gap-2 text-sm font-medium text-foreground">
                          <span className="truncate">{item.name}</span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {deviceTypeLabel[item.deviceType] || "Dispositivo"}
                          </span>
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                          <OperationalItemMeta item={item} now={now} />
                        </p>
                      </div>
                    </div>
                    <StatusBadge
                      status={item.status}
                      snmpUnreachable={isSnmpUnreachable(item, now)}
                    />
                  </button>
                ))}
                {operationalItems.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setLocation("/dispositivos")}
                    className="w-full px-5 py-2.5 text-left text-xs font-medium text-primary transition-colors hover:bg-accent/30"
                  >
                    Ver mais {operationalItems.length - 6} ocorrências →
                  </button>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Coluna lateral: Escala da equipe */}
        <ShiftTodayCard />
      </section>

      {/* Faixa secundária */}
      <section className="grid gap-[var(--card-gap)] xl:grid-cols-[1.6fr_1fr]">
        {/* Clima local compacto */}
        {weatherConfigQuery.data?.enabled !== false && (
          <WeatherCard
            data={weatherQuery.data}
            isLoading={weatherQuery.isLoading || weatherConfigQuery.isLoading}
            isFetching={weatherQuery.isFetching}
            isError={weatherQuery.isError}
            onRetry={() => weatherQuery.refetch()}
          />
        )}
        
        <Card className="flex flex-col overflow-hidden rounded-lg border-border bg-card shadow-sm">
          <CardHeader className="flex-row items-center justify-between gap-3 border-b border-border px-5 py-3.5">
            <CardTitle className="text-sm font-semibold text-foreground">
              Saúde do inventário
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation("/dispositivos")}
              className="-mr-2 h-7 shrink-0 px-2 text-xs"
            >
              Ver tudo <ArrowUpRight className="ml-1 h-3 w-3" />
            </Button>
          </CardHeader>
          <CardContent className="flex-1 p-5">
            <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
              <div className="relative mx-auto h-[140px] w-[140px] sm:mx-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusSummary}
                      dataKey="value"
                      nameKey="label"
                      innerRadius={48}
                      outerRadius={65}
                      paddingAngle={2}
                      stroke="var(--card)"
                      strokeWidth={2}
                    >
                      {statusSummary.map(item => (
                        <Cell key={item.label} fill={item.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: 8,
                        border: "1px solid var(--border)",
                        background: "var(--popover)",
                        color: "var(--popover-foreground)",
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-semibold tracking-tight text-foreground">
                    {summary?.availability === null ||
                    summary?.availability === undefined
                      ? "—"
                      : `${summary.availability}%`}
                  </span>
                </div>
              </div>
              <div className="min-w-0 space-y-2.5">
                {statusSummary.map(item => {
                  const totalOp = operationalDevices.length || 1;
                  const pct = Math.round((item.value / totalOp) * 100);
                  return (
                    <div key={item.label} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 text-foreground">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                          {item.label}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {item.value} ({operationalDevices.length ? `${pct}%` : "0%"})
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${operationalDevices.length ? pct : 0}%`,
                            backgroundColor: item.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="flex flex-col overflow-hidden rounded-lg border-border bg-card shadow-sm">
          <CardHeader className="flex-row items-center justify-between gap-3 border-b border-border px-5 py-3.5">
            <CardTitle className="text-sm font-semibold text-foreground">
              Dispositivos monitorados
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation("/dispositivos")}
              className="-mr-2 h-7 shrink-0 px-2 text-xs"
            >
              Ver todos <ArrowUpRight className="ml-1 h-3 w-3" />
            </Button>
          </CardHeader>
          <CardContent className="flex-1 p-0">
            {devicesQuery.isLoading ? (
              <div className="space-y-3 p-5">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="flex items-center gap-3">
                    <Skeleton className="h-8 w-8 rounded-md" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-3.5 w-2/3" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : recentDevices.length === 0 ? (
              <EmptyInventory onAdd={() => setDeviceDialogOpen(true)} />
            ) : (
              <div className="divide-y divide-border">
                {recentDevices.map(device => (
                  <button
                    key={device.id}
                    type="button"
                    onClick={() =>
                      setLocation(devicePath(device.deviceType, device.id))
                    }
                    className="flex w-full items-center justify-between gap-3 px-5 py-2.5 text-left transition-colors hover:bg-accent/30"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent/50">
                        <RadioTower className="h-4 w-4 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {device.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                          {device.location || device.department || "—"} ·{" "}
                          <DeviceIpLink device={device} />
                        </p>
                      </div>
                    </div>
                    <StatusBadge
                      status={device.status}
                      snmpUnreachable={isSnmpUnreachable(device, now)}
                    />
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
      {deviceDialogOpen && (
        <DeviceDialog
          state={{ form: blankDeviceForm() }}
          onClose={() => setDeviceDialogOpen(false)}
          onSaved={() => {
            setDeviceDialogOpen(false);
            void utils.devices.list.invalidate();
            void utils.overview.summary.invalidate();
            void utils.alerts.list.invalidate();
          }}
        />
      )}
    </DashboardLayout>
  );
}

function formatUpsMetric(
  metric: { valueNumeric: number | null; unit: string | null } | undefined,
  fallbackUnit: string
) {
  if (!metric || metric.valueNumeric === null) return "—";
  const unit = metric.unit?.trim() || fallbackUnit;
  return `${metric.valueNumeric.toFixed(metric.valueNumeric % 1 ? 1 : 0)} ${unit}`;
}

function isUpsOnBattery(source?: string | null, batteryStatus?: string | null) {
  const normalizedSource = source?.trim().toLocaleLowerCase("pt-BR") ?? "";
  const hasUsableSource =
    normalizedSource.length > 0 &&
    !["não informado", "nao informado", "sem leitura"].includes(
      normalizedSource
    );

  // A fonte de saída é a indicação operacional mais confiável. Alguns
  // equipamentos mantêm o estado da bateria como "Em bateria" mesmo quando
  // continuam alimentando a carga pela rede elétrica.
  if (hasUsableSource) return normalizedSource.includes("bateria");

  return batteryStatus?.trim().toLocaleLowerCase("pt-BR") === "em bateria";
}

function formatElapsed(seconds?: number | null) {
  if (seconds === null || seconds === undefined || seconds < 0) return "—";
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function UpsHighlight({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
}) {
  return (
    <span className="rounded-lg border border-[#805d26]/70 bg-[#241e17] px-2.5 py-2 text-[#e6cfa2]">
      <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-[#c9a866]">
        <Icon className="h-3 w-3" /> {label}
      </span>
      <span className="mt-1 block font-mono text-sm font-semibold text-[#fff4d6]">
        {value}
      </span>
    </span>
  );
}

function WeatherCard({
  data,
  isLoading,
  isFetching,
  isError,
  onRetry,
}: {
  data: WeatherForecast | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  if (isLoading) {
    return (
      <Card className="overflow-hidden rounded-lg border-border bg-card shadow-sm">
        <CardHeader className="flex-row items-center justify-between border-b border-border px-5 py-3.5">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-20 rounded-md" />
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-[100px_1fr]">
            <Skeleton className="h-14 w-14 rounded-lg" />
            <div className="space-y-2">
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-4 w-36" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-14 rounded-md" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (isError || !data || data.daily.length === 0) {
    return (
      <Card className="rounded-lg border-border bg-card shadow-sm">
        <CardContent className="flex items-start justify-between gap-3 p-5">
          <div className="flex-1">
            <p className="text-sm font-medium text-foreground">Clima local</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Não foi possível consultar a previsão.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 rounded-md"
            onClick={onRetry}
          >
            <RefreshCw className="mr-1.5 h-3 w-3" />
            Tentar
          </Button>
        </CardContent>
      </Card>
    );
  }

  const today = data.daily[0];
  const stormWarning = [data.current.weatherCode, today.weatherCode].some(
    isStormCode
  );
  const rainExpected =
    today.precipitationProbability > 0 || today.precipitationMm > 0;
  const highRain = today.precipitationProbability >= 70;
  const HeroIcon = weatherIcon(data.current.weatherCode);
  const updatedTime = new Date(data.fetchedAt).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const coordsTooltip = `${data.location.displayName} (${data.location.latitude.toFixed(4)}, ${data.location.longitude.toFixed(4)}) · Fonte: Open-Meteo`;

  return (
    <Card className="overflow-hidden rounded-lg border-border bg-card shadow-sm">
      <CardHeader className="flex-row items-center justify-between gap-3 border-b border-border px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <CardTitle className="text-sm font-semibold text-foreground">
            Clima local
          </CardTitle>
          <span
            title={coordsTooltip}
            className="truncate text-xs text-muted-foreground"
          >
            {data.location.displayName}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            title={coordsTooltip}
            className="hidden rounded-md bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline"
          >
            {updatedTime}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 rounded-md text-muted-foreground hover:text-foreground"
            onClick={onRetry}
            disabled={isFetching}
            title="Atualizar previsão do tempo"
            aria-label="Atualizar previsão do tempo"
          >
            <RefreshCw
              className={`h-3 w-3 ${isFetching ? "animate-spin" : ""}`}
            />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-5">
        <div className="grid gap-4 sm:grid-cols-[100px_1fr]">
          {/* Bloco principal */}
          <div className="flex flex-col items-center justify-center gap-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted/30">
              <HeroIcon
                className={`h-6 w-6 ${weatherTone(data.current.weatherCode)}`}
              />
            </div>
            <div className="text-center">
              <p className="text-2xl font-semibold leading-none tracking-tight text-foreground">
                {formatWeatherNumber(data.current.temperature)}°
              </p>
              <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                {formatWeatherNumber(today.minTemperature)}° / {formatWeatherNumber(today.maxTemperature)}°
              </p>
            </div>
          </div>

          {/* Métricas do dia */}
          <div className="grid grid-cols-2 gap-2">
            <WeatherFact
              icon={Droplets}
              label="Chuva"
              value={`${today.precipitationProbability}%`}
              detail={`${formatWeatherNumber(today.precipitationMm)} mm`}
              alert={highRain}
            />
            <WeatherFact
              icon={Wind}
              label="Vento"
              value={`${formatWeatherNumber(data.current.windKmh)} km/h`}
              detail={`Rajadas ${formatWeatherNumber(data.current.gustKmh)}`}
            />
            <WeatherFact
              icon={stormWarning ? CloudLightning : rainExpected ? CloudRain : Sun}
              label="Status"
              value={
                stormWarning
                  ? "Tempestade"
                  : highRain
                    ? "Chuva alta"
                    : rainExpected
                      ? "Chuva leve"
                      : "Estável"
              }
              detail={
                stormWarning
                  ? "Alerta pela previsão"
                  : highRain
                    ? "Probabilidade ≥ 70%"
                    : "Condição normal"
              }
              alert={stormWarning || highRain}
            />
            <WeatherFact
              icon={Sunrise}
              label="Nascer"
              value={formatSunTime(today.sunrise)}
              detail={`Pôr: ${formatSunTime(today.sunset)}`}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function WeatherFact({
  icon: Icon,
  label,
  value,
  detail,
  alert = false,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  alert?: boolean;
}) {
  return (
    <div
      className={`flex flex-col justify-between rounded-md border px-3 py-2 ${
        alert
          ? "border-warning/30 bg-warning/10"
          : "border-border bg-muted/20"
      }`}
    >
      <div
        className={`flex items-center gap-1.5 text-[10px] font-medium ${
          alert ? "text-warning" : "text-muted-foreground"
        }`}
      >
        <Icon className="h-3 w-3 shrink-0" />
        {label}
      </div>
      <p
        className={`mt-1 truncate text-sm font-semibold ${
          alert ? "text-warning" : "text-foreground"
        }`}
      >
        {value}
      </p>
      <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
        {detail}
      </p>
    </div>
  );
}

function weatherHeroSurface(code: number) {
  if (code === 0)
    return "border-amber-500/25 bg-gradient-to-br from-amber-500/15 to-amber-500/5";
  if ([1, 2].includes(code))
    return "border-amber-400/25 bg-gradient-to-br from-amber-400/15 to-sky-400/5";
  if (isStormCode(code))
    return "border-violet-500/30 bg-gradient-to-br from-violet-500/15 to-slate-500/5";
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code))
    return "border-sky-500/25 bg-gradient-to-br from-sky-500/15 to-sky-500/5";
  return "border-border bg-muted/50";
}

function formatSunTime(value?: string | null) {
  if (!value) return "—";
  const match = value.match(/(\d{2}:\d{2})/);
  if (match) return match[1];
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function weatherDescription(code: number) {
  if (code === 0) return "Céu limpo";
  if ([1, 2].includes(code)) return "Parcialmente nublado";
  if (code === 3 || [45, 48].includes(code)) return "Nublado";
  if ([51, 53, 55, 56, 57].includes(code)) return "Chuvisco";
  if ([61, 63, 65, 66, 67].includes(code)) return "Chuva";
  if ([71, 73, 75, 77].includes(code)) return "Neve / granizo";
  if ([80, 81, 82].includes(code)) return "Pancadas de chuva";
  if (isStormCode(code)) return "Tempestade";
  return "Condição não informada";
}

function weatherIcon(code: number): LucideIcon {
  if (code === 0) return Sun;
  if ([1, 2].includes(code)) return CloudSun;
  if (code === 3 || [45, 48].includes(code)) return Cloud;
  if (isStormCode(code)) return CloudLightning;
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code))
    return CloudRain;
  return Cloud;
}

function weatherTone(code: number) {
  if (code === 0) return "text-[#f5a524]";
  if ([1, 2].includes(code)) return "text-[#e8a317]";
  if (isStormCode(code)) return "text-[#7c5cd6]";
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code))
    return "text-[#2f80ed]";
  return "text-[#8a9a97]";
}

function WeatherHero({ code }: { code: number }) {
  const storm = isStormCode(code);
  const rain =
    storm ||
    [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code);
  const sunny = code === 0 || [1, 2].includes(code);
  const cloudy = code !== 0;
  return (
    <div className="relative h-20 w-24 shrink-0" aria-hidden="true">
      {sunny && <span className="wx-sun" />}
      {cloudy && <span className={`wx-cloud ${rain ? "wx-cloud-dark" : ""}`} />}
      {rain && (
        <>
          <i className="wx-drop" style={{ left: 34 }} />
          <i className="wx-drop" style={{ left: 50, animationDelay: ".3s" }} />
          <i className="wx-drop" style={{ left: 66, animationDelay: ".6s" }} />
        </>
      )}
      {storm && <span className="wx-bolt">⚡</span>}
    </div>
  );
}

function isStormCode(code: number) {
  return [95, 96, 99].includes(code);
}

function formatWeatherNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatWeatherDay(date: string) {
  return new Date(`${date}T12:00:00`)
    .toLocaleDateString("pt-BR", { weekday: "short" })
    .replace(".", "");
}

function EmptyInventory({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-primary">
        <RadioTower className="h-5 w-5" />
      </div>
      <p className="mt-4 text-sm font-semibold text-foreground">
        Nenhum dispositivo cadastrado
      </p>
      <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
        O inventário começa com um cadastro manual. A descoberta automática e o
        coletor SNMP entram na próxima etapa.
      </p>
      <Button
        onClick={onAdd}
        variant="outline"
        className="mt-5 rounded-xl border-[#bcd2cf] text-primary hover:bg-[#eaf2f0] dark:border-[#385052] dark:hover:bg-accent"
      >
        <Plus className="mr-2 h-4 w-4" />
        Cadastrar primeiro dispositivo
      </Button>
    </div>
  );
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
            ? "/dispositivos"
            : deviceType === "facial"
              ? "/facial"
              : deviceType === "thermostat"
                ? "/termostatos"
                : "/dispositivos";
  return deviceId === undefined ? path : `${path}?deviceId=${deviceId}`;
}

function DeviceIpLink({
  device,
}: {
  device: { ipAddress: string; port: number };
}) {
  return (
    <a
      href={`http://${device.ipAddress}`}
      target="_blank"
      rel="noreferrer"
      onClick={event => event.stopPropagation()}
      title="Abrir interface do equipamento para verificação"
      className="inline-flex items-center gap-1 text-primary hover:underline"
    >
      {device.ipAddress}:{device.port}
      <ExternalLink className="h-2.5 w-2.5" />
    </a>
  );
}

function OperationalItemMeta({
  item,
  now,
}: {
  item: OperationalPriorityItem;
  now: number;
}) {
  const downtimeMs = offlineDurationMs(item, now);
  const snmpDown = isSnmpUnreachable(item, now);
  if (downtimeMs === null)
    return (
      <>
        {item.ipAddress} · {formatLastContact(item.lastCheckedAt)}
      </>
    );
  return (
    <>
      {item.ipAddress} ·{" "}
      <span className={snmpDown ? "text-warning" : "text-destructive"}>
        {snmpDown
          ? `SNMP indisponível há ${formatDowntime(downtimeMs)}`
          : `fora do ar há ${formatDowntime(downtimeMs)}`}
      </span>
    </>
  );
}

function formatLastContact(value: Date | string | null) {
  if (!value) return "sem coleta";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "sem coleta";
  const minutes = Math.max(
    0,
    Math.round((Date.now() - date.getTime()) / 60000)
  );
  if (minutes < 1) return "há menos de 1 min";
  if (minutes < 60) return `há ${minutes} min`;
  return `às ${date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

function StatusBadge({
  status,
  snmpUnreachable = false,
}: {
  status: string;
  snmpUnreachable?: boolean;
}) {
  if (status === "offline" && snmpUnreachable) {
    return (
      <Badge
        variant="outline"
        className="rounded-full border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] text-warning"
        title="Host alcançável via ping, mas o SNMP está desativado, sem comunidade válida ou com a porta bloqueada"
      >
        SNMP indisponível
      </Badge>
    );
  }
  
  const config: Record<string, { label: string; className: string; dot?: boolean }> = {
    online: {
      label: "Online",
      className: "border-success/30 bg-success/10 text-success",
    },
    offline: {
      label: "Offline",
      className: "border-destructive/30 bg-destructive/10 text-destructive",
      dot: true,
    },
    unknown: {
      label: "Sem coleta",
      className: "border-border bg-muted text-muted-foreground",
    },
  };
  
  const item = config[status] || config.unknown;
  
  return (
    <Badge
      variant="outline"
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${item.className}`}
    >
      {item.dot && (
        <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-destructive" />
      )}
      {item.label}
    </Badge>
  );
}
function SystemLine({
  label,
  value,
  ok,
  onClick,
}: {
  label: string;
  value: string | number;
  ok: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-3 text-left ${onClick ? "hover:text-white" : ""}`}
    >
      <span className="text-[#b6c3bf]">{label}</span>
      <span className={ok ? "text-[#a9d7b4]" : "text-[#e6c37e]"}>{value}</span>
    </button>
  );
}
