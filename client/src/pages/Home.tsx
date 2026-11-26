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
  facial: "iDFace Facial",
  thermostat: "Termostato",
  other: "Outro dispositivo",
};

type WeatherForecast = {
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

export default function Home() {
  const { user } = useAuth();
  const authDisabled = window.__MANUS_CONFIG__?.authMode === "none";
  const [, setLocation] = useLocation();
  const summaryQuery = trpc.overview.summary.useQuery(undefined, {
    enabled: authDisabled || Boolean(user),
    refetchInterval: 30_000,
  });
  const devicesQuery = trpc.devices.list.useQuery(undefined, {
    enabled: authDisabled || Boolean(user),
    refetchInterval: 30_000,
  });
  const weatherQuery = trpc.weather.forecast.useQuery(undefined, {
    enabled: authDisabled || Boolean(user),
    refetchInterval: 30 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const summary = summaryQuery.data;
  const devices = devicesQuery.data ?? [];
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
  const attentionDevices = devices.filter(
    device => device.status === "offline" || device.status === "unknown"
  );
  const recentDevices = [...devices]
    .sort((left, right) => {
      const priority = (status: string) =>
        status === "offline" ? 0 : status === "unknown" ? 1 : 2;
      return priority(left.status) - priority(right.status);
    })
    .slice(0, 5);
  const statusSummary = [
    {
      label: "Normal",
      value: devices.filter(device => device.status === "online").length,
      color: "#1fa98f",
    },
    {
      label: "Aviso",
      value: devices.filter(device => device.status === "unknown").length,
      color: "#e6b52f",
    },
    {
      label: "Offline",
      value: devices.filter(device => device.status === "offline").length,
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
      <div className="mx-auto max-w-[1440px] px-5 py-7 lg:px-9 lg:py-9">
        <header className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Central de operações
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground lg:text-[38px]">
              Estado operacional
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Uma leitura objetiva da infraestrutura monitorada. Os indicadores
              abaixo refletem apenas registros persistidos e coletas
              confirmadas.
            </p>
          </div>
          <Button
            onClick={() => setLocation("/dispositivos")}
            className="h-11 rounded-xl bg-primary px-5 text-white shadow-sm hover:bg-primary/90"
          >
            <Plus className="mr-2 h-4 w-4" />
            Adicionar dispositivo
          </Button>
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
                  onClick={() => setLocation("/nobreaks")}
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

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Dispositivos cadastrados"
            value={summaryQuery.isLoading ? "—" : (summary?.total ?? 0)}
            detail={
              summary?.total
                ? "inventário persistido"
                : "nenhum equipamento cadastrado"
            }
            icon={ServerCog}
            tone="teal"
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
            tone="amber"
          />
        </section>

        <WeatherCard
          data={weatherQuery.data}
          isLoading={weatherQuery.isLoading}
          isError={weatherQuery.isError}
          onRetry={() => weatherQuery.refetch()}
        />

        <section className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
          <Card className="rounded-2xl border-[#f0d6a4] bg-[#fffaf0] shadow-[0_12px_40px_rgba(28,46,49,0.04)] dark:border-[#453a22] dark:bg-[#24211a]">
            <CardHeader className="flex-row items-start justify-between px-6 pb-3 pt-5">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#a76c16] dark:text-[#e4bd69]">
                  Prioridade operacional
                </p>
                <CardTitle className="mt-2 text-lg text-foreground">
                  Requer atenção agora
                  <span className="ml-2 inline-flex min-w-7 items-center justify-center rounded-full bg-[#fae9e7] px-2 py-0.5 font-mono text-sm text-[#b94b42] dark:bg-[#4a2928] dark:text-[#f28b82]">
                    {attentionDevices.length}
                  </span>
                </CardTitle>
              </div>
              <Button
                variant="ghost"
                onClick={() => setLocation("/dispositivos")}
                className="text-[#a76c16] hover:bg-[#fff1d7] dark:text-[#e4bd69] dark:hover:bg-[#3b321f]"
              >
                Ver inventário <ArrowUpRight className="ml-1 h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="px-6 pb-5">
              {attentionDevices.length === 0 ? (
                <div className="flex items-center gap-3 rounded-xl border border-[#b8ddc1] bg-[#edf8ef] p-3 text-sm text-[#2d7a45] dark:border-[#315941] dark:bg-[#193022] dark:text-[#a9d7b4]">
                  <CheckCircle2 className="h-4 w-4" />
                  Nenhum equipamento requer atenção neste momento.
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {attentionDevices.slice(0, 4).map(device => (
                    <button
                      key={device.id}
                      type="button"
                      onClick={() => setLocation(devicePath(device.deviceType))}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#f0d6a4] bg-card px-3 py-2.5 text-left transition hover:border-[#d7ad62] dark:border-[#453a22] dark:hover:border-[#80652e]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-foreground">
                          {device.name}
                        </span>
                        <span className="mt-1 block truncate text-xs text-muted-foreground">
                          {device.location || device.department ? (
                            `${device.location || device.department}`
                          ) : (
                            <DeviceIpLink device={device} />
                          )}
                        </span>
                      </span>
                      <StatusBadge status={device.status} />
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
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
                  {devices.length} dispositivos monitorados
                </div>
              </div>
            </CardContent>
          </Card>
        </section>

        <section className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
          <Card className="overflow-hidden rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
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
                      className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition hover:bg-card"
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

          <Card className="rounded-2xl border-border bg-foreground text-white shadow-[0_12px_40px_rgba(28,46,49,0.08)] dark:border-[#283c3e] dark:bg-[#182628] dark:text-[#eef5f2] dark:shadow-[0_12px_40px_rgba(0,0,0,0.18)]">
            <CardHeader className="px-6 pb-3 pt-6">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#95c3c0]">
                Sinal do sistema
              </p>
              <CardTitle className="mt-2 text-lg text-[#eef5f2]">
                Prontidão da operação
              </CardTitle>
            </CardHeader>
            <CardContent className="px-6 pb-6">
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-white/10 bg-card/5 p-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#95c3c0]/15 text-[#95c3c0]">
                  <CircleDashed className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold">
                    Coletor SNMP · {collectorActive ? "Ativo" : "Verificando"}
                  </p>
                  <p className="mt-1 text-xs text-[#b6c3bf]">
                    {latestCheck
                      ? `Última rodada ${formatLastContact(latestCheck)}`
                      : "Aguardando a primeira rodada de coleta"}
                  </p>
                </div>
              </div>
              <div className="mt-4 space-y-3 text-sm">
                <SystemLine
                  label="Banco de dados"
                  value={summary?.connected ? "Conectado" : "Verificando"}
                  ok={summary?.connected === true}
                />
                <SystemLine
                  label="Inventário"
                  value={`${summary?.total ?? 0} dispositivos`}
                  ok={Boolean(summary?.total)}
                />
                <SystemLine
                  label="Alertas abertos"
                  value={summary?.openAlerts ?? 0}
                  ok={!summary?.openAlerts}
                  onClick={() => setLocation("/alertas")}
                />
              </div>
              <div className="mt-6 flex items-center gap-2 border-t border-white/10 pt-4 text-xs text-[#b6c3bf]">
                <Clock3 className="h-3.5 w-3.5" />
                Atualização automática a cada 30 segundos
              </div>
            </CardContent>
          </Card>
        </section>

        <section className="mt-5 grid gap-5 md:grid-cols-3">
          <SmallStatus
            label="Impressoras com alertas"
            value={
              summaryQuery.isLoading ? "—" : (summary?.printersWithAlerts ?? 0)
            }
            icon={AlertTriangle}
            tone="amber"
          />
          <SmallStatus
            label="Suprimentos baixos"
            value={summaryQuery.isLoading ? "—" : (summary?.lowSupplies ?? 0)}
            icon={RadioTower}
            tone="neutral"
          />
          <SmallStatus
            label="Alertas não reconhecidos"
            value={summaryQuery.isLoading ? "—" : (summary?.openAlerts ?? 0)}
            icon={AlertTriangle}
            tone="red"
          />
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
  const CurrentIcon = weatherIcon(data.current.weatherCode);

  return (
    <Card className="mt-5 overflow-hidden rounded-2xl border-[#bcd2cf] bg-card shadow-[0_12px_40px_rgba(28,46,49,0.05)] dark:border-[#385052]">
      <CardHeader className="flex-row items-start justify-between gap-4 border-b border-border px-5 py-4">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            Clima local
          </p>
          <CardTitle className="mt-2 text-xl text-foreground">
            Condições em tempo real
          </CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            -16.701356, -54.683864 · Open-Meteo · atualizado às{" "}
            {new Date(data.fetchedAt).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        </div>
        <span className="hidden items-center gap-1.5 rounded-full border border-[#b8ddc1] bg-[#edf8ef] px-2.5 py-1 text-[11px] text-[#2d7a45] dark:border-[#315941] dark:bg-[#193022] dark:text-[#a9d7b4] sm:inline-flex">
          <span className="h-1.5 w-1.5 rounded-full bg-[#43a85f]" />
          Dados reais
        </span>
      </CardHeader>
      <CardContent className="p-5">
        <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
          <div className="rounded-2xl border border-border bg-muted/30 p-4">
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-primary">
                <CurrentIcon className="h-9 w-9" />
              </div>
              <div>
                <p className="text-4xl font-semibold tracking-tight text-foreground tabular-nums">
                  {formatWeatherNumber(data.current.temperature)}°C
                </p>
                <p className="mt-1 text-sm font-medium text-foreground">
                  {weatherDescription(data.current.weatherCode)}
                </p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <WeatherStat
                label="Máxima"
                value={`${formatWeatherNumber(today.maxTemperature)}°`}
              />
              <WeatherStat
                label="Mínima"
                value={`${formatWeatherNumber(today.minTemperature)}°`}
              />
              <WeatherStat
                label="Chuva hoje"
                value={
                  rainExpected
                    ? `${today.precipitationProbability}%`
                    : "Não prevista"
                }
              />
              <WeatherStat
                label="Volume"
                value={`${formatWeatherNumber(today.precipitationMm)} mm`}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <WeatherFact
              icon={Droplets}
              label="Probabilidade de chuva"
              value={`${today.precipitationProbability}% hoje`}
            />
            <WeatherFact
              icon={Wind}
              label="Vento"
              value={`${formatWeatherNumber(data.current.windKmh)} km/h · rajadas ${formatWeatherNumber(data.current.gustKmh)} km/h`}
            />
            <WeatherFact
              icon={rainExpected ? CloudRain : Sun}
              label="Condição prevista"
              value={
                rainExpected
                  ? "Há possibilidade de chuva"
                  : "Sem chuva relevante prevista"
              }
            />
            <WeatherFact
              icon={CloudLightning}
              label="Tempestades"
              value={
                stormWarning
                  ? "Possibilidade indicada pela previsão"
                  : "Nenhuma indicação hoje"
              }
              alert={stormWarning}
            />
          </div>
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
                  className="rounded-xl border border-border bg-card px-2.5 py-2.5 text-center"
                >
                  <p className="text-[11px] font-semibold capitalize text-foreground">
                    {index === 0 ? "Hoje" : formatWeatherDay(day.date)}
                  </p>
                  <DayIcon className="mx-auto my-2 h-5 w-5 text-primary" />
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

function WeatherStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-sm font-semibold text-foreground">{value}</p>
    </div>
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
      className={`rounded-xl border p-3 ${alert ? "border-[#d7ad62] bg-[#fff8e9] dark:border-[#80652e] dark:bg-[#24211a]" : "border-border bg-muted/30"}`}
    >
      <div
        className={`flex items-center gap-2 text-xs font-semibold ${alert ? "text-[#a76c16] dark:text-[#e4bd69]" : "text-foreground"}`}
      >
        <Icon className="h-4 w-4" />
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
  tone: "teal" | "green" | "red" | "amber" | "neutral";
}) {
  const styles = {
    teal: "bg-accent text-primary",
    green: "bg-[#e7f3e9] text-[#2d7a45] dark:bg-[#193022] dark:text-[#a9d7b4]",
    red: "bg-[#fae9e7] text-[#b94b42] dark:bg-[#4a2928] dark:text-[#f28b82]",
    amber: "bg-[#fff3dc] text-[#a76c16] dark:bg-[#3b321f] dark:text-[#e4bd69]",
    neutral: "bg-muted text-[#68736e] dark:text-[#b6c3bf]",
  };
  return (
    <Card className="rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-foreground tabular-nums">
              {value}
            </p>
          </div>
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl ${styles[tone]}`}
          >
            <Icon className="h-4 w-4" />
          </div>
        </div>
        <p className="mt-3 truncate text-xs text-[#9aa39f] dark:text-[#9eafab]">
          {detail}
        </p>
      </CardContent>
    </Card>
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

function devicePath(deviceType: string) {
  if (deviceType === "printer") return "/impressoras";
  if (deviceType === "ups") return "/nobreaks";
  if (["network", "router", "access_point"].includes(deviceType))
    return "/rede";
  if (deviceType === "server") return "/servidores";
  if (deviceType === "facial") return "/facial";
  if (deviceType === "thermostat") return "/termostatos";
  return "/dispositivos";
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
function SmallStatus({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone: "amber" | "red" | "neutral";
}) {
  const color =
    tone === "red"
      ? "text-[#b94b42] bg-[#fae9e7]"
      : tone === "amber"
        ? "text-[#a76c16] bg-[#fff3dc]"
        : "text-[#68736e] bg-muted";
  return (
    <Card className="rounded-2xl border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
      <CardContent className="flex items-center gap-4 p-5">
        <div
          className={`flex h-10 w-10 items-center justify-center rounded-xl ${color}`}
        >
          <Icon className="h-4 w-4" />
        </div>
        <div>
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-1 text-xl font-semibold text-foreground tabular-nums">
            {value}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
