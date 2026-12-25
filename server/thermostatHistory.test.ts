import { describe, expect, it } from "vitest";
import { buildTemperaturePoints } from "./thermostatHistory";

const at = (minutesAgo: number) =>
  new Date(Date.parse("2026-12-24T12:00:00Z") - minutesAgo * 60_000);

describe("buildTemperaturePoints", () => {
  it("agrupa temperatura e umidade do mesmo instante em um único ponto", () => {
    const points = buildTemperaturePoints([
      {
        metricKey: "dcm_se10_temperature",
        valueNumeric: 24.5,
        observedAt: at(10),
      },
      { metricKey: "dcm_se10_humidity", valueNumeric: 55, observedAt: at(10) },
    ]);
    expect(points).toHaveLength(1);
    expect(points[0]).toEqual({
      t: at(10).getTime(),
      temperature: 24.5,
      humidity: 55,
    });
  });

  it("ordena do ponto mais antigo para o mais recente", () => {
    const points = buildTemperaturePoints([
      {
        metricKey: "dcm_se10_temperature",
        valueNumeric: 26,
        observedAt: at(0),
      },
      {
        metricKey: "dcm_se10_temperature",
        valueNumeric: 24,
        observedAt: at(30),
      },
    ]);
    expect(points.map(p => p.temperature)).toEqual([24, 26]);
  });

  it("ignora linhas sem valor numérico", () => {
    const points = buildTemperaturePoints([
      {
        metricKey: "dcm_se10_temperature",
        valueNumeric: null,
        observedAt: at(10),
      },
      {
        metricKey: "dcm_se10_humidity",
        valueNumeric: 50,
        observedAt: at(10),
      },
    ]);
    // Só entra no agrupamento quem tem valor; a umidade gera um ponto sem temperatura.
    expect(points).toHaveLength(1);
    expect(points[0].temperature).toBeNull();
    expect(points[0].humidity).toBe(50);
  });

  it("usa como série principal a métrica de temperatura com mais pontos", () => {
    const points = buildTemperaturePoints([
      {
        metricKey: "thermostat_temperature_0",
        valueNumeric: 22,
        observedAt: at(20),
      },
      {
        metricKey: "thermostat_temperature_1",
        valueNumeric: 30,
        observedAt: at(20),
      },
      {
        metricKey: "thermostat_temperature_1",
        valueNumeric: 31,
        observedAt: at(10),
      },
      {
        metricKey: "thermostat_temperature_1",
        valueNumeric: 32,
        observedAt: at(0),
      },
    ]);
    // temperature_1 tem 3 pontos (principal); temperature_0 só aparece 1 vez.
    const temps = points.map(p => p.temperature);
    expect(temps).toContain(30);
    expect(temps).toContain(31);
    expect(temps).toContain(32);
    expect(temps).not.toContain(22);
  });

  it("retorna lista vazia quando não há linhas", () => {
    expect(buildTemperaturePoints([])).toEqual([]);
  });
});
