import { describe, expect, it } from "vitest";
import {
  assertVacationRange,
  buildShiftOverview,
  defaultShiftDayStatus,
  effectiveShiftDayStatus,
  effectiveWeekdayForShift,
  findActiveVacation,
  formatVacationReturnLabel,
  isShiftActiveAt,
  shiftHoursLabel,
  shiftEmployeeName,
  toISODateLocal,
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
    vacations: [],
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
    // Cobertura só aparece perto do turno (Turno C 23:30): usamos 23:00,
    // dentro da janela de chegada (90 min antes).
    const overview = build({ now: new Date(2026, 11, 23, 23, 0) });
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

  it("folguista herda turno de quem cobre (Tipo: Substitui)", () => {
    // Perto do turno (Turno C 23:30) para a cobertura valer.
    const overview = build({ now: new Date(2026, 11, 23, 23, 0) }); // quarta 23:00
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    const erickson = overview.today.entries.find(entry => entry.userId === 3);
    // Diego herda o turno de Erickson quando cobre
    expect(diego?.shiftName).toBe("Turno C");
    expect(diego?.inheritedShift).toBe(true);
    // Diego aparece presencial porque está cobrindo
    expect(diego?.status).toBe("work");
    expect(diego?.covering).toContain("Erickson");
  });

  it("folguista acompanha quem cobre (Tipo: Acompanha) - home office", () => {
    // Quinta-feira: Diego acompanha Erickson (trabalha em home office no mesmo horário)
    const overview = build({
      now: new Date(2026, 11, 24, 23, 45), // quinta-feira às 23:45 (Turno C ativo)
      coverages: [
        { id: 1, coverUserId: 4, coveredUserId: 3, weekday: 3 }, // qua: Substitui
        { id: 2, coverUserId: 4, coveredUserId: 3, weekday: 4, coverageType: "accompany" }, // qui: Acompanha
      ],
    });
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    const erickson = overview.today.entries.find(entry => entry.userId === 3);
    
    // Diego herda o turno de Erickson
    expect(diego?.shiftName).toBe("Turno C");
    expect(diego?.inheritedShift).toBe(true);
    // Diego aparece em home office porque está acompanhando
    expect(diego?.status).toBe("home");
    expect(diego?.covering).toContain("Erickson");
  });

  it("ordena as entradas pelo turno e depois pelo nome", () => {
    // Perto do turno (Turno C 23:30) para Diego herdar o turno de Erickson.
    const overview = build({ now: new Date(2026, 11, 23, 23, 0) });
    // Diego herda o turno de Erickson (Turno C), então aparece antes na ordenação
    expect(overview.today.entries.map(entry => entry.name)).toEqual([
      "Alan",
      "Lucas",
      "Diego",
      "Erickson",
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

  describe("turno que atravessa a meia-noite", () => {
    // Turno C (23:30 - 07:30): de sexta para sábado o Erickson só deveria
    // "virar" para a grade de sábado (home office) depois das 07:30 — não
    // na virada do relógio à meia-noite.
    it("madrugada de sábado (00:15), ainda dentro do turno iniciado sexta: segue presencial", () => {
      const overview = build({ now: new Date(2026, 11, 26, 0, 15) }); // sábado 00:15
      expect(overview.today.weekday).toBe(6); // a data do dia continua sendo sábado
      const erickson = overview.today.entries.find(entry => entry.userId === 3);
      expect(erickson?.status).toBe("work");
    });

    it("sábado às 07:45, depois do fim do turno: passa a home office", () => {
      const overview = build({ now: new Date(2026, 11, 26, 7, 45) });
      const erickson = overview.today.entries.find(entry => entry.userId === 3);
      expect(erickson?.status).toBe("home");
    });

    it("turno diurno ou variável nunca empresta o dia anterior", () => {
      // Diego (Folguista, sem horário fixo) à meia-noite de sábado: segue a
      // grade do próprio sábado (folga).
      const overview = build({ now: new Date(2026, 11, 26, 0, 15) });
      const diego = overview.today.entries.find(entry => entry.userId === 4);
      expect(diego?.status).toBe("off");
    });
  });
});

describe("effectiveWeekdayForShift", () => {
  const turnoC = { startTime: "23:30", endTime: "07:30" };
  const turnoDiurno = { startTime: "07:00", endTime: "16:00" };

  it("turno noturno antes do horário de término: usa o dia anterior", () => {
    expect(
      effectiveWeekdayForShift(turnoC, 6, new Date(2026, 11, 26, 0, 15))
    ).toBe(5);
    expect(
      effectiveWeekdayForShift(turnoC, 6, new Date(2026, 11, 26, 7, 29))
    ).toBe(5);
  });

  it("turno noturno depois do horário de término: usa o dia calendário", () => {
    expect(
      effectiveWeekdayForShift(turnoC, 6, new Date(2026, 11, 26, 7, 30))
    ).toBe(6);
    expect(
      effectiveWeekdayForShift(turnoC, 6, new Date(2026, 11, 26, 23, 0))
    ).toBe(6);
  });

  it("turno diurno e sem horário (variável) nunca mudam o dia", () => {
    expect(
      effectiveWeekdayForShift(turnoDiurno, 6, new Date(2026, 11, 26, 0, 15))
    ).toBe(6);
    expect(
      effectiveWeekdayForShift(undefined, 6, new Date(2026, 11, 26, 0, 15))
    ).toBe(6);
  });

  it("domingo de madrugada ainda no turno de sábado: usa sábado (6)", () => {
    expect(
      effectiveWeekdayForShift(turnoC, 0, new Date(2026, 11, 27, 3, 0))
    ).toBe(6);
  });
});

describe("férias", () => {
  // Erickson de férias entre 21 e 26/12/2026 (a data padrão dos testes é 23/12).
  const VACATIONS = [
    { id: 1, userId: 3, startDate: "2026-12-21", endDate: "2026-12-26" },
  ];

  it("valida formato, ordem e sobreposição dos períodos", () => {
    expect(() =>
      assertVacationRange({
        userId: 1,
        startDate: "2027-01-10",
        endDate: "2027-01-05",
        existing: [],
      })
    ).toThrow("A data final deve ser igual ou posterior à data inicial");
    expect(() =>
      assertVacationRange({
        userId: 1,
        startDate: "2027-1-5",
        endDate: "2027-01-10",
        existing: [],
      })
    ).toThrow("Datas inválidas");
    expect(() =>
      assertVacationRange({
        userId: 1,
        startDate: "2027-01-20",
        endDate: "2027-01-25",
        existing: [
          { userId: 1, startDate: "2027-01-10", endDate: "2027-01-24" },
        ],
      })
    ).toThrow("sobrepõe");
    // Sobreposição de OUTRO funcionário não conflita.
    expect(() =>
      assertVacationRange({
        userId: 2,
        startDate: "2027-01-20",
        endDate: "2027-01-25",
        existing: [
          { userId: 1, startDate: "2027-01-10", endDate: "2027-01-24" },
        ],
      })
    ).not.toThrow();
    // Período de um dia só (inicial == final) é válido.
    expect(() =>
      assertVacationRange({
        userId: 1,
        startDate: "2027-01-10",
        endDate: "2027-01-10",
        existing: [],
      })
    ).not.toThrow();
  });

  it("findActiveVacation reconhece o período inclusivo nas bordas", () => {
    const vacations = [{ startDate: "2027-01-10", endDate: "2027-01-24" }];
    expect(findActiveVacation(vacations, "2027-01-10")).not.toBeNull();
    expect(findActiveVacation(vacations, "2027-01-24")).not.toBeNull();
    expect(findActiveVacation(vacations, "2027-01-09")).toBeNull();
    expect(findActiveVacation(vacations, "2027-01-25")).toBeNull();
  });

  it("formatVacationReturnLabel devolve o dia seguinte ao fim do período", () => {
    expect(formatVacationReturnLabel("2027-01-24", new Date(2027, 0, 10))).toBe(
      "25/01"
    );
    // Ano diferente do referenciado entra no rótulo.
    expect(
      formatVacationReturnLabel("2026-12-31", new Date(2026, 11, 25))
    ).toBe("01/01/2027");
  });

  it("toISODateLocal formata a data local (YYYY-MM-DD)", () => {
    expect(toISODateLocal(new Date(2026, 11, 25, 23, 30))).toBe("2026-12-25");
  });

  it("em férias o status vira 'vacation' com rótulo de retorno e a grade semanal fica intacta", () => {
    const overview = build({ vacations: VACATIONS });
    const erickson = overview.today.entries.find(entry => entry.userId === 3);
    expect(erickson?.status).toBe("vacation");
    expect(erickson?.onVacation).toBe(true);
    expect(erickson?.vacationReturn).toBe("27/12");
    // A grade semanal (quarta de folga) não é alterada pelas férias.
    const employee = overview.employees.find(item => item.id === 3);
    expect(employee?.days[3]).toBe("off");
    expect(employee?.vacations).toEqual([
      { id: 1, startDate: "2026-12-21", endDate: "2026-12-26" },
    ]);
  });

  it("mantém a cobertura recorrente quando quem cobre não está de férias", () => {
    // Perto do turno (Turno C 23:30) para a cobertura do folguista valer.
    const overview = build({
      vacations: VACATIONS,
      now: new Date(2026, 11, 23, 23, 0),
    });
    const erickson = overview.today.entries.find(entry => entry.userId === 3);
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    expect(diego?.status).toBe("work");
    expect(diego?.covering).toContain("Erickson");
    expect(erickson?.coveredBy).toContain("Diego");
  });

  it("cobertura não vale se quem cobre também está de férias no dia", () => {
    const overview = build({
      vacations: [
        ...VACATIONS,
        { id: 2, userId: 4, startDate: "2026-12-23", endDate: "2026-12-23" },
      ],
    });
    const erickson = overview.today.entries.find(entry => entry.userId === 3);
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    expect(diego?.status).toBe("vacation");
    // Em férias não se cobra cobertura de ninguém.
    expect(diego?.covering).toEqual([]);
    expect(erickson?.coveredBy).toEqual([]);
    // Quarta do Erickson é folga na grade → não há cobertura "necessária".
    expect(erickson?.coverageNeeded).toBe(false);
  });

  it("coverageNeeded é verdadeiro em dia de trabalho sem cobertura configurada", () => {
    // Alan (Turno A) de férias em dia útil, sem regra cobrindo ele.
    const overview = build({
      vacations: [
        { id: 5, userId: 1, startDate: "2026-12-23", endDate: "2026-12-25" },
      ],
    });
    const alan = overview.today.entries.find(entry => entry.userId === 1);
    expect(alan?.status).toBe("vacation");
    expect(alan?.coverageNeeded).toBe(true);
    expect(alan?.vacationReturn).toBe("26/12");
  });

  it("férias fora da data consultada não afetam o dia", () => {
    const overview = build({
      vacations: [
        { id: 1, userId: 3, startDate: "2027-01-10", endDate: "2027-01-20" },
      ],
    });
    const erickson = overview.today.entries.find(entry => entry.userId === 3);
    expect(erickson?.onVacation).toBe(false);
    expect(erickson?.status).toBe("off");
  });
});

describe("virada da meia-noite — folguista cobrindo turno noturno", () => {
  // Cenário relatado: Lucas (Turno B, 15:30-00:10) folga terça e Diego
  // (Folguista) o cobre. Na virada para quarta, a instância do Turno B ainda
  // está no ar (ou recém-encerrada): Diego continua cobrindo Lucas e Lucas
  // segue de folga — o calendário não pode fazer Diego "trocar" para a regra
  // de quarta nem Lucas virar presencial num turno que nem era dele.
  const MIDNIGHT_DAY_ROWS = [
    ...DAY_ROWS,
    { userId: 2, weekday: 2, status: "off" as const }, // Lucas folga terça
  ];
  const MIDNIGHT_COVERAGES = [
    ...COVERAGES,
    { id: 5, coverUserId: 4, coveredUserId: 2, weekday: 2 }, // Diego cobre Lucas ter
  ];

  function midnightBuild(now: Date) {
    return build({
      now,
      dayRows: MIDNIGHT_DAY_ROWS,
      coverages: MIDNIGHT_COVERAGES,
    });
  }

  it("00:00 de quarta (Turno B ainda ativo): Diego cobre Lucas, Lucas de folga", () => {
    const overview = midnightBuild(new Date(2026, 11, 30, 0, 0));
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    const lucas = overview.today.entries.find(entry => entry.userId === 2);
    expect(diego?.shiftName).toBe("Turno B");
    expect(diego?.inheritedShift).toBe(true);
    expect(diego?.covering).toEqual(["Lucas"]);
    expect(diego?.status).toBe("work");
    expect(lucas?.status).toBe("off");
    expect(lucas?.coveredBy).toEqual(["Diego"]);
  });

  it("00:24 de quarta (Turno B recém-encerrado): Diego segue cobrindo Lucas", () => {
    const overview = midnightBuild(new Date(2026, 11, 30, 0, 24));
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    const lucas = overview.today.entries.find(entry => entry.userId === 2);
    expect(diego?.shiftName).toBe("Turno B");
    expect(diego?.covering).toEqual(["Lucas"]);
    expect(diego?.status).toBe("work");
    expect(lucas?.status).toBe("off");
    expect(lucas?.coveredBy).toEqual(["Diego"]);
  });

  it("fora da janela de deslocamento (01:45) Lucas volta à grade de quarta", () => {
    const overview = midnightBuild(new Date(2026, 11, 30, 1, 45));
    const lucas = overview.today.entries.find(entry => entry.userId === 2);
    // Fora dos 90 min (1h30) pós-turno (Turno B sai às 00:10 → janela até 01:40),
    // Lucas transiciona para a grade de quarta.
    expect(lucas?.status).toBe("work");
  });
});

describe("folguista só aparece cobrindo perto do turno", () => {
  // Diego (Folguista) cobre Erickson (Turno C, 23:30-07:30) às quartas.
  // A cobertura só deve aparecer quando a instância do Turno C é a do dia e
  // está ativa ou na janela de chegada — não de manhã bem cedo.
  it("de manhã (08:00) Diego NÃO aparece cobrindo o Turno C das 23:30", () => {
    const overview = build({ now: new Date(2026, 11, 23, 8, 0) }); // quarta 08:00
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    expect(diego?.covering).toEqual([]);
    expect(diego?.inheritedShift).toBe(false);
    expect(diego?.shiftName).toBe("Folguista");
  });

  it("na janela de chegada (23:00) Diego aparece cobrindo Erickson", () => {
    const overview = build({ now: new Date(2026, 11, 23, 23, 0) }); // quarta 23:00
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    expect(diego?.covering).toEqual(["Erickson"]);
    expect(diego?.inheritedShift).toBe(true);
    expect(diego?.shiftName).toBe("Turno C");
  });

  it("durante o turno (23:45) Diego aparece cobrindo Erickson", () => {
    const overview = build({ now: new Date(2026, 11, 23, 23, 45) }); // quarta 23:45
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    expect(diego?.covering).toEqual(["Erickson"]);
    expect(diego?.inheritedShift).toBe(true);
  });

  it("na madrugada (00:30 qui) Diego segue cobrindo Erickson (Turno C ativo)", () => {
    // Turno C qua 23:30 → qui 07:30. Às 00:30 de quinta ainda está ativo.
    const overview = build({ now: new Date(2026, 11, 24, 0, 30) }); // quinta 00:30
    const diego = overview.today.entries.find(entry => entry.userId === 4);
    expect(diego?.covering).toEqual(["Erickson"]);
    expect(diego?.inheritedShift).toBe(true);
  });
});
