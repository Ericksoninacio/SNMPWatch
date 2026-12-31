import { describe, expect, it } from "vitest";
import {
  buildEnvironmentAlertMessage,
  buildEnvironmentNormalizedMessage,
  evaluateEnvironmentAlert,
  formatEnvironmentValue,
  isReadingOutOfRange,
  type EnvironmentAlertPolicy,
  type EnvironmentReadingInput,
} from "./environmentAlerts";

const policy: EnvironmentAlertPolicy = {
  enabled: true,
  temperatureHigh: 29,
  humidityHigh: 70,
  repeatIntervalMinutes: 10,
};

const hotReading: EnvironmentReadingInput = {
  deviceName: "Sala",
  temperature: 31.5,
  humidity: 62,
};

const normalReading: EnvironmentReadingInput = {
  deviceName: "Sala",
  temperature: 27.8,
  humidity: 55,
};

const NOW = new Date("2026-12-24T15:00:00.000Z").getTime();

describe("alertas de ambiente · avaliação", () => {
  it("não decide com recursos desabilitados ou sem leituras", () => {
    expect(
      evaluateEnvironmentAlert({
        policy: { ...policy, enabled: false },
        readings: [hotReading],
        alertActive: false,
        lastAlertAt: null,
        now: NOW,
      })
    ).toEqual({ action: "none" });
    expect(
      evaluateEnvironmentAlert({
        policy,
        readings: [],
        alertActive: false,
        lastAlertAt: null,
        now: NOW,
      })
    ).toEqual({ action: "none" });
  });

  it("alerta na primeira leitura acima do limite", () => {
    const decision = evaluateEnvironmentAlert({
      policy,
      readings: [hotReading],
      alertActive: false,
      lastAlertAt: null,
      now: NOW,
    });
    expect(decision.action).toBe("alert");
    if (decision.action !== "alert") return;
    expect(decision.message).toContain("Alerta de ambiente");
    expect(decision.message).toContain("Sala");
    expect(decision.message).toContain("31.5 °C");
    expect(decision.message).toContain("limite 29 °C");
    expect(decision.message).toContain("a cada 10 min");
  });

  it("considera no limite como fora da faixa (>=)", () => {
    expect(
      isReadingOutOfRange(
        { deviceName: null, temperature: 29, humidity: null },
        policy
      )
    ).toBe(true);
    expect(
      isReadingOutOfRange(
        { deviceName: null, temperature: 28.9, humidity: null },
        policy
      )
    ).toBe(false);
  });

  it("alerta por umidade elevada mesmo com temperatura normal", () => {
    const decision = evaluateEnvironmentAlert({
      policy,
      readings: [{ deviceName: "Corredor", temperature: 25, humidity: 82 }],
      alertActive: false,
      lastAlertAt: null,
      now: NOW,
    });
    expect(decision.action).toBe("alert");
    if (decision.action !== "alert") return;
    expect(decision.message).toContain("Corredor");
    expect(decision.message).toContain("umidade 82 %");
    expect(decision.message).toContain("limite 70 %");
  });

  it("respeita o intervalo de repetição enquanto fora da faixa", () => {
    const withinInterval = NOW - 5 * 60_000;
    expect(
      evaluateEnvironmentAlert({
        policy,
        readings: [hotReading],
        alertActive: true,
        lastAlertAt: withinInterval,
        now: NOW,
      })
    ).toEqual({ action: "none" });
    const atInterval = NOW - policy.repeatIntervalMinutes * 60_000;
    expect(
      evaluateEnvironmentAlert({
        policy,
        readings: [hotReading],
        alertActive: true,
        lastAlertAt: atInterval,
        now: NOW,
      }).action
    ).toBe("alert");
  });

  it("envia a normalização uma única vez, ao voltar à faixa", () => {
    const normalized = evaluateEnvironmentAlert({
      policy,
      readings: [normalReading],
      alertActive: true,
      lastAlertAt: NOW - 60_000,
      now: NOW,
    });
    expect(normalized.action).toBe("normalized");
    if (normalized.action !== "normalized") return;
    expect(normalized.message).toContain("Ambiente normalizado");
    expect(normalized.message).toContain("27.8 °C");
    expect(normalized.message).toContain("podem ficar calmos");

    // Sem alerta ativo, leitura normal não gera mensagem repetida.
    expect(
      evaluateEnvironmentAlert({
        policy,
        readings: [normalReading],
        alertActive: false,
        lastAlertAt: null,
        now: NOW,
      })
    ).toEqual({ action: "none" });
  });

  it("inclui apenas os equipamentos fora da faixa na mensagem", () => {
    const decision = evaluateEnvironmentAlert({
      policy,
      readings: [
        normalReading,
        { deviceName: "Depósito", temperature: 40, humidity: 90 },
      ],
      alertActive: false,
      lastAlertAt: null,
      now: NOW,
    });
    expect(decision.action).toBe("alert");
    if (decision.action !== "alert") return;
    expect(decision.message).toContain("Depósito");
    expect(decision.message).not.toContain("Sala");
  });

  it("lida com leituras sem nome de dispositivo", () => {
    const message = buildEnvironmentAlertMessage({
      readings: [{ deviceName: null, temperature: 30, humidity: null }],
      policy,
      now: new Date(NOW),
    });
    expect(message).toContain("Termostato");
  });
});

describe("alertas de ambiente · formatação", () => {
  it("formata valores com uma casa decimal e unidade", () => {
    expect(formatEnvironmentValue(null, " °C")).toBe("sem leitura");
    expect(formatEnvironmentValue(31.46, " °C")).toBe("31.5 °C");
    expect(formatEnvironmentValue(70, " %")).toBe("70 %");
  });

  it("monta a mensagem de normalização sem limites por leitura", () => {
    const message = buildEnvironmentNormalizedMessage({
      readings: [hotReading],
      now: new Date(NOW),
    });
    expect(message).toContain("Ambiente normalizado");
    expect(message).not.toContain("(limite");
  });
});
