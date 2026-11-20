import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
  Clock3,
  Droplets,
  type LucideIcon,
  MonitorCheck,
  Plus,
  RadioTower,
  ServerCog,
  Thermometer,
  WifiOff,
} from "lucide-react";
import { useLocation } from "wouter";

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
  const summary = summaryQuery.data;
  const devices = devicesQuery.data ?? [];
  const thermostatDevices = devices.filter(
    device => device.deviceType === "thermostat"
  );
  const environmentQueries = trpc.useQueries(t =>
    thermostatDevices.map(device =>
      t.devices.metrics(
        { deviceId: device.id },
        { enabled: !devicesQuery.isLoading }
      )
    )
  );
  const environmentReadings = environmentQueries.flatMap(query =>
    (
      (query.data ?? []) as Array<{
        category?: string;
        metricKey: string;
        label: string;
        valueNumeric: number | null;
        valueText: string | null;
        unit: string | null;
      }>
    ).filter(
      metric =>
        metric.category === "environment" &&
        (metric.valueNumeric !== null || Boolean(metric.valueText))
    )
  );
  const environmentLoading = environmentQueries.some(query => query.isLoading);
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
  const categorySummary = [
    ["ups", "Nobreaks"],
    ["network", "Rede"],
    ["printer", "Impressoras"],
    ["server", "Servidores"],
    ["facial", "Facial"],
    ["thermostat", "Termostatos"],
  ].map(([type, label]) => {
    const group = devices.filter(device =>
      type === "network"
        ? ["network", "router", "access_point"].includes(device.deviceType)
        : device.deviceType === type
    );
    return {
      label,
      total: group.length,
      attention: group.filter(device => device.status !== "online").length,
    };
  });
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
            <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-[#0e5a63]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0e5a63]" />
              Central de operações
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-[#203033] lg:text-[38px]">
              Estado operacional
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#6d7975]">
              Uma leitura objetiva da infraestrutura monitorada. Os indicadores
              abaixo refletem apenas registros persistidos e coletas
              confirmadas.
            </p>
          </div>
          <Button
            onClick={() => setLocation("/dispositivos")}
            className="h-11 rounded-xl bg-[#0e5a63] px-5 text-white shadow-sm hover:bg-[#0a4750]"
          >
            <Plus className="mr-2 h-4 w-4" />
            Adicionar dispositivo
          </Button>
        </header>

        {summary?.connected === false && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-[#f2d7a4] bg-[#fff8e9] p-4 text-sm text-[#8a5d12]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Banco de dados indisponível</p>
              <p className="mt-1 text-[#9b761f]">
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

        <Card className="mt-5 rounded-2xl border-[#dce0d9] bg-white shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
          <CardHeader className="flex-row items-center justify-between px-6 pb-3 pt-5">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#0e5a63]">
                Ambiente monitorado
              </p>
              <CardTitle className="mt-2 text-lg text-[#203033]">
                Temperatura e umidade
              </CardTitle>
            </div>
            <Thermometer className="h-5 w-5 text-[#0e5a63]" />
          </CardHeader>
          <CardContent className="grid gap-3 px-6 pb-5 sm:grid-cols-2">
            {environmentLoading ? (
              <p className="text-sm text-[#87918d]">
                Aguardando leitura dos termostatos…
              </p>
            ) : environmentReadings.length === 0 ? (
              <p className="text-sm text-[#87918d]">
                Sem leitura de temperatura/umidade disponível. Aguardando
                próxima coleta.
              </p>
            ) : (
              environmentReadings.slice(0, 6).map((metric, index) => {
                const isHumidity = /humidity|umidade/i.test(
                  `${metric.metricKey} ${metric.label}`
                );
                const value =
                  metric.valueNumeric === null
                    ? metric.valueText
                    : `${metric.valueNumeric.toFixed(1)}${metric.unit ?? ""}`;
                const Icon = isHumidity ? Droplets : Thermometer;
                return (
                  <div
                    key={`${metric.metricKey}-${index}`}
                    className="flex items-center gap-3 rounded-xl border border-[#edf0eb] bg-[#fbfcfa] px-4 py-3"
                  >
                    <Icon className="h-4 w-4 text-[#0e5a63]" />
                    <div className="min-w-0">
                      <p className="truncate text-xs text-[#87918d]">
                        {metric.label}
                      </p>
                      <p className="mt-1 text-lg font-semibold text-[#203033]">
                        {value}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <section className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
          <Card className="rounded-2xl border-[#f0d6a4] bg-[#fffaf0] shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
            <CardHeader className="flex-row items-start justify-between px-6 pb-3 pt-5">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#a76c16]">
                  Prioridade operacional
                </p>
                <CardTitle className="mt-2 text-lg text-[#203033]">
                  Requer atenção agora
                  <span className="ml-2 inline-flex min-w-7 items-center justify-center rounded-full bg-[#fae9e7] px-2 py-0.5 font-mono text-sm text-[#b94b42]">
                    {attentionDevices.length}
                  </span>
                </CardTitle>
              </div>
              <Button
                variant="ghost"
                onClick={() => setLocation("/dispositivos")}
                className="text-[#a76c16] hover:bg-[#fff1d7]"
              >
                Ver inventário <ArrowUpRight className="ml-1 h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="px-6 pb-5">
              {attentionDevices.length === 0 ? (
                <div className="flex items-center gap-3 rounded-xl border border-[#b8ddc1] bg-[#edf8ef] p-3 text-sm text-[#2d7a45]">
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
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#f0d6a4] bg-white px-3 py-2.5 text-left transition hover:border-[#d7ad62]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-[#203033]">
                          {device.name}
                        </span>
                        <span className="mt-1 block truncate text-xs text-[#87918d]">
                          {device.location ||
                            device.department ||
                            device.ipAddress}
                        </span>
                      </span>
                      <StatusBadge status={device.status} />
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-[#dce0d9] bg-white shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
            <CardHeader className="px-6 pb-3 pt-5">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#87918d]">
                Visão por categoria
              </p>
              <CardTitle className="mt-2 text-lg text-[#203033]">
                Saúde do inventário
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 px-6 pb-5">
              {categorySummary.map(item => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-3 text-sm"
                >
                  <span className="text-[#6d7975]">{item.label}</span>
                  <span className="font-mono text-[#203033]">
                    {item.total}{" "}
                    <span
                      className={
                        item.attention ? "text-[#b94b42]" : "text-[#2d7a45]"
                      }
                    >
                      · {item.attention ? `${item.attention} atenção` : "ok"}
                    </span>
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>

        <section className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_0.65fr]">
          <Card className="overflow-hidden rounded-2xl border-[#dce0d9] bg-white shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
            <CardHeader className="flex-row items-start justify-between border-b border-[#edf0eb] px-6 py-5">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#87918d]">
                  Inventário vivo
                </p>
                <CardTitle className="mt-2 text-lg text-[#203033]">
                  Dispositivos monitorados
                </CardTitle>
              </div>
              <Button
                variant="ghost"
                onClick={() => setLocation("/dispositivos")}
                className="text-[#0e5a63] hover:bg-[#eaf2f0]"
              >
                Ver todos
                <ArrowUpRight className="ml-1 h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {devicesQuery.isLoading ? (
                <div className="px-6 py-12 text-center text-sm text-[#87918d]">
                  Carregando inventário…
                </div>
              ) : recentDevices.length === 0 ? (
                <EmptyInventory onAdd={() => setLocation("/dispositivos")} />
              ) : (
                <div className="divide-y divide-[#edf0eb]">
                  {recentDevices.map(device => (
                    <button
                      key={device.id}
                      type="button"
                      onClick={() => setLocation(devicePath(device.deviceType))}
                      className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition hover:bg-[#fbfbf9]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0f3f0] text-[#0e5a63]">
                          <RadioTower className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#203033]">
                            {device.name}
                          </p>
                          <p className="mt-1 truncate text-xs text-[#87918d]">
                            {device.location ||
                              device.department ||
                              device.ipAddress}{" "}
                            <span className="font-sans">·</span>{" "}
                            {deviceTypeLabel[device.deviceType] ||
                              "Dispositivo"}
                          </p>
                          <p className="mt-1 font-mono text-[11px] text-[#a0aaa5]">
                            {device.ipAddress}:{device.port} ·{" "}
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

          <Card className="rounded-2xl border-[#dce0d9] bg-[#203033] text-white shadow-[0_12px_40px_rgba(28,46,49,0.08)]">
            <CardHeader className="px-6 pb-3 pt-6">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#95c3c0]">
                Sinal do sistema
              </p>
              <CardTitle className="mt-2 text-lg text-white">
                Prontidão da operação
              </CardTitle>
            </CardHeader>
            <CardContent className="px-6 pb-6">
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-4">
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
    teal: "bg-[#e7f1ef] text-[#0e5a63]",
    green: "bg-[#e7f3e9] text-[#2d7a45]",
    red: "bg-[#fae9e7] text-[#b94b42]",
    amber: "bg-[#fff3dc] text-[#a76c16]",
    neutral: "bg-[#eef0ee] text-[#68736e]",
  };
  return (
    <Card className="rounded-2xl border-[#dce0d9] bg-white shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#77837e]">{label}</p>
            <p className="mt-3 text-3xl font-semibold tracking-tight text-[#203033] tabular-nums">
              {value}
            </p>
          </div>
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl ${styles[tone]}`}
          >
            <Icon className="h-4 w-4" />
          </div>
        </div>
        <p className="mt-4 truncate text-xs text-[#9aa39f]">{detail}</p>
      </CardContent>
    </Card>
  );
}

function EmptyInventory({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e7f1ef] text-[#0e5a63]">
        <RadioTower className="h-5 w-5" />
      </div>
      <p className="mt-4 text-sm font-semibold text-[#203033]">
        Nenhum dispositivo cadastrado
      </p>
      <p className="mt-2 max-w-sm text-sm leading-6 text-[#87918d]">
        O inventário começa com um cadastro manual. A descoberta automática e o
        coletor SNMP entram na próxima etapa.
      </p>
      <Button
        onClick={onAdd}
        variant="outline"
        className="mt-5 rounded-xl border-[#bcd2cf] text-[#0e5a63] hover:bg-[#eaf2f0]"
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
      className: "border-[#f0c4c0] bg-[#fff0ee] text-[#b94b42]",
    },
    unknown: {
      label: "Sem coleta",
      className: "border-[#dce0d9] bg-[#f4f5f3] text-[#77837e]",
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
        : "text-[#68736e] bg-[#eef0ee]";
  return (
    <Card className="rounded-2xl border-[#dce0d9] bg-white shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
      <CardContent className="flex items-center gap-4 p-5">
        <div
          className={`flex h-10 w-10 items-center justify-center rounded-xl ${color}`}
        >
          <Icon className="h-4 w-4" />
        </div>
        <div>
          <p className="text-xs text-[#77837e]">{label}</p>
          <p className="mt-1 text-xl font-semibold text-[#203033] tabular-nums">
            {value}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
