import { describe, expect, it } from "vitest";
import {
  buildTvEnvironment,
  buildTvSummary,
  buildTvUpsStatus,
  isUpsOnBattery,
  selectActiveAlertsForTv,
  type RawAlert,
} from "./tv";

const alert = (a: Partial<RawAlert> & Pick<RawAlert, "id">): RawAlert => ({
  deviceName: "Switch Core",
  deviceType: "network",
  severity: "warning",
  description: "Porta caída",
  status: "open",
  occurrenceCount: 1,
  firstSeenAt: new Date("2026-12-24T10:00:00Z"),
  lastSeenAt: new Date("2026-12-24T10:00:00Z"),
  location: "Data center",
  department: "TI",
  ...a,
});

describe("selectActiveAlertsForTv", () => {
  it("remove alertas resolvidos", () => {
    const result = selectActiveAlertsForTv([
      alert({ id: 1, status: "open" }),
      alert({ id: 2, status: "resolved" }),
      alert({ id: 3, status: "acknowledged" }),
    ]);
    expect(result.map(a => a.id)).toEqual([1, 3]);
  });

  it("oculta latência SNMP alta, bandeja sem papel e suprimento baixo (só na TV)", () => {
    const result = selectActiveAlertsForTv([
      alert({ id: 1, description: "Latência SNMP acima do normal" }),
      alert({ id: 2, description: "3 bandeja(s) sem papel" }),
      alert({ id: 3, description: "1 suprimento(s) em nível baixo" }),
      alert({ id: 4, description: "LATÊNCIA SNMP ACIMA DO NORMAL" }),
      alert({ id: 5, description: "Porta caída" }),
    ]);
    expect(result.map(a => a.id)).toEqual([5]);
  });

  it("ordena por gravidade (critical primeiro) e depois por mais recente", () => {
    const result = selectActiveAlertsForTv([
      alert({
        id: 1,
        severity: "info",
        lastSeenAt: new Date("2026-12-24T12:00:00Z"),
      }),
      alert({
        id: 2,
        severity: "critical",
        lastSeenAt: new Date("2026-12-24T09:00:00Z"),
      }),
      alert({
        id: 3,
        severity: "warning",
        lastSeenAt: new Date("2026-12-24T08:00:00Z"),
      }),
      alert({
        id: 4,
        severity: "warning",
        lastSeenAt: new Date("2026-12-24T11:00:00Z"),
      }),
    ]);
    expect(result.map(a => a.id)).toEqual([2, 4, 3, 1]);
  });

  it("sanitiza: mantém só os campos públicos e normaliza severidade desconhecida", () => {
    const result = selectActiveAlertsForTv([
      alert({ id: 1, severity: "algo-estranho" }),
    ]);
    expect(result[0].severity).toBe("info");
    expect(Object.keys(result[0]).sort()).toEqual(
      [
        "department",
        "description",
        "deviceName",
        "deviceType",
        "firstSeenAt",
        "lastSeenAt",
        "location",
        "occurrenceCount",
        "severity",
        "status",
        "type",
        "interfaces",
        "id",
      ].sort()
    );
  });

  it("extrai as interfaces afetadas do detailsJson (rótulo + valor)", () => {
    const result = selectActiveAlertsForTv([
      alert({
        id: 1,
        detailsJson: JSON.stringify({
          interfaces: [
            {
              label: "Gi1/0/17 · novos erros",
              value: 370,
              metricKey: "port_17_in_errors_delta",
            },
            { label: "Gi1/0/26 · novos erros", value: 33 },
          ],
        }),
      }),
    ]);
    expect(result[0].interfaces).toEqual([
      { label: "Gi1/0/17 · novos erros", value: 370 },
      { label: "Gi1/0/26 · novos erros", value: 33 },
    ]);
  });

  it("interfaces fica vazio quando não há detailsJson ou é inválido", () => {
    expect(selectActiveAlertsForTv([alert({ id: 1 })])[0].interfaces).toEqual(
      []
    );
    expect(
      selectActiveAlertsForTv([alert({ id: 2, detailsJson: "{inválido" })])[0]
        .interfaces
    ).toEqual([]);
  });
});

describe("buildTvSummary", () => {
  const shift = {
    dateLabel: "quarta-feira, 24 de dezembro",
    weekday: 3,
    currentShiftIds: [2],
    shifts: [
      {
        id: 2,
        name: "Turno A",
        startTime: "07:00",
        endTime: "16:00",
        hoursLabel: "07:00 - 16:00",
      },
    ],
    entries: [
      {
        userId: 1,
        name: "Alan",
        shiftId: 2,
        shiftName: "Turno A",
        shiftHours: "07:00 - 16:00",
        status: "work" as const,
        covering: [],
        coveredBy: [],
      },
    ],
  };

  const environment = buildTvEnvironment([], undefined);
  const computers = { localNetwork: 3, vpn: 2 };

  it("monta o resumo quando o banco está conectado", () => {
    const result = buildTvSummary({
      now: new Date("2026-12-24T10:00:00Z"),
      overview: {
        connected: true,
        total: 10,
        online: 8,
        offline: 1,
        unknown: 1,
        availability: 80,
        openAlerts: 2,
        computersOnline: 3,
        computersTotal: 4,
      },
      alerts: [alert({ id: 5, severity: "critical" })],
      shift,
      ups: [],
      environment,
      computers,
    });
    expect(result.summary).toEqual({
      total: 10,
      online: 8,
      offline: 1,
      unknown: 1,
      availability: 80,
      openAlerts: 2,
      computersOnline: 3,
      computersTotal: 4,
    });
    expect(result.alerts).toHaveLength(1);
    expect(result.shift.entries[0].name).toBe("Alan");
    expect(result.ups).toEqual([]);
    expect(result.computers).toEqual({ localNetwork: 3, vpn: 2 });
    expect(result.serverTime.toISOString()).toBe("2026-12-24T10:00:00.000Z");
  });

  it("retorna resumo nulo quando o banco está indisponível", () => {
    const result = buildTvSummary({
      now: new Date("2026-12-24T10:00:00Z"),
      overview: { connected: false },
      alerts: [],
      shift,
      ups: [],
      environment,
      computers: { localNetwork: 0, vpn: 0 },
    });
    expect(result.summary).toBeNull();
    expect(result.alerts).toEqual([]);
  });
});

describe("buildTvEnvironment", () => {
  it("usa os limiares padrão quando não há configuração", () => {
    const result = buildTvEnvironment([], undefined);
    expect(result.temperatureHigh).toBe(29);
    expect(result.humidityHigh).toBe(70);
    expect(result.temperature).toBeNull();
    expect(result.humidity).toBeNull();
    expect(result.sensorCount).toBe(0);
    expect(result.alert).toBe(false);
  });

  it("mostra o pior caso (maior temperatura e maior umidade) entre sensores", () => {
    const result = buildTvEnvironment(
      [
        { temperature: 22, humidity: 50 },
        { temperature: 27, humidity: 45 },
        { temperature: 24, humidity: 60 },
      ],
      undefined
    );
    expect(result.temperature).toBe(27);
    expect(result.humidity).toBe(60);
    expect(result.sensorCount).toBe(3);
    expect(result.alert).toBe(false);
  });

  it("marca alerta quando a temperatura atinge o limite", () => {
    const result = buildTvEnvironment([{ temperature: 30, humidity: 50 }], {
      temperatureHigh: 29,
      humidityHigh: 70,
    });
    expect(result.alert).toBe(true);
  });

  it("marca alerta quando a umidade atinge o limite", () => {
    const result = buildTvEnvironment([{ temperature: 20, humidity: 75 }], {
      temperatureHigh: 29,
      humidityHigh: 70,
    });
    expect(result.alert).toBe(true);
  });

  it("ignora sensores sem leitura na contagem", () => {
    const result = buildTvEnvironment(
      [
        { temperature: 25, humidity: 55 },
        { temperature: null, humidity: null },
      ],
      undefined
    );
    expect(result.sensorCount).toBe(1);
    expect(result.temperature).toBe(25);
  });
});

describe("isUpsOnBattery", () => {
  it("detecta bateria pela fonte de saída", () => {
    expect(isUpsOnBattery("Bateria", "Desconhecido")).toBe(true);
    expect(isUpsOnBattery("Rede elétrica", "Carregando")).toBe(false);
  });

  it("recorre ao estado da bateria quando a fonte não é legível", () => {
    expect(isUpsOnBattery("Não informado", "Em bateria")).toBe(true);
    expect(isUpsOnBattery("Não informado", "Bateria baixa")).toBe(true);
    expect(isUpsOnBattery("Não informado", "Carregando")).toBe(false);
    expect(isUpsOnBattery(null, null)).toBe(false);
  });
});

describe("buildTvUpsStatus", () => {
  it("monta o estado do nobreak com carga, bateria e autonomia", () => {
    const result = buildTvUpsStatus(
      [{ id: 7, name: "Nobreak SAP", status: "online" }],
      [
        {
          deviceId: 7,
          metricKey: "ups_output_source",
          valueNumeric: null,
          valueText: "Bateria",
        },
        {
          deviceId: 7,
          metricKey: "ups_battery_status",
          valueNumeric: null,
          valueText: "Em bateria",
        },
        {
          deviceId: 7,
          metricKey: "ups_output_load",
          valueNumeric: 45,
          valueText: null,
        },
        {
          deviceId: 7,
          metricKey: "ups_charge",
          valueNumeric: 80,
          valueText: null,
        },
        {
          deviceId: 7,
          metricKey: "ups_runtime",
          valueNumeric: 12,
          valueText: null,
        },
        {
          deviceId: 7,
          metricKey: "ups_seconds_on_battery",
          valueNumeric: 90,
          valueText: null,
        },
      ]
    );
    expect(result).toEqual([
      {
        deviceId: 7,
        name: "Nobreak SAP",
        deviceStatus: "online",
        reachable: true,
        onBattery: true,
        source: "Bateria",
        batteryStatus: "Em bateria",
        loadPercent: 45,
        chargePercent: 80,
        runtimeMinutes: 12,
        secondsOnBattery: 90,
      },
    ]);
  });

  it("nobreak na rede elétrica não está em bateria", () => {
    const result = buildTvUpsStatus(
      [{ id: 1, name: "UPS", status: "online" }],
      [
        {
          deviceId: 1,
          metricKey: "ups_output_source",
          valueNumeric: null,
          valueText: "Rede elétrica",
        },
        {
          deviceId: 1,
          metricKey: "ups_output_load",
          valueNumeric: 30,
          valueText: null,
        },
      ]
    );
    expect(result[0].onBattery).toBe(false);
    expect(result[0].runtimeMinutes).toBeNull();
    expect(result[0].loadPercent).toBe(30);
  });

  it("equipamento offline fica marcado como não alcançável", () => {
    const result = buildTvUpsStatus(
      [{ id: 2, name: "UPS Offline", status: "offline" }],
      []
    );
    expect(result[0].reachable).toBe(false);
    expect(result[0].onBattery).toBe(false);
    expect(result[0].loadPercent).toBeNull();
  });
});
