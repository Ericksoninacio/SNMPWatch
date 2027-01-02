export type ShiftActivityState = "coming" | "going-home" | "home" | null;

/** Janela, em minutos, antes do início e depois do fim do turno em que o
 *  deslocamento (van) é destacado. */
export const DEFAULT_COMMUTE_WINDOW_MINUTES = 90;

type ActivityStatus = "work" | "home" | "off";

function toMinutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Estado de deslocamento em tempo real de um funcionário escalado:
 *
 * - `home`: home office — aparece uma casa (não há deslocamento).
 * - `coming`: faltam até 90 minutos (1h30) para o turno começar — van vindo.
 * - `going-home`: passaram-se até 90 minutos (1h30) do fim do turno — van indo pra
 *   casa.
 * - `null`: turno ativo (já está no posto), folga, horário variável ou fora
 *   da janela de deslocamento — nenhum indicador extra.
 *
 * Turnos que atravessam a meia-noite (ex.: 23:30 - 07:30) são tratados
 * corretamente: a van vindo aparece à noite e a indo pra casa de manhã.
 */
export function getShiftActivityState(input: {
  status: ActivityStatus;
  startTime: string | null;
  endTime: string | null;
  now: Date;
  commuteWindowMinutes?: number;
}): ShiftActivityState {
  const { status, startTime, endTime, now } = input;
  const windowMinutes =
    input.commuteWindowMinutes ?? DEFAULT_COMMUTE_WINDOW_MINUTES;

  // Home office não se desloca: mostra a casa.
  if (status === "home") return "home";

  // Folga ou turno de horário variável: sem indicador de deslocamento.
  if (status !== "work") return null;
  if (!startTime || !endTime) return null;

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = toMinutes(startTime);
  const endMinutes = toMinutes(endTime);

  if (endMinutes <= startMinutes) {
    // Turno noturno (começa num dia e termina no outro).
    if (nowMinutes >= startMinutes - windowMinutes && nowMinutes < startMinutes)
      return "coming";
    // Ainda no turno (da noite ou madrugada): sem indicador extra.
    if (nowMinutes >= startMinutes || nowMinutes < endMinutes) return null;
    if (nowMinutes >= endMinutes && nowMinutes <= endMinutes + windowMinutes)
      return "going-home";
    return null;
  }

  // Turno diurno.
  if (nowMinutes >= startMinutes - windowMinutes && nowMinutes < startMinutes)
    return "coming";
  if (nowMinutes >= startMinutes && nowMinutes < endMinutes) return null;
  if (nowMinutes >= endMinutes && nowMinutes <= endMinutes + windowMinutes)
    return "going-home";
  return null;
}
