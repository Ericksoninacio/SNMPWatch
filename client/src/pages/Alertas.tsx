import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useNowTick } from "@/hooks/useNowTick";
import { formatDowntime } from "@/lib/duration";
import { trpc } from "@/lib/trpc";
import { countActiveCriticalAlerts } from "@/lib/alerts";
import { useStableOrder } from "@/lib/stableOrder";
import { parseAlertInterfaces } from "@shared/alertDetails";
import {
  AlertCircle,
  AlertTriangle,
  Activity,
  BrainCircuit,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Info,
  Loader2,
  Layers,
  RadioTower,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";

type Severity = "critical" | "warning" | "info";
type Status = "open" | "acknowledged" | "resolved";
type StatusView = "active" | Status | "all";
type SortKey = "priority" | "recent" | "oldest" | "recurrence";

const PAGE_SIZE = 40;

const severityConfig: Record<
  Severity,
  { label: string; bar: string; badge: string; icon: string; rank: number }
> = {
  critical: {
    label: "Crítico",
    bar: "bg-[#e0403f]",
    badge:
      "border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300",
    icon: "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300",
    rank: 0,
  },
  warning: {
    label: "Atenção",
    bar: "bg-[#e8a317]",
    badge:
      "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
    icon: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
    rank: 1,
  },
  info: {
    label: "Informativo",
    bar: "bg-[#2f80ed]",
    badge:
      "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300",
    icon: "bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300",
    rank: 2,
  },
};

const statusConfig: Record<
  Status,
  { label: string; className: string; rank: number }
> = {
  open: {
    label: "Aberto",
    className:
      "border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300",
    rank: 0,
  },
  acknowledged: {
    label: "Reconhecido",
    className:
      "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
    rank: 1,
  },
  resolved: {
    label: "Resolvido",
    className:
      "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
    rank: 2,
  },
};

const typeLabels: Record<string, string> = {
  device_offline: "Equipamento offline",
  device_snmp_unreachable: "SNMP indisponível",
  device_flapping: "Equipamento instável",
  device_cpu_high: "CPU alta",
  device_memory_high: "Memória alta",
  device_temperature_high: "Temperatura alta",
  mikrotik_temperature_high: "Temperatura MikroTik alta",
  mikrotik_voltage_out_of_range: "Tensão MikroTik fora da faixa",
  mikrotik_link_down: "Link down MikroTik",
  mikrotik_interface_errors: "Erros/descartes MikroTik",
  device_fan_failure: "Falha de ventilador",
  device_power_supply_failure: "Falha de fonte",
  latency_high: "Latência alta",
  environment_out_of_range: "Ambiente fora da faixa",
  interface_flapping: "Interface oscilando",
  interface_high_traffic: "Tráfego alto",
  interface_link_change: "Mudança de link",
  network_interface_errors: "Erros de interface",
  stp_blocked_port: "Porta STP bloqueada",
  stp_topology_change: "Mudança de topologia STP",
  printer_low_supply: "Suprimento baixo",
  printer_no_paper: "Sem papel",
  printer_fault: "Falha na impressora",
  ups_on_battery: "Nobreak em bateria",
  computer_reboot: "Reinicialização do computador",
  computer_configuration_change: "Alteração de configuração",
  computer_collection_gap: "Lacuna na coleta do computador",
  computer_resource_peak: "Pico de CPU ou disco",
  computer_security_attention: "Atenção de segurança e estabilidade",
};
const typeLabel = (type: string) => typeLabels[type] ?? type.replace(/_/g, " ");

const detailLabels: Record<string, string> = {
  error: "Erro",
  snmpError: "Erro SNMP",
  ipAddress: "Endereço IP",
  port: "Porta SNMP",
  pingLatencyMs: "Latência do ping (ms)",
  pingedAt: "Ping realizado em",
  failures: "Falhas consecutivas",
  recentOfflineIncidents: "Quedas recentes",
  windowMinutes: "Janela (min)",
  supplies: "Suprimentos",
  trays: "Bandejas",
  faults: "Falhas",
  ports: "Portas",
  changes: "Mudanças",
  reboots: "Reinicializações",
  gaps: "Lacunas",
  findings: "Pontos de atenção",
  estimatedBootAt: "Inicialização estimada",
  cpu: "CPU",
  disk: "Disco",
};

type AlertItem = {
  id: number;
  deviceId: number;
  deviceName: string | null;
  deviceType: string | null;
  ipAddress: string | null;
  location: string | null;
  department: string | null;
  type: string;
  severity: Severity;
  description: string;
  status: Status;
  openedAt: Date | string | null;
  firstSeenAt: Date | string | null;
  lastSeenAt: Date | string | null;
  occurrenceCount: number;
  detailsJson: string | null;
  acknowledgedAt: Date | string | null;
  resolvedAt: Date | string | null;
};

const toTime = (value: Date | string | null) => {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
};

function formatDate(value: Date | string | null) {
  const time = toTime(value);
  if (!time) return "—";
  return new Date(time).toLocaleString("pt-BR", {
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
            ? "/dispositivos"
            : deviceType === "facial"
              ? "/facial"
              : deviceType === "thermostat"
                ? "/termostatos"
                : "/dispositivos";
  return deviceId === undefined ? path : `${path}?deviceId=${deviceId}`;
}

function formatDetailValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  )
    return String(value);
  if (Array.isArray(value))
    return value
      .slice(0, 8)
      .map(item => formatDetailValue(item))
      .join("\n");
  if (typeof value === "object")
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}: ${formatDetailValue(item)}`)
      .join("\n");
  return String(value);
}

function parseDetails(json: string | null) {
  if (!json) return [] as Array<[string, string]>;
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return Object.entries(parsed).map(
      ([key, value]) =>
        [detailLabels[key] ?? key, formatDetailValue(value).slice(0, 400)] as [
          string,
          string,
        ]
    );
  } catch {
    return [] as Array<[string, string]>;
  }
}

function interfaceTargets(json: string | null) {
  if (!json) return [] as Array<{ label: string; metricKey: string }>;
  try {
    const parsed = JSON.parse(json) as {
      interfaces?: Array<{ label?: string; metricKey?: string }>;
    };
    return (parsed.interfaces ?? [])
      .filter(item => item.metricKey && /^port_\d+_/.test(item.metricKey))
      .map(item => ({
        label: item.label ?? item.metricKey!,
        metricKey: item.metricKey!,
      }));
  } catch {
    return [];
  }
}

export default function Alertas() {
  const [, setLocation] = useLocation();
  const [statusView, setStatusView] = useState<StatusView>("active");
  const [severityFilter, setSeverityFilter] = useState<Severity | "all">("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>(() => {
    const requested = new URLSearchParams(window.location.search).get("sort");
    return requested === "recurrence" ||
      requested === "recent" ||
      requested === "oldest"
      ? requested
      : "priority";
  });
  const [grouped, setGrouped] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [busy, setBusy] = useState(false);
  const now = useNowTick(10_000);

  const alertsQuery = trpc.alerts.list.useQuery(undefined, {
    refetchInterval: 15_000,
  });
  const utils = trpc.useUtils();
  const acknowledge = trpc.alerts.acknowledge.useMutation();
  const resolve = trpc.alerts.resolve.useMutation();
  const alerts = useMemo(
    () => (alertsQuery.data ?? []) as unknown as AlertItem[],
    [alertsQuery.data]
  );
  const stableAlerts = useStableOrder(
    alerts,
    item => item.id,
    sort,
    (a, b) => {
      if (sort === "recent") return toTime(b.lastSeenAt) - toTime(a.lastSeenAt);
      if (sort === "oldest") return toTime(a.openedAt) - toTime(b.openedAt);
      if (sort === "recurrence")
        return (
          b.occurrenceCount - a.occurrenceCount ||
          toTime(b.lastSeenAt) - toTime(a.lastSeenAt)
        );
      return (
        statusConfig[a.status].rank - statusConfig[b.status].rank ||
        severityConfig[a.severity].rank - severityConfig[b.severity].rank ||
        toTime(b.lastSeenAt) - toTime(a.lastSeenAt)
      );
    }
  );

  const counts = useMemo(() => {
    const active = alerts.filter(item => item.status !== "resolved");
    return {
      active: active.length,
      open: alerts.filter(item => item.status === "open").length,
      acknowledged: alerts.filter(item => item.status === "acknowledged")
        .length,
      resolved: alerts.filter(item => item.status === "resolved").length,
      criticalOpen: countActiveCriticalAlerts(active),
      recurring: active.filter(item => item.occurrenceCount > 1).length,
    };
  }, [alerts]);

  // O título da aba mostra quantos críticos estão ativos.
  useEffect(() => {
    const previous = document.title;
    if (counts.criticalOpen > 0)
      document.title = `(${counts.criticalOpen}) Alertas críticos`;
    return () => {
      document.title = previous;
    };
  }, [counts.criticalOpen]);

  const availableTypes = useMemo(
    () => Array.from(new Set(alerts.map(item => item.type))).sort(),
    [alerts]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("pt-BR");
    const list = stableAlerts.filter(item => {
      if (statusView === "active" && item.status === "resolved") return false;
      if (
        statusView !== "active" &&
        statusView !== "all" &&
        item.status !== statusView
      )
        return false;
      if (severityFilter !== "all" && item.severity !== severityFilter)
        return false;
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (!query) return true;
      return [
        item.description,
        item.deviceName,
        item.ipAddress,
        item.location,
        item.department,
        typeLabel(item.type),
      ]
        .filter(Boolean)
        .some(text => String(text).toLocaleLowerCase("pt-BR").includes(query));
    });
    return list;
  }, [search, severityFilter, stableAlerts, statusView, typeFilter]);

  // Mudar um filtro volta a paginação ao início; a atualização automática
  // dos dados (a cada 15 s) não mexe nela.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [statusView, severityFilter, typeFilter, search, sort]);

  // Descarta da seleção alertas que saíram da visão atual.
  useEffect(() => {
    setSelected(current => {
      const visibleIds = new Set(filtered.map(item => item.id));
      const next = new Set([...current].filter(id => visibleIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [filtered]);

  const shown = filtered.slice(0, visibleCount);
  const selectedItems = filtered.filter(item => selected.has(item.id));
  const canAck = selectedItems.filter(item => item.status === "open");
  const canResolve = selectedItems.filter(item => item.status !== "resolved");
  const hasFilters =
    severityFilter !== "all" || typeFilter !== "all" || search.trim() !== "";

  const groups = useMemo(() => {
    if (!grouped) return [];
    const map = new Map<number, AlertItem[]>();
    for (const item of shown) {
      const bucket = map.get(item.deviceId) ?? [];
      bucket.push(item);
      map.set(item.deviceId, bucket);
    }
    return [...map.entries()].map(([deviceId, items]) => ({ deviceId, items }));
  }, [grouped, shown]);

  const runBulk = async (
    action: "ack" | "resolve",
    items: AlertItem[],
    label: string
  ) => {
    if (items.length === 0) return;
    setBusy(true);
    const results = await Promise.allSettled(
      items.map(item =>
        action === "ack"
          ? acknowledge.mutateAsync({ id: item.id })
          : resolve.mutateAsync({ id: item.id })
      )
    );
    const failed = results.filter(
      result => result.status === "rejected"
    ).length;
    await utils.alerts.list.invalidate();
    setSelected(new Set());
    setBusy(false);
    if (failed > 0)
      toast.error(
        `${failed} de ${items.length} alerta(s) não foram atualizados.`
      );
    else toast.success(`${items.length} alerta(s) ${label}.`);
  };

  const toggleSelected = (id: number) =>
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allShownSelected =
    shown.length > 0 && shown.every(item => selected.has(item.id));
  const toggleAllShown = () =>
    setSelected(
      allShownSelected ? new Set() : new Set(shown.map(item => item.id))
    );

  const statusTabs: Array<{ key: StatusView; label: string; count: number }> = [
    { key: "active", label: "Ativos", count: counts.active },
    { key: "open", label: "Abertos", count: counts.open },
    { key: "acknowledged", label: "Reconhecidos", count: counts.acknowledged },
    { key: "resolved", label: "Resolvidos", count: counts.resolved },
    { key: "all", label: "Todos", count: alerts.length },
  ];

  const rowProps = (item: AlertItem) => ({
    item,
    now,
    selected: selected.has(item.id),
    expanded: expanded === item.id,
    busy,
    onSelect: () => toggleSelected(item.id),
    onExpand: () =>
      setExpanded(current => (current === item.id ? null : item.id)),
    onAck: () => void runBulk("ack", [item], "reconhecido(s)"),
    onResolve: () => void runBulk("resolve", [item], "resolvido(s)"),
    onOpenDevice: () =>
      setLocation(devicePath(item.deviceType ?? "other", item.deviceId)),
    showDevice: !grouped,
  });

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Eventos operacionais"
        title="Alertas"
        actions={
          <>
            <Button
              variant={grouped ? "default" : "outline"}
              size="sm"
              className="rounded-xl"
              onClick={() => setGrouped(value => !value)}
            >
              <Layers className="mr-2 h-4 w-4" />
              Agrupar por equipamento
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={() => void alertsQuery.refetch()}
              disabled={alertsQuery.isFetching}
            >
              <RefreshCw
                className={`mr-2 h-4 w-4 ${alertsQuery.isFetching ? "animate-spin" : ""}`}
              />
              Atualizar
            </Button>
          </>
        }
      />

      {/* Resumo em 2 colunas já nas telas menores (4 cartões empilhados
          ocupavam a tela toda); 4 colunas apenas em xl. */}
      <section className="grid grid-cols-2 gap-[var(--card-gap)] xl:grid-cols-4">
        <SummaryCard
          label="Críticos ativos"
          value={counts.criticalOpen}
          icon={ShieldAlert}
          tone="red"
          pulse={counts.criticalOpen > 0}
          onClick={() => {
            setStatusView("active");
            setSeverityFilter("critical");
          }}
        />
        <SummaryCard
          label="Abertos (sem reconhecimento)"
          value={counts.open}
          icon={AlertTriangle}
          tone="amber"
          onClick={() => {
            setStatusView("open");
            setSeverityFilter("all");
          }}
        />
        <SummaryCard
          label="Reincidentes"
          value={counts.recurring}
          icon={Clock3}
          tone="violet"
          onClick={() => {
            setStatusView("active");
            setSeverityFilter("all");
            setSort("recurrence");
          }}
        />
        <SummaryCard
          label="Resolvidos"
          value={counts.resolved}
          icon={CheckCircle2}
          tone="green"
          onClick={() => setStatusView("resolved")}
        />
      </section>

      <section className="rounded-2xl border border-border bg-card shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
        <div className="space-y-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap gap-1.5">
            {statusTabs.map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusView(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-medium transition ${
                  statusView === tab.key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted/40"
                }`}
              >
                {tab.label}
                <span
                  className={`rounded-full px-1.5 text-[11px] tabular-nums ${statusView === tab.key ? "bg-white/20" : "bg-muted text-muted-foreground"}`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 md:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Buscar equipamento, IP, local ou texto…"
                className="h-9 rounded-xl pl-9"
              />
            </div>
            <div className="flex gap-1">
              {(["critical", "warning", "info"] as Severity[]).map(level => (
                <button
                  key={level}
                  type="button"
                  onClick={() =>
                    setSeverityFilter(current =>
                      current === level ? "all" : level
                    )
                  }
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    severityFilter === level
                      ? severityConfig[level].badge +
                        " ring-2 ring-offset-1 ring-current"
                      : "border-border text-muted-foreground hover:bg-muted/40"
                  }`}
                >
                  {severityConfig[level].label}
                </button>
              ))}
            </div>
            <select
              value={typeFilter}
              onChange={event => setTypeFilter(event.target.value)}
              className="h-9 rounded-xl border border-border bg-card px-2 text-sm text-foreground"
              aria-label="Filtrar por tipo"
            >
              <option value="all">Todos os tipos</option>
              {availableTypes.map(type => (
                <option key={type} value={type}>
                  {typeLabel(type)}
                </option>
              ))}
            </select>
            <select
              value={sort}
              onChange={event => setSort(event.target.value as SortKey)}
              className="h-9 rounded-xl border border-border bg-card px-2 text-sm text-foreground"
              aria-label="Ordenar por"
            >
              <option value="priority">Prioridade</option>
              <option value="recent">Mais recentes</option>
              <option value="oldest">Mais antigos</option>
              <option value="recurrence">Mais reincidentes</option>
            </select>
            {hasFilters && (
              <Button
                variant="ghost"
                size="sm"
                className="rounded-xl text-muted-foreground"
                onClick={() => {
                  setSeverityFilter("all");
                  setTypeFilter("all");
                  setSearch("");
                }}
              >
                <X className="mr-1 h-4 w-4" /> Limpar
              </Button>
            )}
          </div>
        </div>

        <div className="flex min-h-12 flex-wrap items-center gap-3 border-b border-border bg-muted/20 px-4 py-2 text-sm">
          <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
            <input
              type="checkbox"
              checked={allShownSelected}
              onChange={toggleAllShown}
              className="h-4 w-4 accent-[var(--primary)]"
              aria-label="Selecionar todos os alertas exibidos"
            />
            {selected.size > 0
              ? `${selected.size} selecionado(s)`
              : `${filtered.length} alerta(s)`}
          </label>
          {selected.size > 0 && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="rounded-xl"
                disabled={busy || canAck.length === 0}
                onClick={() => void runBulk("ack", canAck, "reconhecido(s)")}
              >
                <CheckCheck className="mr-1.5 h-4 w-4" />
                Reconhecer ({canAck.length})
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-xl"
                disabled={busy || canResolve.length === 0}
                onClick={() =>
                  void runBulk("resolve", canResolve, "resolvido(s)")
                }
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                Resolver ({canResolve.length})
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="rounded-xl"
                onClick={() => setSelected(new Set())}
              >
                Limpar seleção
              </Button>
            </div>
          )}
        </div>

        {alertsQuery.isLoading ? (
          <div className="flex min-h-56 items-center justify-center text-sm text-muted-foreground">
            Carregando alertas…
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex min-h-56 flex-col items-center justify-center px-6 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-600" />
            <p className="mt-3 font-semibold text-foreground">
              {hasFilters
                ? "Nenhum alerta com esses filtros"
                : "Nenhum alerta nesta visão"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {hasFilters
                ? "Ajuste ou limpe os filtros para ver mais resultados."
                : "As próximas ocorrências detectadas pelo polling aparecerão aqui."}
            </p>
          </div>
        ) : grouped ? (
          <div className="divide-y divide-border">
            {groups.map(group => {
              const first = group.items[0];
              const isCollapsed = collapsed.has(group.deviceId);
              const worst = [...group.items].sort(
                (a, b) =>
                  severityConfig[a.severity].rank -
                  severityConfig[b.severity].rank
              )[0];
              const groupAckable = group.items.filter(
                item => item.status === "open"
              );
              return (
                <div key={group.deviceId}>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/30 px-4 py-2.5">
                    <button
                      type="button"
                      className="flex min-w-0 items-center gap-2 text-left"
                      onClick={() =>
                        setCollapsed(current => {
                          const next = new Set(current);
                          if (next.has(group.deviceId))
                            next.delete(group.deviceId);
                          else next.add(group.deviceId);
                          return next;
                        })
                      }
                    >
                      {isCollapsed ? (
                        <ChevronRight className="h-4 w-4 shrink-0" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0" />
                      )}
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${severityConfig[worst.severity].bar}`}
                      />
                      <span className="truncate text-sm font-semibold text-foreground">
                        {first.deviceName ?? `Dispositivo ${group.deviceId}`}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {first.location ||
                          first.department ||
                          "Local não informado"}{" "}
                        ·{" "}
                        <span className="font-mono">
                          {first.ipAddress ?? "—"}
                        </span>
                      </span>
                      <Badge variant="outline" className="rounded-full">
                        {group.items.length}
                      </Badge>
                    </button>
                    <div className="flex gap-2">
                      {groupAckable.length > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 rounded-lg text-xs"
                          disabled={busy}
                          onClick={() =>
                            void runBulk("ack", groupAckable, "reconhecido(s)")
                          }
                        >
                          Reconhecer todos ({groupAckable.length})
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 rounded-lg text-xs"
                        onClick={() =>
                          setLocation(
                            devicePath(
                              first.deviceType ?? "other",
                              first.deviceId
                            )
                          )
                        }
                      >
                        <RadioTower className="mr-1 h-3.5 w-3.5" /> Equipamento
                      </Button>
                    </div>
                  </div>
                  {!isCollapsed && (
                    <div className="divide-y divide-border">
                      {group.items.map(item => (
                        <AlertRow key={item.id} {...rowProps(item)} />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="divide-y divide-border">
            {shown.map(item => (
              <AlertRow key={item.id} {...rowProps(item)} />
            ))}
          </div>
        )}

        {filtered.length > shown.length && (
          <div className="border-t border-border p-3 text-center">
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={() => setVisibleCount(count => count + PAGE_SIZE)}
            >
              Mostrar mais ({filtered.length - shown.length} restantes)
            </Button>
          </div>
        )}
      </section>
    </DashboardLayout>
  );
}

function AlertRow({
  item,
  now,
  selected,
  expanded,
  busy,
  showDevice,
  onSelect,
  onExpand,
  onAck,
  onResolve,
  onOpenDevice,
}: {
  item: AlertItem;
  now: number;
  selected: boolean;
  expanded: boolean;
  busy: boolean;
  showDevice: boolean;
  onSelect: () => void;
  onExpand: () => void;
  onAck: () => void;
  onResolve: () => void;
  onOpenDevice: () => void;
}) {
  const severity = severityConfig[item.severity];
  const status = statusConfig[item.status];
  const Icon =
    item.severity === "critical"
      ? AlertCircle
      : item.severity === "warning"
        ? AlertTriangle
        : Info;
  const openedAt = toTime(item.openedAt);
  const endedAt = item.status === "resolved" ? toTime(item.resolvedAt) : now;
  const duration =
    openedAt && endedAt ? formatDowntime(endedAt - openedAt) : null;
  const details = useMemo(
    () => parseDetails(item.detailsJson),
    [item.detailsJson]
  );
  const interfaces = useMemo(
    () => parseAlertInterfaces(item.detailsJson),
    [item.detailsJson]
  );
  const occurrences = trpc.alerts.occurrences.useQuery(
    { alertId: item.id },
    { enabled: expanded }
  );
  const investigate = trpc.devices.investigateInterface.useMutation();
  const [investigation, setInvestigation] = useState<Awaited<
    ReturnType<typeof investigate.mutateAsync>
  > | null>(null);
  const aiExplain = trpc.alerts.explain.useMutation();
  const [aiExplanation, setAiExplanation] = useState<Awaited<
    ReturnType<typeof aiExplain.mutateAsync>
  > | null>(null);
  const targets = useMemo(
    () => interfaceTargets(item.detailsJson),
    [item.detailsJson]
  );
  const dim = item.status === "resolved" ? "opacity-70" : "";

  return (
    <article
      className={`relative flex flex-wrap gap-3 py-3 pl-4 pr-4 transition hover:bg-muted/20 ${selected ? "bg-primary/5" : ""} ${dim}`}
    >
      <span className={`absolute inset-y-0 left-0 w-1 ${severity.bar}`} />
      <input
        type="checkbox"
        checked={selected}
        onChange={onSelect}
        className="mt-2 h-4 w-4 shrink-0 accent-[var(--primary)]"
        aria-label={`Selecionar alerta ${item.id}`}
      />
      <div
        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${severity.icon}`}
      >
        <Icon
          className={`h-[18px] w-[18px] ${item.severity === "critical" && item.status === "open" ? "bell-shake" : ""}`}
        />
      </div>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onExpand}
          className="block w-full text-left"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {typeLabel(item.type)}
            </span>
            <Badge
              variant="outline"
              className={`rounded-full text-[11px] ${severity.badge}`}
            >
              {severity.label}
            </Badge>
            <Badge
              variant="outline"
              className={`rounded-full text-[11px] ${status.className}`}
            >
              {status.label}
            </Badge>
            {item.occurrenceCount > 1 && (
              <Badge variant="outline" className="rounded-full text-[11px]">
                ×{item.occurrenceCount}
              </Badge>
            )}
          </div>
          <h2 className="mt-1 text-sm font-semibold leading-5 text-foreground">
            {item.description}
          </h2>
        </button>
        {interfaces.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {interfaces.slice(0, 6).map((iface, index) => (
              <span
                key={index}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-[11px] text-foreground"
              >
                {iface.label}
                {iface.value !== null && iface.value > 0 && (
                  <span className="rounded-full bg-foreground/10 px-1.5 font-bold">
                    {iface.value}
                  </span>
                )}
              </span>
            ))}
            {interfaces.length > 6 && (
              <span className="self-center text-[11px] text-muted-foreground">
                +{interfaces.length - 6}
              </span>
            )}
          </div>
        )}
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          {showDevice && (
            <>
              <button
                className="font-medium text-primary hover:underline"
                onClick={onOpenDevice}
              >
                {item.deviceName ?? `Dispositivo ${item.deviceId}`}
              </button>
              <span>·</span>
              <span>
                {item.location || item.department || "Local não informado"}
              </span>
              <span>·</span>
              <span className="font-mono">
                {item.ipAddress ?? "IP não informado"}
              </span>
              <span>·</span>
            </>
          )}
          <span>
            {item.status === "resolved" ? "Durou" : "Aberto há"}{" "}
            {duration ?? "—"}
          </span>
          <span>·</span>
          <span>Última ocorrência {formatDate(item.lastSeenAt)}</span>
          {item.acknowledgedAt && item.status === "acknowledged" && (
            <>
              <span>·</span>
              <span>Reconhecido {formatDate(item.acknowledgedAt)}</span>
            </>
          )}
        </p>
        {expanded && (
          <div className="mt-3 grid gap-3 rounded-xl border border-border bg-muted/20 p-3 text-xs lg:grid-cols-2">
            <div>
              <p className="mb-1.5 font-semibold uppercase tracking-wide text-muted-foreground">
                Detalhes
              </p>
              {details.length === 0 ? (
                <p className="text-muted-foreground">
                  Sem detalhes técnicos registrados.
                </p>
              ) : (
                <dl className="space-y-1">
                  {details.map(([label, value]) => (
                    <div key={label} className="space-y-0.5">
                      <dt className="text-muted-foreground">{label}:</dt>
                      <dd className="min-w-0 whitespace-pre-line break-words text-foreground">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="mt-2 text-muted-foreground">
                Aberto em {formatDate(item.openedAt)}
                {item.resolvedAt
                  ? ` · Resolvido em ${formatDate(item.resolvedAt)}`
                  : ""}
              </p>
              <div className="mt-3 border-t border-border pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg"
                    disabled={aiExplain.isPending}
                    onClick={() =>
                      void aiExplain
                        .mutateAsync({ id: item.id })
                        .then(setAiExplanation)
                        .catch(() => undefined)
                    }
                  >
                    {aiExplain.isPending ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <BrainCircuit className="mr-1 h-3.5 w-3.5" />
                    )}
                    {aiExplain.isPending ? "Interpretando…" : "Explicar com IA"}
                  </Button>
                  <span className="text-muted-foreground">
                    A mensagem técnica original permanece preservada.
                  </span>
                </div>
                {aiExplain.error && (
                  <p className="mt-2 text-red-600">{aiExplain.error.message}</p>
                )}
                {aiExplanation && (
                  <div className="mt-2 rounded-lg border border-primary/20 bg-primary/5 p-3 whitespace-pre-line text-foreground">
                    <div className="mb-1 flex flex-wrap justify-between gap-2 font-semibold">
                      <span>Explicação aprimorada</span>
                      <span className="font-normal text-muted-foreground">
                        {aiExplanation.model} · {aiExplanation.durationMs} ms
                        {aiExplanation.cached ? " · cache" : ""}
                      </span>
                    </div>
                    {aiExplanation.text}
                  </div>
                )}
              </div>
              {targets.length > 0 && (
                <div className="mt-3 border-t border-border pt-3">
                  <p className="mb-2 font-semibold uppercase tracking-wide text-muted-foreground">
                    Investigação de interface
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {targets.map(target => {
                      const match = target.metricKey.match(/^port_(\d+)_/);
                      if (!match) return null;
                      return (
                        <Button
                          key={target.metricKey}
                          size="sm"
                          variant="outline"
                          className="h-8 rounded-lg"
                          disabled={investigate.isPending}
                          onClick={() => {
                            void investigate
                              .mutateAsync({
                                deviceId: item.deviceId,
                                ifIndex: Number(match[1]),
                                windowMinutes: "60",
                              })
                              .then(setInvestigation)
                              .catch(() => undefined);
                          }}
                        >
                          {investigate.isPending ? (
                            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Activity className="mr-1 h-3.5 w-3.5" />
                          )}
                          {target.label}
                        </Button>
                      );
                    })}
                  </div>
                  {investigate.error && (
                    <p className="mt-2 text-red-600">
                      {investigate.error.message}
                    </p>
                  )}
                  {investigation && (
                    <div className="mt-3 rounded-lg border border-border bg-card p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">
                          ifIndex {investigation.ifIndex}
                        </Badge>
                        <Badge variant="outline">
                          {investigation.collectionState === "available"
                            ? "Leitura disponível"
                            : "Não suportada"}
                        </Badge>
                        <span className="text-muted-foreground">
                          {formatDate(investigation.collectedAt)}
                        </span>
                      </div>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {investigation.current.map(metric => (
                          <div
                            key={metric.metricKey}
                            className="rounded-md bg-muted/40 px-2.5 py-2"
                          >
                            <div className="text-muted-foreground">
                              {metric.label}
                            </div>
                            <div className="font-semibold">
                              {metric.valueText ??
                                (metric.valueNumeric === null
                                  ? "Não informado"
                                  : metric.valueNumeric)}
                            </div>
                          </div>
                        ))}
                      </div>
                      {investigation.counters.length > 0 && (
                        <div className="mt-3 rounded-md border border-border/70 p-3">
                          <p className="font-semibold">
                            Evolução dos contadores no intervalo
                          </p>
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            {investigation.counters.map(counter => (
                              <div
                                key={counter.label}
                                className="rounded-md bg-muted/40 px-2.5 py-2 text-xs"
                              >
                                <p className="text-muted-foreground">
                                  {counter.label}
                                </p>
                                <p className="mt-1 font-medium">
                                  {counter.first ?? "—"} →{" "}
                                  {counter.latest ?? "—"} · +{counter.increase}
                                </p>
                                <p className="text-muted-foreground">
                                  Pico: {counter.peakRate.toFixed(2)} /min
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {investigation.trend.length > 0 && (
                        <div className="mt-3 rounded-md border border-border/70 p-3">
                          <p className="font-semibold">Tendência recente</p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {investigation.trend
                              .slice(-12)
                              .map((sample, index) => (
                                <div
                                  key={`${sample.observedAt}-${index}`}
                                  title={`${formatDate(sample.observedAt)} · ${sample.errorDelta} erros · ${sample.discardDelta} descartes`}
                                  className="flex min-w-[54px] flex-col items-center rounded bg-muted/40 px-1.5 py-1 text-[10px]"
                                >
                                  <span className="font-semibold text-amber-700">
                                    {sample.errorDelta}
                                  </span>
                                  <span className="text-blue-700">
                                    {sample.discardDelta}
                                  </span>
                                  <span className="text-muted-foreground">
                                    {new Date(
                                      sample.observedAt
                                    ).toLocaleTimeString("pt-BR", {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </span>
                                </div>
                              ))}
                          </div>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Cada bloco mostra novos erros (âmbar) e descartes
                            (azul) por amostra.
                          </p>
                        </div>
                      )}
                      {investigation.neighbors.length > 0 && (
                        <div className="mt-3 rounded-md border border-border/70 p-3">
                          <p className="font-semibold">
                            Comparação com interfaces vizinhas
                          </p>
                          <div className="mt-2 overflow-x-auto">
                            <table className="w-full min-w-[620px] text-xs">
                              <thead className="text-left text-muted-foreground">
                                <tr>
                                  <th className="py-1 pr-3">Interface</th>
                                  <th className="py-1 pr-3">Estado</th>
                                  <th className="py-1 pr-3">Velocidade</th>
                                  <th className="py-1 pr-3">Utilização</th>
                                  <th className="py-1">Erros / descartes</th>
                                </tr>
                              </thead>
                              <tbody>
                                {investigation.neighbors.map(neighbor => (
                                  <tr
                                    key={neighbor.ifIndex}
                                    className="border-t border-border/60"
                                  >
                                    <td className="py-1.5 pr-3 font-medium">
                                      {neighbor.name}{" "}
                                      <span className="text-muted-foreground">
                                        (ifIndex {neighbor.ifIndex})
                                      </span>
                                    </td>
                                    <td className="py-1.5 pr-3">
                                      {neighbor.status ?? "—"}
                                    </td>
                                    <td className="py-1.5 pr-3">
                                      {neighbor.speed === null
                                        ? "—"
                                        : `${neighbor.speed} Mbps`}
                                    </td>
                                    <td className="py-1.5 pr-3">
                                      {neighbor.utilization === null
                                        ? "—"
                                        : `${neighbor.utilization.toFixed(1)}%`}
                                    </td>
                                    <td className="py-1.5">
                                      {neighbor.errorRatePerMinute?.toFixed(
                                        2
                                      ) ?? "0.00"}{" "}
                                      /min ·{" "}
                                      {neighbor.discardRatePerMinute?.toFixed(
                                        2
                                      ) ?? "0.00"}{" "}
                                      /min
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                      <div className="mt-3 grid gap-2 md:grid-cols-2">
                        <div>
                          <p className="font-semibold">
                            Diagnóstico baseado em evidências
                          </p>
                          <p className="mt-1">
                            {investigation.diagnosis.problem}
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            Confiança: {investigation.diagnosis.confidence}
                          </p>
                          <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">
                            {investigation.diagnosis.evidence.map(evidence => (
                              <li key={evidence}>{evidence}</li>
                            ))}
                          </ul>
                          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                            {investigation.diagnosis.recommendations.map(
                              recommendation => (
                                <li key={recommendation}>{recommendation}</li>
                              )
                            )}
                          </ul>
                        </div>
                        <div>
                          <p className="font-semibold">
                            Histórico no intervalo
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            {investigation.history.length} leituras armazenadas
                            · {investigation.trend.length} amostras comparáveis
                            · {investigation.resets.length} possível(is)
                            reset(s) de contador
                          </p>
                          {investigation.topology.length > 0 ? (
                            investigation.topology.map(link => (
                              <p
                                key={`${link.localPort}-${link.remoteSystemName ?? link.remotePortId}`}
                                className="mt-1 text-muted-foreground"
                              >
                                LLDP:{" "}
                                {link.remoteSystemName ??
                                  "vizinho não identificado"}
                                {link.remotePortId
                                  ? ` · porta ${link.remotePortId}`
                                  : ""}
                                {link.remoteManagementAddress
                                  ? ` · ${link.remoteManagementAddress}`
                                  : ""}
                              </p>
                            ))
                          ) : (
                            <p className="mt-1 text-muted-foreground">
                              Nenhuma vizinhança LLDP foi retornada para esta
                              porta.
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div>
              <p className="mb-1.5 font-semibold uppercase tracking-wide text-muted-foreground">
                Histórico de ocorrências
              </p>
              {occurrences.isLoading ? (
                <p className="text-muted-foreground">Carregando…</p>
              ) : (occurrences.data ?? []).length === 0 ? (
                <p className="text-muted-foreground">
                  Nenhuma ocorrência detalhada registrada.
                </p>
              ) : (
                <ul className="space-y-1">
                  {(occurrences.data ?? []).slice(0, 8).map(entry => (
                    <li key={entry.id} className="flex gap-2">
                      <span className="shrink-0 font-mono text-muted-foreground">
                        {formatDate(entry.observedAt)}
                      </span>
                      <span className="min-w-0 break-words text-foreground">
                        {entry.description}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
      {/* Em telas menores os botões descem para a própria linha (embaixo do
          conteúdo, que ganha a largura toda) e ocupam alvos de toque
          maiores; em md+ voltam à coluna direita, como antes. */}
      <div className="flex w-full shrink-0 flex-wrap items-center justify-end gap-1.5 md:w-auto">
        {item.status === "open" && (
          <Button
            size="sm"
            variant="outline"
            className="h-8 flex-1 rounded-lg md:flex-none"
            disabled={busy}
            onClick={onAck}
          >
            Reconhecer
          </Button>
        )}
        {item.status !== "resolved" && (
          <Button
            size="sm"
            variant="outline"
            className="h-8 flex-1 rounded-lg md:flex-none"
            disabled={busy}
            onClick={onResolve}
          >
            Resolver
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="h-8 rounded-lg px-2"
          onClick={onExpand}
          aria-label={expanded ? "Recolher detalhes" : "Ver detalhes"}
        >
          {expanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </Button>
      </div>
    </article>
  );
}

function SummaryCard({
  label,
  value,
  icon: Icon,
  tone,
  pulse = false,
  onClick,
}: {
  label: string;
  value: number;
  icon: typeof AlertTriangle;
  tone: "red" | "amber" | "violet" | "green";
  pulse?: boolean;
  onClick: () => void;
}) {
  const styles = {
    red: {
      box: "border-l-[#e0403f] from-[#fdecec] dark:from-[#431f21]",
      icon: "bg-[#e0403f]",
    },
    amber: {
      box: "border-l-[#e8a317] from-[#fff4dc] dark:from-[#41330f]",
      icon: "bg-[#e8a317]",
    },
    violet: {
      box: "border-l-[#7c5cd6] from-[#f0ebfc] dark:from-[#2a2349]",
      icon: "bg-[#7c5cd6]",
    },
    green: {
      box: "border-l-[#1e9e63] from-[#e6f6ee] dark:from-[#123a2a]",
      icon: "bg-[#1e9e63]",
    },
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-3 rounded-xl border border-l-4 border-border bg-gradient-to-br to-card px-3.5 py-3 text-left shadow-[0_6px_20px_rgba(28,46,49,0.04)] transition hover:shadow-md ${styles.box}`}
    >
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white ${styles.icon} ${pulse ? "bell-shake" : ""}`}
      >
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="text-2xl font-semibold leading-tight tabular-nums text-foreground">
          {value}
        </p>
      </div>
    </button>
  );
}
