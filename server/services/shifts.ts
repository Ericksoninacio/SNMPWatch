import { and, asc, eq } from "drizzle-orm";
import {
  shiftCoverages,
  userShiftDays,
  userVacations,
  users,
  workShifts,
  type ShiftCoverage,
  type User,
  type UserShiftDay,
  type UserVacation,
  type WorkShift,
} from "../../drizzle/schema";
import { getDb } from "../infrastructure/repositories/core";


/** Status de um dia da semana na escala do funcionário. */
export type ShiftDayStatus = "work" | "home" | "off";

/** Status do retrato do dia: soma o "vacation" (férias) por cima da grade. */
export type ShiftTodayStatus = ShiftDayStatus | "vacation";

/** Período de férias de um funcionário (datas ISO "YYYY-MM-DD" inclusivas). */
export type VacationRange = {
  id: number;
  startDate: string;
  endDate: string;
};

export const WEEKDAY_LABELS_PT = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
] as const;

export const WEEKDAY_SHORT_PT = [
  "Dom",
  "Seg",
  "Ter",
  "Qua",
  "Qui",
  "Sex",
  "Sáb",
] as const;

const SHIFT_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidShiftTime(value: string | null | undefined) {
  return value === null || value === undefined || value === ""
    ? true
    : SHIFT_TIME_PATTERN.test(value);
}

/** Padrão 5x2: dias úteis presenciais, fins de semana de folga. */
export function defaultShiftDayStatus(weekday: number): ShiftDayStatus {
  return weekday >= 1 && weekday <= 5 ? "work" : "off";
}

export function effectiveShiftDayStatus(
  override: ShiftDayStatus | null | undefined,
  weekday: number
): ShiftDayStatus {
  return override ?? defaultShiftDayStatus(weekday);
}

export function shiftEmployeeName(
  employee: Pick<User, "id" | "name" | "username">
) {
  return (
    employee.name?.trim() ||
    employee.username?.trim() ||
    `Usuário ${employee.id}`
  );
}

export function shiftHoursLabel(shift: {
  startTime: string | null;
  endTime: string | null;
}) {
  if (!shift.startTime || !shift.endTime) return "Variável";
  return `${shift.startTime} - ${shift.endTime}`;
}

/**
 * Indica se o turno está ativo no instante informado. Turnos que terminam
 * antes de começar atravessam a meia-noite (ex.: 23:30 - 07:30). Turnos sem
 * horário fixo ("Variável") nunca são marcados como ativos.
 */
export function isShiftActiveAt(
  shift: { startTime: string | null; endTime: string | null },
  now: Date
) {
  if (!shift.startTime || !shift.endTime) return false;
  const [startHour, startMinute] = shift.startTime.split(":").map(Number);
  const [endHour, endMinute] = shift.endTime.split(":").map(Number);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  if (startMinutes === endMinutes) return true;
  if (endMinutes > startMinutes)
    return nowMinutes >= startMinutes && nowMinutes < endMinutes;
  return nowMinutes >= startMinutes || nowMinutes < endMinutes;
}

/**
 * Dia da semana "efetivo" para fins de escala, considerando turnos que
 * atravessam a meia-noite (ex.: Turno C 23:30 - 07:30). Logo após virar o
 * dia, enquanto o turno iniciado na véspera ainda não terminou, o
 * funcionário continua pertencendo ao dia anterior (presencial, cobrindo
 * etc.) — só passa a valer a grade (folga/home/presencial) do novo dia
 * calendário depois do horário de término do turno.
 */
export function effectiveWeekdayForShift(
  shift: { startTime: string | null; endTime: string | null } | undefined,
  calendarWeekday: number,
  now: Date
): number {
  if (!shift?.startTime || !shift.endTime) return calendarWeekday;
  const [startHour, startMinute] = shift.startTime.split(":").map(Number);
  const [endHour, endMinute] = shift.endTime.split(":").map(Number);
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  // Turno diurno (não atravessa a meia-noite): nada muda.
  if (endMinutes >= startMinutes) return calendarWeekday;
  // Turno noturno: antes do horário de término ainda estamos na madrugada
  // do turno que começou no dia anterior.
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (nowMinutes < endMinutes) return (calendarWeekday + 6) % 7;
  return calendarWeekday;
}

/** Janela, em minutos, após o fim do turno em que o deslocamento de saída ainda conta. */
const COMMUTE_WINDOW_MINUTES = 90;

/**
 * Dia da semana (0=dom … 6=sáb) a que pertence a instância corrente de um
 * turno no instante informado. Para turnos diurnos é sempre o dia calendário.
 * Para turnos noturnos (que atravessam a meia-noite): enquanto não chegou o
 * horário de início de hoje, a instância no ar é a que começou ontem, então o
 * dia da instância é o dia anterior; já passou o início de hoje, é o próprio
 * dia. Isso evita confundir a instância "de ontem" (que ainda roda de manhã
 * cedo) com a "de hoje" — ex.: o Turno C (23:30-07:30) às 01:00 de quarta
 * ainda é a instância de terça, não a de quarta.
 */
export function shiftInstanceWeekday(
  shift: { startTime: string | null; endTime: string | null },
  calendarWeekday: number,
  now: Date
): number {
  if (!shift.startTime || !shift.endTime) return calendarWeekday;
  const [startHour, startMinute] = shift.startTime.split(":").map(Number);
  const [endHour, endMinute] = shift.endTime.split(":").map(Number);
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  if (endMinutes > startMinutes) return calendarWeekday; // diurno
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  // Noturno: antes do início de hoje, a instância no ar começou ontem.
  if (nowMinutes < startMinutes) return (calendarWeekday + 6) % 7;
  return calendarWeekday;
}

/**
 * Diz se o folguista deve ser considerado "cobrindo" alguém cujo turno é o
 * informado, numa regra de cobertura do dia `coverageWeekday`. A cobertura vale
 * quando a instância do turno herdado que pertence a esse dia está ativa ou na
 * janela de deslocamento (≤90 min antes para chegar / ≤90 min depois para ir
 * embora).
 *
 * A verificação usa o dia da instância (`shiftInstanceWeekday`) para não
 * confundir a instância "de ontem" (ainda no ar de manhã cedo) com a "de
 * hoje": às 01:00 de quarta o folguista NÃO cobre o Turno C "de quarta", pois
 * a instância no ar (23:30 terça → 07:30 quarta) pertence à terça. Ele só
 * passa a cobrir na janela de chegada da instância de quarta (qua 22:50), que
 * é tratada à parte por ser anterior ao início do turno no calendário.
 * Turnos de horário variável nunca cobrem.
 */
export function isFolguistaCoveringNow(
  shift: { startTime: string | null; endTime: string | null },
  coverageWeekday: number,
  calendarWeekday: number,
  now: Date
): boolean {
  if (!shift.startTime || !shift.endTime) return false;
  const [startHour, startMinute] = shift.startTime.split(":").map(Number);
  const [endHour, endMinute] = shift.endTime.split(":").map(Number);
  const startMinutes = startHour * 60 + startMinute;
  const endMinutes = endHour * 60 + endMinute;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  if (endMinutes > startMinutes) {
    // Turno diurno: ativo ou faltando ≤90 min para começar (sempre do mesmo
    // dia, então a verificação por dia da instância é trivialmente verdadeira).
    return (
      (nowMinutes >= startMinutes && nowMinutes < endMinutes) ||
      (nowMinutes >= startMinutes - COMMUTE_WINDOW_MINUTES &&
        nowMinutes < startMinutes)
    );
  }

  // Turno noturno. Janela de chegada: antes do início de hoje, mas a instância
  // de hoje começa em breve — vale para o dia da cobertura mesmo que a
  // instância no ar seja a de ontem.
  if (
    nowMinutes >= startMinutes - COMMUTE_WINDOW_MINUTES &&
    nowMinutes < startMinutes
  )
    return true;

  // Fora da janela de chegada: só vale se a instância no ar pertence ao dia da
  // regra (ativa agora, ou recém-encerrada dentro da janela de saída).
  if (shiftInstanceWeekday(shift, calendarWeekday, now) !== coverageWeekday)
    return false;
  if (nowMinutes >= startMinutes || nowMinutes < endMinutes) return true;
  return (
    nowMinutes >= endMinutes && nowMinutes < endMinutes + COMMUTE_WINDOW_MINUTES
  );
}

/* --------------------------------- Férias --------------------------------- */

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Data local do calendário (YYYY-MM-DD) de um Date, sem surpresas de fuso. */
export function toISODateLocal(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isValidISODate(value: string) {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

/**
 * Valida um período de férias: formato ISO, data final >= inicial e sem
 * sobreposição com outros períodos do mesmo funcionário. Lança Error com a
 * mensagem amigável exibida na interface.
 */
export function assertVacationRange(input: {
  userId: number;
  startDate: string;
  endDate: string;
  existing: Array<{ userId: number; startDate: string; endDate: string }>;
}) {
  const { userId, startDate, endDate, existing } = input;
  if (!isValidISODate(startDate) || !isValidISODate(endDate))
    throw new Error("Datas inválidas. Use o formato AAAA-MM-DD");
  if (endDate < startDate)
    throw new Error("A data final deve ser igual ou posterior à data inicial");
  const overlapping = existing.some(
    item =>
      item.userId === userId &&
      item.startDate <= endDate &&
      startDate <= item.endDate
  );
  if (overlapping)
    throw new Error("Já existe um período de férias que se sobrepõe a este");
}

/** Período de férias válido na data informada (comparação ISO lexicográfica). */
export function findActiveVacation(
  vacations: Array<{ startDate: string; endDate: string }>,
  isoDate: string
) {
  return (
    vacations.find(
      vacation => vacation.startDate <= isoDate && isoDate <= vacation.endDate
    ) ?? null
  );
}

/**
 * Rótulo do retorno pós-férias: dia seguinte ao fim do período. Ex.: fim
 * 24/01 → "25/01" (com ano quando diferente do ano de referência).
 */
export function formatVacationReturnLabel(
  endDate: string,
  reference: Date
): string | null {
  const returnDate = new Date(`${endDate}T12:00:00`);
  if (Number.isNaN(returnDate.getTime())) return null;
  returnDate.setDate(returnDate.getDate() + 1);
  const label = returnDate.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
  });
  return returnDate.getFullYear() === reference.getFullYear()
    ? label
    : `${label}/${returnDate.getFullYear()}`;
}

export type ShiftOverviewShift = {
  id: number;
  name: string;
  startTime: string | null;
  endTime: string | null;
  hoursLabel: string;
  isActive: boolean;
};

export type ShiftCoverageRule = {
  id: number;
  weekday: number;
  coverUserId: number;
  coveredUserId: number;
  coverName: string;
  coveredName: string;
  /** Tipo de cobertura: "replace" (substitui) ou "accompany" (trabalha junto). */
  coverageType: "replace" | "accompany";
};

export type ShiftOverviewEmployee = {
  id: number;
  name: string | null;
  username: string | null;
  isActive: boolean;
  shiftId: number | null;
  shiftName: string | null;
  shiftHours: string | null;
  /** Status efetivo de cada dia da semana (0 = domingo … 6 = sábado). */
  days: ShiftDayStatus[];
  /** Indica os dias com ajuste manual salvo (folga ou home office). */
  overriddenDays: boolean[];
  /** Regras em que este funcionário cobre outra pessoa. */
  covering: ShiftCoverageRule[];
  /** Regras em que outra pessoa cobre este funcionário. */
  coveredBy: ShiftCoverageRule[];
  /** Períodos de férias cadastrados (ordenados por data inicial). */
  vacations: VacationRange[];
};

export type ShiftTodayEntry = {
  userId: number;
  name: string;
  username: string | null;
  shiftId: number | null;
  shiftName: string;
  shiftHours: string;
  status: ShiftTodayStatus;
  /** true quando a data consultada cai dentro do período de férias. */
  onVacation: boolean;
  /** Rótulo do retorno (ex.: "25/01"); null fora das férias. */
  vacationReturn: string | null;
  /** Em férias sem cobertura configurada e que trabalharia no padrão do dia. */
  coverageNeeded: boolean;
  /** Nomes das pessoas cobertas neste dia da semana. */
  covering: string[];
  /** Nomes de quem cobre este funcionário neste dia da semana. */
  coveredBy: string[];
  /** true quando o funcionário herdou o turno de quem está cobrindo. */
  inheritedShift: boolean;
  /**
   * true quando o folguista (turno variável) está descansando: não está
   * cobrindo ninguém e está fora do horário de trabalho. Nesse caso o status
   * vira "off" (folga) e a interface mostra a casa "já em casa".
   */
  resting: boolean;
};

export type ShiftOverview = {
  shifts: ShiftOverviewShift[];
  employees: ShiftOverviewEmployee[];
  coverages: ShiftCoverageRule[];
  today: {
    weekday: number;
    dateLabel: string;
    currentShiftIds: number[];
    entries: ShiftTodayEntry[];
  };
};

export type ShiftOverviewInput = {
  shifts: Array<
    Pick<WorkShift, "id" | "name" | "startTime" | "endTime" | "isActive">
  >;
  employees: Array<
    Pick<User, "id" | "name" | "username" | "isActive" | "shiftId">
  >;
  dayRows: Array<Pick<UserShiftDay, "userId" | "weekday" | "status">>;
  coverages: Array<
    Pick<
      ShiftCoverage,
      "id" | "coverUserId" | "coveredUserId" | "weekday" | "coverageType"
    >
  >;
  vacations: Array<
    Pick<UserVacation, "id" | "userId" | "startDate" | "endDate">
  >;
  now: Date;
};

/**
 * Monta a visão completa da escala: turnos, funcionários com a grade semanal
 * efetiva, regras de cobertura e o retrato do dia (quem trabalha, quem está
 * home office e quem cobre quem). Cobertura torna o cobridor presencial no
 * dia da semana configurado, sem alterar o status de folga do coberto.
 */
export function buildShiftOverview(input: ShiftOverviewInput): ShiftOverview {
  const { shifts, employees, dayRows, coverages, vacations, now } = input;
  const shiftById = new Map(shifts.map(shift => [shift.id, shift]));
  const employeeById = new Map(
    employees.map(employee => [employee.id, employee])
  );

  const dayOverride = new Map<string, ShiftDayStatus>();
  for (const row of dayRows)
    dayOverride.set(`${row.userId}:${row.weekday}`, row.status);

  // Férias são um recorte por data: só afetam o retrato do dia consultado e
  // não alteram a grade semanal (5x2, folgas e home office).
  const dateStr = toISODateLocal(now);
  const vacationsByUser = new Map<number, VacationRange[]>();
  for (const vacation of vacations) {
    const range = {
      id: vacation.id,
      startDate: vacation.startDate,
      endDate: vacation.endDate,
    };
    const list = vacationsByUser.get(vacation.userId);
    if (list) list.push(range);
    else vacationsByUser.set(vacation.userId, [range]);
  }

  const rules: ShiftCoverageRule[] = coverages
    .map(coverage => {
      const cover = employeeById.get(coverage.coverUserId);
      const covered = employeeById.get(coverage.coveredUserId);
      if (!cover || !covered) return null;
      return {
        id: coverage.id,
        weekday: coverage.weekday,
        coverUserId: coverage.coverUserId,
        coveredUserId: coverage.coveredUserId,
        coverName: shiftEmployeeName(cover),
        coveredName: shiftEmployeeName(covered),
        coverageType: (coverage.coverageType ?? "replace") as "replace" | "accompany",
      } satisfies ShiftCoverageRule;
    })
    .filter((rule): rule is ShiftCoverageRule => rule !== null)
    .sort(
      (left, right) =>
        left.weekday - right.weekday ||
        left.coverName.localeCompare(right.coverName, "pt-BR")
    );

  const employeeOverviews: ShiftOverviewEmployee[] = employees
    .map(employee => {
      const shift =
        employee.shiftId !== null ? shiftById.get(employee.shiftId) : undefined;
      const days: ShiftDayStatus[] = [];
      const overriddenDays: boolean[] = [];
      for (let weekday = 0; weekday <= 6; weekday += 1) {
        const override = dayOverride.get(`${employee.id}:${weekday}`) ?? null;
        days.push(effectiveShiftDayStatus(override, weekday));
        overriddenDays.push(override !== null);
      }
      return {
        id: employee.id,
        name: employee.name,
        username: employee.username,
        isActive: employee.isActive === 1,
        shiftId: shift ? employee.shiftId : null,
        shiftName: shift?.name ?? null,
        shiftHours: shift ? shiftHoursLabel(shift) : null,
        days,
        overriddenDays,
        covering: rules.filter(rule => rule.coverUserId === employee.id),
        coveredBy: rules.filter(rule => rule.coveredUserId === employee.id),
        vacations: vacationsByUser.get(employee.id) ?? [],
      } satisfies ShiftOverviewEmployee;
    })
    .sort((left, right) => left.id - right.id);

  const weekday = now.getDay();
  const entries: ShiftTodayEntry[] = employeeOverviews
    .filter(employee => employee.isActive && employee.shiftId !== null)
    .map(employee => {
      const ownVacations = vacationsByUser.get(employee.id) ?? [];
      const activeVacation = findActiveVacation(ownVacations, dateStr);
      const onVacation = activeVacation !== null;
      // Turno que atravessa a meia-noite (ex.: 23:30 - 07:30): enquanto ainda
      // não bateu o horário de término, o funcionário continua "no turno de
      // ontem" — só passa para a grade do novo dia (folga/home/presencial)
      // depois que o turno efetivamente terminar.
      const employeeShift =
        employee.shiftId !== null ? shiftById.get(employee.shiftId) : undefined;
      
      // Verifica se o funcionário tem turno variável (Folguista) e está cobrindo/acompanhando alguém
      const hasVariableShift = !employeeShift?.startTime || !employeeShift?.endTime;
      // Dia da semana usado para casar as regras de cobertura. Para quem tem
      // horário fixo é o dia efetivo do turno (turno noturno na madrugada
      // ainda pertence ao dia anterior). Para o folguista é definido abaixo,
      // junto com a escolha da cobertura.
      const coverageWeekday = effectiveWeekdayForShift(employeeShift, weekday, now);
      // Cobertura do folguista: percorre as regras de cobertura dos dias
      // relevantes (ontem e hoje) e escolhe a que tem a instância do turno
      // herdado pertencendo ao dia da regra e ativa/janela de deslocamento
      // agora. Isso trata a virada da meia-noite (a instância iniciada ontem
      // ainda no ar mantém o folguista na cobertura de ontem) e evita marcar
      // cobertura de manhã cedo para um turno noturno que só começa à noite
      // (a instância no ar é a de ontem, não a de hoje).
      const folguistaCoveringToday = (() => {
        if (onVacation || !hasVariableShift) return [];
        const previousWeekday = (weekday + 6) % 7;
        const candidates = rules.filter(
          rule =>
            rule.coverUserId === employee.id &&
            (rule.weekday === weekday || rule.weekday === previousWeekday)
        );
        for (const rule of candidates) {
          const covered = employeeById.get(rule.coveredUserId);
          const coveredShift = covered?.shiftId
            ? shiftById.get(covered.shiftId)
            : undefined;
          if (
            coveredShift &&
            isFolguistaCoveringNow(coveredShift, rule.weekday, weekday, now)
          ) {
            return rules.filter(
              other =>
                other.weekday === rule.weekday &&
                other.coverUserId === employee.id
            );
          }
        }
        return [];
      })();
      const coveringToday = hasVariableShift
        ? folguistaCoveringToday
        : rules.filter(
            rule =>
              rule.weekday === coverageWeekday &&
              rule.coverUserId === employee.id
          );
      
      // Se tem turno variável e está cobrindo/acompanhando alguém, herda o turno da pessoa coberta
      let effectiveShiftId = employee.shiftId;
      let effectiveShift = employeeShift;
      let inheritedShift = false;
      
      if (hasVariableShift && coveringToday.length > 0) {
        const coveredUser = employeeById.get(coveringToday[0].coveredUserId);
        if (coveredUser?.shiftId) {
          const coveredShift = shiftById.get(coveredUser.shiftId);
          if (coveredShift) {
            effectiveShiftId = coveredUser.shiftId;
            effectiveShift = coveredShift;
            inheritedShift = true;
          }
        }
      }
      
      // Verifica se é do tipo "accompany" (trabalha junto em home office)
      const isAccompanying = coveringToday.some(rule => rule.coverageType === "accompany");
      
      let employeeWeekday = effectiveWeekdayForShift(effectiveShift, weekday, now);
      // Turno noturno recém-encerrado (dentro da janela de deslocamento): se o
      // funcionário está de folga no dia a que a instância iniciada ontem
      // pertence, ele não estava trabalhando — continua "de folga" em vez de
      // transicionar para a grade do novo dia (o que o faria aparecer
      // presencial + "indo pra casa" num turno que na verdade era coberto).
      if (effectiveShift?.startTime && effectiveShift?.endTime) {
        const [startHour, startMinute] = effectiveShift.startTime
          .split(":")
          .map(Number);
        const [endHour, endMinute] = effectiveShift.endTime
          .split(":")
          .map(Number);
        const startMinutes = startHour * 60 + startMinute;
        const endMinutes = endHour * 60 + endMinute;
        const nowMinutes = now.getHours() * 60 + now.getMinutes();
        if (endMinutes <= startMinutes) {
          const instanceWeekday = (weekday + 6) % 7;
          const recentlyEnded =
            nowMinutes >= endMinutes &&
            nowMinutes < endMinutes + COMMUTE_WINDOW_MINUTES;
          if (
            nowMinutes < startMinutes &&
            recentlyEnded &&
            employee.days[instanceWeekday] === "off"
          ) {
            employeeWeekday = instanceWeekday;
          }
        }
      }
      const baseStatus = employee.days[employeeWeekday];
      // Quem está de férias não cobre ninguém durante o período.
      const covering = coveringToday;
      // A cobertura de um funcionário de férias só vale se quem cobre também
      // não estiver de férias na data.
      const coveredBy = rules
        .filter(
          rule =>
            rule.weekday === employeeWeekday &&
            rule.coveredUserId === employee.id
        )
        .filter(
          rule =>
            findActiveVacation(
              vacationsByUser.get(rule.coverUserId) ?? [],
              dateStr
            ) === null
        );
      
      // O folguista (turno variável) que não está cobrindo ninguém segue a
      // própria grade (folga / home office / presencial). Quando essa grade é
      // folga, ele está "descansando" e a interface mostra a casa "já em casa".
      const isFolguistaResting =
        hasVariableShift &&
        !onVacation &&
        covering.length === 0 &&
        baseStatus === "off";
      // Prioridade do dia:
      // - férias: sempre vacation
      // - "replace" (substitui): sempre work quando tem cobertura
      // - "accompany" (acompanha): home office no mesmo horário da pessoa coberta
      // - senão: segue a grade pessoal (folguista também segue a grade dele)
      let status: ShiftTodayStatus;
      if (onVacation) {
        status = "vacation";
      } else if (covering.length > 0) {
        // Verifica se há pelo menos uma regra do tipo "replace"
        const hasReplaceRule = covering.some(rule => rule.coverageType === "replace");
        if (hasReplaceRule) {
          // Substitui: trabalha presencial no posto da pessoa coberta
          status = "work";
        } else if (isAccompanying) {
          // Acompanha: trabalha em home office no mesmo horário
          status = "home";
        } else {
          status = baseStatus;
        }
      } else {
        status = baseStatus;
      }
      return {
        userId: employee.id,
        name: shiftEmployeeName(employee),
        username: employee.username,
        shiftId: effectiveShiftId,
        shiftName: effectiveShift?.name ?? employee.shiftName ?? "Sem turno",
        shiftHours: effectiveShift ? shiftHoursLabel(effectiveShift) : employee.shiftHours ?? "—",
        status,
        onVacation,
        vacationReturn: activeVacation
          ? formatVacationReturnLabel(activeVacation.endDate, now)
          : null,
        coverageNeeded:
          onVacation && coveredBy.length === 0 && baseStatus !== "off",
        covering: covering.map(rule => rule.coveredName),
        coveredBy: coveredBy.map(rule => rule.coverName),
        inheritedShift,
        resting: isFolguistaResting,
      } satisfies ShiftTodayEntry;
    })
    .sort((left, right) => {
      const shiftOrder = (value: number | null) =>
        value === null ? Number.MAX_SAFE_INTEGER : value;
      if (shiftOrder(left.shiftId) !== shiftOrder(right.shiftId))
        return shiftOrder(left.shiftId) - shiftOrder(right.shiftId);
      return left.name.localeCompare(right.name, "pt-BR");
    });

  return {
    shifts: shifts.map(shift => ({
      id: shift.id,
      name: shift.name,
      startTime: shift.startTime,
      endTime: shift.endTime,
      hoursLabel: shiftHoursLabel(shift),
      isActive: shift.isActive === 1,
    })),
    employees: employeeOverviews,
    coverages: rules,
    today: {
      weekday,
      dateLabel: now.toLocaleDateString("pt-BR", {
        weekday: "long",
        day: "2-digit",
        month: "long",
      }),
      currentShiftIds: shifts
        .filter(shift => shift.isActive === 1 && isShiftActiveAt(shift, now))
        .map(shift => shift.id),
      entries,
    },
  };
}

function isUniqueConstraintError(error: unknown) {
  return (
    error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
  );
}

function assertShiftTimes(startTime: string | null, endTime: string | null) {
  if (!isValidShiftTime(startTime) || !isValidShiftTime(endTime))
    throw new Error("Horário inválido. Use o formato HH:MM (24 horas)");
  if (
    (startTime === null || startTime === "") !==
    (endTime === null || endTime === "")
  )
    throw new Error(
      "Informe início e fim do turno ou deixe ambos vazios para horário variável"
    );
}

async function ensureUserExists(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (rows.length === 0) throw new Error("Usuário não encontrado");
}

export async function listWorkShifts(): Promise<WorkShift[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(workShifts).orderBy(asc(workShifts.id));
}

export async function createWorkShift(input: {
  name: string;
  startTime: string | null;
  endTime: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const name = input.name.trim();
  if (!name) throw new Error("Informe o nome do turno");
  assertShiftTimes(input.startTime, input.endTime);
  try {
    await db
      .insert(workShifts)
      .values({
        name,
        startTime: input.startTime || null,
        endTime: input.endTime || null,
      })
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error))
      throw new Error("Já existe um turno com esse nome");
    throw error;
  }
  const rows = await db
    .select()
    .from(workShifts)
    .where(eq(workShifts.name, name))
    .limit(1);
  return rows[0];
}

export async function updateWorkShift(
  id: number,
  input: { name: string; startTime: string | null; endTime: string | null }
) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const name = input.name.trim();
  if (!name) throw new Error("Informe o nome do turno");
  assertShiftTimes(input.startTime, input.endTime);
  const existing = await db
    .select()
    .from(workShifts)
    .where(eq(workShifts.id, id))
    .limit(1);
  if (existing.length === 0) throw new Error("Turno não encontrado");
  try {
    await db
      .update(workShifts)
      .set({
        name,
        startTime: input.startTime || null,
        endTime: input.endTime || null,
      })
      .where(eq(workShifts.id, id));
  } catch (error) {
    if (isUniqueConstraintError(error))
      throw new Error("Já existe um turno com esse nome");
    throw error;
  }
  const rows = await db
    .select()
    .from(workShifts)
    .where(eq(workShifts.id, id))
    .limit(1);
  return rows[0];
}

export async function deleteWorkShift(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  db.transaction(tx => {
    tx.update(users).set({ shiftId: null }).where(eq(users.shiftId, id));
    tx.delete(workShifts).where(eq(workShifts.id, id));
  });
  return { success: true as const };
}

export async function setEmployeeShift(userId: number, shiftId: number | null) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await ensureUserExists(userId);
  if (shiftId !== null) {
    const shift = await db
      .select({ id: workShifts.id })
      .from(workShifts)
      .where(eq(workShifts.id, shiftId))
      .limit(1);
    if (shift.length === 0) throw new Error("Turno não encontrado");
  }
  await db.update(users).set({ shiftId }).where(eq(users.id, userId));
  return { success: true as const };
}

export async function setShiftDayStatus(
  userId: number,
  weekday: number,
  status: ShiftDayStatus
) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6)
    throw new Error("Dia da semana inválido");
  if (!["work", "home", "off"].includes(status))
    throw new Error("Status de dia inválido");
  await ensureUserExists(userId);
  const match = await db
    .select()
    .from(userShiftDays)
    .where(
      and(eq(userShiftDays.userId, userId), eq(userShiftDays.weekday, weekday))
    )
    .limit(1);
  if (match.length > 0) {
    await db
      .update(userShiftDays)
      .set({ status })
      .where(eq(userShiftDays.id, match[0].id));
  } else {
    await db.insert(userShiftDays).values({ userId, weekday, status }).run();
  }
  return { success: true as const };
}

export async function listShiftCoverages(): Promise<ShiftCoverage[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(shiftCoverages).orderBy(asc(shiftCoverages.id));
}

export async function addShiftCoverage(input: {
  coverUserId: number;
  coveredUserId: number;
  weekday: number;
  coverageType?: "replace" | "accompany";
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const { coverUserId, coveredUserId, weekday, coverageType = "replace" } = input;
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6)
    throw new Error("Dia da semana inválido");
  if (coverUserId === coveredUserId)
    throw new Error("Um funcionário não pode cobrir a si mesmo");
  if (!["replace", "accompany"].includes(coverageType))
    throw new Error("Tipo de cobertura inválido");
  await ensureUserExists(coverUserId);
  await ensureUserExists(coveredUserId);
  const duplicates = await db
    .select()
    .from(shiftCoverages)
    .where(
      and(
        eq(shiftCoverages.coverUserId, coverUserId),
        eq(shiftCoverages.coveredUserId, coveredUserId),
        eq(shiftCoverages.weekday, weekday)
      )
    )
    .limit(1);
  if (duplicates.length > 0)
    throw new Error("Essa cobertura já está cadastrada");
  await db
    .insert(shiftCoverages)
    .values({ coverUserId, coveredUserId, weekday, coverageType })
    .run();
  return { success: true as const };
}

export async function removeShiftCoverage(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(shiftCoverages).where(eq(shiftCoverages.id, id));
  return { success: true as const };
}

/** Cadastra um período de férias (datas ISO inclusivas) para o funcionário. */
export async function addVacation(input: {
  userId: number;
  startDate: string;
  endDate: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await ensureUserExists(input.userId);
  const existing = await db
    .select()
    .from(userVacations)
    .where(eq(userVacations.userId, input.userId));
  assertVacationRange({
    userId: input.userId,
    startDate: input.startDate,
    endDate: input.endDate,
    existing,
  });
  await db
    .insert(userVacations)
    .values({
      userId: input.userId,
      startDate: input.startDate,
      endDate: input.endDate,
    })
    .run();
  return { success: true as const };
}

export async function removeVacation(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(userVacations).where(eq(userVacations.id, id));
  return { success: true as const };
}

export async function getShiftOverview(
  now: Date = new Date()
): Promise<ShiftOverview> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const [shiftRows, userRows, dayRows, coverageRows, vacationRows] =
    await Promise.all([
      db.select().from(workShifts).orderBy(asc(workShifts.id)),
      db
        .select({
          id: users.id,
          name: users.name,
          username: users.username,
          isActive: users.isActive,
          shiftId: users.shiftId,
        })
        .from(users)
        .orderBy(asc(users.id)),
      db.select().from(userShiftDays),
      db.select().from(shiftCoverages),
      db
        .select()
        .from(userVacations)
        .orderBy(asc(userVacations.startDate), asc(userVacations.id)),
    ]);
  return buildShiftOverview({
    shifts: shiftRows,
    employees: userRows,
    dayRows,
    coverages: coverageRows,
    vacations: vacationRows,
    now,
  });
}
