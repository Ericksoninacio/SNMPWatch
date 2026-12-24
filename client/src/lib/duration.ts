/**
 * Formatação de durações para o downtime real dos dispositivos.
 *
 * Formato compacto e consistente entre cards, listas e detalhes:
 * `42s` · `18min` · `3h 25min` · `2d 4h`.
 */
export function formatDowntime(milliseconds: number): string {
  const ms = Math.max(0, milliseconds);
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 60) return `${totalMinutes}min`;
  const totalHours = Math.floor(ms / 3_600_000);
  if (totalHours < 24) {
    const minutes = Math.floor((ms - totalHours * 3_600_000) / 60_000);
    return minutes > 0 ? `${totalHours}h ${minutes}min` : `${totalHours}h`;
  }
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms - days * 86_400_000) / 3_600_000);
  return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
}

export type OfflineDurationSource = {
  status?: string | null;
  offlineSince?: Date | string | null;
  lastSeenAt?: Date | string | null;
};

/**
 * Duração real fora do ar em milissegundos.
 *
 * Fonte de verdade: `offlineSince` (início do período offline ativo). Para
 * linhas legadas sem o campo, usa `lastSeenAt` (última consulta bem-sucedida)
 * como aproximação. Nunca usa `lastCheckedAt`, porque ele representa a última
 * tentativa de coleta (atualizada a cada ciclo), não o downtime.
 *
 * Retorna `null` quando o dispositivo não está offline ou não há referência
 * de início confiável.
 */
export function offlineDurationMs(
  source: OfflineDurationSource,
  now: number
): number | null {
  if (source.status && source.status !== "offline") return null;
  const raw = source.offlineSince ?? source.lastSeenAt;
  if (!raw) return null;
  const time = new Date(raw).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(0, now - time);
}

/** Rótulo pronto para cards/listas: "fora do ar há 3h 25min" ou null. */
export function formatOfflineDuration(
  source: OfflineDurationSource,
  now: number
): string | null {
  const milliseconds = offlineDurationMs(source, now);
  if (milliseconds === null) return null;
  return `fora do ar há ${formatDowntime(milliseconds)}`;
}

/**
 * Janela em que a confirmação de ping ainda é considerada "recente" para
 * diferenciar "host fora do ar" de "host alcançável com SNMP indisponível".
 */
export const SNMP_REACHABLE_WINDOW_MS = 10 * 60 * 1000;

export type ReachableStateSource = {
  status?: string | null;
  lastReachableAt?: Date | string | null;
};

/**
 * true quando o dispositivo está sem coleta (offline) mas o host respondeu ao
 * ping há pouco — o problema é o SNMP (desativado, comunidade inválida ou
 * porta bloqueada), não a rede.
 */
export function isSnmpUnreachable(
  device: ReachableStateSource,
  now: number
): boolean {
  if (!device.lastReachableAt) return false;
  if (device.status && device.status !== "offline") return false;
  const time = new Date(device.lastReachableAt).getTime();
  if (Number.isNaN(time)) return false;
  return now - time < SNMP_REACHABLE_WINDOW_MS;
}
