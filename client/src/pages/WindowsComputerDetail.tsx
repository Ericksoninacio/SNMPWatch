import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { Activity, ArrowLeft, CheckCircle2, CircleAlert, Clock3, Cpu, HardDrive, MemoryStick, Monitor, ShieldCheck, Thermometer } from "lucide-react";
import { useMemo } from "react";
import { useLocation, useRoute } from "wouter";

function metricText(metric: { valueNumeric: number | null; valueText: string | null }) {
  if (metric.valueText) return metric.valueText;
  if (metric.valueNumeric !== null) return String(metric.valueNumeric);
  return "—";
}

function MetricTile({ icon: Icon, title, value, detail, tone = "text-primary" }: { icon: typeof Cpu; title: string; value: string; detail: string; tone?: string }) {
  return <Card className="rounded-2xl"><CardContent className="p-5"><div className="mb-5 flex items-center justify-between"><div className={`flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 ${tone}`}><Icon className="h-5 w-5" /></div><span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">agente Windows</span></div><p className="text-xs text-muted-foreground">{title}</p><p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{value}</p><p className="mt-2 text-xs text-muted-foreground">{detail}</p></CardContent></Card>;
}

export default function WindowsComputerDetail() {
  const [, params] = useRoute("/computadores/:id");
  const [, setLocation] = useLocation();
  const deviceId = Number(params?.id);
  const devicesQuery = trpc.devices.list.useQuery();
  const device = devicesQuery.data?.find(item => item.id === deviceId);
  const metricsQuery = trpc.devices.metrics.useQuery({ deviceId }, { enabled: Number.isInteger(deviceId) && deviceId > 0 });
  const metrics = metricsQuery.data ?? [];
  const metricByKey = useMemo(() => new Map(metrics.map(metric => [metric.metricKey, metric])), [metrics]);
  const cpu = metricByKey.get("cpu_usage") ?? metricByKey.get("cpu_utilization");
  const memory = metricByKey.get("memory_usage") ?? metricByKey.get("memory_utilization");
  const disk = metricByKey.get("disk_usage") ?? metricByKey.get("storage_utilization");
  const temperature = metricByKey.get("cpu_temperature") ?? metricByKey.get("temperature");
  const hasAgentData = metrics.length > 0;
  const hasAgentContact = Boolean(device?.agentLastSeenAt);
  const statusLabel = hasAgentContact && device?.status === "online" ? "Online" : hasAgentContact && device?.status === "offline" ? "Offline" : "Aguardando agente";

  if (devicesQuery.isLoading) return <DashboardLayout><div className="p-8 text-sm text-muted-foreground">Carregando computador…</div></DashboardLayout>;
  if (!device || device.source !== "glpi") return <DashboardLayout><div className="mx-auto max-w-3xl px-6 py-12"><p className="text-sm text-muted-foreground">Computador não encontrado.</p><Button className="mt-5 h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground shadow-sm hover:bg-primary/90" onClick={() => setLocation("/computadores")}><ArrowLeft className="mr-2 h-4 w-4" />Voltar para Computadores Onno</Button></div></DashboardLayout>;

  return <DashboardLayout>
    <div className="mx-auto max-w-[1500px] px-5 py-7 lg:px-9 lg:py-9">
      <Button className="mb-6 h-11 rounded-xl bg-primary px-5 font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary/90 hover:shadow-md" onClick={() => setLocation("/computadores")}><ArrowLeft className="mr-2 h-4 w-4" />Voltar para Computadores Onno</Button>
      <header className="mb-7 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div><div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary"><span className="h-1.5 w-1.5 rounded-full bg-primary" /> Detalhes da estação</div><h1 className="text-3xl font-semibold tracking-tight text-foreground lg:text-[38px]">{device.name}</h1><p className="mt-2 text-sm text-muted-foreground">{device.ipAddress || "IP não informado"} · {device.domainName || "Domínio não informado"} · origem patrimonial GLPI</p></div>
        <Badge variant="outline" className={statusLabel === "Online" ? "w-fit border-emerald-300 px-3 py-1.5 text-emerald-700" : statusLabel === "Offline" ? "w-fit border-red-300 px-3 py-1.5 text-red-700" : "w-fit px-3 py-1.5"}>{statusLabel === "Online" ? <CheckCircle2 className="mr-1.5 h-4 w-4" /> : <CircleAlert className="mr-1.5 h-4 w-4" />}{statusLabel}</Badge>
      </header>

      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricTile icon={Cpu} title="Uso do processador" value={cpu ? `${metricText(cpu)}${cpu.valueNumeric !== null ? "%" : ""}` : "Sem leitura"} detail={device.model || "Modelo do processador aguardando agente"} />
        <MetricTile icon={MemoryStick} title="Memória RAM" value={memory ? `${metricText(memory)}${memory.valueNumeric !== null ? "%" : ""}` : "Sem leitura"} detail="Total, usada e disponível serão coletados pelo agente" tone="text-violet-600" />
        <MetricTile icon={HardDrive} title="Armazenamento" value={disk ? `${metricText(disk)}${disk.valueNumeric !== null ? "%" : ""}` : "Sem leitura"} detail="Capacidade, espaço livre e saúde SMART" tone="text-amber-600" />
        <MetricTile icon={Thermometer} title="Temperatura" value={temperature ? `${metricText(temperature)}${temperature.valueNumeric !== null ? " °C" : ""}` : "Indisponível"} detail="CPU, GPU e placa-mãe conforme sensores" tone="text-rose-600" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.25fr_.75fr]">
        <div className="space-y-6">
          <Card className="rounded-2xl"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><Monitor className="h-5 w-5 text-primary" />Inventário e sistema</CardTitle></CardHeader><CardContent className="grid gap-5 p-6 sm:grid-cols-2 lg:grid-cols-3"><div><p className="text-xs text-muted-foreground">Hostname</p><p className="mt-1 font-medium">{device.name}</p></div><div><p className="text-xs text-muted-foreground">Sistema operacional</p><p className="mt-1 font-medium">{device.osName || "Não informado"}{device.osVersion ? ` · ${device.osVersion}` : ""}</p></div><div><p className="text-xs text-muted-foreground">Número de série</p><p className="mt-1 font-medium">{device.serialNumber || "Não informado"}</p></div><div><p className="text-xs text-muted-foreground">Fabricante / modelo</p><p className="mt-1 font-medium">{device.manufacturer || "Não informado"}{device.model ? ` · ${device.model}` : ""}</p></div><div><p className="text-xs text-muted-foreground">Domínio / grupo</p><p className="mt-1 font-medium">{device.domainName || "Não informado"}{device.groupName ? ` · ${device.groupName}` : ""}</p></div><div><p className="text-xs text-muted-foreground">Localização</p><p className="mt-1 font-medium">{device.location || "Não informada"}</p></div></CardContent></Card>
          <Card className="rounded-2xl"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><ShieldCheck className="h-5 w-5 text-primary" />Identidade e gestão</CardTitle></CardHeader><CardContent className="grid gap-5 p-6 sm:grid-cols-2 lg:grid-cols-3"><div><p className="text-xs text-muted-foreground">ID no GLPI</p><p className="mt-1 font-medium">{device.glpiId ?? "Não informado"}</p></div><div><p className="text-xs text-muted-foreground">Origem do cadastro</p><p className="mt-1 font-medium">{device.source === "glpi" ? "GLPI" : device.source}</p></div><div><p className="text-xs text-muted-foreground">Departamento</p><p className="mt-1 font-medium">{device.department || "Não informado"}</p></div><div><p className="text-xs text-muted-foreground">Intervalo de monitoramento</p><p className="mt-1 font-medium">{device.monitoringIntervalSec ? `${device.monitoringIntervalSec} segundos` : "Padrão não informado"}</p></div><div><p className="text-xs text-muted-foreground">Cadastrado em</p><p className="mt-1 font-medium">{device.createdAt ? new Date(device.createdAt).toLocaleString("pt-BR") : "Não informado"}</p></div><div><p className="text-xs text-muted-foreground">Última atualização do inventário</p><p className="mt-1 font-medium">{device.updatedAt ? new Date(device.updatedAt).toLocaleString("pt-BR") : "Não informado"}</p></div></CardContent></Card>
          <Card className="rounded-2xl"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><Activity className="h-5 w-5 text-primary" />Métricas coletadas</CardTitle></CardHeader><CardContent className="p-6">{!hasAgentData ? <div className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">O agente Windows ainda não enviou métricas para esta máquina. CPU, memória, discos, SMART e temperaturas aparecerão aqui quando a coleta começar.</div> : <div className="grid gap-3 sm:grid-cols-2">{metrics.map(metric => <div key={`${metric.category}-${metric.metricKey}-${metric.label}`} className="flex items-center justify-between rounded-xl border border-border px-4 py-3"><div><p className="text-sm font-medium">{metric.label || metric.metricKey}</p><p className="text-xs text-muted-foreground">{metric.category}</p></div><p className="font-mono text-sm">{metricText(metric)}{metric.unit ? ` ${metric.unit}` : ""}</p></div>)}</div>}</CardContent></Card>
        </div>
        <div className="space-y-6">
          <Card className="rounded-2xl"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><ShieldCheck className="h-5 w-5 text-primary" />Saúde e segurança</CardTitle></CardHeader><CardContent className="space-y-4 p-6"><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">SMART dos discos</span><Badge variant="outline">Aguardando agente</Badge></div><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">Último contato</span><span className="text-sm font-medium">{device.agentLastSeenAt ? new Date(device.agentLastSeenAt).toLocaleString("pt-BR") : "Nenhum contato"}</span></div><div className="flex items-center justify-between"><span className="text-sm text-muted-foreground">Tempo ligado</span><span className="text-sm font-medium">Não informado</span></div></CardContent></Card>
          <Card className="rounded-2xl"><CardHeader className="border-b border-muted px-6 py-5"><CardTitle className="flex items-center gap-2 text-lg"><Clock3 className="h-5 w-5 text-primary" />Disponibilidade</CardTitle></CardHeader><CardContent className="p-6"><div className="mb-4 flex items-center gap-3"><div className={`h-3 w-3 rounded-full ${statusLabel === "Online" ? "bg-emerald-500" : statusLabel === "Offline" ? "bg-red-500" : "bg-amber-500"}`} /><div><p className="font-medium">{statusLabel}</p><p className="text-xs text-muted-foreground">Última verificação: {device.lastCheckedAt ? new Date(device.lastCheckedAt).toLocaleString("pt-BR") : "Não realizada"}</p></div></div><p className="text-sm text-muted-foreground">Alertas de equipamento offline, memória alta, temperatura elevada e disco crítico serão habilitados com o agente Windows.</p></CardContent></Card>
        </div>
      </div>
    </div>
  </DashboardLayout>;
}
