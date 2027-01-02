/**
 * Disponibilidade de computadores vindos do GLPI.
 *
 * O computador é considerado "online" quando mandou notícia recente por
 * qualquer via: heartbeat do agente Windows (janela curta) ou contato do
 * agente GLPI com o servidor GLPI (janela maior, pois o inventário chega com
 * menos frequência). Para a UI as duas fontes são a mesma coisa.
 */

/** Janela do heartbeat do agente Windows. */
export const AGENT_ONLINE_WINDOW_MS = 15 * 60 * 1000;

/**
 * Janela do contato do GLPI ("último contato"/"última atualização de
 * inventário"): o agente GLPI reporta com menos frequência que o agente
 * Windows, então vale como disponibilidade por 1 hora.
 */
export const GLPI_ONLINE_WINDOW_MS = 60 * 60 * 1000;

/** Converte a data do GLPI ("YYYY-MM-DD HH:mm:ss") para Date local. */
export function parseGlpiDateTime(
  value: string | null | undefined
): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("0000-00-00")) return null;
  const isoLike = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? trimmed.replace(" ", "T")
    : trimmed;
  const parsed = new Date(isoLike);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function laterDate(
  left: Date | null | undefined,
  right: Date | null
): Date | null {
  if (!left) return right ?? null;
  if (!right) return left;
  return left.getTime() >= right.getTime() ? left : right;
}

export type GlpiAvailabilityPrevious = {
  status: string | null;
  agentLastSeenAt: Date | null;
  offlineSince: Date | null;
};

export type GlpiStatusPatch = Partial<{
  status: "online" | "offline";
  offlineSince: Date | null;
  lastError: string | null;
}>;

/**
 * Decide o status do computador a partir do contato mais recente conhecido.
 * `glpiLastUpdate` é a "última atualização de inventário"/"último contato"
 * vinda do GLPI — vale como se fosse o momento em que o agente enviou dados.
 * Um heartbeat real mais recente do agente Windows prevalece (janela curta).
 */
export function resolveGlpiAvailability(
  previous: GlpiAvailabilityPrevious | undefined,
  glpiLastUpdate: Date | null,
  now: number = Date.now()
): {
  agentLastSeenAt: Date | null;
  statusPatch: GlpiStatusPatch;
} {
  const agentLastSeenAt = laterDate(previous?.agentLastSeenAt, glpiLastUpdate);
  const glpiIsRecent =
    glpiLastUpdate !== null &&
    now - glpiLastUpdate.getTime() <= GLPI_ONLINE_WINDOW_MS;
  const agentIsRecent =
    agentLastSeenAt !== null &&
    now - agentLastSeenAt.getTime() <= AGENT_ONLINE_WINDOW_MS;
  const statusPatch: GlpiStatusPatch =
    glpiIsRecent || agentIsRecent
      ? { status: "online", offlineSince: null, lastError: null }
      : previous?.status === "online"
        ? {
            status: "offline",
            offlineSince: previous.offlineSince ?? new Date(now),
            lastError: "Sem heartbeat do agente Windows",
          }
        : {};
  return { agentLastSeenAt, statusPatch };
}
