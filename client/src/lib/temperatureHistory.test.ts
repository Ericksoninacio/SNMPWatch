import { describe, expect, it } from "vitest";
import {
  computeHourlyBuckets,
  computeTemperatureKpis,
  latestTemperature,
  temperatureBand,
  type TemperaturePoint,
} from "./temperatureHistory";

const at = (minutesAgo: number) =>
  Date.parse("2026-12-24T12:00:00Z") - minutesAgo * 60_000;

const point = (
  minutesAgo: number,
  temperature: number | null,
  humidity: number | null = null
): TemperaturePoint => ({ t: at(minutesAgo), temperature, humidity });

describe("temperatureBand", () => {
  it("classifica pelas faixas térmicas", () => {
    expect(temperatureBand(20)).toBe("ideal");
    expect(temperatureBand(21.9)).toBe("ideal");
    expect(temperatureBand(22)).toBe("attention");
    expect(temperatureBand(27.9)).toBe("attention");
    expect(temperatureBand(28)).toBe("critical");
    expect(temperatureBand(35)).toBe("critical");
  });
  it("retorna null sem leitura", () => {
    expect(temperatureBand(null)).toBeNull();
    expect(temperatureBand(undefined)).toBeNull();
  });
});

describe("computeTemperatureKpis", () => {
  it("calcula mínima, média e máxima com os pontos extremos", () => {
    const kpis = computeTemperatureKpis([
      point(30, 22),
      point(20, 25),
      point(10, 19),
      point(0, 28),
    ]);
    expect(kpis.min).toBe(19);
    expect(kpis.max).toBe(28);
    expect(kpis.avg).toBeCloseTo(23.5, 5);
    expect(kpis.count).toBe(4);
    expect(kpis.minPoint?.temperature).toBe(19);
    expect(kpis.maxPoint?.temperature).toBe(28);
  });

  it("retorna nulos sem leituras válidas", () => {
    const kpis = computeTemperatureKpis([point(10, null), point(0, null)]);
    expect(kpis.min).toBeNull();
    expect(kpis.max).toBeNull();
    expect(kpis.avg).toBeNull();
    expect(kpis.count).toBe(0);
  });
});

describe("computeHourlyBuckets", () => {
  it("agrupa por hora cheia com mín/máx/média", () => {
    const base = Date.parse("2026-12-24T12:00:00Z");
    const points: TemperaturePoint[] = [
      { t: base, temperature: 20 },
      { t: base + 10 * 60_000, temperature: 24 }, // mesma hora (12h)
      { t: base + 60 * 60_000, temperature: 30 }, // hora 13h
      { t: base + 70 * 60_000, temperature: 26 }, // hora 13h
    ];
    const buckets = computeHourlyBuckets(points);
    expect(buckets).toHaveLength(2);
    expect(buckets[0].min).toBe(20);
    expect(buckets[0].max).toBe(24);
    expect(buckets[0].avg).toBe(22);
    expect(buckets[0].count).toBe(2);
    expect(buckets[1].min).toBe(26);
    expect(buckets[1].max).toBe(30);
    expect(buckets[1].avg).toBe(28);
  });

  it("ignora pontos sem temperatura", () => {
    const buckets = computeHourlyBuckets([point(10, null), point(0, 25)]);
    expect(buckets).toHaveLength(1);
    expect(buckets[0].count).toBe(1);
  });
});

describe("latestTemperature", () => {
  it("retorna a última leitura não nula", () => {
    expect(
      latestTemperature([point(20, 22), point(10, null), point(0, 27)])
    ).toBe(27);
  });
  it("retorna null sem leituras", () => {
    expect(latestTemperature([point(10, null)])).toBeNull();
    expect(latestTemperature([])).toBeNull();
  });
});
