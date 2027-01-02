import { describe, expect, it } from "vitest";
import {
  getShiftActivityState,
  DEFAULT_COMMUTE_WINDOW_MINUTES,
} from "./shiftActivity";

const at = (hours: number, minutes: number) =>
  new Date(2026, 11, 23, hours, minutes);

describe("getShiftActivityState", () => {
  it("home office mostra a casa em qualquer horário", () => {
    expect(
      getShiftActivityState({
        status: "home",
        startTime: "07:00",
        endTime: "16:00",
        now: at(10, 0),
      })
    ).toBe("home");
    expect(
      getShiftActivityState({
        status: "home",
        startTime: null,
        endTime: null,
        now: at(23, 0),
      })
    ).toBe("home");
  });

  it("folga e turno variável não mostram indicador", () => {
    expect(
      getShiftActivityState({
        status: "off",
        startTime: "07:00",
        endTime: "16:00",
        now: at(6, 45),
      })
    ).toBeNull();
    expect(
      getShiftActivityState({
        status: "work",
        startTime: null,
        endTime: null,
        now: at(6, 45),
      })
    ).toBeNull();
  });

  it("turno diurno: van vindo 40 min antes, ativo no horário, van indo pra casa 40 min depois", () => {
    const shift = {
      status: "work" as const,
      startTime: "07:00",
      endTime: "16:00",
    };
    // Faltando exatamente 40 min → van vindo.
    expect(getShiftActivityState({ ...shift, now: at(6, 20) })).toBe("coming");
    // 39 min antes → ainda van vindo.
    expect(getShiftActivityState({ ...shift, now: at(6, 21) })).toBe("coming");
    // 41 min antes → nada.
    expect(getShiftActivityState({ ...shift, now: at(6, 19) })).toBeNull();
    // No início do turno → ativo (sem indicador extra).
    expect(getShiftActivityState({ ...shift, now: at(7, 0) })).toBeNull();
    // Durante o turno → nada.
    expect(getShiftActivityState({ ...shift, now: at(12, 0) })).toBeNull();
    // No fim exato do turno já é hora de ir embora.
    expect(getShiftActivityState({ ...shift, now: at(16, 0) })).toBe(
      "going-home"
    );
    // 10 min depois do fim → van indo pra casa.
    expect(getShiftActivityState({ ...shift, now: at(16, 10) })).toBe(
      "going-home"
    );
    // Exatamente 40 min depois → van indo pra casa.
    expect(getShiftActivityState({ ...shift, now: at(16, 40) })).toBe(
      "going-home"
    );
    // 41 min depois → nada.
    expect(getShiftActivityState({ ...shift, now: at(16, 41) })).toBeNull();
  });

  it("turno noturno 23:30 - 07:30 atravessa a meia-noite", () => {
    const shift = {
      status: "work" as const,
      startTime: "23:30",
      endTime: "07:30",
    };
    // Van vindo à noite (janela 22:50 - 23:30).
    expect(getShiftActivityState({ ...shift, now: at(23, 0) })).toBe("coming");
    expect(getShiftActivityState({ ...shift, now: at(22, 50) })).toBe("coming");
    // 45 min antes → fora da janela.
    expect(getShiftActivityState({ ...shift, now: at(22, 45) })).toBeNull();
    // Ativo durante a noite.
    expect(getShiftActivityState({ ...shift, now: at(23, 45) })).toBeNull();
    expect(getShiftActivityState({ ...shift, now: at(2, 0) })).toBeNull();
    // Van indo pra casa de manhã (07:30 - 08:10).
    expect(getShiftActivityState({ ...shift, now: at(7, 45) })).toBe(
      "going-home"
    );
    expect(getShiftActivityState({ ...shift, now: at(8, 15) })).toBeNull();
    // Longe do turno → nada.
    expect(getShiftActivityState({ ...shift, now: at(12, 0) })).toBeNull();
  });

  it("usa uma janela de deslocamento configurável", () => {
    const shift = {
      status: "work" as const,
      startTime: "07:00",
      endTime: "16:00",
    };
    expect(
      getShiftActivityState({
        ...shift,
        now: at(6, 45),
        commuteWindowMinutes: 15,
      })
    ).toBe("coming");
    expect(
      getShiftActivityState({
        ...shift,
        now: at(6, 30),
        commuteWindowMinutes: 15,
      })
    ).toBeNull();
  });

  it("a janela padrão é de 40 minutos", () => {
    expect(DEFAULT_COMMUTE_WINDOW_MINUTES).toBe(40);
  });
});
