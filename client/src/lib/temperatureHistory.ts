export type TemperaturePoint = {
  t: number;
  temperature: number | null;
  humidity: number | null;
};

export type TemperatureBand = "ideal" | "attention" | "critical";

/** Limiares térmicos do datacenter (°C). */
export const TEMPERATURE_THRESHOLDS = {
  attention: 22,
  critical: 28,
} as const;

/** Faixas do gauge (°C): verde 14–22, laranja 22–28, vermelho 28–38. */
export const GAUGE_RANGE = { min: 14, max: 38 } as const;

export const BAND_COLORS: Record<TemperatureBand, string> = {
  ideal: "#10b981",
  attention: "#ff9800",
  critical: "#ff4d4f",
};

export const BAND_LABELS: Record<TemperatureBand, string> = {
  ideal: "Ideal",
  attention: "Atenção",
  critical: "Crítico",
};

/** Classifica uma temperatura na faixa térmica (null sem leitura). */
export function temperatureBand(
  temp: number | null | undefined
): TemperatureBand | null {
  if (temp === null || temp === undefined || Number.isNaN(temp)) return null;
  if (temp >= TEMPERATURE_THRESHOLDS.critical) return "critical";
  if (temp >= TEMPERATURE_THRESHOLDS.attention) return "attention";
  return "ideal";
}

export type TemperatureKpis = {
  min: number | null;
  max: number | null;
  avg: number | null;
  minPoint: TemperaturePoint | null;
  maxPoint: TemperaturePoint | null;
  count: number;
};

/** Mínima, média e pico máximo das últimas 12 horas (com os pontos extremos). */
export function computeTemperatureKpis(
  points: TemperaturePoint[]
): TemperatureKpis {
  const valid = points.filter(
    (point): point is TemperaturePoint & { temperature: number } =>
      point.temperature !== null
  );
  if (valid.length === 0)
    return {
      min: null,
      max: null,
      avg: null,
      minPoint: null,
      maxPoint: null,
      count: 0,
    };
  let minPoint = valid[0];
  let maxPoint = valid[0];
  let sum = 0;
  for (const point of valid) {
    if (point.temperature < minPoint.temperature) minPoint = point;
    if (point.temperature > maxPoint.temperature) maxPoint = point;
    sum += point.temperature;
  }
  return {
    min: minPoint.temperature,
    max: maxPoint.temperature,
    avg: sum / valid.length,
    minPoint,
    maxPoint,
    count: valid.length,
  };
}

export type HourlyBucket = {
  hourStart: number;
  label: string;
  min: number;
  max: number;
  avg: number;
  count: number;
};

/**
 * Agrega as leituras em faixas de uma hora (floor para a hora cheia), com
 * mínima, máxima e média. Usado pelo gráfico de barras de amplitude.
 */
export function computeHourlyBuckets(
  points: TemperaturePoint[]
): HourlyBucket[] {
  const byHour = new Map<number, number[]>();
  for (const point of points) {
    if (point.temperature === null) continue;
    const date = new Date(point.t);
    date.setMinutes(0, 0, 0);
    const hourStart = date.getTime();
    const values = byHour.get(hourStart);
    if (values) values.push(point.temperature);
    else byHour.set(hourStart, [point.temperature]);
  }
  return [...byHour.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([hourStart, values]) => ({
      hourStart,
      label: `${new Date(hourStart).getHours()}h`,
      min: Math.min(...values),
      max: Math.max(...values),
      avg: values.reduce((total, value) => total + value, 0) / values.length,
      count: values.length,
    }));
}

/** Última leitura registrada (valor "atual" para o gauge). */
export function latestTemperature(points: TemperaturePoint[]): number | null {
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const temperature = points[index].temperature;
    if (temperature !== null) return temperature;
  }
  return null;
}
