import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { ShiftTodayCard } from "@/components/ShiftTodayCard";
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
      <PageHeader
        kicker="Central de operações"
        title="Estado operacional"
        description="Uma leitura objetiva da infraestrutura monitorada."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${
                collectorActive
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-border bg-card text-muted-foreground"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  collectorActive ? "pulse-dot bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {collectorActive
                ? `Coletor ativo · ${formatLastContact(latestCheck)}`
                : `Última coleta: ${formatLastContact(latestCheck)}`}
            </span>
          </div>
        }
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

      <section className="grid gap-[var(--card-gap)] sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          label="Dispositivos cadastrados"
          value={summaryQuery.isLoading ? "—" : (summary?.total ?? 0)}
          detail={
            summary?.total
              ? "inventário persistido"
              : "nenhum equipamento cadastrado"
          }
          icon={ServerCog}
          tone="blue"
          onClick={() => setLocation("/dispositivos")}
        />
        <MetricCard
          label="Online agora"
          value={summaryQuery.isLoading ? "—" : (summary?.online ?? 0)}
          detail={
            summary?.total
              ? `${summary.online} respondendo`
              : "aguardando primeira coleta"
          }
          icon={CheckCircle2}
          tone="green"
          onClick={() => setLocation("/dispositivos")}
        />
        <MetricCard
          label="Computadores ativos"
          value={
            summaryQuery.isLoading
              ? "—"
              : (summary?.computersOnline ?? computersOnline)
          }
          detail={
            summary?.computersTotal
              ? `${summary.computersOnline}/${summary.computersTotal} online · agente`
              : "nenhum computador no inventário"
          }
          icon={MonitorCheck}
          tone="purple"
          onClick={() => setLocation("/computadores")}
        />
        <MetricCard
          label="Offline"
          value={summaryQuery.isLoading ? "—" : (summary?.offline ?? 0)}
          detail={
            summary?.offline ? "requer atenção" : "sem indisponibilidades"
          }
          icon={WifiOff}
          tone={summary?.offline ? "red" : "neutral"}
          onClick={() => setLocation("/alertas")}
        />
        <MetricCard
          label="Disponibilidade geral"
          value={
            summaryQuery.isLoading
              ? "—"
              : summary?.availability === null ||
                  summary?.availability === undefined
                ? "—"
                : `${summary.availability}%`
          }
          detail={
            summary?.availability === null ||
            summary?.availability === undefined
              ? "sem histórico suficiente"
              : `${summary.online}/${summary.total} hosts online`
          }
          icon={ActivityIcon}
          tone="teal"
          onClick={() => setLocation("/dispositivos")}
        />
      </section>

      <section
        className={`grid gap-[var(--card-gap)] ${
          weatherConfigQuery.data?.enabled !== false ? "xl:grid-cols-2" : ""
        }`}
      >
        {weatherConfigQuery.data?.enabled !== false && (
          <WeatherCard
            data={weatherQuery.data}
            isLoading={weatherQuery.isLoading || weatherConfigQuery.isLoading}
            isFetching={weatherQuery.isFetching}
            isError={weatherQuery.isError}
            onRetry={() => weatherQuery.refetch()}
          />
        )}
        <ShiftTodayCard />
      </section>

      <section className="grid gap-[var(--card-gap)] xl:grid-cols-[1.15fr_1fr_1fr]">
        <Card className="flex h-full flex-col overflow-hidden rounded-2xl border-[#f0d6a4] bg-[#fffaf0] shadow-sm dark:border-[#453a22] dark:bg-[#24211a]">
          <CardHeader className="flex-row items-start justify-between gap-3 border-b border-[#f0d6a4]/70 px-[var(--card-padding)] py-4 dark:border-[#453a22]">
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#a76c16] dark:text-[#e4bd69]">
                Prioridade operacional
              </p>
              <CardTitle className="mt-1.5 flex items-center gap-2 text-base font-semibold text-foreground">
                <span className="truncate">
                  {operationalItems.length === 0
                    ? "Tudo sob controle"
                    : `${operationalItems.length} ${operationalItems.length === 1 ? "ocorrência" : "ocorrências"}`}
                </span>
                <span
                  className={`inline-flex min-w-6 items-center justify-center rounded-full px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                    operationalItems.length > 0
                      ? "bg-[#fae9e7] text-[#b94b42] dark:bg-[#4a2928] dark:text-[#f28b82]"
                      : "bg-[#edf8ef] text-[#2d7a45] dark:bg-[#193022] dark:text-[#a9d7b4]"
                  }`}
                >
                  {operationalItems.length}
                </span>
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {criticalDevices.length} críticos · {unknownDevices.length} sem
                coleta · {summary?.openAlerts ?? 0} alertas abertos
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation("/alertas")}
              className="-mr-2 h-8 shrink-0 rounded-lg px-2.5 text-xs text-[#a76c16] hover:bg-[#fff1d7] dark:text-[#e4bd69] dark:hover:bg-[#3b321f]"
            >
              Alertas <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="flex-1 p-[var(--card-padding)]">
            {operationalItems.length === 0 ? (
              <div className="flex h-full min-h-[120px] items-center justify-center gap-2.5 rounded-xl border border-[#b8ddc1] bg-[#edf8ef] p-4 text-sm text-[#2d7a45] dark:border-[#315941] dark:bg-[#193022] dark:text-[#a9d7b4]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Nenhum equipamento requer atenção neste momento.</span>
              </div>
            ) : (
              <div className="space-y-2">
                {operationalItems.slice(0, 6).map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      setLocation(devicePath(item.deviceType, item.deviceId))
                    }
                    className="flex w-full items-center justify-between gap-2.5 rounded-xl border border-[#f0d6a4]/80 bg-card px-3 py-2 text-left transition hover:border-[#d7ad62] hover:shadow-xs dark:border-[#453a22] dark:hover:border-[#80652e]"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          item.severity === "critical"
                            ? "bg-[#fae9e7] dark:bg-[#4a2928]"
                            : "bg-[#fff3dc] dark:bg-[#3b321f]"
                        }`}
                      >
                        {item.severity === "critical" ? (
                          <>
                            <AlertTriangle className="h-4 w-4 text-[#b94b42] dark:text-[#f28b82]" />
                            <span className="sev-ping absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#e0403f]" />
                          </>
                        ) : (
                          <BatteryWarning className="h-4 w-4 text-[#a76c16] dark:text-[#e4bd69]" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-baseline gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-foreground">
                            {item.name}
                          </span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {deviceTypeLabel[item.deviceType] || "Dispositivo"}
                          </span>
                        </span>
                        <span className="block truncate font-mono text-[10px] text-muted-foreground">
                          <OperationalItemMeta item={item} now={now} />
                        </span>
                      </span>
                    </span>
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
                    className="w-full pt-1 text-left text-xs font-semibold text-[#a76c16] hover:underline dark:text-[#e4bd69]"
                  >
                    Ver mais {operationalItems.length - 6} ocorrências no
                    inventário
                  </button>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="flex h-full flex-col overflow-hidden rounded-2xl border-border bg-card shadow-sm">
          <CardHeader className="flex-row items-start justify-between gap-3 border-b border-border/70 px-[var(--card-padding)] py-4">
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                Visão por categoria
              </p>
              <CardTitle className="mt-1.5 text-base font-semibold text-foreground">
                Saúde do inventário
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {operationalDevices.length} monitorados · {computers.length}{" "}
                computadores
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation("/dispositivos")}
              className="-mr-2 h-8 shrink-0 rounded-lg px-2.5 text-xs text-primary hover:bg-accent"
            >
              Ver tudo <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-center p-[var(--card-padding)]">
            <div className="flex flex-col items-center gap-5 sm:flex-row">
              <div className="relative h-[160px] w-[160px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusSummary}
                      dataKey="value"
                      nameKey="label"
                      innerRadius={52}
                      outerRadius={72}
                      paddingAngle={2}
                      stroke="var(--card)"
                      strokeWidth={3}
                    >
                      {statusSummary.map(item => (
                        <Cell key={item.label} fill={item.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid var(--border)",
                        background: "var(--popover)",
                        color: "var(--popover-foreground)",
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                    {summary?.availability === null ||
                    summary?.availability === undefined
                      ? "—"
                      : `${summary.availability}%`}
                  </span>
                  <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                    saúde
                  </span>
                </div>
              </div>
              <div className="w-full min-w-0 flex-1 space-y-3">
                {statusSummary.map(item => {
                  const totalOp = operationalDevices.length || 1;
                  const pct = Math.round((item.value / totalOp) * 100);
                  return (
                    <div key={item.label} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 font-medium text-foreground">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                          {item.label}
                        </span>
                        <span className="font-mono text-foreground tabular-nums">
                          {item.value}{" "}
                          <span className="text-muted-foreground">
                            ({operationalDevices.length ? `${pct}%` : "0%"})
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full transition-all duration-500"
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

        <Card className="flex h-full flex-col overflow-hidden rounded-2xl border-border bg-card shadow-sm">
          <CardHeader className="flex-row items-start justify-between gap-3 border-b border-border/70 px-[var(--card-padding)] py-4">
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                Inventário vivo
              </p>
              <CardTitle className="mt-1.5 text-base font-semibold text-foreground">
                Dispositivos monitorados
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Ordenados por criticidade operacional
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation("/dispositivos")}
              className="-mr-2 h-8 shrink-0 rounded-lg px-2.5 text-xs text-primary hover:bg-accent"
            >
              Ver todos
              <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="flex-1 p-0">
            {devicesQuery.isLoading ? (
              <div className="space-y-3 p-[var(--card-padding)]">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="flex items-center gap-3">
                    <Skeleton className="h-10 w-10 rounded-xl" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-3.5 w-2/3" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : recentDevices.length === 0 ? (
              <EmptyInventory onAdd={() => setLocation("/dispositivos")} />
            ) : (
              <div className="divide-y divide-border/70">
                {recentDevices.map(device => (
                  <button
                    key={device.id}
                    type="button"
                    onClick={() =>
                      setLocation(devicePath(device.deviceType, device.id))
                    }
                    className="flex w-full items-center justify-between gap-3 px-[var(--card-padding)] py-3 text-left transition-colors hover:bg-muted/40"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
                        <RadioTower className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {device.name}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {device.location ||
                            device.department ||
                            device.ipAddress}{" "}
                          ·{" "}
                          {deviceTypeLabel[device.deviceType] || "Dispositivo"}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                          <DeviceIpLink device={device} /> ·{" "}
                          <DeviceContactMeta device={device} now={now} />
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

      <RecurringAlertsRow
        items={recurringAlerts}
        now={now}
        isLoading={alertsQuery.isLoading}
        onViewAll={() => setLocation("/alertas?sort=recurrence")}
        onOpenDevice={(deviceType, deviceId) =>
          setLocation(devicePath(deviceType ?? "other", deviceId))
        }
      />
    </DashboardLayout>
  );
}

function RecurringAlertsRow({
  items,
  now,
  isLoading,
  onViewAll,
  onOpenDevice,
}: {
  items: RecurringAlertItem[];
  now: number;
  isLoading: boolean;
  onViewAll: () => void;
  onOpenDevice: (deviceType: string | null, deviceId: number) => void;
}) {
  const topItems = items.slice(0, 3);
  const remaining = items.length - topItems.length;

  return (
    <Card className="overflow-hidden rounded-2xl border-violet-500/25 bg-card shadow-sm">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70 px-[var(--card-padding)] py-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-400">
            <Repeat className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-violet-600 dark:text-violet-400">
                Prioridade de ajustes TI
              </p>
              <Badge
                variant="outline"
                className="rounded-full border-violet-500/30 bg-violet-500/10 px-2 py-0 font-mono text-[10px] font-semibold text-violet-700 tabular-nums dark:text-violet-300"
              >
                {isLoading ? "…" : items.length}
              </Badge>
            </div>
            <CardTitle className="mt-1 text-base font-semibold text-foreground">
              Alertas reincidentes
            </CardTitle>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onViewAll}
          className="-mr-2 h-8 shrink-0 rounded-lg px-2.5 text-xs text-violet-700 hover:bg-violet-500/10 dark:text-violet-300"
        >
          Ver em Alertas
          <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
        </Button>
      </CardHeader>

      <CardContent className="p-0">
        {isLoading ? (
          <div className="divide-y divide-border/70">
            {Array.from({ length: 3 }).map((_, index) => (
              <div
                key={index}
                className="flex items-center gap-3 px-[var(--card-padding)] py-3"
              >
                <Skeleton className="h-7 w-12 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3.5 w-1/3" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
                <Skeleton className="h-6 w-20 rounded-full" />
              </div>
            ))}
          </div>
        ) : topItems.length === 0 ? (
          <div className="flex items-center gap-2.5 px-[var(--card-padding)] py-4 text-sm text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Nenhum alerta reincidente ativo no momento. Prioridades da TI em
              dia.
            </span>
          </div>
        ) : (
          <>
            <div className="divide-y divide-border/70">
              {topItems.map(item => {
                const isCritical = item.severity === "critical";
                const isWarning = item.severity === "warning";
                const severityDot = isCritical
                  ? "bg-[#e0403f]"
                  : isWarning
                    ? "bg-[#e8a317]"
                    : "bg-[#2f80ed]";
                const statusBadge =
                  item.status === "acknowledged"
                    ? {
                        label: "Reconhecido",
                        className:
                          "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                      }
                    : {
                        label: "Aberto",
                        className:
                          "border-destructive/35 bg-destructive/10 text-destructive",
                      };

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenDevice(item.deviceType, item.deviceId)}
                    className="flex w-full flex-col gap-2 px-[var(--card-padding)] py-3 text-left transition-colors hover:bg-muted/40 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        className={`inline-flex min-w-[3.25rem] shrink-0 items-center justify-center rounded-full border px-2 py-1 font-mono text-xs font-bold tabular-nums ${
                          isCritical
                            ? "border-destructive/35 bg-destructive/10 text-destructive"
                            : "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300"
                        }`}
                        title={`${item.occurrenceCount} ocorrências registradas`}
                      >
                        ×{item.occurrenceCount}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${severityDot} ${isCritical ? "sev-ping" : ""}`}
                          />
                          <p className="truncate text-sm font-semibold text-foreground">
                            {item.deviceName || `Equipamento #${item.deviceId}`}
                          </p>
                          <span className="truncate font-mono text-[11px] text-muted-foreground">
                            {item.ipAddress || "IP não informado"}
                            {item.location ? ` · ${item.location}` : ""}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {item.description}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5 pl-[4rem] sm:pl-0">
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        <RecurringAlertTimeMeta item={item} now={now} />
                      </span>
                      <Badge
                        variant="outline"
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </Badge>
                    </div>
                  </button>
                );
              })}
            </div>
            {remaining > 0 && (
              <button
                type="button"
                onClick={onViewAll}
                className="flex w-full items-center justify-between border-t border-border/70 px-[var(--card-padding)] py-2.5 text-xs font-medium text-violet-700 transition hover:bg-violet-500/5 dark:text-violet-300"
              >
                <span>
                  + {remaining}{" "}
                  {remaining === 1
                    ? "outro alerta reincidente ativo"
                    : "outros alertas reincidentes ativos"}
                </span>
                <span className="inline-flex items-center gap-1">
                  Priorizar em Alertas
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </span>
              </button>
            )}
          </>
        )}
      </CardContent>
    </Card>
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
      <Card className="overflow-hidden rounded-2xl border-border bg-card shadow-sm">
        <CardHeader className="flex-row items-center justify-between border-b border-border/70 px-[var(--card-padding)] py-3.5">
          <div className="flex items-center gap-3">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-5 w-28" />
          </div>
          <Skeleton className="h-7 w-24 rounded-lg" />
        </CardHeader>
        <CardContent className="space-y-5 p-[var(--card-padding)]">
          <div className="grid gap-4 2xl:grid-cols-[minmax(280px,1.2fr)_1fr]">
            <div className="flex items-center gap-4">
              <Skeleton className="h-16 w-16 rounded-2xl" />
              <div className="space-y-2">
                <Skeleton className="h-9 w-24" />
                <Skeleton className="h-4 w-36" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-16 rounded-xl" />
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 2xl:grid-cols-7">
            {Array.from({ length: 7 }).map((_, index) => (
              <Skeleton key={index} className="h-24 rounded-xl" />
            ))}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (isError || !data || data.daily.length === 0) {
    return (
      <Card className="rounded-2xl border-border bg-card shadow-sm">
        <CardContent className="flex flex-col items-start gap-3 p-[var(--card-padding)] sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Clima local
            </p>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Não foi possível consultar a previsão agora. Nenhum valor foi
              substituído por dados fictícios.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="rounded-xl"
            onClick={onRetry}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Tentar novamente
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
  const showAlert = stormWarning || highRain;
  const HeroIcon = weatherIcon(data.current.weatherCode);
  const weekMin = Math.min(...data.daily.map(day => day.minTemperature));
  const weekMax = Math.max(...data.daily.map(day => day.maxTemperature));
  const weekSpan = Math.max(1, weekMax - weekMin);
  const updatedTime = new Date(data.fetchedAt).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const coordsTooltip = `${data.location.displayName} (${data.location.latitude.toFixed(4)}, ${data.location.longitude.toFixed(4)}) · Fonte: Open-Meteo`;

  return (
    <Card className="gap-0 overflow-hidden rounded-2xl border-border bg-card shadow-sm">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70 px-[var(--card-padding)] py-3.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-primary" />
            Tempo real
          </span>
          <CardTitle className="text-base font-semibold text-foreground">
            Clima local
          </CardTitle>
          <span
            title={coordsTooltip}
            className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
          >
            <MapPin className="h-3.5 w-3.5 shrink-0 text-primary/80" />
            <span className="truncate">{data.location.displayName}</span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            title={coordsTooltip}
            className="rounded-full bg-muted/60 px-2.5 py-1 font-mono text-[10px] text-muted-foreground tabular-nums"
          >
            Atualizado {updatedTime}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 rounded-lg text-muted-foreground hover:text-foreground"
            onClick={onRetry}
            disabled={isFetching}
            title="Atualizar previsão do tempo"
            aria-label="Atualizar previsão do tempo"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`}
            />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 p-[var(--card-padding)]">
        <div className="grid items-center gap-4 2xl:grid-cols-[minmax(280px,1.05fr)_1.45fr]">
          {/* Bloco principal: ícone moderno + temperatura atual */}
          <div className="flex items-center gap-4">
            <div
              className={`relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border ${weatherHeroSurface(data.current.weatherCode)}`}
            >
              <HeroIcon
                className={`h-8 w-8 ${weatherTone(data.current.weatherCode)} ${stormWarning ? "bell-shake" : "wx-bob"}`}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2.5">
                <p className="text-4xl font-semibold leading-none tracking-tight text-foreground tabular-nums">
                  {formatWeatherNumber(data.current.temperature)}°
                  <span className="text-xl font-normal text-muted-foreground">
                    C
                  </span>
                </p>
                <span className="rounded-full bg-muted/70 px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatWeatherNumber(today.minTemperature)}° /{" "}
                  {formatWeatherNumber(today.maxTemperature)}°
                </span>
              </div>
              <p className="mt-1.5 text-sm font-medium text-foreground">
                {weatherDescription(data.current.weatherCode)}
              </p>
              <p className="text-xs text-muted-foreground">
                {showAlert
                  ? stormWarning
                    ? "Risco de tempestade — acompanhe nobreaks e enlaces."
                    : "Chuva intensa prevista para hoje."
                  : rainExpected
                    ? "Possibilidade de chuva ao longo do dia."
                    : "Sem chuva relevante prevista."}
              </p>
            </div>
          </div>

          {/* Métricas do dia: grade 2x2 / 4x1 limpa */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <WeatherFact
              icon={Droplets}
              label="Chuva"
              value={`${today.precipitationProbability}%`}
              detail={`${formatWeatherNumber(today.precipitationMm)} mm previstos`}
              progress={today.precipitationProbability}
              tone={today.precipitationProbability >= 60 ? "sky" : "default"}
            />
            <WeatherFact
              icon={Wind}
              label="Vento"
              value={`${formatWeatherNumber(data.current.windKmh)} km/h`}
              detail={`Rajadas ${formatWeatherNumber(data.current.gustKmh)} km/h`}
            />
            <WeatherFact
              icon={Sunrise}
              label="Nascer do sol"
              value={formatSunTime(today.sunrise)}
              detail={`Pôr às ${formatSunTime(today.sunset)}`}
              secondaryIcon={Sunset}
            />
            <WeatherFact
              icon={
                stormWarning ? CloudLightning : rainExpected ? CloudRain : Sun
              }
              label="Status"
              value={
                stormWarning
                  ? "Tempestade"
                  : highRain
                    ? "Chuva alta"
                    : rainExpected
                      ? "Atenção leve"
                      : "Estável"
              }
              detail={
                stormWarning
                  ? "Alerta pela previsão"
                  : highRain
                    ? "Probabilidade ≥ 70%"
                    : "Condição normal"
              }
              alert={showAlert}
            />
          </div>
        </div>

        {/* Previsão de 7 dias com barra proporcional de temperatura */}
        <div className="border-t border-border/70 pt-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Próximos 7 dias
            </p>
            <p className="text-[11px] text-muted-foreground">
              Faixa térmica semanal · {formatWeatherNumber(weekMin)}° a{" "}
              {formatWeatherNumber(weekMax)}°C
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 2xl:grid-cols-7">
            {data.daily.map((day, index) => {
              const DayIcon = weatherIcon(day.weatherCode);
              const leftPct = ((day.minTemperature - weekMin) / weekSpan) * 100;
              const widthPct = Math.max(
                10,
                ((day.maxTemperature - day.minTemperature) / weekSpan) * 100
              );

              return (
                <div
                  key={day.date}
                  className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-2.5 text-center transition ${
                    index === 0
                      ? "border-primary/40 bg-accent/60"
                      : "border-border/70 bg-muted/20 hover:border-border hover:bg-muted/35"
                  }`}
                >
                  <div className="flex w-full items-center justify-between text-[11px]">
                    <span
                      className={`font-semibold capitalize ${
                        index === 0 ? "text-primary" : "text-foreground"
                      }`}
                    >
                      {index === 0 ? "Hoje" : formatWeatherDay(day.date)}
                    </span>
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        day.precipitationProbability > 0
                          ? "text-sky-600 dark:text-sky-400"
                          : "text-muted-foreground/70"
                      }`}
                    >
                      {day.precipitationProbability}%
                    </span>
                  </div>

                  <DayIcon
                    className={`my-0.5 h-6 w-6 ${weatherTone(day.weatherCode)} ${index === 0 ? "wx-bob" : ""}`}
                  />

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-400 via-primary to-amber-400"
                      style={{
                        marginLeft: `${Math.min(90, Math.max(0, leftPct))}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                      }}
                    />
                  </div>

                  <p className="w-full font-mono text-[11px] tabular-nums">
                    <span className="text-muted-foreground">
                      {formatWeatherNumber(day.minTemperature)}°
                    </span>
                    <span className="mx-1 text-muted-foreground/50">·</span>
                    <span className="font-semibold text-foreground">
                      {formatWeatherNumber(day.maxTemperature)}°
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function WeatherFact({
  icon: Icon,
  secondaryIcon: SecondaryIcon,
  label,
  value,
  detail,
  progress,
  tone = "default",
  alert = false,
}: {
  icon: LucideIcon;
  secondaryIcon?: LucideIcon;
  label: string;
  value: string;
  detail: string;
  progress?: number;
  tone?: "default" | "sky";
  alert?: boolean;
}) {
  return (
    <div
      className={`flex flex-col justify-between rounded-xl border px-3 py-2.5 ${
        alert
          ? "alert-glow border-[#d7ad62] bg-[#fff8e9] dark:border-[#80652e] dark:bg-[#24211a]"
          : "border-border/70 bg-muted/25"
      }`}
    >
      <div
        className={`flex items-center justify-between gap-1.5 text-[11px] font-medium ${
          alert ? "text-[#a76c16] dark:text-[#e4bd69]" : "text-muted-foreground"
        }`}
      >
        <span className="flex items-center gap-1.5 truncate">
          <Icon
            className={`h-3.5 w-3.5 shrink-0 ${alert ? "bell-shake" : ""}`}
          />
          {label}
        </span>
        {SecondaryIcon ? (
          <SecondaryIcon className="h-3.5 w-3.5 shrink-0 opacity-60" />
        ) : null}
      </div>
      <p
        className={`mt-1.5 truncate text-sm font-semibold tabular-nums ${
          alert
            ? "text-[#8a5d12] dark:text-[#f4c56f]"
            : tone === "sky"
              ? "text-sky-600 dark:text-sky-400"
              : "text-foreground"
        }`}
      >
        {value}
      </p>
      {typeof progress === "number" ? (
        <div className="mt-1.5 space-y-1">
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-sky-500 transition-all duration-500"
              style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
            />
          </div>
          <p className="truncate text-[10px] text-muted-foreground">{detail}</p>
        </div>
      ) : (
        <p className="mt-1 truncate text-[10px] text-muted-foreground">
          {detail}
        </p>
      )}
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

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
  onClick,
}: {
  label: string;
  value: string | number;
  detail: string;
  icon: LucideIcon;
  tone: "blue" | "green" | "red" | "purple" | "teal" | "neutral";
  onClick?: () => void;
}) {
  const styles = {
    blue: {
      box: "border-l-[#2f80ed] from-[#eaf2ff] dark:from-[#17304f]",
      icon: "bg-[#2f80ed]",
    },
    green: {
      box: "border-l-[#1e9e63] from-[#e6f6ee] dark:from-[#123a2a]",
      icon: "bg-[#1e9e63]",
    },
    red: {
      box: "border-l-[#e0403f] from-[#fdecec] dark:from-[#431f21]",
      icon: "bg-[#e0403f] bell-shake",
    },
    purple: {
      box: "border-l-[#7c5cd6] from-[#f0ebfc] dark:from-[#2a2349]",
      icon: "bg-[#7c5cd6]",
    },
    teal: {
      box: "border-l-primary from-primary/[0.08] dark:from-primary/[0.12]",
      icon: "bg-primary",
    },
    neutral: {
      box: "border-l-[#8a9a97] from-muted dark:from-[#1e2e30]",
      icon: "bg-[#8a9a97]",
    },
  }[tone];
  const className = `group flex w-full items-center gap-3.5 rounded-2xl border border-l-4 border-border bg-gradient-to-br to-card px-4 py-3.5 text-left shadow-sm transition ${
    onClick
      ? "hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      : ""
  } ${styles.box}`;
  const content = (
    <>
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white transition-transform ${
          onClick ? "group-hover:scale-105" : ""
        } ${styles.icon}`}
      >
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-muted-foreground">
          {label}
        </p>
        <p className="text-2xl font-semibold leading-tight tracking-tight text-foreground tabular-nums">
          {value}
        </p>
        <p className="truncate text-[11px] text-muted-foreground">{detail}</p>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {content}
      </button>
    );
  }
  return <div className={className}>{content}</div>;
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
      <ExternalLink className="h-3 w-3" />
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
        {item.ipAddress} · {item.reason} ·{" "}
        {formatLastContact(item.lastCheckedAt)}
      </>
    );
  return (
    <>
      {item.ipAddress} · {item.reason} ·{" "}
      <span
        className={`font-semibold ${snmpDown ? "text-amber-700 dark:text-amber-300" : "text-[#b94b42] dark:text-[#f28b82]"}`}
      >
        {snmpDown
          ? `SNMP indisponível há ${formatDowntime(downtimeMs)}`
          : `fora do ar há ${formatDowntime(downtimeMs)}`}
      </span>
      {" · coleta: "}
      {formatLastContact(item.lastCheckedAt)}
    </>
  );
}

function DeviceContactMeta({
  device,
  now,
}: {
  device: {
    status: string;
    offlineSince?: Date | string | null;
    lastSeenAt?: Date | string | null;
    lastReachableAt?: Date | string | null;
    lastCheckedAt: Date | string | null;
  };
  now: number;
}) {
  const downtimeMs = offlineDurationMs(device, now);
  const snmpDown = isSnmpUnreachable(device, now);
  if (downtimeMs === null)
    return <>{formatLastContact(device.lastCheckedAt)}</>;
  return (
    <>
      <span
        className={`font-semibold ${snmpDown ? "text-amber-700 dark:text-amber-300" : "text-[#b94b42] dark:text-[#f28b82]"}`}
      >
        {snmpDown
          ? `SNMP indisponível há ${formatDowntime(downtimeMs)}`
          : `fora do ar há ${formatDowntime(downtimeMs)}`}
      </span>
      {" · coleta: "}
      {formatLastContact(device.lastCheckedAt)}
    </>
  );
}

function RecurringAlertTimeMeta({
  item,
  now,
}: {
  item: RecurringAlertItem;
  now: number;
}) {
  const openedMs = item.openedAt
    ? new Date(item.openedAt).getTime()
    : Number.NaN;
  const isOfflineIncident =
    item.type === "device_offline" &&
    item.status !== "resolved" &&
    !Number.isNaN(openedMs);
  if (isOfflineIncident)
    return (
      <span className="font-semibold text-[#b94b42] dark:text-[#f28b82]">
        fora do ar há {formatDowntime(Math.max(0, now - openedMs))}
      </span>
    );
  const isSnmpIncident =
    item.type === "device_snmp_unreachable" &&
    item.status !== "resolved" &&
    !Number.isNaN(openedMs);
  if (isSnmpIncident)
    return (
      <span className="font-semibold text-amber-700 dark:text-amber-300">
        SNMP indisponível há {formatDowntime(Math.max(0, now - openedMs))}
      </span>
    );
  return <>{formatLastContact(item.lastSeenAt)}</>;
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
        className="rounded-full border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
        title="Host alcançável via ping, mas o SNMP está desativado, sem comunidade válida ou com a porta bloqueada"
      >
        SNMP indisponível
      </Badge>
    );
  }
  const map: Record<string, { label: string; className: string }> = {
    online: {
      label: "Online",
      className: "border-[#b8ddc1] bg-[#edf8ef] text-[#2d7a45]",
    },
    offline: {
      label: "Offline",
      className: "border-[#f0c4c0] bg-destructive/10 text-[#b94b42]",
    },
    unknown: {
      label: "Sem coleta",
      className: "border-border bg-[#f4f5f3] text-muted-foreground",
    },
  };
  const item = map[status] || map.unknown;
  return (
    <Badge
      variant="outline"
      className={`rounded-full px-2.5 py-1 text-[11px] ${item.className}`}
    >
      {status === "offline" && (
        <span className="sev-ping mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#e0403f]" />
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
