import { getGlpiSettings } from "./db";
import {
  collectionRows,
  decryptGlpiSecret,
  glpiRequest,
  withGlpiSession,
} from "./glpi";

/**
 * Integração com os chamados (Tickets) do GLPI, reutilizando a URL base e os
 * tokens (App-Token / User-Token) já configurados em "Configurações > GLPI e
 * computadores". Os tokens nunca saem do servidor: cada operação abre uma
 * sessão na API REST do GLPI (initSession), executa e a encerra (killSession),
 * no mesmo padrão já usado pela sincronização de computadores.
 */

type GlpiCredentials = { baseUrl: string; appToken: string; userToken: string };

type RawTicket = Record<string, unknown>;

/** Máximo de chamados buscados por consulta (a paginação/filtro é feita aqui). */
const MAX_TICKETS = 1000;

/** Status padrão do Ticket no GLPI (constante de núcleo, não configurável). */
export const GLPI_TICKET_STATUS: Record<number, string> = {
  1: "Novo",
  2: "Em atendimento",
  3: "Pendente",
  4: "Solucionado",
  5: "Fechado",
};

export const GLPI_TICKET_TYPE: Record<number, string> = {
  1: "Incidente",
  2: "Requisição",
};

export const GLPI_TICKET_PRIORITY: Record<number, string> = {
  1: "Muito baixa",
  2: "Baixa",
  3: "Média",
  4: "Alta",
  5: "Muito alta",
};

export const GLPI_TICKET_URGENCY: Record<number, string> = {
  ...GLPI_TICKET_PRIORITY,
};

export type GlpiTicketSummary = {
  id: number;
  title: string;
  status: number | null;
  statusLabel: string;
  priority: number | null;
  priorityLabel: string;
  urgency: number | null;
  urgencyLabel: string;
  type: number | null;
  typeLabel: string;
  category: string | null;
  requester: string | null;
  technician: string | null;
  openedAt: string | null;
  updatedAt: string | null;
  observedByGlpiUser: boolean;
};

export type GlpiTicketFollowup = {
  id: number;
  content: string;
  createdAt: string | null;
  author: string | null;
};

export type GlpiTicketDetails = GlpiTicketSummary & {
  content: string | null;
  followups: GlpiTicketFollowup[];
};

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim()))
    return Number(value.trim());
  return null;
}

/** Converte um valor de dropdown/relação do GLPI em um nome legível. */
function displayName(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number") return `#${value}`;
  if (Array.isArray(value)) {
    const names = value
      .map(displayName)
      .filter((name): name is string => !!name);
    return names.length ? names.join(", ") : null;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const name =
      record.name ??
      record.completename ??
      record.login ??
      record.realname ??
      (record.common_fields as Record<string, unknown> | undefined)?.name;
    if (typeof name === "string" && name.trim()) return name.trim();
    const id = toNumber(record.id);
    return id ? `#${id}` : null;
  }
  return null;
}

/** IDs de observador de um chamado (pode vir como número, string "1,2" ou array). */
export function observerIds(value: unknown): number[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(observerIds);
  const single = toNumber(value);
  if (single !== null) return [single];
  if (typeof value === "string")
    return value
      .split(/[,\s]+/)
      .map(toNumber)
      .filter((id): id is number => id !== null);
  if (typeof value === "object") {
    const id = toNumber((value as Record<string, unknown>).id);
    return id ? [id] : [];
  }
  return [];
}

function labelFor(
  map: Record<number, string>,
  value: number | null,
  prefix: string
) {
  if (value === null) return "—";
  return map[value] ?? `${prefix} ${value}`;
}

export function normalizeTicket(
  row: RawTicket,
  glpiUserId: number | null
): GlpiTicketSummary {
  const id = toNumber(row.id) ?? 0;
  const status = toNumber(row.status);
  const priority = toNumber(row.priority);
  const urgency = toNumber(row.urgency);
  const type = toNumber(row.type);
  const observers = observerIds(row.users_id_observer);
  return {
    id,
    title: displayName(row.name) ?? `Chamado #${id}`,
    status,
    statusLabel: labelFor(GLPI_TICKET_STATUS, status, "Status"),
    priority,
    priorityLabel: labelFor(GLPI_TICKET_PRIORITY, priority, "Prioridade"),
    urgency,
    urgencyLabel: labelFor(GLPI_TICKET_URGENCY, urgency, "Urgência"),
    type,
    typeLabel: labelFor(GLPI_TICKET_TYPE, type, "Tipo"),
    category:
      displayName(row.itilcategories_id) ??
      displayName(row.itilcategory) ??
      null,
    requester:
      displayName(row.users_id_requester) ??
      displayName(row._users_id_requester) ??
      displayName(row.requester) ??
      null,
    technician:
      displayName(row.users_id_assign) ??
      displayName(row._users_id_assign) ??
      displayName(row.assign) ??
      null,
    openedAt: typeof row.date === "string" ? row.date : null,
    updatedAt: typeof row.date_mod === "string" ? row.date_mod : null,
    observedByGlpiUser: glpiUserId !== null && observers.includes(glpiUserId),
  };
}

function toTime(value: string | null) {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

/** Carrega e decripta as credenciais GLPI salvas; lança mensagem amigável. */
async function loadCredentials(): Promise<GlpiCredentials> {
  const settings = await getGlpiSettings();
  if (!settings)
    throw new Error(
      "O GLPI ainda não foi configurado. Acesse Configurações > GLPI e computadores."
    );
  if (!settings.appTokenEncrypted || !settings.userTokenEncrypted)
    throw new Error(
      "Os tokens do GLPI não foram configurados. Acesse Configurações > GLPI e computadores."
    );
  return {
    baseUrl: settings.baseUrl,
    appToken: decryptGlpiSecret(settings.appTokenEncrypted),
    userToken: decryptGlpiSecret(settings.userTokenEncrypted),
  };
}

/** Campos de e-mail do usuário no GLPI (principal + e-mails alternativos). */
function glpiUserEmails(row: RawTicket): string[] {
  const emails: string[] = [];
  for (const key of [
    "email",
    "email1",
    "email2",
    "email3",
    "email4",
    "email5",
  ]) {
    const value = row[key];
    if (typeof value === "string" && value.trim())
      emails.push(value.trim().toLowerCase());
  }
  return emails;
}

const GLPI_USER_DIRECTORY_TTL_MS = 10 * 60_000;
let glpiUserDirectoryCache: {
  baseUrl: string;
  map: Map<string, number>;
  at: number;
} | null = null;

/**
 * Diretório de usuários do GLPI (e-mail minúsculo -> ID do usuário), usado
 * para vincular o usuário do SNMPWatch ao usuário correspondente do GLPI pelo
 * e-mail corporativo. Mantido em cache por 10 minutos por URL base.
 */
async function getGlpiUserDirectory(
  credentials: GlpiCredentials,
  sessionToken: string
): Promise<Map<string, number>> {
  if (
    glpiUserDirectoryCache &&
    glpiUserDirectoryCache.baseUrl === credentials.baseUrl &&
    Date.now() - glpiUserDirectoryCache.at < GLPI_USER_DIRECTORY_TTL_MS
  )
    return glpiUserDirectoryCache.map;
  const rows = await glpiRequest<RawTicket[] | { data?: RawTicket[] }>(
    credentials.baseUrl,
    credentials.appToken,
    sessionToken,
    "/User?range=0-4999"
  );
  const map = new Map<string, number>();
  for (const row of collectionRows(rows)) {
    const id = toNumber(row.id);
    if (!id) continue;
    for (const email of glpiUserEmails(row)) {
      if (!map.has(email)) map.set(email, id);
    }
  }
  glpiUserDirectoryCache = {
    baseUrl: credentials.baseUrl,
    map,
    at: Date.now(),
  };
  return map;
}

async function fetchTicketRows(
  credentials: GlpiCredentials,
  sessionToken: string
): Promise<RawTicket[]> {
  const rows = await glpiRequest<RawTicket[] | { data?: RawTicket[] }>(
    credentials.baseUrl,
    credentials.appToken,
    sessionToken,
    `/Ticket?range=0-${MAX_TICKETS - 1}&expand_dropdowns=true`
  );
  return collectionRows(rows);
}

/**
 * Visão pessoal: chamados observados pelo usuário do GLPI vinculado pelo
 * e-mail corporativo de quem está logado, e chamados pendentes. Uma única
 * sessão atende os dois blocos. Se o e-mail não estiver cadastrado ou não
 * corresponder a nenhum usuário do GLPI, o bloco de observados volta vazio e
 * o frontend informa o motivo (emailProvided / emailMatched).
 */
export async function getGlpiPersonalTickets(
  userEmail: string | null
): Promise<{
  glpiUserId: number | null;
  emailProvided: boolean;
  emailMatched: boolean;
  observed: GlpiTicketSummary[];
  pending: GlpiTicketSummary[];
}> {
  const credentials = await loadCredentials();
  return withGlpiSession(credentials, async sessionToken => {
    const normalizedEmail = userEmail?.trim().toLowerCase() || "";
    let glpiUserId: number | null = null;
    let emailMatched = false;
    if (normalizedEmail) {
      // A listagem de usuários do GLPI pode falhar (ex.: a conta de serviço
      // não tem permissão de leitura). Nesse caso seguimos sem o vínculo por
      // e-mail, sem derrubar os demais blocos da visão pessoal.
      try {
        const directory = await getGlpiUserDirectory(credentials, sessionToken);
        const matched = directory.get(normalizedEmail);
        if (matched) {
          glpiUserId = matched;
          emailMatched = true;
        }
      } catch {
        /* sem vínculo por e-mail nesta consulta */
      }
    }
    const rows = await fetchTicketRows(credentials, sessionToken);
    const tickets = rows.map(row => normalizeTicket(row, glpiUserId));
    tickets.sort((a, b) => toTime(b.updatedAt) - toTime(a.updatedAt));
    return {
      glpiUserId,
      emailProvided: Boolean(normalizedEmail),
      emailMatched,
      observed: tickets.filter(ticket => ticket.observedByGlpiUser),
      pending: tickets.filter(ticket => ticket.status === 3),
    };
  });
}

export type GlpiTicketListInput = {
  status?: number;
  search?: string;
  page?: number;
  pageSize?: number;
};

/** Lista todos os chamados com filtro de status, busca por ID/título e paginação. */
export async function listGlpiTickets(input: GlpiTicketListInput): Promise<{
  items: GlpiTicketSummary[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const credentials = await loadCredentials();
  return withGlpiSession(credentials, async sessionToken => {
    const rows = await fetchTicketRows(credentials, sessionToken);
    let tickets = rows.map(row => normalizeTicket(row, null));
    tickets.sort((a, b) => toTime(b.updatedAt) - toTime(a.updatedAt));
    if (input.status) tickets = tickets.filter(t => t.status === input.status);
    const query = input.search?.trim().toLocaleLowerCase("pt-BR");
    if (query)
      tickets = tickets.filter(
        ticket =>
          String(ticket.id).includes(query) ||
          ticket.title.toLocaleLowerCase("pt-BR").includes(query)
      );
    const total = tickets.length;
    const pageSize = input.pageSize ?? 20;
    const page = Math.max(1, input.page ?? 1);
    const start = (page - 1) * pageSize;
    return {
      items: tickets.slice(start, start + pageSize),
      total,
      page,
      pageSize,
    };
  });
}

/** Detalhes de um chamado: descrição, dados completos e acompanhamentos. */
export async function getGlpiTicketDetails(
  id: number
): Promise<GlpiTicketDetails> {
  const credentials = await loadCredentials();
  return withGlpiSession(credentials, async sessionToken => {
    const row = await glpiRequest<RawTicket>(
      credentials.baseUrl,
      credentials.appToken,
      sessionToken,
      `/Ticket/${id}?expand_dropdowns=true`
    );
    // O detalhe não usa o selo de "observado", então não é preciso resolver o
    // usuário do GLPI aqui.
    const ticket = normalizeTicket(row, null);
    let followups: GlpiTicketFollowup[] = [];
    try {
      const rows = await glpiRequest<RawTicket[] | { data?: RawTicket[] }>(
        credentials.baseUrl,
        credentials.appToken,
        sessionToken,
        `/Ticket/${id}/ITILFollowup?range=0-49&expand_dropdowns=true`
      );
      followups = collectionRows(rows)
        .map(followup => ({
          id: toNumber(followup.id) ?? 0,
          content: displayName(followup.content) ?? "",
          createdAt:
            typeof followup.date_creation === "string"
              ? followup.date_creation
              : null,
          author:
            displayName(followup.users_id_author) ??
            displayName(followup._users_id_author) ??
            null,
        }))
        .filter(followup => followup.content)
        .sort((a, b) => toTime(b.createdAt) - toTime(a.createdAt));
    } catch {
      // Acompanhamentos são opcionais: falha aqui não derruba os detalhes.
    }
    return {
      ...ticket,
      content: typeof row.content === "string" ? row.content : null,
      followups,
    };
  });
}

export type CreateGlpiTicketInput = {
  name: string;
  content: string;
  type: number;
  priority: number;
  urgency: number;
  itilcategories_id?: number;
};

/** Cria um chamado no GLPI (POST /Ticket) e retorna o ID criado. */
export async function createGlpiTicket(
  input: CreateGlpiTicketInput
): Promise<{ id: number }> {
  const credentials = await loadCredentials();
  return withGlpiSession(credentials, async sessionToken => {
    const payload: Record<string, unknown> = {
      name: input.name,
      content: input.content,
      type: input.type,
      priority: input.priority,
      urgency: input.urgency,
    };
    if (input.itilcategories_id)
      payload.itilcategories_id = input.itilcategories_id;
    const result = await glpiRequest<
      | { id?: number; message?: string }
      | Array<{ id?: number; message?: string }>
    >(credentials.baseUrl, credentials.appToken, sessionToken, "/Ticket", {
      method: "POST",
      body: JSON.stringify({ input: payload }),
    });
    const created = Array.isArray(result) ? result[0] : result;
    const createdId =
      created && typeof created === "object" ? toNumber(created.id) : null;
    if (!createdId) {
      const message =
        created && typeof created === "object" && "message" in created
          ? created.message
          : undefined;
      throw new Error(message || "O GLPI não confirmou a criação do chamado.");
    }
    return { id: createdId };
  });
}

/** Categorias ITIL disponíveis (opcional no formulário de novo chamado). */
export async function listGlpiTicketCategories(): Promise<
  Array<{ id: number; name: string }>
> {
  const credentials = await loadCredentials();
  return withGlpiSession(credentials, async sessionToken => {
    const rows = await glpiRequest<RawTicket[] | { data?: RawTicket[] }>(
      credentials.baseUrl,
      credentials.appToken,
      sessionToken,
      "/ITILCategory?range=0-999&expand_dropdowns=true"
    );
    return collectionRows(rows)
      .map(row => {
        const id = toNumber(row.id);
        const name = displayName(row.name) ?? displayName(row.completename);
        return id && name ? { id, name } : null;
      })
      .filter((row): row is { id: number; name: string } => row !== null);
  });
}

/** E-mail principal do usuário no GLPI (preserva a grafia para exibição). */
function primaryGlpiEmail(row: RawTicket): string | null {
  for (const key of [
    "email",
    "email1",
    "email2",
    "email3",
    "email4",
    "email5",
  ]) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

export type GlpiUserDirectoryEntry = {
  id: number;
  name: string | null;
  email: string | null;
};

/**
 * Lista de usuários do GLPI (nome + e-mail) para o vínculo feito no
 * formulário de usuários. Ordenada por nome; o frontend mantém cache próprio.
 */
export async function listGlpiUsers(): Promise<GlpiUserDirectoryEntry[]> {
  const credentials = await loadCredentials();
  return withGlpiSession(credentials, async sessionToken => {
    const rows = await glpiRequest<RawTicket[] | { data?: RawTicket[] }>(
      credentials.baseUrl,
      credentials.appToken,
      sessionToken,
      "/User?range=0-1999"
    );
    const entries: GlpiUserDirectoryEntry[] = [];
    for (const row of collectionRows(rows)) {
      const id = toNumber(row.id);
      if (!id) continue;
      const firstname = displayName(row.firstname);
      const realname = displayName(row.realname);
      const name =
        displayName(row.name) ??
        ([firstname, realname].filter(Boolean).join(" ") || null);
      entries.push({ id, name, email: primaryGlpiEmail(row) });
    }
    entries.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "pt-BR"));
    return entries;
  });
}
