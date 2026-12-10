import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Cpu,
  Download,
  HardDrive,
  MemoryStick,
  Monitor,
  ShieldCheck,
  Thermometer,
  Wifi,
  RefreshCw,
} from "lucide-react";
import { useMemo } from "react";
import { useLocation, useRoute } from "wouter";

type Metric = {
  category: string;
  metricKey: string;
  label: string;
  valueNumeric: number | null;
  valueText: string | null;
  unit: string | null;
};

type MetricSnapshot = {
  id: number;
  observedAt: Date | string;
  currentUser: string | null;
  lastUser: string | null;
  snapshot: {
    computer: Record<string, string | number | null> | null;
    metrics: Metric[];
  };
};

type AuditSnapshot = {
  id: number;
  observedAt: Date | string;
  previousUser: string | null;
  newUser: string | null;
  snapshot: {
    computer: Record<string, string | number | null> | null;
    metrics: Metric[];
  };
};

function metricText(metric?: Metric) {
  if (!metric) return "—";
  if (metric.valueText) return metric.valueText;
  if (metric.valueNumeric === null) return "—";
  return metric.valueNumeric.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

function formatUptime(secondsMetric?: Metric, daysMetric?: Metric) {
  const seconds = secondsMetric?.valueNumeric ?? (daysMetric?.valueNumeric !== null && daysMetric?.valueNumeric !== undefined ? daysMetric.valueNumeric * 86400 : null);
  if (seconds === null) return "Não informado";
  const totalMinutes = Math.max(0, Math.floor(seconds / 60));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  return `${days} ${days === 1 ? "dia" : "dias"}, ${hours} ${hours === 1 ? "hora" : "horas"} e ${minutes} ${minutes === 1 ? "minuto" : "minutos"}`;
}

function percentValue(metric?: Metric) {
  if (!metric || metric.valueNumeric === null) return null;
  return Math.max(0, Math.min(100, metric.valueNumeric));
}

function metricValue(metrics: Map<string, Metric>, ...keys: string[]) {
  return keys.map(key => metrics.get(key)).find(Boolean);
}

function snapshotMetric(snapshot: MetricSnapshot, key: string) {
  return snapshot.snapshot.metrics.find(metric => metric.metricKey === key);
}

function formatSnapshotDate(value: Date | string) {
  return new Date(value).toLocaleString("pt-BR");
}

function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map(row => row.map(value => `"${value.replace(/"/g, '""')}"`).join(";")).join("\n");
  const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function snapshotRows(snapshots: Array<MetricSnapshot | AuditSnapshot>, includeChange = false) {
  const metricKeys = [...new Set(snapshots.flatMap(snapshot => snapshot.snapshot.metrics.map(metric => metric.metricKey)))].sort();
  const computerKeys = [...new Set(snapshots.flatMap(snapshot => Object.keys(snapshot.snapshot.computer ?? {})))].sort();
  const headers = ["Data", ...(includeChange ? ["Usuário anterior", "Novo usuário"] : ["Usuário atual"]), ...computerKeys, ...metricKeys];
  const rows = snapshots.map(snapshot => {
    const computer = snapshot.snapshot.computer ?? {};
    const values = new Map(snapshot.snapshot.metrics.map(metric => [metric.metricKey, metricText(metric)]));
    const change = "previousUser" in snapshot ? [snapshot.previousUser || "", snapshot.newUser || ""] : [snapshot.currentUser || ""];
    return [formatSnapshotDate(snapshot.observedAt), ...change, ...computerKeys.map(key => String(computer[key] ?? "")), ...metricKeys.map(key => values.get(key) ?? "")];
  });
  return [headers, ...rows];
}

const metricCategoryLabels: Record<string, string> = {
  battery: "Bateria",
  bios: "BIOS e firmware",
  cpu: "Processador",
  diagnostics: "Diagnóstico",
  disk: "Discos",
  environment: "Ambiente",
  gpu: "GPU",
  memory: "Memória",
  motherboard: "Placa-mãe",
  network: "Rede",
  security: "Segurança",
  storage: "Armazenamento",
  system: "Sistema",
};

const metricCategoryOrder = [
  "cpu",
  "memory",
  "storage",
  "disk",
  "battery",
  "gpu",
  "motherboard",
  "bios",
  "network",
  "security",
  "diagnostics",
  "system",
  "environment",
];

function toneFor(value: number | null) {
  if (value === null) return { color: "#94a3b8", text: "text-muted-foreground", label: "Sem leitura" };
  if (value >= 90) return { color: "#dc2626", text: "text-red-600", label: "Crítico" };
  if (value >= 75) return { color: "#d97706", text: "text-amber-600", label: "Atenção" };
  return { color: "#0e9f8a", text: "text-emerald-600", label: "Normal" };
}

function ResourceUsageBar({ icon: Icon, title, metric, detail, tone = "text-primary" }: { icon: typeof Cpu; title: string; metric?: Metric; detail: string; tone?: string }) {
  const value = percentValue(metric);
  const state = toneFor(value);
  const display = value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

  return (
    <Card className="rounded-2xl border-border/70 shadow-sm">
      <CardContent className="p-5">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3"><div className={`flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 ${tone}`}><Icon className="h-5 w-5" /></div><div><p className="text-sm font-semibold text-foreground">{title}</p><p className="mt-0.5 text-xs text-muted-foreground">{detail}</p></div></div>
          <span className={`font-mono text-xl font-semibold tracking-tight ${state.text}`}>{display}</span>
        </div>
        <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-muted-foreground"><span>Uso do recurso</span><span>{state.label}</span></div>
        <div className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full transition-all duration-500" style={{ width: `${value ?? 0}%`, background: `linear-gradient(90deg, ${state.color}99, ${state.color})` }} /></div>
        <div className="mt-3 flex justify-between text-xs text-muted-foreground"><span>0%</span><span>Atualizado pelo agente Windows</span><span>100%</span></div>
      </CardContent>
    </Card>
  );
}

function StorageBar({ drive, used, free, total }: { drive: string; used?: Metric; free?: Metric; total?: Metric }) {
  const value = percentValue(used);
  const state = toneFor(value);
  return (
    <div className="rounded-xl border border-border/70 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div><p className="font-medium">Disco {drive}</p><p className="text-xs text-muted-foreground">{value === null ? "Sem leitura" : `${metricText(used)}% ocupado`}</p></div>
        <span className={`font-mono text-sm font-semibold ${state.text}`}>{value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full transition-all" style={{ width: `${value ?? 0}%`, backgroundColor: state.color }} /></div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-xs"><div><p className="text-muted-foreground">Livre</p><p className="mt-1 font-medium">{free ? `${metricText(free)} ${free.unit || "GB"}` : "—"}</p></div><div><p className="text-muted-foreground">Capacidade</p><p className="mt-1 font-medium">{total ? `${metricText(total)} ${total.unit || "GB"}` : "—"}</p></div></div>
    </div>
  );
}

const computerTypeLabels: Record<string, string> = {
  hyper_v: "Hyper-V", vmware: "VMware", desktop: "Desktop", notebook: "Notebook",
  qemu: "QEMU", docking_station: "Docking Station", rack_mount_chassis: "Rack Mount Chassis", other: "Outro",
};

export default function WindowsComputerDetail() {
  const [, params] = useRoute("/computadores/:id");
  const [, setLocation] = useLocation();
  const deviceId = Number(params?.id);
  const devicesQuery = trpc.devices.list.useQuery(undefined, { refetchInterval: 30_000 });
  const device = devicesQuery.data?.find(item => item.id === deviceId);
  const queryEnabled = Number.isInteger(deviceId) && deviceId > 0;
  const metricsQuery = trpc.devices.metrics.useQuery({ deviceId }, { enabled: queryEnabled, refetchInterval: 30_000 });
  const historyQuery = trpc.devices.history.useQuery({ deviceId, limit: 288 }, { enabled: queryEnabled, refetchInterval: 30_000 });
  const auditQuery = trpc.devices.audit.useQuery({ deviceId, limit: 100 }, { enabled: queryEnabled, refetchInterval: 30_000 });
  const metrics = (metricsQuery.data ?? []) as Metric[];
  const snapshots = (historyQuery.data ?? []) as MetricSnapshot[];
  const audits = (auditQuery.data ?? []) as AuditSnapshot[];
  const refreshAll = () => {
    void Promise.all([devicesQuery.refetch(), metricsQuery.refetch(), historyQuery.refetch(), auditQuery.refetch()]);
  };
  const metricByKey = useMemo(() => new Map(metrics.map(metric => [metric.metricKey, metric])), [metrics]);
  const cpu = metricValue(metricByKey, "cpu_usage_percent", "cpu_usage", "cpu_utilization");
  const memory = metricValue(metricByKey, "memory_used_percent", "memory_usage", "memory_utilization");
  const disk = metricValue(metricByKey, "disk_C_used_percent", "disk_usage", "storage_utilization");
  const diskFree = metricByKey.get("disk_C_free_gb");
  const diskTotal = metricByKey.get("disk_C_total_gb");
  const temperature = metricValue(metricByKey, "cpu_temperature", "temperature");
  const networkType = metricByKey.get("network_connection_type");
  const networkIp = metricByKey.get("network_active_ip");
  const smart = metrics.find(metric => metric.category === "storage" && metric.metricKey.endsWith("_health"));
  const uptimeSeconds = metricByKey.get("uptime_seconds");
  const uptimeDays = metricByKey.get("uptime_days");
  const tpm = metricByKey.get("tpm_status");
  const secureBoot = metricByKey.get("secure_boot");
  const bitlocker = metricByKey.get("bitlocker_status");
  const defender = metricByKey.get("defender_status");
  const firewall = metricByKey.get("firewall_status");
  const currentInteractiveUser = metricByKey.get("current_interactive_user");
  const lastInteractiveUser = metricByKey.get("last_interactive_user");
  const additionalMetrics = metrics.filter(metric => ![
    "cpu_usage_percent", "cpu_name", "memory_used_percent", "memory_total_gb", "memory_available_gb",
    "disk_C_used_percent", "disk_C_free_gb", "disk_C_total_gb", "uptime_seconds", "uptime_days", "process_count",
    "os_caption", "os_version", "computer_manufacturer", "computer_model", "computer_serial",
    "current_interactive_user", "last_interactive_user",
    "tpm_status", "secure_boot", "bitlocker_status", "bitlocker_protection", "defender_status", "firewall_status",
  ].includes(metric.metricKey));
  const additionalMetricGroups = useMemo(() => {
    const grouped = new Map<string, Metric[]>();
    for (const metric of additionalMetrics) {
      const current = grouped.get(metric.category) ?? [];
      current.push(metric);
      grouped.set(metric.category, current);
    }
    return [...grouped.entries()].sort(([left], [right]) => {
      const leftIndex = metricCategoryOrder.indexOf(left);
      const rightIndex = metricCategoryOrder.indexOf(right);
      return (leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex) -
        (rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex) ||
        left.localeCompare(right);
    });
  }, [additionalMetrics]);
  const hasAgentData = metrics.length > 0;
  const hasAgentContact = Boolean(device?.agentLastSeenAt);
  const statusLabel = hasAgentContact && device?.status === "online" ? "Online" : "Aguardando agente";

  if (devicesQuery.isLoading) return <DashboardLayout><div className="p-8 text-sm text-muted-foreground">Carregando computador…</div></DashboardLayout>;
  if (!device || device.source !== "glpi") return <DashboardLayout><div className="mx-auto max-w-3xl px-6 py-12"><p className="text-sm text-muted-foreground">Computador não encontrado.</p><Button className="mt-5 h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground shadow-sm hover:bg-primary/90" onClick={() => setLocation("/computadores")}><ArrowLeft className="mr-2 h-4 w-4" />Voltar para Computadores Onno</Button></div></DashboardLayout>;

  return <DashboardLayout>
    <div className="mx-auto max-w-[1500px] px-5 py-7 lg:px-9 lg:py-9">
      <Button className="mb-6 h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary/90 hover:shadow-md" onClick={() => setLocation("/computadores")}><ArrowLeft className="mr-2 h-4 w-4" />Voltar para Computadores Onno</Button>
      <header className="mb-7 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div><div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Detalhes da estação</div><h1 className="text-3xl font-semibold tracking-tight text-foreground lg:text-[38px]">{device.name}</h1><p className="mt-2 text-sm text-muted-foreground">{device.ipAddress || "IP não informado"} · {device.domainName || "Domínio não informado"} · origem patrimonial GLPI</p></div>
        <Badge variant="outline" className={statusLabel === "Online" ? "w-fit border-emerald-300 px-3 py-1.5 text-emerald-700" : "w-fit px-3 py-1.5"}>{statusLabel === "Online" ? <CheckCircle2 className="mr-1.5 h-4 w-4" /> : <CircleAlert className="mr-1.5 h-4 w-4" />}{statusLabel}</Badge>
      </header>

      <div className="mb-6 grid gap-4 xl:grid-cols-5">
        <ResourceUsageBar icon={Cpu} title="CPU" metric={cpu} detail={device.model || "Utilização do processador"} />
        <ResourceUsageBar icon={MemoryStick} title="RAM" metric={memory} detail={memory ? `${metricText(metricByKey.get("memory_available_gb"))} GB disponíveis` : "Utilização da memória"} tone="text-violet-600" />
        <ResourceUsageBar icon={HardDrive} title="Disco C:" metric={disk} detail={diskTotal ? `${metricText(diskTotal)} ${diskTotal.unit || "GB"} de capacidade` : "Utilização do armazenamento"} tone="text-amber-600" />
        <Card className="rounded-2xl border-border/70 shadow-sm"><CardContent className="flex min-h-[190px] flex-col justify-between p-5"><div className="flex items-start justify-between gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600"><Wifi className="h-5 w-5" /></div><span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">agente Windows</span></div><div><p className="text-sm font-semibold">Rede</p><p className="mt-2 text-lg font-semibold text-sky-700">{networkType?.valueText || "Sem leitura"}</p><p className="mt-1 truncate text-xs text-muted-foreground">{networkIp?.valueText || "IP não informado"}</p></div></CardContent></Card>
        <Card className="rounded-2xl border-border/70 shadow-sm"><CardContent className="flex min-h-[190px] flex-col justify-between p-5"><div className="flex items-start justify-between gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600"><Thermometer className="h-5 w-5" /></div><span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">sensores</span></div><div><p className="text-sm font-semibold">Temperatura</p><p className="mt-2 text-lg font-semibold">{temperature ? `${metricText(temperature)} °C` : "Indisponível"}</p><p className="mt-1 text-xs text-muted-foreground">CPU, GPU e placa-mãe</p></div></CardContent></Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.25fr_.75fr]">
        <div className="space-y-6">
          <Card className="rounded-2xl border-border/70 shadow-sm"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><Activity className="h-5 w-5 text-primary" />Saúde e armazenamento</CardTitle></CardHeader><CardContent className="p-6"><StorageBar drive="C:" used={disk} free={diskFree} total={diskTotal} /></CardContent></Card>
          <Card className="rounded-2xl border-border/70 shadow-sm"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><Monitor className="h-5 w-5 text-primary" />Inventário e sistema</CardTitle></CardHeader><CardContent className="grid gap-5 p-6 sm:grid-cols-2 lg:grid-cols-3"><div><p className="text-xs text-muted-foreground">Tipo</p><p className="mt-1 font-medium">{computerTypeLabels[device.deviceType] || "Outro"}</p></div><div><p className="text-xs text-muted-foreground">Hostname</p><p className="mt-1 font-medium">{device.name}</p></div><div><p className="text-xs text-muted-foreground">Sistema operacional</p><p className="mt-1 font-medium">{device.osName || "Não informado"}{device.osVersion ? ` · ${device.osVersion}` : ""}</p></div><div><p className="text-xs text-muted-foreground">Número de série</p><p className="mt-1 font-medium">{device.serialNumber || "Não informado"}</p></div><div><p className="text-xs text-muted-foreground">Fabricante / modelo</p><p className="mt-1 font-medium">{device.manufacturer || "Não informado"}{device.model ? ` · ${device.model}` : ""}</p></div><div><p className="text-xs text-muted-foreground">Domínio / grupo</p><p className="mt-1 font-medium">{device.domainName || "Não informado"}{device.groupName ? ` · ${device.groupName}` : ""}</p></div><div><p className="text-xs text-muted-foreground">Localização</p><p className="mt-1 font-medium">{device.location || "Não informada"}</p></div><div><p className="text-xs text-muted-foreground">Último usuário a acessar</p><p className="mt-1 font-medium">{metricText(lastInteractiveUser)}</p></div><div><p className="text-xs text-muted-foreground">Usuário atualmente conectado</p><p className="mt-1 font-medium">{metricText(currentInteractiveUser)}</p></div></CardContent></Card>
          <Card className="rounded-2xl border-border/70 shadow-sm"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><Activity className="h-5 w-5 text-primary" />Dados adicionais</CardTitle><p className="mt-1 text-sm text-muted-foreground">Métricas organizadas por componente e subsistema.</p></CardHeader><CardContent className="space-y-6 p-6">{!hasAgentData ? <div className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">O agente Windows ainda não enviou métricas para esta máquina.</div> : additionalMetricGroups.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum dado adicional disponível.</p> : additionalMetricGroups.map(([category, categoryMetrics]) => <section key={category} className="space-y-3"><div className="flex items-center gap-2 border-b border-muted pb-2"><span className="h-2 w-2 rounded-full bg-primary" /><h3 className="text-sm font-semibold text-foreground">{metricCategoryLabels[category] || category}</h3><span className="text-xs text-muted-foreground">{categoryMetrics.length} {categoryMetrics.length === 1 ? "item" : "itens"}</span></div><div className="grid gap-3 sm:grid-cols-2">{categoryMetrics.map(metric => <div key={`${metric.category}-${metric.metricKey}-${metric.label}`} className="flex items-center justify-between gap-4 rounded-xl border border-border/70 px-4 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{metric.label || metric.metricKey}</p></div><p className="shrink-0 text-right font-mono text-sm">{metricText(metric)}{metric.unit ? ` ${metric.unit}` : ""}</p></div>)}</div></section>)}</CardContent></Card>
          <Card className="rounded-2xl border-border/70 shadow-sm"><CardHeader className="flex-row items-start justify-between gap-4 border-b border-muted px-6 py-5"><div><CardTitle className="flex items-center gap-2 text-lg"><Clock3 className="h-5 w-5 text-primary" />Histórico temporal e auditoria</CardTitle><p className="mt-1 text-sm text-muted-foreground">Snapshots completos a cada heartbeat e trocas de usuário detectadas.</p></div><div className="flex shrink-0 gap-2"><Button variant="outline" size="sm" className="gap-2" onClick={refreshAll}><RefreshCw className="h-3.5 w-3.5" />Atualizar</Button><Button variant="outline" size="sm" className="gap-2" onClick={() => downloadCsv(`snmpwatch-${device.name}-historico.csv`, snapshotRows(snapshots))}><Download className="h-3.5 w-3.5" />Relatório</Button></div></CardHeader><CardContent className="space-y-6 p-6">{historyQuery.isLoading ? <p className="text-sm text-muted-foreground">Carregando histórico…</p> : snapshots.length === 0 ? <p className="text-sm text-muted-foreground">O histórico começa no próximo heartbeat do agente.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-muted text-xs text-muted-foreground"><th className="pb-3 pr-4 font-medium">Data</th><th className="pb-3 pr-4 font-medium">Usuário</th><th className="pb-3 pr-4 font-medium">CPU</th><th className="pb-3 pr-4 font-medium">RAM</th><th className="pb-3 font-medium">Disco</th></tr></thead><tbody>{snapshots.slice(0, 12).map(snapshot => <tr key={snapshot.id} className="border-b border-muted/60"><td className="py-3 pr-4 whitespace-nowrap text-xs text-muted-foreground">{formatSnapshotDate(snapshot.observedAt)}</td><td className="py-3 pr-4 font-medium">{snapshot.currentUser || "Sem usuário"}</td><td className="py-3 pr-4 font-mono">{metricText(snapshotMetric(snapshot, "cpu_usage_percent"))}%</td><td className="py-3 pr-4 font-mono">{metricText(snapshotMetric(snapshot, "memory_used_percent"))}%</td><td className="py-3 font-mono">{metricText(snapshotMetric(snapshot, "disk_C_used_percent"))}%</td></tr>)}</tbody></table></div>}<section className="border-t border-muted pt-5"><div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="font-semibold">Trocas de usuário</h3><p className="text-xs text-muted-foreground">Cada evento contém o snapshot completo da coleta.</p></div><Button variant="ghost" size="sm" className="gap-2" onClick={() => downloadCsv(`snmpwatch-${device.name}-auditoria.csv`, snapshotRows(audits, true))}><Download className="h-3.5 w-3.5" />Auditoria CSV</Button></div>{auditQuery.isLoading ? <p className="text-sm text-muted-foreground">Carregando auditoria…</p> : audits.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma troca de usuário foi registrada desde a ativação da auditoria.</p> : <div className="space-y-2">{audits.slice(0, 10).map(audit => <div key={audit.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 px-4 py-3"><div><p className="text-sm font-medium">{audit.previousUser || "Sem usuário"} <span className="px-1 text-muted-foreground">→</span> {audit.newUser || "Sem usuário"}</p><p className="text-xs text-muted-foreground">{formatSnapshotDate(audit.observedAt)}</p></div><Badge variant="outline">snapshot completo</Badge></div>)}</div>}</section></CardContent></Card>
        </div>
        <div className="space-y-6">
          <Card className="rounded-2xl border-border/70 shadow-sm"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><ShieldCheck className="h-5 w-5 text-primary" />Saúde e segurança</CardTitle></CardHeader><CardContent className="space-y-3 p-6"><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">SMART dos discos</span><Badge variant="outline">{smart?.valueText || "Não suportado"}</Badge></div><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">TPM</span><span className="text-sm font-medium">{tpm?.valueText || "Não informado"}</span></div><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">Secure Boot</span><span className="text-sm font-medium">{secureBoot?.valueText || "Não informado"}</span></div><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">BitLocker</span><span className="text-sm font-medium">{bitlocker?.valueText || "Não informado"}</span></div><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">Defender</span><span className="text-right text-sm font-medium">{defender?.valueText || "Não informado"}</span></div><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">Firewall</span><span className="text-sm font-medium">{firewall?.valueText || "Não informado"}</span></div></CardContent></Card>
          <Card className="rounded-2xl border-border/70 shadow-sm"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><Clock3 className="h-5 w-5 text-primary" />Disponibilidade</CardTitle></CardHeader><CardContent className="p-6"><div className="mb-4 flex items-center gap-3"><div className={`h-3 w-3 rounded-full ${statusLabel === "Online" ? "bg-emerald-500" : "bg-amber-500"}`} /><div><p className="font-medium">{statusLabel}</p><p className="text-xs text-muted-foreground">Última verificação: {device.lastCheckedAt ? new Date(device.lastCheckedAt).toLocaleString("pt-BR") : "Não realizada"}</p></div></div><div className="grid grid-cols-2 gap-3"><div className="rounded-xl bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Tempo ligado</p><p className="mt-1 font-semibold">{formatUptime(uptimeSeconds, uptimeDays)}</p></div><div className="rounded-xl bg-muted/40 p-3"><p className="text-xs text-muted-foreground">Processos</p><p className="mt-1 font-semibold">{metricByKey.get("process_count") ? `${metricText(metricByKey.get("process_count"))} ativos` : "Não informado"}</p></div></div><p className="mt-4 text-sm text-muted-foreground">O agente atualiza CPU, memória, armazenamento e saúde do Windows a cada cinco minutos.</p></CardContent></Card>
        </div>
      </div>
    </div>
  </DashboardLayout>;
}
