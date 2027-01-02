import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ComputerAlertSettingsPanel from "@/components/ComputerAlertSettingsPanel";
import { trpc } from "@/lib/trpc";
import { useStableOrder } from "@/lib/stableOrder";
import { toast } from "sonner";
import {
  BellRing,
  Globe2,
  Monitor,
  RefreshCw,
  Search,
  ShieldCheck,
  Wifi,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  compactProcessorLabel,
  describeDisks,
  describeMemoryModules,
  formatDiskCapacityGb,
  formatMemoryMb,
  totalDiskCapacityGb,
  type HardwareSummary,
} from "@/lib/glpiHardwareMetrics";
import { useLocation } from "wouter";

function resourceTone(value: number | null) {
  if (value === null)
    return { bar: "bg-slate-300", text: "text-muted-foreground" };
  if (value >= 90) return { bar: "bg-red-500", text: "text-red-600" };
  if (value >= 75) return { bar: "bg-amber-500", text: "text-amber-600" };
  return { bar: "bg-emerald-500", text: "text-emerald-600" };
}

function MiniResourceBar({
  label,
  value,
  fallbackText,
  fallbackTitle,
}: {
  label: string;
  value: number | null;
  fallbackText?: string | null;
  fallbackTitle?: string | null;
}) {
  const safeValue = value === null ? 0 : Math.max(0, Math.min(100, value));
  const tone = resourceTone(value);
  const showingFallback = value === null && Boolean(fallbackText);
  return (
    <div className="min-w-[76px] flex-1">
      <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-medium uppercase tracking-[0.08em]">
        <span className="text-muted-foreground">{label}</span>
        <span
          className={`font-mono text-[11px] normal-case tracking-normal ${tone.text}`}
          title={showingFallback ? fallbackTitle ?? fallbackText ?? undefined : undefined}
        >
          {value === null
            ? fallbackText || "—"
            : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full transition-all ${tone.bar}`}
          style={{ width: `${safeValue}%` }}
        />
      </div>
    </div>
  );
}

function hardwareFallbacks(hardware: HardwareSummary | null | undefined) {
  if (!hardware) return null;
  return {
    cpu: compactProcessorLabel(hardware.cpu),
    cpuTitle: hardware.cpu,
    memory: formatMemoryMb(hardware.memoryTotalMb),
    memoryTitle: describeMemoryModules(hardware),
    disk: formatDiskCapacityGb(totalDiskCapacityGb(hardware.disks)),
    diskTitle: describeDisks(hardware.disks),
  };
}

const computerTypeLabels: Record<string, string> = {
  hyper_v: "Hyper-V",
  vmware: "VMware",
  desktop: "Desktop",
  notebook: "Notebook",
  qemu: "QEMU",
  docking_station: "Docking Station",
  rack_mount_chassis: "Rack Mount Chassis",
  other: "Outro",
};

function formatAgentSilence(value: Date | string | null | undefined) {
  if (!value) return "sem contato registrado";
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return "sem contato registrado";
  const elapsedMinutes = Math.max(
    0,
    Math.floor((Date.now() - timestamp) / 60_000)
  );
  if (elapsedMinutes < 1) return "há menos de 1 min";
  if (elapsedMinutes < 60) return `há ${elapsedMinutes} min`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) {
    const remainingMinutes = elapsedMinutes % 60;
    return remainingMinutes === 0
      ? `há ${elapsedHours}h`
      : `há ${elapsedHours}h ${remainingMinutes}min`;
  }
  const elapsedDays = Math.floor(elapsedHours / 24);
  return `há ${elapsedDays} ${elapsedDays === 1 ? "dia" : "dias"}`;
}

type ComputerSort = "name" | "cpu" | "memory" | "disk";
type HardwareHealthFilter = "all" | "healthy" | "alert";

function compareComputerNames(left: string, right: string) {
  return left.localeCompare(right, "pt-BR", {
    numeric: true,
    sensitivity: "base",
  });
}

function hardwareHealth(device: {
  resourceMetrics: {
    cpu: number | null;
    memory: number | null;
    disk: number | null;
  };
}) {
  const values = Object.values(device.resourceMetrics).filter(
    (value): value is number => value !== null && Number.isFinite(value)
  );
  if (values.some(value => value >= 90)) return "critical" as const;
  if (values.some(value => value >= 75)) return "attention" as const;
  return "healthy" as const;
}

export default function WindowsComputers() {
  const [tab, setTab] = useState<"inventory" | "alerts">("inventory");
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<
    "all" | "online" | "pending" | "local" | "vpn"
  >("all");
  const [sortBy, setSortBy] = useState<ComputerSort>("name");
  const [healthFilter, setHealthFilter] = useState<HardwareHealthFilter>("all");
  const [, setLocation] = useLocation();
  const overviewQuery = trpc.devices.windowsOverview.useQuery(undefined, {
    refetchInterval: 30_000,
  });
  
  // Mutation para sincronizar o GLPI
  const syncGlpi = trpc.glpi.sync.useMutation({
    onSuccess: data => {
      toast.success(
        `${data.imported} computador(es) sincronizado(s), ${data.classified} classificado(s).`
      );
      overviewQuery.refetch();
    },
    onError: error => {
      toast.error(error.message);
    },
  });
  const allComputers = overviewQuery.data?.computers ?? [];
  const stableComputers = useStableOrder(
    allComputers,
    computer => computer.id,
    sortBy,
    (left, right) => {
      if (sortBy === "name") return compareComputerNames(left.name, right.name);
      const leftValue = left.resourceMetrics[sortBy];
      const rightValue = right.resourceMetrics[sortBy];
      if (leftValue === null && rightValue === null)
        return compareComputerNames(left.name, right.name);
      if (leftValue === null) return 1;
      if (rightValue === null) return -1;
      return (
        rightValue - leftValue || compareComputerNames(left.name, right.name)
      );
    }
  );
  const computers = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return stableComputers.filter(device => {
      if (device.source !== "glpi") return false;
      const isOnline =
        device.status === "online" && Boolean(device.agentLastSeenAt);
      if (activeFilter === "online" && !isOnline) return false;
      if (activeFilter === "pending" && isOnline) return false;
      // Classificação vem do servidor (faixas de /redes), garantindo que os
      // filtros mostrem exatamente os mesmos totais dos cards de resumo.
      const localNetwork = device.connectivity === "local";
      const vpn = device.connectivity === "vpn";
      if (activeFilter === "local" && !localNetwork) return false;
      if (activeFilter === "vpn" && !vpn) return false;
      if (
        healthFilter !== "all" &&
        (healthFilter === "healthy"
          ? hardwareHealth(device) !== "healthy"
          : hardwareHealth(device) === "healthy")
      )
        return false;
      if (!needle) return true;
      return [
        device.name,
        device.ipAddress,
        device.serialNumber,
        device.osName,
        device.osVersion,
        device.domainName,
        device.location,
        device.manufacturer,
        device.model,
      ].some(value => value?.toLocaleLowerCase().includes(needle));
    });
  }, [activeFilter, healthFilter, search, stableComputers]);
  const summary = overviewQuery.data?.summary ?? {
    imported: allComputers.length,
    online: 0,
    offlineOrPending: allComputers.length,
    localNetwork: 0,
    vpn: 0,
  };
  const summaryCards = [
    {
      key: "all" as const,
      label: "Computadores importados",
      value: summary.imported,
      icon: Monitor,
      color: "text-primary",
      valueColor: "text-foreground",
    },
    {
      key: "online" as const,
      label: "Online",
      value: summary.online,
      icon: ShieldCheck,
      color: "text-emerald-600",
      valueColor: "text-emerald-700",
    },
    {
      key: "pending" as const,
      label: "Aguardando agente",
      value: summary.offlineOrPending,
      icon: Monitor,
      color: "text-amber-600",
      valueColor: "text-amber-700",
    },
    {
      key: "local" as const,
      label: "Rede local",
      value: summary.localNetwork,
      icon: Wifi,
      color: "text-sky-600",
      valueColor: "text-sky-700",
    },
    {
      key: "vpn" as const,
      label: "VPN",
      value: summary.vpn,
      icon: Globe2,
      color: "text-violet-600",
      valueColor: "text-violet-700",
    },
  ];

  return (
    <DashboardLayout>
      <div className="flex items-start justify-between gap-4">
        <PageHeader
          kicker="Monitoramento de estações"
          title="Computadores"
          description="Computadores Windows importados do GLPI e preparados para receber métricas do agente."
        />
        <Button
          onClick={() => syncGlpi.mutate()}
          disabled={syncGlpi.isPending}
          className="mt-6 shrink-0"
        >
          <RefreshCw className={`mr-2 h-4 w-4 ${syncGlpi.isPending ? "animate-spin" : ""}`} />
          {syncGlpi.isPending ? "Sincronizando..." : "Sincronizar GLPI"}
        </Button>
      </div>

      <Tabs
        value={tab}
        onValueChange={value => setTab(value as "inventory" | "alerts")}
        className="space-y-6"
      >
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-xl bg-muted/60 p-1 sm:w-fit">
          <TabsTrigger value="inventory" className="gap-1.5 rounded-lg px-4 py-2">
            <Monitor className="h-4 w-4" />
            Inventário
          </TabsTrigger>
          <TabsTrigger value="alerts" className="gap-1.5 rounded-lg px-4 py-2">
            <BellRing className="h-4 w-4" />
            Alertas e verificações
          </TabsTrigger>
        </TabsList>

        <TabsContent value="inventory" className="space-y-6">
      <div className="space-y-4 rounded-2xl border border-border bg-card p-4">
        <div className="relative w-full">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Pesquisar máquina, IP, serial, sistema ou domínio..."
            className="h-10 rounded-xl pl-9"
            aria-label="Pesquisar computadores no inventário"
          />
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <label className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-muted-foreground sm:min-w-[220px]">
            <span className="whitespace-nowrap">Ordenar por</span>
            <select
              value={sortBy}
              onChange={event => setSortBy(event.target.value as ComputerSort)}
              className="h-10 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-sm text-foreground"
              aria-label="Ordenar computadores por"
            >
              <option value="name">Nome (A-Z)</option>
              <option value="cpu">Uso de CPU (maior primeiro)</option>
              <option value="memory">Uso de RAM (maior primeiro)</option>
              <option value="disk">Uso de Disco (maior primeiro)</option>
            </select>
          </label>
          <label className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-muted-foreground sm:min-w-[180px]">
            <span className="whitespace-nowrap">Saúde</span>
            <select
              value={healthFilter}
              onChange={event =>
                setHealthFilter(event.target.value as HardwareHealthFilter)
              }
              className="h-10 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-sm text-foreground"
              aria-label="Filtrar saúde do hardware"
            >
              <option value="all">Todos</option>
              <option value="healthy">Saudável</option>
              <option value="alert">Alerta / crítico</option>
            </select>
          </label>
          <p className="text-xs text-muted-foreground">
            CPU, RAM e disco: alerta a partir de 75% e crítico a partir de 90%.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {summaryCards.map(
          ({ key, label, value, icon: Icon, color, valueColor }) => (
            <Card
              key={key}
              role="button"
              tabIndex={0}
              onClick={() => setActiveFilter(key)}
              onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ")
                  setActiveFilter(key);
              }}
              className={`cursor-pointer rounded-2xl transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${activeFilter === key ? "border-primary bg-primary/[0.04] shadow-sm ring-1 ring-primary/30" : ""}`}
              title={`Filtrar por: ${label}`}
            >
              <CardContent className="flex items-center gap-4 p-5">
                <Icon className={`h-8 w-8 ${color}`} />
                <div>
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className={`text-2xl font-semibold ${valueColor}`}>
                    {value}
                  </p>
                </div>
              </CardContent>
            </Card>
          )
        )}
      </div>

      <Card className="rounded-2xl border-border bg-card">
        <CardHeader className="border-b border-muted px-6 py-5">
          <CardTitle className="text-lg">Inventário de computadores</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Dados cadastrais e de hardware (CPU, RAM, disco, GPU, BIOS e bateria)
            vêm do inventário GLPI. Uso de CPU, RAM, disco, SMART, temperatura e
            alertas são preenchidos pelo agente Windows.
          </p>
          {activeFilter !== "all" && (
            <button
              type="button"
              onClick={() => setActiveFilter("all")}
              className="mt-3 text-xs font-medium text-primary hover:underline"
            >
              Remover filtro e mostrar todos
            </button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {overviewQuery.isLoading ? (
            <p className="p-6 text-sm text-muted-foreground">
              Carregando computadores…
            </p>
          ) : computers.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              Nenhum computador importado do GLPI encontrado.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {computers.map(device => {
                const fallback = hardwareFallbacks(device.hardware);
                return (
                <div
                  key={device.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setLocation(`/computadores/${device.id}`)}
                  onKeyDown={event => {
                    if (event.key === "Enter" || event.key === " ")
                      setLocation(`/computadores/${device.id}`);
                  }}
                  className="grid cursor-pointer gap-4 px-6 py-5 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:grid-cols-[1.3fr_.8fr_1fr_1fr_1.35fr_auto] lg:items-center"
                  title="Abrir detalhes do computador"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">
                      {device.name}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {device.manufacturer || "Fabricante não informado"}
                      {device.model ? ` · ${device.model}` : ""}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Tipo</p>
                    <p className="mt-1 text-sm text-foreground">
                      {computerTypeLabels[device.deviceType] || "Outro"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">IP / serial</p>
                    <p className="mt-1 text-sm text-foreground">
                      {device.ipAddress || "IP não informado"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {device.serialNumber || "Serial não informado"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">
                      Sistema / domínio
                    </p>
                    <p className="mt-1 text-sm text-foreground">
                      {device.osName || "Windows não informado"}
                      {device.osVersion ? ` · ${device.osVersion}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {device.domainName || "Domínio não informado"}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="mb-2 text-xs text-muted-foreground">
                      Saúde do Hardware
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <MiniResourceBar
                        label="CPU"
                        value={device.resourceMetrics.cpu}
                        fallbackText={fallback?.cpu}
                        fallbackTitle={fallback?.cpuTitle}
                      />
                      <MiniResourceBar
                        label="RAM"
                        value={device.resourceMetrics.memory}
                        fallbackText={fallback?.memory}
                        fallbackTitle={fallback?.memoryTitle}
                      />
                      <MiniResourceBar
                        label="Disco"
                        value={device.resourceMetrics.disk}
                        fallbackText={fallback?.disk}
                        fallbackTitle={fallback?.diskTitle}
                      />
                    </div>
                  </div>
                  {device.status === "online" && device.agentLastSeenAt ? (
                    <Badge
                      variant="outline"
                      className="border-emerald-300 text-emerald-700"
                    >
                      Online
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="flex h-auto flex-col items-start gap-0.5 text-muted-foreground"
                    >
                      <span>Aguardando agente</span>
                      <span className="text-[10px] font-normal">
                        {formatAgentSilence(
                          device.agentLastSeenAt ?? device.lastCheckedAt
                        )}
                      </span>
                    </Badge>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
        </TabsContent>

        <TabsContent value="alerts">
          <ComputerAlertSettingsPanel />
        </TabsContent>
      </Tabs>
    </DashboardLayout>
  );
}
