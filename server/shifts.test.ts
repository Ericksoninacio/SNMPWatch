import { describe, expect, it } from "vitest";
import {
  buildShiftOverview,
  defaultShiftDayStatus,
  effectiveShiftDayStatus,
  isShiftActiveAt,
  shiftHoursLabel,
  shiftEmployeeName,
  type ShiftOverviewInput,
} from "./shifts";

const SHIFTS = [
  {
    id: 1,
    name: "Administrativo",
    startTime: "07:00",
    endTime: "16:00",
    isActive: 1,
  },
  { id: 2, name: "Turno A", startTime: "07:00", endTime: "16:00", isActive: 1 },
  { id: 3, name: "Turno B", startTime: "15:30", endTime: "00:10", isActive: 1 },
  { id: 4, name: "Turno C", startTime: "23:30", endTime: "07:30", isActive: 1 },
  { id: 5, name: "Folguista", startTime: null, endTime: null, isActive: 1 },
];

// Equipe do exemplo: Alan (Turno A), Lucas (Turno B), Erickson (Turno C) e
// Diego (Folguista). Erickson folga quarta e está home no sábado; Diego está
// home na sexta; Diego cobre Erickson às quartas.
const EMPLOYEES = [
  { id: 1, name: "Alan", username: "alan", isActive: 1, shiftId: 2 },
  { id: 2, name: "Lucas", username: "lucas", isActive: 1, shiftId: 3 },
  { id: 3, name: "Erickson", username: "erickson", isActive: 1, shiftId: 4 },
  { id: 4, name: "Diego", username: "diego", isActive: 1, shiftId: 5 },
];

const DAY_ROWS = [
  { userId: 3, weekday: 3, status: "off" as const }, // Erickson folga quarta
  { userId: 3, weekday: 6, status: "home" as const }, // Erickson home sábado
  { userId: 4, weekday: 5, status: "home" as const }, // Diego home sexta
];

const COVERAGES = [
  { id: 1, coverUserId: 4, coveredUserId: 3, weekday: 3 }, // Diego cobre Erickson qua
];

function input(
  overrides: Partial<ShiftOverviewInput> = {}
): ShiftOverviewInput {
  return {
    shifts: SHIFTS,
    employees: EMPLOYEES,
    dayRows: DAY_ROWS,
    coverages: COVERAGES,
    now: new Date(2026, 11, 23, 10, 0), // quarta-feira
    ...overrides,
  };
}

function build(overrides: Partial<ShiftOverviewInput> = {}) {
  return buildShiftOverview(input(overrides));
}

describe("defaultShiftDayStatus", () => {
  it("usa o padrão 5x2: dias úteis presenciais e fins de semana de folga", () => {
    expect(defaultShiftDayStatus(1)).toBe("work");
    expect(defaultShiftDayStatus(5)).toBe("work");
    expect(defaultShiftDayStatus(0)).toBe("off");
    expect(defaultShiftDayStatus(6)).toBe("off");
  });
});

describe("effectiveShiftDayStatus", () => {
  it("aplica a exceção salva sobre o padrão", () => {
    expect(effectiveShiftDayStatus("home", 3)).toBe("home");
    expect(effectiveShiftDayStatus("off", 2)).toBe("off");
    expect(effectiveShiftDayStatus(null, 6)).toBe("off");
    expect(effectiveShiftDayStatus(undefined, 4)).toBe("work");
  });
});

describe("shiftHoursLabel", () => {
  it("mostra Variável para turno sem horário fixo", () => {
    expect(shiftHoursLabel({ startTime: null, endTime: null })).toBe(
      "Variável"
    );
    expect(shiftHoursLabel({ startTime: "07:00", endTime: "16:00" })).toBe(
      "07:00 - 16:00"
    );
  });
});

describe("shiftEmployeeName", () => {
  it("usa o nome, depois o usuário, depois o id", () => {
    expect(shiftEmployeeName({ id: 1, name: "Alan", username: "alan" })).toBe(
      "Alan"
    );
    expect(shiftEmployeeName({ id: 2, name: null, username: "lucas" })).toBe(
      "lucas"
    );
    expect(shiftEmployeeName({ id: 3, name: null, username: null })).toBe(
      "Usuário 3"
    );
  });
});

describe("isShiftActiveAt", () => {
  it("marca turno diurno apenas dentro do horário", () => {
    const administrativo = SHIFTS[0];
    expect(isShiftActiveAt(administrativo, new Date(2026, 11, 23, 7, 0))).toBe(
      true
    );
    expect(
      isShiftActiveAt(administrativo, new Date(2026, 11, 23, 15, 59))
    ).toBe(true);
    expect(isShiftActiveAt(administrativo, new Date(2026, 11, 23, 16, 0))).toBe(
      false
    );
    expect(isShiftActiveAt(administrativo, new Date(2026, 11, 23, 6, 59))).toBe(
      false
    );
  });

  it("atravessa a meia-noite em turno noturno", () => {
    const turnoC = SHIFTS[3];
    expect(isShiftActiveAt(turnoC, new Date(2026, 11, 23, 23, 30))).toBe(true);
    expect(isShiftActiveAt(turnoC, new Date(2026, 11, 24, 2, 0))).toBe(true);
    expect(isShiftActiveAt(turnoC, new Date(2026, 11, 24, 7, 30))).toBe(false);
    expect(isShiftActiveAt(turnoC, new Date(2026, 11, 24, 12, 0))).toBe(false);
  });

  it("turno que termina em 00:10 continua ativo pouco depois da meia-noite", () => {
    const turnoB = SHIFTS[2];
    expect(isShiftActiveAt(turnoB, new Date(2026, 11, 23, 23, 0))).toBe(true);
    expect(isShiftActiveAt(turnoB, new Date(2026, 11, 24, 0, 5))).toBe(true);
    expect(isShiftActiveAt(turnoB, new Date(2026, 11, 24, 0, 10))).toBe(false);
  });

  it("turno variável nunca é marcado como ativo", () => {
    expect(isShiftActiveAt(SHIFTS[4], new Date(2026, 11, 23, 10, 0))).toBe(
      false
    );
  });
});

describe("buildShiftOverview", () => {
  it("quarta-feira: Diego aparece presencial cobrindo Erickson, que segue de folga", () => {
    const overview = build();
    expect(overview.today.weekday).toBe(3);
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    const erickson = overview.today.entries.find(entry => entry.userId === 3);
    expect(diego?.status).toBe("work");
    expect(diego?.covering).toEqual(["Erickson"]);
    expect(erickson?.status).toBe("off");
    expect(erickson?.coveredBy).toEqual(["Diego"]);
  });

  it("sexta-feira: Diego aparece home office e Erickson presencial", () => {
    const overview = build({ now: new Date(2026, 11, 25, 10, 0) }); // sexta-feira
    expect(overview.today.weekday).toBe(5);
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    const erickson = overview.today.entries.find(entry => entry.userId === 3);
    expect(diego?.status).toBe("home");
    expect(diego?.covering).toEqual([]);
    expect(erickson?.status).toBe("work");
  });

  it("domingo: Alan e Lucas de folga, Erickson de folga, Diego de folga", () => {
    const overview = build({ now: new Date(2026, 11, 27, 10, 0) }); // domingo
    const statuses = Object.fromEntries(
      overview.today.entries.map(entry => [entry.userId, entry.status])
    );
    expect(statuses).toEqual({ 1: "off", 2: "off", 3: "off", 4: "off" });
  });

  it("sábado: Erickson home office e demais de folga", () => {
    const overview = build({ now: new Date(2026, 11, 26, 10, 0) }); // sábado
    const erickson = overview.today.entries.find(entry => entry.userId === 3);
    expect(erickson?.status).toBe("home");
  });

  it("ordena as entradas pelo turno e depois pelo nome", () => {
    const overview = build();
    expect(overview.today.entries.map(entry => entry.name)).toEqual([
      "Alan",
      "Lucas",
      "Erickson",
      "Diego",
    ]);
  });

  it("lista os turnos com rótulo de horário", () => {
    const overview = build();
    expect(overview.shifts.map(shift => shift.hoursLabel)).toEqual([
      "07:00 - 16:00",
      "07:00 - 16:00",
      "15:30 - 00:10",
      "23:30 - 07:30",
      "Variável",
    ]);
  });

  it("expõe a grade semanal efetiva de cada funcionário", () => {
    const overview = build();
    const erickson = overview.employees.find(employee => employee.id === 3);
    const diego = overview.employees.find(employee => employee.id === 4);
    // Erickson: padrão 5x2, folga quarta (exceção) e home sábado (exceção).
    expect(erickson?.days).toEqual([
      "off", // domingo (padrão)
      "work",
      "work",
      "off", // quarta (exceção)
      "work",
      "work",
      "home", // sábado (exceção)
    ]);
    expect(erickson?.overriddenDays[3]).toBe(true);
    expect(erickson?.overriddenDays[1]).toBe(false);
    // Diego: home apenas na sexta.
    expect(diego?.days[5]).toBe("home");
    expect(diego?.days[3]).toBe("work");
  });

  it("ignora usuário inativo e funcionário sem turno no retrato do dia", () => {
    const overview = build({
      employees: [
        ...EMPLOYEES,
        {
          id: 5,
          name: "Inativo",
          username: "inativo",
          isActive: 0,
          shiftId: 2,
        },
        {
          id: 6,
          name: "Sem turno",
          username: "semturno",
          isActive: 1,
          shiftId: null,
        },
      ],
    });
    const ids = overview.today.entries.map(entry => entry.userId);
    expect(ids).toContain(1);
    expect(ids).not.toContain(5);
    expect(ids).not.toContain(6);
    expect(overview.employees.some(employee => employee.id === 5)).toBe(true);
    expect(
      overview.employees.find(employee => employee.id === 6)?.shiftName
    ).toBeNull();
  });

  it("identifica os turnos ativos no instante atual", () => {
    // Às 23:45 o Turno B (15:30-00:10) ainda está no ar e o Turno C (23:30) entrou.
    const overview = build({ now: new Date(2026, 11, 23, 23, 45) });
    expect(overview.today.currentShiftIds).toEqual([3, 4]);
    // Às 10:00 Administrativo e Turno A compartilham o mesmo horário.
    const overviewDay = build({ now: new Date(2026, 11, 23, 10, 0) });
    expect(overviewDay.today.currentShiftIds).toEqual([1, 2]);
  });

  it("descarta regra de cobertura com usuário inexistente", () => {
    const overview = build({
      coverages: [{ id: 9, coverUserId: 4, coveredUserId: 99, weekday: 3 }],
    });
    expect(overview.coverages).toHaveLength(0);
  });
});
