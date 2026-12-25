import { describe, expect, it } from "vitest";
import { buildTvSummary, selectActiveAlertsForTv, type RawAlert } from "./tv";

const alert = (a: Partial<RawAlert> & Pick<RawAlert, "id">): RawAlert => ({
  deviceName: "Switch Core",
  deviceType: "network",
  severity: "warning",
  description: "Porta caída",
  status: "open",
  occurrenceCount: 1,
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
        "lastSeenAt",
        "location",
        "occurrenceCount",
        "severity",
        "status",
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
    expect(result.serverTime.toISOString()).toBe("2026-12-24T10:00:00.000Z");
  });

  it("retorna resumo nulo quando o banco está indisponível", () => {
    const result = buildTvSummary({
      now: new Date("2026-12-24T10:00:00Z"),
      overview: { connected: false },
      alerts: [],
      shift,
    });
    expect(result.summary).toBeNull();
    expect(result.alerts).toEqual([]);
  });
});
