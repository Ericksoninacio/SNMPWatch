import ComputerReportDialog from "@/components/ComputerReportDialog";
import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { buildComputerReportMarkdown } from "@/lib/computerReport";
import {
  GROUP_ID_HEADERS,
  METRIC_FIELD_LABELS,
  groupedFieldSuffixes,
  groupMetricsByItem,
  type GroupedItem,
} from "@/lib/metricGroups";
import { trpc } from "@/lib/trpc";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BatteryCharging,
  CheckCircle2,
  CircleAlert,
  CircuitBoard,
  Clock3,
  Cpu,
  Download,
  Eye,
  HardDrive,
  MemoryStick,
  Microchip,
  Monitor,
  FileText,
  Gauge,
  RotateCcw,
  ShieldCheck,
  Thermometer,
  Users,
  Wifi,
  RefreshCw,
} from "lucide-react";
import {
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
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

type HardwareInventory = {
  processors: Array<{
    designation: string | null;
    manufacturer: string | null;
    frequencyMhz: number | null;
    cores: number | null;
    threads: number | null;
    serial: string | null;
  }>;
  memories: Array<{
    designation: string | null;
    manufacturer: string | null;
    type: string | null;
    sizeMb: number | null;
    frequencyMhz: number | null;
    serial: string | null;
    busId: string | null;
  }>;
  disks: Array<{
    designation: string | null;
    manufacturer: string | null;
    interfaceType: string | null;
    capacityGb: number | null;
    rpm: number | null;
    serial: string | null;
  }>;
  motherboards: Array<{
    designation: string | null;
    manufacturer: string | null;
    chipset: string | null;
    serial: string | null;
  }>;
  firmwares: Array<{
    designation: string | null;
    manufacturer: string | null;
    type: string | null;
    version: string | null;
    date: string | null;
    serial: string | null;
  }>;
  graphicCards: Array<{
    designation: string | null;
    manufacturer: string | null;
    chipset: string | null;
    memoryMb: number | null;
  }>;
  batteries: Array<{
    designation: string | null;
    manufacturer: string | null;
    type: string | null;
    serial: string | null;
    designCapacityMwh: number | null;
    realCapacityMwh: number | null;
    healthPercent: number | null;
    manufacturingDate: string | null;
    voltage: number | null;
  }>;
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

type SmartAnalysis = {
  sampleCount: number;
  collection: {
    normalIntervalSeconds: number | null;
    gaps: Array<{ from: string; to: string; intervalSeconds: number }>;
  };
  resources: {
    cpu: NumericStats;
    memory: NumericStats;
    diskUsedPercent: NumericStats;
    peaks: Array<{
      observedAt: string;
      cpu: number | null;
      disk: number | null;
    }>;
  };
  securityFindings: Array<{
    key: string;
    title: string;
    detail: string;
    severity: "warning" | "critical";
  }>;
  configurationChanges: Array<{
    label: string;
    before: unknown;
    after: unknown;
    observedAt: string;
  }>;
  reboots: Array<{ estimatedBootAt: string }>;
  userTimeline: Array<{
    observedAt: string;
    previousUser: string | null;
    currentUser: string | null;
  }>;
};

function metricText(metric?: {
  valueText?: string | null;
  valueNumeric?: number | null;
}) {
  if (!metric) return "—";
  if (metric.valueText) return metric.valueText;
  if (metric.valueNumeric === null || metric.valueNumeric === undefined)
    return "—";
  return metric.valueNumeric.toLocaleString("pt-BR", {
    maximumFractionDigits: 1,
  });
}

function formatUptime(secondsMetric?: Metric, daysMetric?: Metric) {
  const seconds =
    secondsMetric?.valueNumeric ??
    (daysMetric?.valueNumeric !== null && daysMetric?.valueNumeric !== undefined
      ? daysMetric.valueNumeric * 86400
      : null);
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
  const csv = rows
    .map(row => row.map(value => `"${value.replace(/"/g, '""')}"`).join(";"))
    .join("\n");
  const url = URL.createObjectURL(
    new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function snapshotRows(
  snapshots: Array<MetricSnapshot | AuditSnapshot>,
  includeChange = false
) {
  const metricKeys = [
    ...new Set(
      snapshots.flatMap(snapshot =>
        snapshot.snapshot.metrics.map(metric => metric.metricKey)
      )
    ),
  ].sort();
  const computerKeys = [
    ...new Set(
      snapshots.flatMap(snapshot =>
        Object.keys(snapshot.snapshot.computer ?? {})
      )
    ),
  ].sort();
  const headers = [
    "Data",
    ...(includeChange
      ? ["Usuário anterior", "Novo usuário"]
      : ["Usuário atual"]),
    ...computerKeys,
    ...metricKeys,
  ];
  const rows = snapshots.map(snapshot => {
    const computer = snapshot.snapshot.computer ?? {};
    const values = new Map(
      snapshot.snapshot.metrics.map(metric => [
        metric.metricKey,
        metricText(metric),
      ])
    );
    const change =
      "previousUser" in snapshot
        ? [snapshot.previousUser || "", snapshot.newUser || ""]
        : [snapshot.currentUser || ""];
    return [
      formatSnapshotDate(snapshot.observedAt),
      ...change,
      ...computerKeys.map(key => String(computer[key] ?? "")),
      ...metricKeys.map(key => values.get(key) ?? ""),
    ];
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
  programs: "Programas instalados",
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

type ProgramMetric = {
  metricKey: string;
  label?: string | null;
  valueText?: string | null;
};

/**
 * Programas instalados chegam como métricas de texto no formato
 * "Versão: X · Fabricante · Instalado em: data" (uma métrica por programa).
 * Aqui o valor é decomposto para montar a grid Programa | Versão | Fabricante | Instalado em.
 */
function parseProgramDetails(metric: ProgramMetric) {
  const raw = (metric.valueText ?? "").trim();
  const details = { version: "", publisher: "", installDate: "" };
  if (!raw || raw === "N/D") return details;
  for (const part of raw.split(" · ")) {
    const item = part.trim();
    if (!item) continue;
    if (/^Versão:\s*/i.test(item)) {
      details.version = item.replace(/^Versão:\s*/i, "").trim();
    } else if (/^Instalado em:?\s*/i.test(item)) {
      details.installDate = item.replace(/^Instalado em:?\s*/i, "").trim();
    } else if (!details.publisher) {
      details.publisher = item;
    }
  }
  return details;
}

function ProgramsGrid({ metrics }: { metrics: ProgramMetric[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border/70">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border/70 bg-muted/40 text-left">
            <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Programa
            </th>
            <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Versão
            </th>
            <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Fabricante
            </th>
            <th className="px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Instalado em
            </th>
          </tr>
        </thead>
        <tbody>
          {metrics.map(metric => {
            const details = parseProgramDetails(metric);
            return (
              <tr
                key={metric.metricKey}
                className="border-b border-border/40 last:border-0 hover:bg-muted/30"
              >
                <td className="px-4 py-2.5 font-medium text-foreground">
                  {metric.label || metric.metricKey}
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">
                  {details.version || "—"}
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">
                  {details.publisher || "—"}
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">
                  {details.installDate || "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MetricChips({ metrics }: { metrics: Metric[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {metrics.map(metric => (
        <span
          key={`${metric.metricKey}-${metric.label}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/30 px-3 py-1.5 text-xs"
        >
          <span className="text-muted-foreground">
            {metric.label || metric.metricKey}:
          </span>
          <span className="font-mono font-medium text-foreground">
            {metricText(metric)}
            {metric.unit ? ` ${metric.unit}` : ""}
          </span>
        </span>
      ))}
    </div>
  );
}

function GroupedMetricsTable({
  category,
  items,
}: {
  category: string;
  items: GroupedItem[];
}) {
  // União dos campos de todos os itens, na ordem definida da categoria.
  const suffixes = groupedFieldSuffixes(category, items);

  const valueOf = (item: GroupedItem, suffix: string) => {
    const field = item.fields.find(f => f.suffix === suffix);
    if (!field) return "—";
    const text = metricText(field.metric);
    return field.metric.unit ? `${text} ${field.metric.unit}` : text;
  };

  return (
    <div className="overflow-x-auto rounded-xl border border-border/70">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border/70 bg-muted/40 text-left">
            <th className="whitespace-nowrap px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {GROUP_ID_HEADERS[category] ?? "Item"}
            </th>
            {suffixes.map(suffix => (
              <th
                key={suffix}
                className="whitespace-nowrap px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              >
                {METRIC_FIELD_LABELS[suffix] ?? suffix}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map(item => (
            <tr
              key={item.id}
              className="border-b border-border/40 last:border-0 hover:bg-muted/30"
            >
              <td className="whitespace-nowrap px-4 py-2.5 font-medium text-foreground">
                {item.badge}
              </td>
              {suffixes.map(suffix => (
                <td
                  key={suffix}
                  className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted-foreground"
                >
                  {valueOf(item, suffix)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CategoryMetricsBody({
  category,
  metrics,
}: {
  category: string;
  metrics: Metric[];
}) {
  const grouped = useMemo(
    () => groupMetricsByItem(category, metrics),
    [category, metrics]
  );

  if (grouped.items.length === 0) {
    return <MetricChips metrics={metrics} />;
  }

  return (
    <div className="space-y-3">
      {grouped.general.length > 0 ? (
        <MetricChips metrics={grouped.general} />
      ) : null}
      <GroupedMetricsTable category={category} items={grouped.items} />
    </div>
  );
}

function toneFor(value: number | null) {
  if (value === null)
    return {
      color: "#94a3b8",
      text: "text-muted-foreground",
      label: "Sem leitura",
    };
  if (value >= 90)
    return { color: "#dc2626", text: "text-red-600", label: "Crítico" };
  if (value >= 75)
    return { color: "#d97706", text: "text-amber-600", label: "Atenção" };
  return { color: "#0e9f8a", text: "text-emerald-600", label: "Normal" };
}

function ResourceUsageBar({
  icon: Icon,
  title,
  metric,
  detail,
  tone = "text-primary",
}: {
  icon: typeof Cpu;
  title: string;
  metric?: Metric;
  detail: string;
  tone?: string;
}) {
  const value = percentValue(metric);
  const state = toneFor(value);
  const display =
    value === null
      ? "—"
      : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

  return (
    <Card className="rounded-2xl border-border/70 shadow-sm">
      <CardContent className="p-5">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 ${tone}`}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">{title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
            </div>
          </div>
          <span
            className={`font-mono text-xl font-semibold tracking-tight ${state.text}`}
          >
            {display}
          </span>
        </div>
        <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <span>Uso do recurso</span>
          <span>{state.label}</span>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${value ?? 0}%`,
              background: `linear-gradient(90deg, ${state.color}99, ${state.color})`,
            }}
          />
        </div>
        <div className="mt-3 flex justify-between text-xs text-muted-foreground">
          <span>0%</span>
          <span>Atualizado pelo agente Windows</span>
          <span>100%</span>
        </div>
      </CardContent>
    </Card>
  );
}

type NumericStats = {
  min: number | null;
  max: number | null;
  average: number | null;
  samples: number;
};

function formatPercent(value: number | null) {
  return value === null
    ? "—"
    : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

function formatSeconds(value: number) {
  const minutes = Math.round(value / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

function ReportStat({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Activity;
  label: string;
  value: number;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="h-4 w-4 text-primary" />
        {label}
      </div>
      <p className="mt-1 text-xl font-semibold">{value}</p>
    </div>
  );
}

function ReportSection({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: ReactNode;
}) {
  const hasContent = Array.isArray(children)
    ? children.length > 0
    : Boolean(children);
  return (
    <section className="rounded-xl border border-border/70 p-4">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {hasContent ? (
        children
      ) : (
        <p className="text-xs text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

function ResourceSummary({
  label,
  stats,
  unit = "%",
}: {
  label: string;
  stats: NumericStats;
  unit?: string;
}) {
  const format = (value: number | null) =>
    value === null
      ? "—"
      : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${unit}`;
  return (
    <div className="flex items-center justify-between gap-3 border-b border-muted/60 py-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">
        mín {format(stats.min)} · máx {format(stats.max)} · média{" "}
        {format(stats.average)}
      </span>
    </div>
  );
}

function trendMetric(snapshot: MetricSnapshot | AuditSnapshot, key: string) {
  return (
    snapshot.snapshot.metrics.find(metric => metric.metricKey === key)
      ?.valueNumeric ?? null
  );
}

type TrendSeries = {
  key: string;
  label: string;
  color: string;
  averageKey: "cpu" | "memory" | "disk";
};

type TrendAverages = {
  cpu: number | null;
  memory: number | null;
  disk: number | null;
};

type TrendPoint = { index: number; value: number };

function formatTrendTime(value: Date | string, withSeconds: boolean) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString(
    "pt-BR",
    withSeconds
      ? { hour: "2-digit", minute: "2-digit", second: "2-digit" }
      : { hour: "2-digit", minute: "2-digit" }
  );
}

function TrendChart({
  snapshots,
  averages,
}: {
  snapshots: MetricSnapshot[];
  averages: TrendAverages;
}) {
  const [hover, setHover] = useState<{ index: number; xPct: number } | null>(
    null
  );
  const ordered = [...snapshots].reverse().slice(-96);
  const series: TrendSeries[] = [
    {
      key: "cpu_usage_percent",
      label: "CPU",
      color: "#0e9f8a",
      averageKey: "cpu",
    },
    {
      key: "memory_used_percent",
      label: "RAM",
      color: "#7c3aed",
      averageKey: "memory",
    },
    {
      key: "disk_C_used_percent",
      label: "Disco C:",
      color: "#d97706",
      averageKey: "disk",
    },
  ];
  const width = 720;
  const height = 216;
  const margin = { top: 12, right: 10, bottom: 28, left: 38 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const count = ordered.length;

  const xAt = (index: number) =>
    margin.left +
    (count <= 1 ? plotWidth / 2 : (index / (count - 1)) * plotWidth);
  const yAt = (value: number) =>
    margin.top + (1 - Math.max(0, Math.min(100, value)) / 100) * plotHeight;

  const seriesData = series.map(item => ({
    ...item,
    points: ordered
      .map((snapshot, index) => {
        const value = trendMetric(snapshot, item.key);
        return value === null ? null : { index, value };
      })
      .filter((point): point is TrendPoint => Boolean(point)),
  }));

  // Segmentos sólidos ligam leituras consecutivas; lacunas (leituras sem
  // valor) viram tracejado discreto, tornando a ausência explícita.
  const segmentsOf = (points: TrendPoint[]) => {
    const solid: string[] = [];
    const dashed: string[] = [];
    for (let i = 1; i < points.length; i += 1) {
      const previous = points[i - 1];
      const current = points[i];
      const pair = `${xAt(previous.index)},${yAt(previous.value)} ${xAt(current.index)},${yAt(current.value)}`;
      if (current.index - previous.index === 1) solid.push(pair);
      else dashed.push(pair);
    }
    return { solid: solid.join(" "), dashed: dashed.join(" ") };
  };

  const gridValues = [0, 25, 50, 75, 100];
  const labelStep = Math.max(1, Math.ceil(count / 6));
  const labelIndices: number[] = [];
  for (let i = 0; i < count; i += labelStep) labelIndices.push(i);
  if (count > 0 && labelIndices[labelIndices.length - 1] !== count - 1)
    labelIndices.push(count - 1);

  const handleMove = (event: ReactMouseEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(
      1,
      Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width))
    );
    const index = Math.min(count - 1, Math.round(ratio * (count - 1)));
    setHover({ index, xPct: (xAt(index) / width) * 100 });
  };

  const hovered = hover && ordered[hover.index] ? ordered[hover.index] : null;

  return (
    <div className="relative rounded-xl border border-border/70 bg-muted/10 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">
            Uso dos recursos ao longo do tempo
          </p>
          <p className="text-xs text-muted-foreground">
            Últimas {count} leituras · escala de 0 a 100%
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-[11px]">
          {seriesData.map(item => (
            <span key={item.key} className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.label} ({formatPercent(averages[item.averageKey])})
            </span>
          ))}
        </div>
      </div>
      {count < 2 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          Aguardando leituras suficientes para desenhar a tendência.
        </p>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-52 w-full overflow-visible"
            role="img"
            aria-label="Gráfico temporal de CPU, memória e disco"
          >
            {gridValues.map(value => (
              <g key={`grid-${value}`}>
                <line
                  x1={margin.left}
                  x2={width - margin.right}
                  y1={yAt(value)}
                  y2={yAt(value)}
                  stroke="currentColor"
                  strokeDasharray={value === 0 ? undefined : "3 5"}
                  className={value === 0 ? "text-border" : "text-border/50"}
                />
                <text
                  x={margin.left - 6}
                  y={yAt(value) + 3}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px]"
                >
                  {value}%
                </text>
              </g>
            ))}
            {labelIndices.map(index => (
              <text
                key={`x-${index}`}
                x={xAt(index)}
                y={height - 8}
                textAnchor={
                  index === 0 ? "start" : index === count - 1 ? "end" : "middle"
                }
                className="fill-muted-foreground text-[10px]"
              >
                {formatTrendTime(ordered[index].observedAt, false)}
              </text>
            ))}
            {seriesData.map(item => {
              const segments = segmentsOf(item.points);
              return (
                <g key={item.key}>
                  {segments.dashed ? (
                    <polyline
                      fill="none"
                      stroke={item.color}
                      strokeOpacity="0.4"
                      strokeWidth="1.6"
                      strokeDasharray="4 5"
                      points={segments.dashed}
                    />
                  ) : null}
                  {segments.solid ? (
                    <polyline
                      fill="none"
                      stroke={item.color}
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={segments.solid}
                    />
                  ) : null}
                  {item.points.map(point => (
                    <circle
                      key={`${item.key}-${point.index}`}
                      cx={xAt(point.index)}
                      cy={yAt(point.value)}
                      r="2.2"
                      fill={item.color}
                    />
                  ))}
                </g>
              );
            })}
            {hover && hovered ? (
              <line
                x1={xAt(hover.index)}
                x2={xAt(hover.index)}
                y1={margin.top}
                y2={height - margin.bottom}
                stroke="currentColor"
                className="text-border"
              />
            ) : null}
            <rect
              x={margin.left}
              y={margin.top}
              width={plotWidth}
              height={plotHeight}
              fill="transparent"
              onMouseMove={handleMove}
              onMouseLeave={() => setHover(null)}
            />
          </svg>
          {hover && hovered ? (
            <div
              className="pointer-events-none absolute top-2 z-10 min-w-40 -translate-x-1/2 rounded-lg border border-border/70 bg-card/95 px-3 py-2 text-[11px] shadow-lg"
              style={{ left: `${Math.min(86, Math.max(14, hover.xPct))}%` }}
            >
              <p className="font-semibold text-foreground">
                {formatTrendTime(hovered.observedAt, true)} ·{" "}
                {hovered.currentUser || "Sem usuário"}
              </p>
              {seriesData.map(item => {
                const value = trendMetric(hovered, item.key);
                return (
                  <p
                    key={item.key}
                    className="mt-0.5 flex items-center gap-1.5"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-muted-foreground">
                      {item.label.replace(/:$/, "")}:
                    </span>
                    <span className="font-mono text-foreground">
                      {value === null ? "Sem leitura" : formatPercent(value)}
                    </span>
                  </p>
                );
              })}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function SmartKpi({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "amber" | "green" | "blue";
}) {
  // Modo claro mantém as cores semânticas suaves; modo escuro usa superfície
  // escura harmonizada ao tema, com ponto colorido preservando o sinal.
  const colors = {
    amber: {
      card: "border-amber-200 bg-amber-50 text-amber-800 dark:border-teal-500/20 dark:bg-slate-900/75",
      dot: "bg-amber-500 dark:bg-amber-400",
    },
    green: {
      card: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-teal-500/20 dark:bg-slate-900/75",
      dot: "bg-emerald-500 dark:bg-emerald-400",
    },
    blue: {
      card: "border-sky-200 bg-sky-50 text-sky-800 dark:border-teal-500/20 dark:bg-slate-900/75",
      dot: "bg-sky-500 dark:bg-sky-400",
    },
  }[tone];
  return (
    <div className={`rounded-xl border p-3 ${colors.card}`}>
      <p className="flex items-center gap-1.5 text-[11px] font-medium opacity-75 dark:opacity-100 dark:text-slate-400">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${colors.dot}`} />
        {label}
      </p>
      <p className="mt-1 font-mono text-lg font-semibold dark:text-slate-100">
        {value}
      </p>
    </div>
  );
}

function SmartComputerReport({
  analysis,
  snapshots,
  audits,
}: {
  analysis?: SmartAnalysis;
  snapshots: MetricSnapshot[];
  audits: AuditSnapshot[];
}) {
  if (!analysis) return null;
  const critical =
    analysis.securityFindings.some(item => item.severity === "critical") ||
    (analysis.resources.diskUsedPercent.max ?? 0) >= 90;
  const attention =
    !critical &&
    (analysis.securityFindings.length > 0 ||
      analysis.resources.peaks.length > 0 ||
      (analysis.resources.diskUsedPercent.max ?? 0) >= 80);
  const state = critical
    ? {
        label: "Risco elevado",
        tone: "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-950/50 dark:text-red-300",
        dot: "bg-red-500",
      }
    : attention
      ? {
          label: "Requer atenção",
          tone: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-300",
          dot: "bg-amber-500",
        }
      : {
          label: "Operação estável",
          tone: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300",
          dot: "bg-emerald-500",
        };
  const findings = analysis.securityFindings.slice(0, 4);
  const insights = [
    (analysis.resources.diskUsedPercent.average ?? 0) >= 80
      ? `Disco C: permanece em ${formatPercent(analysis.resources.diskUsedPercent.average)} de uso médio; não é um pico isolado.`
      : null,
    analysis.resources.peaks.length
      ? `${analysis.resources.peaks.length} leitura(s) atingiram CPU ou disco ≥ 80%; verifique os horários no gráfico.`
      : null,
    analysis.collection.gaps.length
      ? `${analysis.collection.gaps.length} lacuna(s) de coleta acima do intervalo normal foram encontradas.`
      : null,
    analysis.reboots.length
      ? `${analysis.reboots.length} reinicialização(ões) foram estimadas pela queda do uptime.`
      : null,
  ].filter((item): item is string => Boolean(item));
  return (
    <Card className="mb-6 overflow-hidden rounded-2xl border-border/70 shadow-sm">
      <CardHeader className="border-b border-muted bg-gradient-to-r from-primary/[0.07] via-card to-card px-6 py-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Gauge className="h-5 w-5 text-primary" />
              Relatório inteligente
            </CardTitle>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
              Resumo visual calculado a partir de {analysis.sampleCount}{" "}
              snapshots e {audits.length} eventos de auditoria. O histórico
              original permanece preservado.
            </p>
          </div>
          <Badge variant="outline" className={`w-fit gap-2 ${state.tone}`}>
            <span className={`h-2 w-2 rounded-full ${state.dot}`} />
            {state.label}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 p-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <SmartKpi
            label="CPU média / pico"
            value={`${formatPercent(analysis.resources.cpu.average)} / ${formatPercent(analysis.resources.cpu.max)}`}
            tone={
              analysis.resources.cpu.max !== null &&
              analysis.resources.cpu.max >= 80
                ? "amber"
                : "green"
            }
          />
          <SmartKpi
            label="RAM média / pico"
            value={`${formatPercent(analysis.resources.memory.average)} / ${formatPercent(analysis.resources.memory.max)}`}
            tone="green"
          />
          <SmartKpi
            label="Disco C: médio"
            value={formatPercent(analysis.resources.diskUsedPercent.average)}
            tone={
              analysis.resources.diskUsedPercent.average !== null &&
              analysis.resources.diskUsedPercent.average >= 80
                ? "amber"
                : "green"
            }
          />
          <SmartKpi
            label="Intervalo normal"
            value={
              analysis.collection.normalIntervalSeconds
                ? `${Math.round(analysis.collection.normalIntervalSeconds / 60)} min`
                : "—"
            }
            tone="blue"
          />
          <SmartKpi
            label="Trocas de usuário"
            value={String(analysis.userTimeline.length)}
            tone="blue"
          />
        </div>
        <TrendChart
          snapshots={snapshots}
          averages={{
            cpu: analysis.resources.cpu.average,
            memory: analysis.resources.memory.average,
            disk: analysis.resources.diskUsedPercent.average,
          }}
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-border/70 p-4">
            <h3 className="mb-3 text-sm font-semibold">
              Leituras inteligentes
            </h3>
            {insights.length ? (
              <div className="space-y-2">
                {insights.map(item => (
                  <div key={item} className="flex gap-2 text-xs">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Nenhum padrão de atenção identificado no período.
              </p>
            )}
          </section>
          <section className="rounded-xl border border-border/70 p-4">
            <h3 className="mb-3 text-sm font-semibold">
              Segurança e estabilidade
            </h3>
            {findings.length ? (
              <div className="space-y-2">
                {findings.map(item => (
                  <div key={item.key} className="flex gap-2 text-xs">
                    <AlertTriangle
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${item.severity === "critical" ? "text-red-600" : "text-amber-600"}`}
                    />
                    <span>
                      <b>{item.title}</b>
                      <br />
                      <span className="text-muted-foreground">
                        {item.detail}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Nenhum ponto de atenção de segurança detectado.
              </p>
            )}
          </section>
        </div>
        {audits.length > 0 && (
          <section className="rounded-xl border border-border/70 p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">
                Correlação com auditoria de usuários
              </h3>
              <Badge variant="outline">{audits.length} eventos</Badge>
            </div>
            <div className="grid gap-2 md:grid-cols-3">
              {audits.slice(0, 6).map(audit => (
                <div
                  key={audit.id}
                  className="rounded-lg bg-muted/30 p-3 text-xs"
                >
                  <p className="font-medium">
                    {audit.previousUser || "Sem usuário"} →{" "}
                    {audit.newUser || "Sem usuário"}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {formatSnapshotDate(audit.observedAt)} · CPU{" "}
                    {formatPercent(trendMetric(audit, "cpu_usage_percent"))} ·
                    disco{" "}
                    {formatPercent(trendMetric(audit, "disk_C_used_percent"))}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}
      </CardContent>
    </Card>
  );
}

function AuditSnapshotDialog({
  audit,
  onOpenChange,
}: {
  audit: AuditSnapshot | null;
  onOpenChange: (open: boolean) => void;
}) {
  const metrics = audit
    ? [...audit.snapshot.metrics].sort((left, right) => {
        const leftIndex = metricCategoryOrder.indexOf(left.category);
        const rightIndex = metricCategoryOrder.indexOf(right.category);
        return (
          (leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex) -
            (rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex) ||
          left.category.localeCompare(right.category) ||
          left.metricKey.localeCompare(right.metricKey)
        );
      })
    : [];
  const computerEntries = audit
    ? Object.entries(audit.snapshot.computer ?? {})
    : [];
  const highlight = audit
    ? [
        {
          label: "CPU",
          metric: metrics.find(
            metric => metric.metricKey === "cpu_usage_percent"
          ),
        },
        {
          label: "RAM",
          metric: metrics.find(
            metric => metric.metricKey === "memory_used_percent"
          ),
        },
        {
          label: "Disco C:",
          metric: metrics.find(
            metric => metric.metricKey === "disk_C_used_percent"
          ),
        },
        {
          label: "Tempo ligado",
          metric: metrics.find(metric => metric.metricKey === "uptime_seconds"),
        },
      ]
    : [];
  return (
    <Dialog open={Boolean(audit)} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] w-[calc(100%-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 border-b border-border/70 px-6 py-5">
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Eye className="h-5 w-5 text-primary" />
            Snapshot completo da coleta
          </DialogTitle>
          <DialogDescription>
            {audit ? (
              <>
                {audit.previousUser || "Sem usuário"} →{" "}
                <b>{audit.newUser || "Sem usuário"}</b> ·{" "}
                {formatSnapshotDate(audit.observedAt)}
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        {audit && (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid gap-3 sm:grid-cols-4">
              {highlight.map(item => (
                <div
                  key={item.label}
                  className="rounded-xl border border-border/70 bg-muted/20 p-3"
                >
                  <p className="text-[11px] text-muted-foreground">
                    {item.label}
                  </p>
                  <p className="mt-1 font-mono text-sm font-semibold">
                    {metricText(item.metric)}
                  </p>
                </div>
              ))}
            </div>
            {computerEntries.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-semibold">
                  Dados do computador
                </h3>
                <div className="overflow-x-auto rounded-xl border border-border/70">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/30 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Campo</th>
                        <th className="px-3 py-2 font-medium">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {computerEntries.map(([key, value]) => (
                        <tr key={key} className="border-t border-border/50">
                          <td className="px-3 py-2 font-mono text-muted-foreground">
                            {key}
                          </td>
                          <td className="px-3 py-2">{String(value ?? "—")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            <section>
              <h3 className="mb-2 text-sm font-semibold">
                Métricas coletadas ({metrics.length})
              </h3>
              <div className="overflow-x-auto rounded-xl border border-border/70">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/30 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Categoria</th>
                      <th className="px-3 py-2 font-medium">Métrica</th>
                      <th className="px-3 py-2 font-medium">Chave</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Valor
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {metrics.map(metric => (
                      <tr
                        key={`${metric.category}-${metric.metricKey}`}
                        className="border-t border-border/50 align-top"
                      >
                        <td className="px-3 py-2 text-muted-foreground">
                          {metricCategoryLabels[metric.category] ||
                            metric.category}
                        </td>
                        <td className="px-3 py-2">
                          {metric.label || metric.metricKey}
                        </td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">
                          {metric.metricKey}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {metricText(metric)}
                          {metric.unit ? ` ${metric.unit}` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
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

function formatHardwareNumber(value: number | null) {
  if (value === null || value === undefined) return null;
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
}

function formatHardwareMhz(value: number | null) {
  if (value === null) return null;
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} MHz`;
}

function formatHardwareGhz(value: number | null) {
  if (value === null) return null;
  if (value >= 1000)
    return `${(value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} GHz`;
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} MHz`;
}

function formatHardwareMemory(value: number | null) {
  if (value === null) return null;
  if (value >= 1024)
    return `${(value / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB`;
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} MB`;
}

function formatHardwareCapacity(value: number | null) {
  if (value === null) return null;
  if (value >= 1024)
    return `${(value / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} TB`;
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB`;
}

function formatHardwareMwh(value: number | null) {
  if (value === null) return null;
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mWh`;
}

function formatHardwareDate(value: string | null) {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function joinHardwareParts(...parts: Array<string | null | undefined>) {
  return parts.filter(Boolean).join(" · ");
}

function HardwareField({
  label,
  value,
}: {
  label: string;
  value: string | null;
}) {
  if (!value) return null;
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="text-right font-medium text-foreground">{value}</span>
    </div>
  );
}

function HardwareCard({
  icon,
  title,
  countLabel,
  emptyLabel,
  isEmpty,
  className = "",
  children,
}: {
  icon: ReactNode;
  title: string;
  countLabel?: string;
  emptyLabel: string;
  isEmpty: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`rounded-xl border border-border/70 bg-muted/20 p-5 ${className}`}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            {icon}
          </span>
          {title}
        </h3>
        {countLabel ? (
          <span className="rounded-full border border-border/60 bg-background/60 px-2.5 py-0.5 text-[11px] text-muted-foreground">
            {countLabel}
          </span>
        ) : null}
      </div>
      <div className="mt-4 space-y-3 text-sm">
        {isEmpty ? (
          <p className="text-xs text-muted-foreground">{emptyLabel}</p>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

function GlpiHardwarePanel({
  hardware,
  loading,
}: {
  hardware: HardwareInventory | null;
  loading: boolean;
}) {
  const memoryTotalMb =
    hardware?.memories.reduce(
      (total, memory) => total + (memory.sizeMb ?? 0),
      0
    ) ?? 0;

  return (
    <Card className="rounded-2xl border-border/70 shadow-sm">
      <CardHeader className="border-b border-muted px-6 py-5">
        <CardTitle className="flex items-center gap-2 text-lg">
          <CircuitBoard className="h-5 w-5 text-primary" />
          Hardware (inventário GLPI)
        </CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">
          Processador, memória, disco, placa-mãe, BIOS, placa de vídeo e bateria
          importados do GLPI.
        </p>
      </CardHeader>
      <CardContent className="p-6">
        {loading ? (
          <p className="text-sm text-muted-foreground">
            Carregando hardware do GLPI…
          </p>
        ) : !hardware ? (
          <div className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
            Nenhum componente de hardware sincronizado do GLPI para este
            computador. Use “Sincronizar GLPI” para atualizar o inventário.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <HardwareCard
              icon={<Cpu className="h-4 w-4" />}
              title="Processador"
              countLabel={
                hardware.processors.length > 1
                  ? `${hardware.processors.length} itens`
                  : undefined
              }
              emptyLabel="Processador não informado pelo GLPI."
              isEmpty={hardware.processors.length === 0}
            >
              {hardware.processors.map((processor, index) => (
                <div
                  key={index}
                  className={
                    index > 0 ? "border-t border-border/60 pt-3" : undefined
                  }
                >
                  <p className="font-medium text-foreground">
                    {processor.designation || "Processador sem descrição"}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    <HardwareField
                      label="Fabricante"
                      value={processor.manufacturer}
                    />
                    <HardwareField
                      label="Frequência"
                      value={formatHardwareGhz(processor.frequencyMhz)}
                    />
                    <HardwareField
                      label="Núcleos / threads"
                      value={
                        processor.cores || processor.threads
                          ? `${processor.cores ?? "—"} núcleos · ${processor.threads ?? "—"} threads`
                          : null
                      }
                    />
                    <HardwareField label="Serial" value={processor.serial} />
                  </div>
                </div>
              ))}
            </HardwareCard>

            <HardwareCard
              icon={<MemoryStick className="h-4 w-4" />}
              title="Memória"
              countLabel={
                hardware.memories.length > 0
                  ? `${hardware.memories.length} ${hardware.memories.length === 1 ? "módulo" : "módulos"}`
                  : undefined
              }
              emptyLabel="Memória não informada pelo GLPI."
              isEmpty={hardware.memories.length === 0}
            >
              {memoryTotalMb > 0 && (
                <p className="font-medium text-foreground">
                  {formatHardwareMemory(memoryTotalMb)} instalados
                </p>
              )}
              {hardware.memories.map((memory, index) => (
                <div
                  key={index}
                  className={
                    index > 0 || memoryTotalMb > 0
                      ? "border-t border-border/60 pt-3"
                      : undefined
                  }
                >
                  <p className="font-medium text-foreground">
                    {joinHardwareParts(
                      formatHardwareMemory(memory.sizeMb),
                      memory.type
                    ) || `Módulo ${index + 1}`}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    <HardwareField
                      label="Fabricante"
                      value={memory.manufacturer}
                    />
                    <HardwareField
                      label="Frequência"
                      value={formatHardwareMhz(memory.frequencyMhz)}
                    />
                    <HardwareField
                      label="Designação"
                      value={memory.designation}
                    />
                    <HardwareField label="Serial" value={memory.serial} />
                    <HardwareField
                      label="Banco"
                      value={memory.busId ? `#${memory.busId}` : null}
                    />
                  </div>
                </div>
              ))}
            </HardwareCard>

            <HardwareCard
              icon={<HardDrive className="h-4 w-4" />}
              title="Armazenamento"
              countLabel={
                hardware.disks.length > 1
                  ? `${hardware.disks.length} discos`
                  : undefined
              }
              emptyLabel="Disco não informado pelo GLPI."
              isEmpty={hardware.disks.length === 0}
            >
              {hardware.disks.map((disk, index) => (
                <div
                  key={index}
                  className={
                    index > 0 ? "border-t border-border/60 pt-3" : undefined
                  }
                >
                  <p className="font-medium text-foreground">
                    {disk.designation || `Disco ${index + 1}`}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    <HardwareField
                      label="Capacidade"
                      value={formatHardwareCapacity(disk.capacityGb)}
                    />
                    <HardwareField
                      label="Interface"
                      value={disk.interfaceType}
                    />
                    <HardwareField
                      label="Fabricante"
                      value={disk.manufacturer}
                    />
                    <HardwareField
                      label="Rotação"
                      value={
                        disk.rpm
                          ? `${formatHardwareNumber(disk.rpm)} RPM`
                          : null
                      }
                    />
                    <HardwareField label="Serial" value={disk.serial} />
                  </div>
                </div>
              ))}
            </HardwareCard>

            <HardwareCard
              icon={<CircuitBoard className="h-4 w-4" />}
              title="Placa-mãe"
              emptyLabel="Placa-mãe não informada pelo GLPI."
              isEmpty={hardware.motherboards.length === 0}
            >
              {hardware.motherboards.map((board, index) => (
                <div
                  key={index}
                  className={
                    index > 0 ? "border-t border-border/60 pt-3" : undefined
                  }
                >
                  <p className="font-medium text-foreground">
                    {board.designation || "Placa-mãe"}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    <HardwareField
                      label="Fabricante"
                      value={board.manufacturer}
                    />
                    <HardwareField label="Chipset" value={board.chipset} />
                    <HardwareField label="Serial" value={board.serial} />
                  </div>
                </div>
              ))}
            </HardwareCard>

            <HardwareCard
              icon={<Microchip className="h-4 w-4" />}
              title="BIOS / Firmware"
              emptyLabel="BIOS/firmware não informado pelo GLPI."
              isEmpty={hardware.firmwares.length === 0}
            >
              {hardware.firmwares.map((firmware, index) => (
                <div
                  key={index}
                  className={
                    index > 0 ? "border-t border-border/60 pt-3" : undefined
                  }
                >
                  <p className="font-medium text-foreground">
                    {joinHardwareParts(
                      firmware.type,
                      firmware.designation
                    ) || "Firmware"}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    <HardwareField label="Versão" value={firmware.version} />
                    <HardwareField
                      label="Data"
                      value={formatHardwareDate(firmware.date)}
                    />
                    <HardwareField
                      label="Fabricante"
                      value={firmware.manufacturer}
                    />
                    <HardwareField label="Serial" value={firmware.serial} />
                  </div>
                </div>
              ))}
            </HardwareCard>

            <HardwareCard
              icon={<Monitor className="h-4 w-4" />}
              title="Placa de vídeo"
              emptyLabel="Placa de vídeo não informada pelo GLPI."
              isEmpty={hardware.graphicCards.length === 0}
            >
              {hardware.graphicCards.map((card, index) => (
                <div
                  key={index}
                  className={
                    index > 0 ? "border-t border-border/60 pt-3" : undefined
                  }
                >
                  <p className="font-medium text-foreground">
                    {card.designation || "Placa de vídeo"}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    <HardwareField
                      label="Fabricante"
                      value={card.manufacturer}
                    />
                    <HardwareField label="Chipset" value={card.chipset} />
                    <HardwareField
                      label="Memória"
                      value={formatHardwareMemory(card.memoryMb)}
                    />
                  </div>
                </div>
              ))}
            </HardwareCard>

            <HardwareCard
              className="lg:col-span-2"
              icon={<BatteryCharging className="h-4 w-4" />}
              title="Bateria"
              countLabel={
                hardware.batteries.length > 0
                  ? `${hardware.batteries.length} ${hardware.batteries.length === 1 ? "bateria" : "baterias"}`
                  : undefined
              }
              emptyLabel="Bateria não informada pelo GLPI."
              isEmpty={hardware.batteries.length === 0}
            >
              {hardware.batteries.map((battery, index) => (
                <div
                  key={index}
                  className={
                    index > 0 ? "border-t border-border/60 pt-4" : undefined
                  }
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium text-foreground">
                      {battery.designation || `Bateria ${index + 1}`}
                    </p>
                    {battery.manufacturer && (
                      <span className="text-xs text-muted-foreground">
                        {battery.manufacturer}
                      </span>
                    )}
                  </div>
                  {battery.healthPercent !== null && (
                    <div className="mt-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                          Saúde da bateria
                        </span>
                        <span className="font-semibold text-foreground">
                          {battery.healthPercent}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className={`h-full rounded-full ${
                            battery.healthPercent >= 80
                              ? "bg-emerald-500"
                              : battery.healthPercent >= 50
                                ? "bg-amber-500"
                                : "bg-rose-500"
                          }`}
                          style={{
                            width: `${Math.min(100, Math.max(0, battery.healthPercent))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                  <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                    <HardwareField label="Tipo" value={battery.type} />
                    <HardwareField
                      label="Capacidade original"
                      value={formatHardwareMwh(battery.designCapacityMwh)}
                    />
                    <HardwareField
                      label="Capacidade real"
                      value={formatHardwareMwh(battery.realCapacityMwh)}
                    />
                    <HardwareField
                      label="Tensão"
                      value={
                        battery.voltage
                          ? `${battery.voltage.toLocaleString("pt-BR")} mV`
                          : null
                      }
                    />
                    <HardwareField label="Serial" value={battery.serial} />
                    <HardwareField
                      label="Fabricação"
                      value={formatHardwareDate(battery.manufacturingDate)}
                    />
                  </div>
                </div>
              ))}
            </HardwareCard>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function WindowsComputerDetail() {
  const [, params] = useRoute("/computadores/:id");
  const [, setLocation] = useLocation();
  const deviceId = Number(params?.id);
  const devicesQuery = trpc.devices.list.useQuery(undefined, {
    refetchInterval: 30_000,
  });
  const device = devicesQuery.data?.find(item => item.id === deviceId);
  const queryEnabled = Number.isInteger(deviceId) && deviceId > 0;
  const metricsQuery = trpc.devices.metrics.useQuery(
    { deviceId },
    { enabled: queryEnabled, refetchInterval: 30_000 }
  );
  const hardwareQuery = trpc.devices.hardware.useQuery(
    { deviceId },
    { enabled: queryEnabled, refetchInterval: 60_000 }
  );
  const historyQuery = trpc.devices.history.useQuery(
    { deviceId, limit: 288 },
    { enabled: queryEnabled, refetchInterval: 30_000 }
  );
  const auditQuery = trpc.devices.audit.useQuery(
    { deviceId, limit: 100 },
    { enabled: queryEnabled, refetchInterval: 30_000 }
  );
  const analysisQuery = trpc.devices.analysis.useQuery(
    { deviceId, limit: 1000 },
    { enabled: queryEnabled, refetchInterval: 30_000 }
  );
  const metrics = (metricsQuery.data ?? []) as Metric[];
  const snapshots = (historyQuery.data ?? []) as MetricSnapshot[];
  const audits = (auditQuery.data ?? []) as AuditSnapshot[];
  const [reportOpen, setReportOpen] = useState(false);
  const [selectedAudit, setSelectedAudit] = useState<AuditSnapshot | null>(
    null
  );
  const reportInput = useMemo(
    () =>
      device
        ? {
            device,
            analysis: analysisQuery.data,
            snapshots,
            audits,
          }
        : null,
    [device, analysisQuery.data, snapshots, audits]
  );
  // Versão completa para o assistente (instruções, chaves e dicionário) e
  // versão resumida para a aba "Visualização" (leitura humana).
  const assistantReport = useMemo(
    () => (reportInput ? buildComputerReportMarkdown(reportInput) : ""),
    [reportInput]
  );
  const humanReport = useMemo(
    () =>
      reportInput ? buildComputerReportMarkdown(reportInput, "humano") : "",
    [reportInput]
  );
  const refreshAll = () => {
    void Promise.all([
      devicesQuery.refetch(),
      metricsQuery.refetch(),
      hardwareQuery.refetch(),
      historyQuery.refetch(),
      auditQuery.refetch(),
      analysisQuery.refetch(),
    ]);
  };
  const metricByKey = useMemo(
    () => new Map(metrics.map(metric => [metric.metricKey, metric])),
    [metrics]
  );
  const cpu = metricValue(
    metricByKey,
    "cpu_usage_percent",
    "cpu_usage",
    "cpu_utilization"
  );
  const memory = metricValue(
    metricByKey,
    "memory_used_percent",
    "memory_usage",
    "memory_utilization"
  );
  const disk = metricValue(
    metricByKey,
    "disk_C_used_percent",
    "disk_usage",
    "storage_utilization"
  );
  const diskFree = metricByKey.get("disk_C_free_gb");
  const diskTotal = metricByKey.get("disk_C_total_gb");
  const temperature = metricValue(
    metricByKey,
    "cpu_temperature",
    "temperature"
  );
  const networkType = metricByKey.get("network_connection_type");
  const networkIp = metricByKey.get("network_active_ip");
  const smart = metrics.find(
    metric =>
      metric.category === "storage" && metric.metricKey.endsWith("_health")
  );
  const uptimeSeconds = metricByKey.get("uptime_seconds");
  const uptimeDays = metricByKey.get("uptime_days");
  const tpm = metricByKey.get("tpm_status");
  const secureBoot = metricByKey.get("secure_boot");
  const bitlocker = metricByKey.get("bitlocker_status");
  const defender = metricByKey.get("defender_status");
  const firewall = metricByKey.get("firewall_status");
  const currentInteractiveUser = metricByKey.get("current_interactive_user");
  const lastInteractiveUser = metricByKey.get("last_interactive_user");
  const additionalMetrics = metrics.filter(
    metric =>
      ![
        "cpu_usage_percent",
        "cpu_name",
        "memory_used_percent",
        "memory_total_gb",
        "memory_available_gb",
        "disk_C_used_percent",
        "disk_C_free_gb",
        "disk_C_total_gb",
        "uptime_seconds",
        "uptime_days",
        "process_count",
        "os_caption",
        "os_version",
        "computer_manufacturer",
        "computer_model",
        "computer_serial",
        "current_interactive_user",
        "last_interactive_user",
        "tpm_status",
        "secure_boot",
        "bitlocker_status",
        "bitlocker_protection",
        "defender_status",
        "firewall_status",
      ].includes(metric.metricKey)
  );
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
      return (
        (leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex) -
          (rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex) ||
        left.localeCompare(right)
      );
    });
  }, [additionalMetrics]);
  const hasAgentData = metrics.length > 0;
  const hasAgentContact = Boolean(device?.agentLastSeenAt);
  const statusLabel =
    hasAgentContact && device?.status === "online"
      ? "Online"
      : "Aguardando agente";

  if (devicesQuery.isLoading)
    return (
      <DashboardLayout>
        <div className="rounded-2xl border border-border bg-card p-[var(--card-padding)] text-sm text-muted-foreground">
          Carregando computador…
        </div>
      </DashboardLayout>
    );
  if (!device || device.source !== "glpi")
    return (
      <DashboardLayout>
        <div className="rounded-2xl border border-border bg-card p-[var(--card-padding)]">
          <p className="text-sm text-muted-foreground">
            Computador não encontrado.
          </p>
          <Button
            className="mt-5 h-10 rounded-xl bg-primary px-4 font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
            onClick={() => setLocation("/computadores")}
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Voltar para Computadores
          </Button>
        </div>
      </DashboardLayout>
    );

  return (
    <DashboardLayout>
      <PageHeader
        leading={
          <Button
            className="h-10 rounded-xl bg-primary px-4 font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary/90 hover:shadow-md"
            onClick={() => setLocation("/computadores")}
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Voltar para Computadores
          </Button>
        }
        kicker="Detalhes da estação"
        title={device.name}
        description={`${device.ipAddress || "IP não informado"} · ${device.domainName || "Domínio não informado"} · origem patrimonial GLPI`}
        actions={
          <Badge
            variant="outline"
            className={
              statusLabel === "Online"
                ? "w-fit border-emerald-300 px-3 py-1.5 text-emerald-700"
                : "w-fit px-3 py-1.5"
            }
          >
            {statusLabel === "Online" ? (
              <CheckCircle2 className="mr-1.5 h-4 w-4" />
            ) : (
              <CircleAlert className="mr-1.5 h-4 w-4" />
            )}
            {statusLabel}
          </Badge>
        }
      />

      <div className="grid gap-[var(--card-gap)] xl:grid-cols-5">
        <ResourceUsageBar
          icon={Cpu}
          title="CPU"
          metric={cpu}
          detail={device.model || "Utilização do processador"}
        />
        <ResourceUsageBar
          icon={MemoryStick}
          title="RAM"
          metric={memory}
          detail={
            memory
              ? `${metricText(metricByKey.get("memory_available_gb"))} GB disponíveis`
              : "Utilização da memória"
          }
          tone="text-violet-600"
        />
        <ResourceUsageBar
          icon={HardDrive}
          title="Disco C:"
          metric={disk}
          detail={
            diskTotal
              ? diskFree
                ? `${metricText(diskTotal)} ${diskTotal.unit || "GB"} de capacidade · ${metricText(diskFree)} ${diskFree.unit || "GB"} livres`
                : `${metricText(diskTotal)} ${diskTotal.unit || "GB"} de capacidade`
              : "Utilização do armazenamento"
          }
          tone="text-amber-600"
        />
        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardContent className="flex min-h-[190px] flex-col justify-between p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600">
                <Wifi className="h-5 w-5" />
              </div>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                agente Windows
              </span>
            </div>
            <div>
              <p className="text-sm font-semibold">Rede</p>
              <p className="mt-2 text-lg font-semibold text-sky-700">
                {networkType?.valueText || "Sem leitura"}
              </p>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {networkIp?.valueText || "IP não informado"}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardContent className="flex min-h-[190px] flex-col justify-between p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600">
                <Thermometer className="h-5 w-5" />
              </div>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                sensores
              </span>
            </div>
            <div>
              <p className="text-sm font-semibold">Temperatura</p>
              <p className="mt-2 text-lg font-semibold">
                {temperature ? `${metricText(temperature)} °C` : "Indisponível"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                CPU, GPU e placa-mãe
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="border-b border-muted px-6 py-5">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Monitor className="h-5 w-5 text-primary" />
              Inventário e sistema
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 p-6 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-xs text-muted-foreground">Tipo</p>
              <p className="mt-1 font-medium">
                {computerTypeLabels[device.deviceType] || "Outro"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Hostname</p>
              <p className="mt-1 font-medium">{device.name}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Sistema operacional
              </p>
              <p className="mt-1 font-medium">
                {device.osName || "Não informado"}
                {device.osVersion ? ` · ${device.osVersion}` : ""}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Número de série</p>
              <p className="mt-1 font-medium">
                {device.serialNumber || "Não informado"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Fabricante / modelo
              </p>
              <p className="mt-1 font-medium">
                {device.manufacturer || "Não informado"}
                {device.model ? ` · ${device.model}` : ""}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Domínio / grupo</p>
              <p className="mt-1 font-medium">
                {device.domainName || "Não informado"}
                {device.groupName ? ` · ${device.groupName}` : ""}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Localização</p>
              <p className="mt-1 font-medium">
                {device.location || "Não informada"}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Último usuário a acessar
              </p>
              <p className="mt-1 font-medium">
                {metricText(lastInteractiveUser)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                Usuário atualmente conectado
              </p>
              <p className="mt-1 font-medium">
                {metricText(currentInteractiveUser)}
              </p>
            </div>
          </CardContent>
        </Card>
        <GlpiHardwarePanel
          hardware={
            (hardwareQuery.data as HardwareInventory | null | undefined) ?? null
          }
          loading={hardwareQuery.isLoading}
        />
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="rounded-2xl border-border/70 shadow-sm">
            <CardHeader className="border-b border-muted px-6 py-5">
              <CardTitle className="flex items-center gap-2 text-lg">
                <ShieldCheck className="h-5 w-5 text-primary" />
                Saúde e segurança
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 p-6">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  SMART dos discos
                </span>
                <Badge variant="outline">
                  {smart?.valueText || "Não suportado"}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">TPM</span>
                <span className="text-sm font-medium">
                  {tpm?.valueText || "Não informado"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">
                  Secure Boot
                </span>
                <span className="text-sm font-medium">
                  {secureBoot?.valueText || "Não informado"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">BitLocker</span>
                <span className="text-sm font-medium">
                  {bitlocker?.valueText || "Não informado"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Defender</span>
                <span className="text-right text-sm font-medium">
                  {defender?.valueText || "Não informado"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Firewall</span>
                <span className="text-sm font-medium">
                  {firewall?.valueText || "Não informado"}
                </span>
              </div>
            </CardContent>
          </Card>
          <Card className="rounded-2xl border-border/70 shadow-sm">
            <CardHeader className="border-b border-muted px-6 py-5">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Clock3 className="h-5 w-5 text-primary" />
                Disponibilidade
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6">
              <div className="mb-4 flex items-center gap-3">
                <div
                  className={`h-3 w-3 rounded-full ${statusLabel === "Online" ? "bg-emerald-500" : "bg-amber-500"}`}
                />
                <div>
                  <p className="font-medium">{statusLabel}</p>
                  <p className="text-xs text-muted-foreground">
                    Última verificação:{" "}
                    {device.lastCheckedAt
                      ? new Date(device.lastCheckedAt).toLocaleString("pt-BR")
                      : "Não realizada"}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-muted/40 p-3">
                  <p className="text-xs text-muted-foreground">Tempo ligado</p>
                  <p className="mt-1 font-semibold">
                    {formatUptime(uptimeSeconds, uptimeDays)}
                  </p>
                </div>
                <div className="rounded-xl bg-muted/40 p-3">
                  <p className="text-xs text-muted-foreground">Processos</p>
                  <p className="mt-1 font-semibold">
                    {metricByKey.get("process_count")
                      ? `${metricText(metricByKey.get("process_count"))} ativos`
                      : "Não informado"}
                  </p>
                </div>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">
                O agente atualiza CPU, memória, armazenamento e saúde do Windows
                a cada cinco minutos.
              </p>
            </CardContent>
          </Card>
        </div>
        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="border-b border-muted px-6 py-5">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Activity className="h-5 w-5 text-primary" />
              Dados adicionais
            </CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Métricas organizadas por componente e subsistema.
            </p>
          </CardHeader>
          <CardContent className="space-y-6 p-6">
            {!hasAgentData ? (
              <div className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
                O agente Windows ainda não enviou métricas para esta máquina.
              </div>
            ) : additionalMetricGroups.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum dado adicional disponível.
              </p>
            ) : (
              additionalMetricGroups.map(([category, categoryMetrics]) => (
                <section key={category} className="space-y-3">
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/50 px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                      <h3 className="truncate text-sm font-semibold text-foreground">
                        {metricCategoryLabels[category] || category}
                      </h3>
                    </div>
                    <span className="shrink-0 rounded-full border border-border/60 bg-background/60 px-2.5 py-0.5 text-xs text-muted-foreground">
                      {categoryMetrics.length}{" "}
                      {categoryMetrics.length === 1 ? "item" : "itens"}
                    </span>
                  </div>
                  {category === "programs" ? (
                    <ProgramsGrid metrics={categoryMetrics} />
                  ) : (
                    <CategoryMetricsBody
                      category={category}
                      metrics={categoryMetrics}
                    />
                  )}
                </section>
              ))
            )}
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="flex-row items-start justify-between gap-4 border-b border-muted px-6 py-5">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Clock3 className="h-5 w-5 text-primary" />
                Histórico temporal e auditoria
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Snapshots completos a cada heartbeat e trocas de usuário
                detectadas.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button
                size="sm"
                className="gap-2"
                onClick={() => setReportOpen(true)}
              >
                <Eye className="h-3.5 w-3.5" />
                Ver relatório
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-2 border-sky-500/40 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 hover:text-sky-800 dark:bg-sky-500/10 dark:text-sky-300 dark:hover:bg-sky-500/20"
                onClick={refreshAll}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Atualizar
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-2 border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 hover:text-amber-800 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
                onClick={() =>
                  downloadCsv(
                    `snmpwatch-${device.name}-historico.csv`,
                    snapshotRows(snapshots)
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                CSV histórico
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-6 p-6">
            {historyQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">
                Carregando histórico…
              </p>
            ) : snapshots.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                O histórico começa no próximo heartbeat do agente.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-muted text-xs text-muted-foreground">
                      <th className="pb-3 pr-4 font-medium">Data</th>
                      <th className="pb-3 pr-4 font-medium">Usuário</th>
                      <th className="pb-3 pr-4 font-medium">CPU</th>
                      <th className="pb-3 pr-4 font-medium">RAM</th>
                      <th className="pb-3 font-medium">Disco</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshots.slice(0, 12).map(snapshot => (
                      <tr
                        key={snapshot.id}
                        className="border-b border-muted/60"
                      >
                        <td className="py-3 pr-4 whitespace-nowrap text-xs text-muted-foreground">
                          {formatSnapshotDate(snapshot.observedAt)}
                        </td>
                        <td className="py-3 pr-4 font-medium">
                          {snapshot.currentUser || "Sem usuário"}
                        </td>
                        <td className="py-3 pr-4 font-mono">
                          {metricText(
                            snapshotMetric(snapshot, "cpu_usage_percent")
                          )}
                          %
                        </td>
                        <td className="py-3 pr-4 font-mono">
                          {metricText(
                            snapshotMetric(snapshot, "memory_used_percent")
                          )}
                          %
                        </td>
                        <td className="py-3 font-mono">
                          {metricText(
                            snapshotMetric(snapshot, "disk_C_used_percent")
                          )}
                          %
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <section className="border-t border-muted pt-5">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold">Trocas de usuário</h3>
                  <p className="text-xs text-muted-foreground">
                    Cada evento contém o snapshot completo da coleta. Use "Ver
                    snapshot" para visualizar os dados sem baixar.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-2 border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 hover:text-amber-800 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
                  onClick={() =>
                    downloadCsv(
                      `snmpwatch-${device.name}-auditoria.csv`,
                      snapshotRows(audits, true)
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  Auditoria CSV
                </Button>
              </div>
              {auditQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">
                  Carregando auditoria…
                </p>
              ) : audits.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma troca de usuário foi registrada desde a ativação da
                  auditoria.
                </p>
              ) : (
                <div className="space-y-2">
                  {audits.slice(0, 10).map(audit => (
                    <div
                      key={audit.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 px-4 py-3"
                    >
                      <div>
                        <p className="text-sm font-medium">
                          {audit.previousUser || "Sem usuário"}{" "}
                          <span className="px-1 text-muted-foreground">→</span>{" "}
                          {audit.newUser || "Sem usuário"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatSnapshotDate(audit.observedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">snapshot completo</Badge>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1.5 px-2"
                          onClick={() => setSelectedAudit(audit)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Ver snapshot
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </CardContent>
        </Card>
        <SmartComputerReport
          analysis={analysisQuery.data}
          snapshots={snapshots}
          audits={audits}
        />
        <Card className="rounded-2xl border-border/70 shadow-sm">
          <CardHeader className="flex-row items-start justify-between gap-4 border-b border-muted px-6 py-5">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <FileText className="h-5 w-5 text-primary" />
                Relatório de análise
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Leitura derivada dos snapshots, sem alterar os dados originais.
                Alterações reais de configuração são separadas de variações
                normais de uso. Use "Ver relatório" para visualizar, copiar ou
                baixar o relatório estruturado para o assistente.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button
                size="sm"
                className="gap-2"
                onClick={() => setReportOpen(true)}
              >
                <Eye className="h-3.5 w-3.5" />
                Ver relatório
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-2 border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 hover:text-amber-800 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
                onClick={() =>
                  analysisQuery.data &&
                  downloadCsv(`snmpwatch-${device.name}-analise.csv`, [
                    ["Seção", "Detalhe", "Valor"],
                    ...analysisQuery.data.configurationChanges.map(item => [
                      "Configuração",
                      item.label,
                      `${String(item.before ?? "—")} → ${String(item.after ?? "—")} em ${formatSnapshotDate(item.observedAt)}`,
                    ]),
                    ...analysisQuery.data.reboots.map(item => [
                      "Reinicialização",
                      "Horário estimado",
                      formatSnapshotDate(item.estimatedBootAt),
                    ]),
                    ...analysisQuery.data.userTimeline.map(item => [
                      "Usuário",
                      "Troca",
                      `${item.previousUser || "Sem usuário"} → ${item.currentUser || "Sem usuário"} em ${formatSnapshotDate(item.observedAt)}`,
                    ]),
                  ])
                }
                disabled={!analysisQuery.data}
              >
                <Download className="h-3.5 w-3.5" />
                CSV analítico
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-5 p-6">
            {analysisQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">
                Calculando relatório…
              </p>
            ) : !analysisQuery.data || analysisQuery.data.sampleCount < 2 ? (
              <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
                São necessários pelo menos dois snapshots para calcular
                mudanças, reinicializações, lacunas e estatísticas.
              </p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <ReportStat
                    icon={RotateCcw}
                    label="Reinicializações"
                    value={analysisQuery.data.reboots.length}
                  />
                  <ReportStat
                    icon={Users}
                    label="Trocas de usuário"
                    value={analysisQuery.data.userTimeline.length}
                  />
                  <ReportStat
                    icon={AlertTriangle}
                    label="Lacunas na coleta"
                    value={analysisQuery.data.collection.gaps.length}
                  />
                  <ReportStat
                    icon={Activity}
                    label="Picos ≥ 80%"
                    value={analysisQuery.data.resources.peaks.length}
                  />
                </div>
                <ReportSection
                  title="Alterações reais de configuração"
                  empty="Nenhuma alteração de hardware, sistema, rede ou segurança detectada."
                >
                  {analysisQuery.data.configurationChanges
                    .slice(0, 10)
                    .map((item, index) => (
                      <div
                        key={`${item.key}-${item.observedAt}-${index}`}
                        className="border-b border-muted/60 py-2 text-xs"
                      >
                        <p className="font-medium">{item.label}</p>
                        <p className="text-muted-foreground">
                          {String(item.before ?? "—")} →{" "}
                          {String(item.after ?? "—")} ·{" "}
                          {formatSnapshotDate(item.observedAt)}
                        </p>
                      </div>
                    ))}
                </ReportSection>
                <div className="grid gap-4 lg:grid-cols-2">
                  <ReportSection
                    title="Uptime e linha do tempo de usuários"
                    empty="Nenhuma reinicialização ou troca de usuário detectada."
                  >
                    {[
                      ...analysisQuery.data.reboots.map(item => (
                        <div
                          key={`reboot-${item.observedAt}`}
                          className="flex gap-2 border-b border-muted/60 py-2 text-xs"
                        >
                          <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                          <span>
                            Reinicialização estimada em{" "}
                            <b>{formatSnapshotDate(item.estimatedBootAt)}</b>{" "}
                            (leitura: {formatSnapshotDate(item.observedAt)})
                          </span>
                        </div>
                      )),
                      ...analysisQuery.data.userTimeline.map(item => (
                        <div
                          key={`user-${item.observedAt}`}
                          className="flex gap-2 border-b border-muted/60 py-2 text-xs"
                        >
                          <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                          <span>
                            {item.previousUser || "Sem usuário"} →{" "}
                            <b>{item.currentUser || "Sem usuário"}</b> ·{" "}
                            {formatSnapshotDate(item.observedAt)}
                          </span>
                        </div>
                      )),
                    ]}
                  </ReportSection>
                  <ReportSection
                    title="Lacunas e picos de utilização"
                    empty="Nenhuma lacuna acima do normal ou pico ≥ 80% detectado."
                  >
                    {[
                      ...analysisQuery.data.collection.gaps.map(item => (
                        <div
                          key={`gap-${item.to}`}
                          className="border-b border-muted/60 py-2 text-xs"
                        >
                          Lacuna de <b>{formatSeconds(item.intervalSeconds)}</b>{" "}
                          entre {formatSnapshotDate(item.from)} e{" "}
                          {formatSnapshotDate(item.to)}
                        </div>
                      )),
                      ...analysisQuery.data.resources.peaks
                        .slice(-10)
                        .reverse()
                        .map(item => (
                          <div
                            key={`peak-${item.observedAt}`}
                            className="border-b border-muted/60 py-2 text-xs"
                          >
                            Pico em {formatSnapshotDate(item.observedAt)} · CPU{" "}
                            {formatPercent(item.cpu)} · disco{" "}
                            {formatPercent(item.disk)}
                          </div>
                        )),
                    ]}
                  </ReportSection>
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  <ReportSection
                    title="Resumo estatístico"
                    empty="Sem métricas numéricas suficientes."
                  >
                    <ResourceSummary
                      label="CPU"
                      stats={analysisQuery.data.resources.cpu}
                    />
                    <ResourceSummary
                      label="Memória"
                      stats={analysisQuery.data.resources.memory}
                    />
                    <ResourceSummary
                      label="Disco usado"
                      stats={analysisQuery.data.resources.diskUsedPercent}
                    />
                    <ResourceSummary
                      label="Disco livre"
                      stats={analysisQuery.data.resources.diskFreeGb}
                    />
                    <ResourceSummary
                      label="Processos"
                      stats={analysisQuery.data.resources.processes}
                    />
                  </ReportSection>
                  <ReportSection
                    title="Pontos de atenção de segurança e estabilidade"
                    empty="Nenhum ponto de atenção detectado nas métricas disponíveis."
                  >
                    {analysisQuery.data.securityFindings.map(item => (
                      <div
                        key={item.key}
                        className="flex gap-2 border-b border-muted/60 py-2 text-xs"
                      >
                        <AlertTriangle
                          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${item.severity === "critical" ? "text-red-600" : "text-amber-600"}`}
                        />
                        <span>
                          <b>{item.title}</b>
                          <br />
                          <span className="text-muted-foreground">
                            {item.detail}
                          </span>
                        </span>
                      </div>
                    ))}
                  </ReportSection>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
      <ComputerReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        report={assistantReport}
        previewReport={humanReport}
        filenameBase={device.name}
        loading={analysisQuery.isLoading && !analysisQuery.data}
      />
      <AuditSnapshotDialog
        audit={selectedAudit}
        onOpenChange={open => {
          if (!open) setSelectedAudit(null);
        }}
      />
    </DashboardLayout>
  );
}
