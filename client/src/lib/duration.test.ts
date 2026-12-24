import { describe, expect, it } from "vitest";
import {
  formatDowntime,
  formatOfflineDuration,
  isSnmpUnreachable,
  offlineDurationMs,
  SNMP_REACHABLE_WINDOW_MS,
} from "./duration";

describe("formatDowntime", () => {
  it("formata durações de forma compacta", () => {
    expect(formatDowntime(0)).toBe("0s");
    expect(formatDowntime(999)).toBe("0s");
    expect(formatDowntime(42_000)).toBe("42s");
    expect(formatDowntime(60_000)).toBe("1min");
    expect(formatDowntime(18 * 60_000)).toBe("18min");
    expect(formatDowntime(3 * 3_600_000 + 25 * 60_000)).toBe("3h 25min");
    expect(formatDowntime(5 * 3_600_000)).toBe("5h");
    expect(formatDowntime(2 * 86_400_000 + 4 * 3_600_000)).toBe("2d 4h");
    expect(formatDowntime(48 * 3_600_000)).toBe("2d");
  });

  it("não aceita durações negativas", () => {
    expect(formatDowntime(-5_000)).toBe("0s");
  });
});

describe("offlineDurationMs", () => {
  const now = Date.parse("2026-12-24T18:00:00.000Z");

  it("usa offlineSince como fonte de verdade", () => {
    expect(
      offlineDurationMs(
        {
          status: "offline",
          offlineSince: new Date(now - 3_700_000).toISOString(),
          lastSeenAt: new Date(now - 9_999_000).toISOString(),
        },
        now
      )
    ).toBe(3_700_000);
  });

  it("usa lastSeenAt como fallback em linhas legadas sem offlineSince", () => {
    expect(
      offlineDurationMs(
        {
          status: "offline",
          offlineSince: null,
          lastSeenAt: new Date(now - 120_000),
        },
        now
      )
    ).toBe(120_000);
  });

  it("retorna null fora do offline ou sem referência confiável", () => {
    expect(
      offlineDurationMs(
        { status: "online", offlineSince: new Date(now - 60_000) },
        now
      )
    ).toBeNull();
    expect(
      offlineDurationMs(
        { status: "offline", offlineSince: null, lastSeenAt: null },
        now
      )
    ).toBeNull();
    expect(
      offlineDurationMs({ status: "offline", offlineSince: "inválido" }, now)
    ).toBeNull();
  });

  it("nunca retorna valor negativo", () => {
    expect(
      offlineDurationMs(
        { status: "offline", offlineSince: new Date(now + 5_000) },
        now
      )
    ).toBe(0);
  });
});

describe("formatOfflineDuration", () => {
  it("monta o rótulo legível para cards e listas", () => {
    const now = Date.parse("2026-12-24T18:00:00.000Z");
    expect(
      formatOfflineDuration(
        { status: "offline", offlineSince: new Date(now - 125 * 60_000) },
        now
      )
    ).toBe("fora do ar há 2h 5min");
  });

  it("retorna null quando não há downtime", () => {
    expect(formatOfflineDuration({ status: "online" }, Date.now())).toBeNull();
  });
});

describe("isSnmpUnreachable", () => {
  const now = Date.parse("2026-12-24T18:00:00.000Z");

  it("detecta host alcançável com SNMP indisponível", () => {
    expect(
      isSnmpUnreachable(
        { status: "offline", lastReachableAt: new Date(now - 60_000) },
        now
      )
    ).toBe(true);
  });

  it("ignora confirmações de ping fora da janela", () => {
    expect(
      isSnmpUnreachable(
        {
          status: "offline",
          lastReachableAt: new Date(now - SNMP_REACHABLE_WINDOW_MS - 1),
        },
        now
      )
    ).toBe(false);
  });

  it("ignora dispositivos online, sem marcação ou com data inválida", () => {
    expect(
      isSnmpUnreachable(
        { status: "online", lastReachableAt: new Date(now - 1_000) },
        now
      )
    ).toBe(false);
    expect(
      isSnmpUnreachable({ status: "offline", lastReachableAt: null }, now)
    ).toBe(false);
    expect(isSnmpUnreachable({ status: "offline" }, now)).toBe(false);
    expect(
      isSnmpUnreachable({ status: "offline", lastReachableAt: "inválida" }, now)
    ).toBe(false);
  });
});
