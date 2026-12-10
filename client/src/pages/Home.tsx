import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/_core/hooks/useAuth";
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
  MonitorCheck,
  Plus,
  RadioTower,
  ServerCog,
  Sun,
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
  status: string;
};

export default function Home() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const summaryQuery = trpc.overview.summary.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });
  const devicesQuery = trpc.devices.list.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });
  const weatherConfigQuery = trpc.weather.config.useQuery(undefined, {
    enabled: Boolean(user),
    refetchInterval: 60_000,
  });
  const weatherQuery = trpc.weather.forecast.useQuery(undefined, {
    enabled:
      Boolean(user) &&
      weatherConfigQuery.data?.enabled === true,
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
  const criticalDevices = operationalDevices.filter(device => device.status === "offline");
  const unknownDevices = operationalDevices.filter(device => device.status === "unknown");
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
      value: operationalDevices.filter(device => device.status === "online").length,
      color: "#1fa98f",
    },
    {
      label: "Aviso",
      value: operationalDevices.filter(device => device.status === "unknown").length,
      color: "#e6b52f",
    },
    {
      label: "Offline",
      value: operationalDevices.filter(device => device.status === "offline").length,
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

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1440px] px-5 py-5 lg:px-9 lg:py-6">
        <header className="mb-4 flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Central de operações
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground lg:text-[32px]">
              Estado operacional
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-5 text-muted-foreground">
              Uma leitura objetiva da infraestrutura monitorada.
            </p>
          </div>
        </header>

        {batteryUps.length > 0 && (
          <section className="mb-6 rounded-2xl border border-[#b86f2a] bg-[#2a2119] p-5 shadow-[0_12px_40px_rgba(245,158,11,0.12)] dark:border-[#805d26] dark:bg-[#24211a]">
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
                  onClick={() => setLocation(devicePath(item.device.deviceType, item.device.id))}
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
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-[#f2d7a4] bg-[#fff8e9] p-4 text-sm text-[#8a5d12] dark:border-[#453a22] dark:bg-[#24211a] dark:text-[#f1d38b]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Banco de dados indisponível</p>
              <p className="mt-1 text-[#9b761f] dark:text-[#d8bd78]">
                Os indicadores não foram carregados. Nenhum valor foi
                substituído por dados fictícios.
              </p>
            </div>
          </div>
        )}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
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
          />
          <MetricCard
            label="Computadores ativos"
            value={summaryQuery.isLoading ? "—" : (summary?.computersOnline ?? computersOnline)}
            detail={
              summary?.computersTotal
                ? `${summary.computersOnline}/${summary.computersTotal} online · proporção instantânea`
                : "nenhum computador no inventário"
            }
            icon={MonitorCheck}
            tone="purple"
          />
          <MetricCard
            label="Offline"
            value={summaryQuery.isLoading ? "—" : (summary?.offline ?? 0)}
            detail={
              summary?.offline
                ? "requer atenção"
                : "sem indisponibilidades registradas"
            }
            icon={WifiOff}
            tone={summary?.offline ? "red" : "neutral"}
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
                : `${summary.online}/${summary.total} hosts online · proporção instantânea`
            }
            icon={MonitorCheck}
            tone="purple"
          />
        </section>

        {weatherConfigQuery.data?.enabled !== false && (
          <WeatherCard
            data={weatherQuery.data}
            isLoading={weatherQuery.isLoading || weatherConfigQuery.isLoading}
            isError={weatherQuery.isError}
            onRetry={() => weatherQuery.refetch()}
          />
        )}

        <section className="mt-5 grid gap-4 xl:grid-cols-[1.08fr_1.08fr_0.94fr]">
          <Card className="h-full rounded-2xl border-[#f0d6a4] bg-[#fffaf0] shadow-[0_12px_40px_rgba(28,46,49,0.04)] dark:border-[#453a22] dark:bg-[#24211a]">
            <CardHeader className="flex-row items-start justify-between px-4 pb-2 pt-4">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#a76c16] dark:text-[#e4bd69]">
                  Prioridade operacional
                </p>
                <CardTitle className="mt-2 text-lg text-foreground">
                  {operationalItems.length === 0
                    ? "Tudo sob controle"
                    : `${operationalItems.length} ${operationalItems.length === 1 ? "ocorrência" : "ocorrências"}`}
                  <span className="ml-2 inline-flex min-w-7 items-center justify-center rounded-full bg-[#fae9e7] px-2 py-0.5 font-mono text-sm text-[#b94b42] dark:bg-[#4a2928] dark:text-[#f28b82]">
                    {operationalItems.length}
                  </span>
                </CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  {criticalDevices.length} críticos · {unknownDevices.length} sem coleta · {summary?.openAlerts ?? 0} alertas abertos
                </p>
              </div>
              <Button
                variant="ghost"
                onClick={() => setLocation("/dispositivos")}
                className="text-[#a76c16] hover:bg-[#fff1d7] dark:text-[#e4bd69] dark:hover:bg-[#3b321f]"
              >
                Ver inventário <ArrowUpRight className="ml-1 h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="px-4 pb-4">
              {operationalItems.length === 0 ? (
                <div className="flex items-center gap-3 rounded-xl border border-[#b8ddc1] bg-[#edf8ef] p-3 text-sm text-[#2d7a45] dark:border-[#315941] dark:bg-[#193022] dark:text-[#a9d7b4]">
                  <CheckCircle2 className="h-4 w-4" />
                  Nenhum equipamento requer atenção neste momento.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {operationalItems.slice(0, 6).map(item => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setLocation(devicePath(item.deviceType, item.deviceId))}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#f0d6a4] bg-card px-2.5 py-1.5 text-left transition hover:border-[#d7ad62] dark:border-[#453a22] dark:hover:border-[#80652e]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#fae9e7] dark:bg-[#4a2928]">
                          {item.severity === "critical" ? (
                            <>
                              <AlertTriangle className="h-3.5 w-3.5 text-[#b94b42]" />
                              <span className="sev-ping absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#e0403f]" />
                            </>
                          ) : (
                            <BatteryWarning className="h-3.5 w-3.5 text-[#a76c16]" />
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
                            {item.ipAddress} · {item.reason} · {formatLastContact(item.lastCheckedAt)}
                          </span>
                        </span>
                      </span>
                      <StatusBadge status={item.status} />
                    </button>
                  ))}
                  {operationalItems.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setLocation("/dispositivos")}
                      className="w-full pt-1 text-left text-xs font-semibold text-[#a76c16] hover:underline dark:text-[#e4bd69]"
                    >
                      Ver mais {operationalItems.length - 6} ocorrências no inventário
                    </button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
          <Card className="h-full rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
            <CardHeader className="flex-row items-start justify-between px-5 pb-2 pt-4">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Visão por categoria
                </p>
                <CardTitle className="mt-2 text-lg text-foreground">
                  Saúde do inventário
                </CardTitle>
              </div>
              <Button
                variant="ghost"
                onClick={() => setLocation("/dispositivos")}
                className="-mr-2 text-xs text-primary hover:bg-accent"
              >
                Ver tudo <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            </CardHeader>
            <CardContent className="grid grid-cols-[150px_1fr] items-center gap-4 px-5 pb-4">
              <div className="relative h-[150px] w-[150px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusSummary}
                      dataKey="value"
                      nameKey="label"
                      innerRadius={48}
                      outerRadius={68}
                      paddingAngle={2}
                      stroke="hsl(var(--card))"
                      strokeWidth={3}
                    >
                      {statusSummary.map(item => (
                        <Cell key={item.label} fill={item.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid #d8e2df",
                        background: "hsl(var(--card))",
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-semibold text-foreground">
                    {summary?.availability === null ||
                    summary?.availability === undefined
                      ? "—"
                      : `${summary.availability}%`}
                  </span>
                  <span className="text-[10px] text-muted-foreground">
                    saúde
                  </span>
                </div>
              </div>
              <div className="space-y-2">
                {statusSummary.map(item => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />
                      {item.label}
                    </span>
                    <span className="font-mono text-foreground">
                      {item.value}
                    </span>
                  </div>
                ))}
                <div className="border-t border-border pt-2 text-xs text-muted-foreground">
                  {operationalDevices.length} dispositivos monitorados · {computers.length} computadores no inventário
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="h-full overflow-hidden rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
            <CardHeader className="flex-row items-start justify-between border-b border-muted px-6 py-5">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                  Inventário vivo
                </p>
                <CardTitle className="mt-2 text-lg text-foreground">
                  Dispositivos monitorados
                </CardTitle>
              </div>
              <Button
                variant="ghost"
                onClick={() => setLocation("/dispositivos")}
                className="text-primary hover:bg-[#eaf2f0] dark:hover:bg-accent"
              >
                Ver todos
                <ArrowUpRight className="ml-1 h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {devicesQuery.isLoading ? (
                <div className="px-6 py-12 text-center text-sm text-muted-foreground">
                  Carregando inventário…
                </div>
              ) : recentDevices.length === 0 ? (
                <EmptyInventory onAdd={() => setLocation("/dispositivos")} />
              ) : (
                <div className="divide-y divide-border">
                  {recentDevices.map(device => (
                    <button
                      key={device.id}
                      type="button"
                      onClick={() => setLocation(devicePath(device.deviceType))}
                      className="flex w-full items-center justify-between gap-4 px-5 py-3 text-left transition hover:bg-card"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0f3f0] text-primary dark:bg-[#1e2e30]">
                          <RadioTower className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {device.name}
                          </p>
                          <p className="mt-1 truncate text-xs text-muted-foreground">
                            {device.location ||
                              device.department ||
                              device.ipAddress}{" "}
                            <span className="font-sans">·</span>{" "}
                            {deviceTypeLabel[device.deviceType] ||
                              "Dispositivo"}
                          </p>
                          <p className="mt-1 font-mono text-[11px] text-[#a0aaa5] dark:text-[#9eafab]">
                            <DeviceIpLink device={device} /> ·{" "}
                            {formatLastContact(device.lastCheckedAt)}
                          </p>
                        </div>
                      </div>
                      <StatusBadge status={device.status} />
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </section>
      </div>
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
  isError,
  onRetry,
}: {
  data: WeatherForecast | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  if (isLoading) {
    return (
      <Card className="mt-5 rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
        <CardContent className="flex min-h-44 items-center justify-center p-6 text-sm text-muted-foreground">
          Consultando o clima local…
        </CardContent>
      </Card>
    );
  }

  if (isError || !data || data.daily.length === 0) {
    return (
      <Card className="mt-5 rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
        <CardContent className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Clima local
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              Não foi possível consultar a previsão agora. Nenhum valor foi
              substituído por dados fictícios.
            </p>
          </div>
          <Button variant="outline" className="rounded-xl" onClick={onRetry}>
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

  return (
    <Card className="mt-5 gap-0 overflow-hidden rounded-2xl border-[#bcd2cf] bg-card shadow-[0_12px_40px_rgba(28,46,49,0.05)] dark:border-[#385052]">
      <CardHeader className="flex-row items-center gap-3 border-b border-border px-5 py-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-primary" />
            Tempo real
          </p>
          <CardTitle className="text-lg text-foreground">
            Clima local
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {data.location.displayName} · {data.location.latitude.toFixed(6)},{" "}
            {data.location.longitude.toFixed(6)} · Open-Meteo · atualizado às{" "}
            {new Date(data.fetchedAt).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        </div>
      </CardHeader>
      <CardContent className="p-4 pt-3">
        <div className="grid items-stretch gap-4 xl:grid-cols-[1.35fr_0.85fr_0.95fr_1fr]">
          <div className="flex items-center gap-4 rounded-2xl border border-border bg-muted/30 p-4">
            <WeatherHero code={data.current.weatherCode} />
            <div className="min-w-0">
              <p className="text-4xl font-semibold tracking-tight text-foreground tabular-nums">
                {formatWeatherNumber(data.current.temperature)}°C
              </p>
              <p className="mt-1 text-sm font-medium text-foreground">
                {weatherDescription(data.current.weatherCode)}
              </p>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                <span>Máx. {formatWeatherNumber(today.maxTemperature)}°</span>
                <span>Mín. {formatWeatherNumber(today.minTemperature)}°</span>
                <span>{formatWeatherNumber(today.precipitationMm)} mm</span>
              </div>
            </div>
          </div>
          <WeatherFact
            icon={Droplets}
            label="Chuva"
            value={`${today.precipitationProbability}% · ${formatWeatherNumber(today.precipitationMm)} mm`}
          />
          <WeatherFact
            icon={Wind}
            label="Vento"
            value={`${formatWeatherNumber(data.current.windKmh)} km/h · rajadas ${formatWeatherNumber(data.current.gustKmh)} km/h`}
          />
          <WeatherFact
            icon={CloudLightning}
            label={
              stormWarning
                ? "Possibilidade de tempestade"
                : highRain
                  ? "Chuva provável hoje"
                  : "Condição prevista"
            }
            value={
              stormWarning
                ? "Possibilidade indicada pela previsão"
                : rainExpected
                  ? "Há possibilidade de chuva"
                  : "Sem chuva relevante prevista"
            }
            alert={showAlert}
          />
        </div>
        <div className="mt-5 border-t border-border pt-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Próximos 7 dias
            </p>
            <p className="text-xs text-muted-foreground">
              Valores em °C, mm e km/h
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
            {data.daily.map((day, index) => {
              const DayIcon = weatherIcon(day.weatherCode);
              return (
                <div
                  key={day.date}
                  className={`rounded-xl border px-2.5 py-2 text-center ${index === 0 ? "border-primary/60 bg-accent" : "border-border bg-card"}`}
                >
                  <p className="text-[11px] font-semibold capitalize text-foreground">
                    {index === 0 ? "Hoje" : formatWeatherDay(day.date)}
                  </p>
                  <DayIcon
                    className={`mx-auto my-1.5 h-6 w-6 ${weatherTone(day.weatherCode)} ${index === 0 ? "wx-bob" : ""}`}
                  />
                  <p className="font-mono text-xs text-foreground">
                    {formatWeatherNumber(day.maxTemperature)}°{" "}
                    <span className="text-muted-foreground">
                      / {formatWeatherNumber(day.minTemperature)}°
                    </span>
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {day.precipitationProbability}% ·{" "}
                    {formatWeatherNumber(day.precipitationMm)} mm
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
  label,
  value,
  alert = false,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  alert?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3 ${alert ? "alert-glow border-[#d7ad62] bg-[#fff8e9] dark:border-[#80652e] dark:bg-[#24211a]" : "border-border bg-muted/30"}`}
    >
      <div
        className={`flex items-center gap-2 text-xs font-semibold ${alert ? "text-[#a76c16] dark:text-[#e4bd69]" : "text-foreground"}`}
      >
        <Icon className={`h-4 w-4 ${alert ? "bell-shake" : ""}`} />
        {label}
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">{value}</p>
    </div>
  );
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
}: {
  label: string;
  value: string | number;
  detail: string;
  icon: LucideIcon;
  tone: "blue" | "green" | "red" | "purple" | "neutral";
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
    neutral: {
      box: "border-l-[#8a9a97] from-muted dark:from-[#1e2e30]",
      icon: "bg-[#8a9a97]",
    },
  }[tone];
  return (
    <div
      className={`flex items-center gap-3 rounded-xl border border-l-4 border-border bg-gradient-to-br to-card px-3.5 py-3 shadow-[0_6px_20px_rgba(28,46,49,0.04)] ${styles.box}`}
    >
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white ${styles.icon}`}
      >
        <Icon className="h-5 w-5" />
      </div>
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-muted-foreground">
          {label}
        </p>
        <p className="text-2xl font-semibold leading-tight tracking-tight text-foreground tabular-nums">
          {value}
        </p>
        <p className="truncate text-[11px] text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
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

function StatusBadge({ status }: { status: string }) {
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
