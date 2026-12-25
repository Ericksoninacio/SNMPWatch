/** Ponto da série temporal de temperatura do termostato. */
export type TemperaturePoint = {
  /** Epoch em milissegundos da coleta. */
  t: number;
  temperature: number | null;
  humidity: number | null;
};

type RawHistoryRow = {
  metricKey: string;
  valueNumeric: number | null;
  observedAt: Date;
};

const TEMPERATURE_PATTERN = /temperature|temperatura/i;
const HUMIDITY_PATTERN = /humidity|umidade/i;

/**
 * Escolhe a métrica "principal" (a que possui mais pontos válidos) que casa
 * com o padrão. Termostatos costumam ter um único sensor; quando há vários
 * (ex.: múltiplos sensores), usa o mais completo como série principal.
 */
function pickPrimaryMetricKey(
  rows: RawHistoryRow[],
  pattern: RegExp
): string | null {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.valueNumeric === null) continue;
    if (!pattern.test(row.metricKey)) continue;
    counts.set(row.metricKey, (counts.get(row.metricKey) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Agrupa as linhas brutas de histórico (uma por métrica/coleta) em uma única
 * série temporal por instante, extraindo a temperatura e a umidade principais.
 * Ordena do ponto mais antigo para o mais recente.
 */
export function buildTemperaturePoints(
  rows: RawHistoryRow[]
): TemperaturePoint[] {
  const temperatureKey = pickPrimaryMetricKey(rows, TEMPERATURE_PATTERN);
  const humidityKey = pickPrimaryMetricKey(rows, HUMIDITY_PATTERN);
  const byTime = new Map<number, TemperaturePoint>();
  for (const row of rows) {
    if (row.valueNumeric === null) continue;
    const t = row.observedAt.getTime();
    let point = byTime.get(t);
    if (!point) {
      point = { t, temperature: null, humidity: null };
      byTime.set(t, point);
    }
    if (temperatureKey !== null && row.metricKey === temperatureKey)
      point.temperature = row.valueNumeric;
    if (humidityKey !== null && row.metricKey === humidityKey)
      point.humidity = row.valueNumeric;
  }
  return [...byTime.values()].sort((left, right) => left.t - right.t);
}
