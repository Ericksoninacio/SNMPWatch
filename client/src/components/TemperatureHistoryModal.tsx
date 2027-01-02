import {
  Area,
  CartesianGrid,
  ComposedChart,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BAND_COLORS,
  BAND_LABELS,
  GAUGE_RANGE,
  computeHourlyBuckets,
  computeTemperatureKpis,
  latestTemperature,
  temperatureBand,
  type HourlyBucket,
  type TemperaturePoint,
} from "@/lib/temperatureHistory";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Droplets,
  Gauge as GaugeIcon,
  LineChart as LineChartIcon,
  RefreshCw,
  Thermometer,
} from "lucide-react";

const CHART_HEIGHT = 280;
const GRID_COLOR = "rgba(100,116,139,0.18)";
const TICK_COLOR = "#94a3b8";

function formatTime(value: number) {
  return new Date(value).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTemp(value: number | null, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(digits)}°C`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/* ---------------------------------- KPIs ---------------------------------- */

function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  className,
}: {
  label: string;
  value: string;
  hint: string;
  icon: typeof Thermometer;
  className: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-[104px] items-center gap-2.5 rounded-xl border px-3 py-2",
        className
      )}
    >
      <Icon className="h-4 w-4 shrink-0 opacity-80" />
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-wider opacity-70">
          {label}
        </p>
        <p className="font-mono text-lg font-bold leading-tight tabular-nums">
          {value}
        </p>
        <p className="truncate text-[10px] opacity-60">{hint}</p>
      </div>
    </div>
  );
}

/* ------------------------- Gráfico 1 · área 12h --------------------------- */

type AreaTooltipProps = {
  active?: boolean;
  payload?: Array<{ payload: TemperaturePoint }>;
};

function AreaTooltip({ active, payload }: AreaTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  const band = temperatureBand(point.temperature);
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="font-mono font-semibold text-popover-foreground tabular-nums">
        {formatTime(point.t)}
      </p>
      {point.temperature !== null && (
        <p className="mt-0.5 font-semibold text-popover-foreground">
          {formatTemp(point.temperature, 2)}
          {band && (
            <span
              className="ml-1.5 rounded-full px-1.5 py-px text-[10px] font-bold"
              style={{
                color: BAND_COLORS[band],
                backgroundColor: `${BAND_COLORS[band]}22`,
              }}
            >
              {BAND_LABELS[band]}
            </span>
          )}
        </p>
      )}
      {point.humidity !== null && (
        <p className="text-muted-foreground">
          Umidade {Math.round(point.humidity)}%
        </p>
      )}
    </div>
  );
}

function TemperatureAreaChart({
  points,
  domainMin,
  domainMax,
  minPoint,
  maxPoint,
}: {
  points: TemperaturePoint[];
  domainMin: number;
  domainMax: number;
  minPoint: TemperaturePoint | null;
  maxPoint: TemperaturePoint | null;
}) {
  const data = points
    .filter(point => point.temperature !== null)
    .map(point => ({ t: point.t, temperature: point.temperature }));
  const span = Math.max(1, domainMax - domainMin);
  // Posições relativas (0 = topo) dos limiares dentro do domínio do eixo Y.
  const critOffset = clamp((domainMax - 28) / span, 0, 1);
  const attOffset = clamp((domainMax - 22) / span, 0, 1);

  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <ComposedChart
        data={data}
        margin={{ top: 12, right: 18, bottom: 4, left: -12 }}
      >
        <defs>
          <linearGradient id="tempAreaGradient" x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={BAND_COLORS.critical}
              stopOpacity={0.55}
            />
            <stop
              offset={`${critOffset * 100}%`}
              stopColor={BAND_COLORS.critical}
              stopOpacity={0.45}
            />
            <stop
              offset={`${critOffset * 100}%`}
              stopColor={BAND_COLORS.attention}
              stopOpacity={0.4}
            />
            <stop
              offset={`${attOffset * 100}%`}
              stopColor={BAND_COLORS.attention}
              stopOpacity={0.32}
            />
            <stop
              offset={`${attOffset * 100}%`}
              stopColor={BAND_COLORS.ideal}
              stopOpacity={0.28}
            />
            <stop
              offset="100%"
              stopColor={BAND_COLORS.ideal}
              stopOpacity={0.18}
            />
          </linearGradient>
          <linearGradient id="tempLineGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={BAND_COLORS.critical} />
            <stop
              offset={`${critOffset * 100}%`}
              stopColor={BAND_COLORS.critical}
            />
            <stop
              offset={`${attOffset * 100}%`}
              stopColor={BAND_COLORS.attention}
            />
            <stop offset="100%" stopColor={BAND_COLORS.ideal} />
          </linearGradient>
        </defs>
        <CartesianGrid
          stroke={GRID_COLOR}
          strokeDasharray="3 3"
          vertical={false}
        />
        {/* Faixas de fundo sutis */}
        <ReferenceArea
          y1={domainMin}
          y2={22}
          fill={BAND_COLORS.ideal}
          fillOpacity={0.06}
          ifOverflow="hidden"
        />
        <ReferenceArea
          y1={22}
          y2={28}
          fill={BAND_COLORS.attention}
          fillOpacity={0.07}
          ifOverflow="hidden"
        />
        <ReferenceArea
          y1={28}
          y2={domainMax}
          fill={BAND_COLORS.critical}
          fillOpacity={0.07}
          ifOverflow="hidden"
        />
        <XAxis
          dataKey="t"
          type="number"
          domain={["dataMin", "dataMax"]}
          tickFormatter={formatTime}
          tick={{ fill: TICK_COLOR, fontSize: 11 }}
          stroke={GRID_COLOR}
          minTickGap={28}
        />
        <YAxis
          domain={[domainMin, domainMax]}
          tickFormatter={(value: number) => `${Math.round(value)}°`}
          tick={{ fill: TICK_COLOR, fontSize: 11 }}
          stroke={GRID_COLOR}
          width={44}
        />
        <ReferenceLine
          y={22}
          stroke={BAND_COLORS.attention}
          strokeDasharray="5 4"
          strokeOpacity={0.7}
        />
        <ReferenceLine
          y={28}
          stroke={BAND_COLORS.critical}
          strokeDasharray="5 4"
          strokeOpacity={0.7}
        />
        <Tooltip content={<AreaTooltip />} />
        <Area
          type="monotone"
          dataKey="temperature"
          stroke="url(#tempLineGradient)"
          strokeWidth={2}
          fill="url(#tempAreaGradient)"
          activeDot={{ r: 4 }}
          isAnimationActive={false}
        />
        {minPoint && minPoint.temperature !== null && (
          <ReferenceDot
            x={minPoint.t}
            y={minPoint.temperature}
            r={4}
            fill={BAND_COLORS.ideal}
            stroke="#fff"
            strokeWidth={1.5}
            label={{
              value: `mín ${minPoint.temperature.toFixed(1)}°`,
              position: "bottom",
              fill: BAND_COLORS.ideal,
              fontSize: 10,
              fontWeight: 700,
            }}
          />
        )}
        {maxPoint && maxPoint.temperature !== null && (
          <ReferenceDot
            x={maxPoint.t}
            y={maxPoint.temperature}
            r={4}
            fill={
              BAND_COLORS[maxPoint.temperature >= 28 ? "critical" : "attention"]
            }
            stroke="#fff"
            strokeWidth={1.5}
            label={{
              value: `pico ${maxPoint.temperature.toFixed(1)}°`,
              position: "top",
              fill: BAND_COLORS[
                maxPoint.temperature >= 28 ? "critical" : "attention"
              ],
              fontSize: 10,
              fontWeight: 700,
            }}
          />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/* --------------------- Gráfico 2 esquerda · barras/hora -------------------- */

function HourlyRangeChart({
  buckets,
  domainMin,
  domainMax,
}: {
  buckets: HourlyBucket[];
  domainMin: number;
  domainMax: number;
}) {
  const W = 560;
  const H = 250;
  const margin = { top: 14, right: 14, bottom: 26, left: 38 };
  const plotW = W - margin.left - margin.right;
  const plotH = H - margin.top - margin.bottom;
  const span = Math.max(1, domainMax - domainMin);
  const yFor = (value: number) =>
    margin.top + ((domainMax - value) / span) * plotH;
  const slotW = plotW / Math.max(1, buckets.length);
  const barW = Math.min(slotW * 0.52, 26);
  const yTicks = [domainMin, 22, 28, domainMax].filter(
    (value, index, arr) => arr.indexOf(value) === index
  );
  const avgPoints = buckets.map((bucket, index) => ({
    x: margin.left + slotW * index + slotW / 2,
    y: yFor(bucket.avg),
  }));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img">
      {yTicks.map(value => (
        <g key={value}>
          <line
            x1={margin.left}
            x2={W - margin.right}
            y1={yFor(value)}
            y2={yFor(value)}
            stroke={GRID_COLOR}
            strokeDasharray="3 3"
          />
          <text
            x={margin.left - 6}
            y={yFor(value) + 3}
            textAnchor="end"
            fontSize={10}
            fill={TICK_COLOR}
          >
            {Math.round(value)}°
          </text>
        </g>
      ))}
      {/* Barra de amplitude (mín → máx) + traço branco da média */}
      {buckets.map((bucket, index) => {
        const band = temperatureBand(bucket.avg) ?? "ideal";
        const x = margin.left + slotW * index + (slotW - barW) / 2;
        const yTop = yFor(bucket.max);
        const yBottom = yFor(bucket.min);
        const height = Math.max(2, yBottom - yTop);
        const yAvg = yFor(bucket.avg);
        return (
          <g key={bucket.hourStart}>
            <rect
              x={x}
              y={yTop}
              width={barW}
              height={height}
              rx={3}
              fill={BAND_COLORS[band]}
              fillOpacity={0.72}
            />
            <line
              x1={x - 2}
              x2={x + barW + 2}
              y1={yAvg}
              y2={yAvg}
              stroke="#ffffff"
              strokeWidth={2}
              strokeLinecap="round"
            />
            <text
              x={x + barW / 2}
              y={H - margin.bottom + 15}
              textAnchor="middle"
              fontSize={10}
              fill={TICK_COLOR}
            >
              {bucket.label}
            </text>
          </g>
        );
      })}
      {/* Linha de tendência das médias */}
      {avgPoints.length > 1 && (
        <polyline
          points={avgPoints.map(p => `${p.x},${p.y}`).join(" ")}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={1.75}
          strokeOpacity={0.85}
          strokeLinejoin="round"
        />
      )}
      {avgPoints.map((p, index) => (
        <circle
          key={index}
          cx={p.x}
          cy={p.y}
          r={2.5}
          fill="#e2e8f0"
          fillOpacity={0.9}
        />
      ))}
    </svg>
  );
}

/* ----------------------- Gráfico 2 direita · gauge ------------------------ */

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) };
}

function arcPath(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
) {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y}`;
}

function TemperatureGauge({
  current,
  min,
  max,
}: {
  current: number | null;
  min: number | null;
  max: number | null;
}) {
  const W = 220;
  const H = 178;
  const cx = W / 2;
  const cy = 104;
  const r = 76;
  const band = temperatureBand(current);
  const color = band ? BAND_COLORS[band] : TICK_COLOR;
  const angleFor = (value: number) => {
    const clamped = clamp(value, GAUGE_RANGE.min, GAUGE_RANGE.max);
    return (
      240 +
      ((clamped - GAUGE_RANGE.min) / (GAUGE_RANGE.max - GAUGE_RANGE.min)) * 240
    );
  };
  const bands: Array<{ from: number; to: number; color: string }> = [
    { from: 14, to: 22, color: BAND_COLORS.ideal },
    { from: 22, to: 28, color: BAND_COLORS.attention },
    { from: 28, to: 38, color: BAND_COLORS.critical },
  ];
  const marker =
    current !== null ? polarToCartesian(cx, cy, r, angleFor(current)) : null;
  const tickInner =
    current !== null
      ? polarToCartesian(cx, cy, r - 9, angleFor(current))
      : null;
  const tickOuter =
    current !== null
      ? polarToCartesian(cx, cy, r + 9, angleFor(current))
      : null;

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full max-w-[240px]"
        role="img"
      >
        {bands.map(segment => (
          <path
            key={segment.from}
            d={arcPath(cx, cy, r, angleFor(segment.from), angleFor(segment.to))}
            fill="none"
            stroke={segment.color}
            strokeWidth={13}
            strokeOpacity={0.85}
          />
        ))}
        {/* Rótulos das faixas */}
        {[14, 22, 28, 38].map(value => {
          const p = polarToCartesian(cx, cy, r + 15, angleFor(value));
          return (
            <text
              key={value}
              x={p.x}
              y={p.y + 3}
              textAnchor="middle"
              fontSize={9}
              fill={TICK_COLOR}
            >
              {value}
            </text>
          );
        })}
        {marker && tickInner && tickOuter && (
          <>
            <line
              x1={tickInner.x}
              y1={tickInner.y}
              x2={tickOuter.x}
              y2={tickOuter.y}
              stroke="#ffffff"
              strokeWidth={2}
              strokeLinecap="round"
            />
            <circle
              cx={marker.x}
              cy={marker.y}
              r={4.5}
              fill={color}
              stroke="#fff"
              strokeWidth={1.5}
            />
          </>
        )}
        <text
          x={cx}
          y={cy - 12}
          textAnchor="middle"
          fontSize={26}
          fontWeight={700}
          fill="currentColor"
          className="fill-foreground font-mono"
        >
          {current !== null ? current.toFixed(2) : "—"}
        </text>
        <text
          x={cx}
          y={cy + 4}
          textAnchor="middle"
          fontSize={12}
          fill={TICK_COLOR}
          className="font-mono"
        >
          °C
        </text>
        {band && (
          <text
            x={cx}
            y={cy + 26}
            textAnchor="middle"
            fontSize={11}
            fontWeight={700}
            fill={color}
            letterSpacing={1}
          >
            {BAND_LABELS[band].toUpperCase()}
          </text>
        )}
      </svg>
      <div className="mt-1 flex items-center gap-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <ArrowDown className="h-3 w-3 text-emerald-500" />
          Mín {formatTemp(min)}
        </span>
        <span className="inline-flex items-center gap-1">
          <ArrowUp className="h-3 w-3 text-red-500" />
          Máx {formatTemp(max)}
        </span>
      </div>
    </div>
  );
}

/* --------------------------------- Modal ---------------------------------- */

export function TemperatureHistoryModal({
  deviceId,
  deviceName,
  deviceIp,
  open,
  onOpenChange,
}: {
  deviceId: number;
  deviceName: string;
  deviceIp: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const query = trpc.devices.temperatureHistory.useQuery(
    { deviceId, hours: 12 },
    { enabled: open, refetchInterval: open ? 60_000 : false }
  );

  const points = (query.data?.points ?? []) as TemperaturePoint[];
  const tempPoints = points.filter(point => point.temperature !== null);
  const kpis = computeTemperatureKpis(points);
  const buckets = computeHourlyBuckets(points);
  const current = latestTemperature(points);
  const band = temperatureBand(current);
  const hasEnoughData = tempPoints.length >= 2;

  const temps = tempPoints.map(point => point.temperature as number);
  const dataMin = temps.length ? Math.min(...temps) : 20;
  const dataMax = temps.length ? Math.max(...temps) : 28;
  const domainMin = Math.floor(Math.min(20, dataMin - 1));
  const domainMax = Math.ceil(Math.max(30, dataMax + 1));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[96vw] max-w-[1500px] overflow-y-auto rounded-2xl border-border bg-card p-5 sm:max-w-[1500px] sm:p-6">
        <DialogHeader className="space-y-2 pb-1 text-left">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
                <Thermometer className="h-5 w-5 text-primary" />
                Histórico de Temperatura — Últimas 12 Horas
              </DialogTitle>
              <DialogDescription className="mt-1 font-mono text-xs text-muted-foreground">
                {deviceName} · {deviceIp}
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <KpiCard
                label="Mínima"
                value={formatTemp(kpis.min)}
                hint={kpis.minPoint ? formatTime(kpis.minPoint.t) : "sem dados"}
                icon={ArrowDown}
                className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              />
              <KpiCard
                label="Média 12h"
                value={kpis.avg === null ? "—" : `${kpis.avg.toFixed(1)}°C`}
                hint={`${kpis.count} leitura${kpis.count === 1 ? "" : "s"}`}
                icon={Activity}
                className="border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"
              />
              <KpiCard
                label="Pico Máx."
                value={formatTemp(kpis.max)}
                hint={kpis.maxPoint ? formatTime(kpis.maxPoint.t) : "sem dados"}
                icon={ArrowUp}
                className="border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300"
              />
            </div>
          </div>
        </DialogHeader>

        {query.isLoading ? (
          <div className="space-y-4 py-4">
            <Skeleton className="h-[280px] w-full rounded-xl" />
            <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
              <Skeleton className="h-[220px] rounded-xl" />
              <Skeleton className="h-[220px] rounded-xl" />
            </div>
          </div>
        ) : query.isError || !query.data ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-sm text-muted-foreground">
              Não foi possível carregar o histórico de temperatura.
            </p>
            <button
              type="button"
              onClick={() => query.refetch()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground transition hover:bg-muted"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Tentar novamente
            </button>
          </div>
        ) : (
          <div className="space-y-5 pt-2">
            {/* Gráfico 1 · histórico contínuo */}
            <section className="rounded-xl border border-border bg-card p-3">
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <LineChartIcon className="h-4 w-4 text-primary" />
                  Histórico contínuo de 12h
                </h3>
                <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: BAND_COLORS.ideal }}
                    />
                    Ideal &lt;22°
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: BAND_COLORS.attention }}
                    />
                    Atenção 22–28°
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: BAND_COLORS.critical }}
                    />
                    Crítico &gt;28°
                  </span>
                </div>
              </div>
              {hasEnoughData ? (
                <TemperatureAreaChart
                  points={points}
                  domainMin={domainMin}
                  domainMax={domainMax}
                  minPoint={kpis.minPoint}
                  maxPoint={kpis.maxPoint}
                />
              ) : (
                <InsufficientData height={CHART_HEIGHT} />
              )}
            </section>

            {/* Gráfico 2 · faixa horária + gauge */}
            <section className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
              <div className="rounded-xl border border-border bg-card p-3">
                <h3 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-foreground">
                  <GaugeIcon className="h-4 w-4 text-primary" />
                  Faixa horária (mín · média · máx)
                </h3>
                {buckets.length > 0 ? (
                  <HourlyRangeChart
                    buckets={buckets}
                    domainMin={domainMin}
                    domainMax={domainMax}
                  />
                ) : (
                  <InsufficientData height={220} />
                )}
              </div>
              <div className="rounded-xl border border-border bg-card p-3">
                <h3 className="mb-1 flex items-center gap-2 px-1 text-sm font-semibold text-foreground">
                  <Thermometer className="h-4 w-4 text-primary" />
                  Temperatura atual
                </h3>
                <TemperatureGauge
                  current={current}
                  min={kpis.min}
                  max={kpis.max}
                />
                {band && (
                  <p className="mt-1 text-center text-[11px] text-muted-foreground">
                    <Droplets className="mr-1 inline h-3 w-3" />
                    Faixa {BAND_LABELS[band].toLowerCase()} do datacenter
                  </p>
                )}
              </div>
            </section>

            {!hasEnoughData && (
              <p className="px-1 text-[11px] text-muted-foreground">
                Ainda não há pontos suficientes nas últimas 12 horas. O
                histórico é gravado a cada coleta do termostato e vai acumular
                com o tempo.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function InsufficientData({ height }: { height: number }) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 text-center"
      style={{ height }}
    >
      <Thermometer className="h-6 w-6 text-muted-foreground/60" />
      <p className="text-sm font-medium text-muted-foreground">
        Sem dados suficientes nas últimas 12 horas
      </p>
      <p className="max-w-xs text-xs text-muted-foreground/70">
        Aguarde novas coletas do termostato para montar a série histórica.
      </p>
    </div>
  );
}
