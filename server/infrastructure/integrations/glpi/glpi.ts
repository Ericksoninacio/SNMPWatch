import crypto from "node:crypto";
import { ENV } from "../../../_core/env";
import {
  fetchGlpiHardwareInventory,
  type GlpiHardwareInventory,
} from "./glpiHardware";

const PREFIX = "snmpwatch-v1";
const LEGACY_PREFIX = "snmpwatch:v1";

type GlpiComputer = {
  id: number;
  name?: string;
  serial?: string;
  otherserial?: string;
  manufacturers_id?: number | string;
  computermodels_id?: number | string;
  operatingsystems_id?: number | string;
  operatingsystemversions_id?: number | string;
  domains_id?: number | string;
  locations_id?: number | string;
  computertypes_id?: unknown;
  computer_type?: unknown;
  computertype?: unknown;
  type?: unknown;
  entities_id?: number | string;
  contact?: string;
  contact_num?: string;
  users_id?: number | string;
  [key: string]: unknown;
};

type GlpiComputerTypeRow = {
  id: number | string;
  name?: unknown;
  completename?: unknown;
  comment?: unknown;
  [key: string]: unknown;
};

type GlpiSession = { session_token?: string };

export const GLPI_COMPUTER_DEVICE_TYPES = [
  "server",
  "hyper_v",
  "vmware",
  "desktop",
  "notebook",
  "qemu",
  "docking_station",
  "rack_mount_chassis",
  "other",
] as const;

export type GlpiMappedDeviceType = (typeof GLPI_COMPUTER_DEVICE_TYPES)[number];

export type GlpiComputerType = {
  id: number;
  name: string;
};

function key() {
  return crypto
    .createHash("sha256")
    .update(ENV.smtpEncryptionKey || "snmpwatch-development-key")
    .digest();
}

export function encryptGlpiSecret(value: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return [
    PREFIX,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

export function decryptGlpiSecret(value: string) {
  const parts = value.split(":");
  const isLegacy = parts[0] === "snmpwatch" && parts[1] === "v1";
  const prefix = isLegacy ? LEGACY_PREFIX : parts[0];
  const offset = isLegacy ? 2 : 1;
  const ivText = parts[offset];
  const tagText = parts[offset + 1];
  const encryptedText = parts[offset + 2];
  if (
    (prefix !== PREFIX && prefix !== LEGACY_PREFIX) ||
    !ivText ||
    !tagText ||
    !encryptedText
  )
    throw new Error("Credencial GLPI armazenada em formato inválido");
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key(),
    Buffer.from(ivText, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function normalizeBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, "");
}

export async function glpiRequest<T>(
  baseUrl: string,
  appToken: string,
  sessionToken: string | null,
  path: string,
  init: RequestInit = {}
) {
  const headers = new Headers(init.headers);
  headers.set("App-Token", appToken);
  if (sessionToken) headers.set("Session-Token", sessionToken);
  if (init.body && !headers.has("Content-Type"))
    headers.set("Content-Type", "application/json");
  const response = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(10000),
  });
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok)
    throw new Error(
      `GLPI respondeu HTTP ${response.status}${
        typeof body === "string" ? `: ${body.slice(0, 180)}` : ""
      }`
    );
  return body as T;
}

export async function withGlpiSession<T>(
  input: { baseUrl: string; appToken: string; userToken: string },
  callback: (sessionToken: string) => Promise<T>
) {
  const session = await glpiRequest<GlpiSession>(
    input.baseUrl,
    input.appToken,
    null,
    "/initSession",
    {
      method: "POST",
      headers: { Authorization: `user_token ${input.userToken}` },
    }
  );
  if (!session.session_token)
    throw new Error("O GLPI não retornou um token de sessão");
  try {
    return await callback(session.session_token);
  } finally {
    await glpiRequest(
      input.baseUrl,
      input.appToken,
      session.session_token,
      "/killSession",
      { method: "POST" }
    ).catch(() => undefined);
  }
}

export function collectionRows<T>(value: T[] | { data?: T[] }) {
  return Array.isArray(value) ? value : (value.data ?? []);
}

export async function testGlpiConnection(input: {
  baseUrl: string;
  appToken: string;
  userToken: string;
}) {
  return withGlpiSession(input, async sessionToken => {
    const config = await glpiRequest<Record<string, unknown>>(
      input.baseUrl,
      input.appToken,
      sessionToken,
      "/getMyProfiles"
    );
    return {
      success: true as const,
      profiles: Array.isArray(config) ? config.length : 0,
    };
  });
}

export type GlpiIpScopeRange = {
  cidr: string;
  scope?: string;
};

function ipv4ToInt(ip: string): number | null {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

function ipInCidr(ip: string, cidr: string): boolean {
  const [network, prefixRaw] = (cidr ?? "").trim().split("/");
  const prefix = Number(prefixRaw);
  if (!network || !Number.isInteger(prefix) || prefix < 0 || prefix > 32)
    return false;
  const ipInt = ipv4ToInt(ip);
  const networkInt = ipv4ToInt(network);
  if (ipInt === null || networkInt === null) return false;
  if (prefix === 0) return true;
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (networkInt & mask);
}

function isPrivateIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  if (value === null) return false;
  const first = Math.floor(value / 0x1000000);
  const second = Math.floor(value / 0x10000) % 256;
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

/**
 * Escolhe o IPv4 principal do computador. Endereços que pertencem a faixas
 * cadastradas no SNMPWatch têm prioridade (local antes de remoto), seguidos
 * de IPs privados e, por último, os demais. APIPA (169.254.x.x) e loopback
 * são descartados.
 */
export function pickPrimaryIp(
  addresses: readonly string[],
  ranges: readonly GlpiIpScopeRange[] = []
): string {
  const usable = addresses
    .map(ip => (typeof ip === "string" ? ip.trim() : ""))
    .filter(ip => {
      const value = ipv4ToInt(ip);
      if (value === null) return false;
      const first = Math.floor(value / 0x1000000);
      const second = Math.floor(value / 0x10000) % 256;
      if (first === 0 || first === 127) return false;
      if (first === 169 && second === 254) return false;
      return true;
    });
  if (usable.length === 0) return "";
  const rank = (ip: string) => {
    if (ranges.some(range => range.scope === "local" && ipInCidr(ip, range.cidr)))
      return 0;
    if (ranges.some(range => range.scope !== "local" && ipInCidr(ip, range.cidr)))
      return 1;
    if (isPrivateIpv4(ip)) return 2;
    return 3;
  };
  return usable
    .map((ip, index) => ({ ip, index, weight: rank(ip) }))
    .sort((a, b) => a.weight - b.weight || a.index - b.index)[0].ip;
}

export async function listGlpiComputers(input: {
  baseUrl: string;
  appToken: string;
  userToken: string;
  networkScopes?: readonly GlpiIpScopeRange[];
}) {
  return withGlpiSession(input, async sessionToken => {
    const rows = await glpiRequest<GlpiComputer[] | { data?: GlpiComputer[] }>(
      input.baseUrl,
      input.appToken,
      sessionToken,
      "/Computer?range=0-9999&expand_dropdowns=true"
    );
    const computers = collectionRows(rows);

    // Os IPs reais dos computadores ficam em /IPAddress (mainitems_id aponta
    // para o computador). O sub-recurso /Computer/{id}/IPNetwork retorna o
    // catálogo de redes do GLPI (ex.: "192.168.100.0/255.255.255.0 - ..."),
    // não o IP do equipamento. Buscamos tudo uma única vez e agrupamos.
    const ipAddressesByComputer = new Map<number, string[]>();
    try {
      type IpAddressRow = {
        name?: string;
        version?: number;
        mainitemtype?: string;
        mainitems_id?: number | string;
        is_deleted?: number | string;
      };
      const ipData = await glpiRequest<
        IpAddressRow[] | { data?: IpAddressRow[] }
      >(
        input.baseUrl,
        input.appToken,
        sessionToken,
        "/IPAddress?range=0-9999"
      );
      for (const row of collectionRows(ipData)) {
        if (String(row.mainitemtype ?? "").toLowerCase() !== "computer")
          continue;
        if (Number(row.is_deleted ?? 0) === 1) continue;
        if (row.version !== undefined && Number(row.version) !== 4) continue;
        const computerId = Number(row.mainitems_id);
        const ip = typeof row.name === "string" ? row.name.trim() : "";
        if (!Number.isInteger(computerId) || !ipv4ToInt(ip)) continue;
        const list = ipAddressesByComputer.get(computerId) ?? [];
        if (!list.includes(ip)) list.push(ip);
        ipAddressesByComputer.set(computerId, list);
      }
    } catch {
      // Ignora erro de IP; computadores seguem sem IP até a próxima sincronização
    }

    // Hardware (CPU, memória, disco, placa-mãe, BIOS/firmware, GPU e bateria)
    // em consultas em lote, uma vez por sincronização.
    let hardwareByComputer = new Map<number, GlpiHardwareInventory>();
    try {
      hardwareByComputer = await fetchGlpiHardwareInventory(path =>
        glpiRequest<unknown>(input.baseUrl, input.appToken, sessionToken, path)
      );
      for (const computer of computers) {
        const hardware = hardwareByComputer.get(computer.id);
        if (hardware)
          (computer as Record<string, unknown>).glpiHardware = hardware;
      }
    } catch {
      // Ignora erro de hardware; o restante da sincronização continua
    }

    // Busca SO, Domínio e Usuário em lote para todos os computadores
    // GLPI nao retorna esses dados no endpoint Computer principal, precisa de chamadas separadas
    const detailPromises = computers.map(async (computer) => {
      const comp = computer as Record<string, unknown>;

      // 1. IPs do computador (já agrupados acima)
      const addresses = ipAddressesByComputer.get(computer.id) ?? [];
      if (addresses.length > 0) {
        comp.ipAddresses = addresses;
        comp.ipaddress = pickPrimaryIp(addresses, input.networkScopes);
      }

      // 2. Busca Sistema Operacional REAL via Item_OperatingSystem
      // O endpoint /Computer/{id}/OperatingSystem retorna o CATÁLOGO de SOs conhecidos,
      // não o SO instalado. O SO real está em Item_OperatingSystem vinculado por items_id.
      try {
        type ItemOsRow = {
          items_id?: number;
          operatingsystems_id?: number;
          operatingsystemversions_id?: number;
        };
        const itemOsData = await glpiRequest<ItemOsRow[] | { data?: ItemOsRow[] }>(
          input.baseUrl,
          input.appToken,
          sessionToken,
          `/Item_OperatingSystem?range=0-9999`
        );
        const itemOsList = collectionRows(itemOsData);
        // Filtra pelo items_id (ID do computador)
        const itemOs = itemOsList.find((ios) => ios.items_id === computer.id);
        if (itemOs?.operatingsystems_id) {
          // Resolve o nome do SO
          const osRes = await glpiRequest<{ id?: number; name?: string }>(
            input.baseUrl,
            input.appToken,
            sessionToken,
            `/OperatingSystem/${itemOs.operatingsystems_id}`
          );
          comp.operatingsystems_id = osRes.name || "";
          
          // Resolve a versão do SO
          if (itemOs.operatingsystemversions_id) {
            const osvRes = await glpiRequest<{ id?: number; name?: string; resource_name?: string }>(
              input.baseUrl,
              input.appToken,
              sessionToken,
              `/OperatingSystemVersion/${itemOs.operatingsystemversions_id}`
            );
            comp.operatingsystemversions_id = osvRes.name || osvRes.resource_name || "";
          }
        }
      } catch {
        // Ignora erro de SO
      }
      
      // 3. Busca Domínio (sub-recurso Domain)
      try {
        type DomainRow = { id?: number; name?: string };
        const domainData = await glpiRequest<DomainRow[] | { data?: DomainRow[] }>(
          input.baseUrl,
          input.appToken,
          sessionToken,
          `/Computer/${computer.id}/Domain?range=0-4`
        );
        const domains = collectionRows(domainData);
        if (domains.length > 0) {
          comp.domains_id = domains[0].name || "";
        }
      } catch {
        // Ignora erro de domínio
      }
      
      // 4. Usuário já vem expandido no campo users_id (com expand_dropdowns=true)
      // mas se for 0 ou vazio, tenta buscar no sub-recurso User
      if (!comp.users_id || comp.users_id === "0" || comp.users_id === 0) {
        try {
          type UserRow = { id?: number; name?: string; realname?: string };
          const userData = await glpiRequest<UserRow[] | { data?: UserRow[] }>(
            input.baseUrl,
            input.appToken,
            sessionToken,
            `/Computer/${computer.id}/User?range=0-4`
          );
          const users = collectionRows(userData);
          if (users.length > 0) {
            comp.users_id = users[0].name || users[0].realname || "";
          }
        } catch {
          // Ignora erro de usuário
        }
      }

      // 5. Busca comentários
      try {
        type CommentRow = { comment?: string };
        const commentData = await glpiRequest<CommentRow>(
          input.baseUrl,
          input.appToken,
          sessionToken,
          `/Computer/${computer.id}`
        );
        if (commentData.comment) {
          comp.comment = commentData.comment;
        }
      } catch {
        // Ignora erro de comentário
      }

      // 6. Softwares: sincronização desabilitada (banco ficava muito grande)
      // Os softwares não são necessários para o monitoramento básico

      // 7. Busca contagem de portas de rede
      try {
        type NetworkPortRow = { id?: number };
        const npData = await glpiRequest<NetworkPortRow[] | { data?: NetworkPortRow[] }>(
          input.baseUrl,
          input.appToken,
          sessionToken,
          `/Computer/${computer.id}/NetworkPort?range=0-9999`
        );
        const networkPorts = collectionRows(npData);
        comp.networkPortsCount = networkPorts.length;
      } catch {
        // Ignora erro de portas de rede
      }
    });
    
    await Promise.all(detailPromises);
    return computers;
  });
}

/**
 * Busca todos os logs de usuário dos computadores no GLPI (endpoint /Log).
 * Retorna mapa: computerId -> { glpiLastUser, glpiCurrentUser }.
 * id_search_option 7  = mudança do campo "usuário" (último usuário a acessar)
 * id_search_option 70 = usuário principal do computador (usuário atual)
 * O filtro por items_id no GLPI não funciona confiavelmente; buscamos tudo e filtramos localmente.
 */
export async function fetchAllGlpiComputerUserLogs(input: {
  baseUrl: string;
  appToken: string;
  userToken: string;
}): Promise<Map<number, { glpiLastUser: string | null; glpiCurrentUser: string | null }>> {
  return withGlpiSession(input, async sessionToken => {
    const result = new Map<number, { glpiLastUser: string | null; glpiCurrentUser: string | null }>();
    try {
      // Busca em páginas de 1000 até esgotar (o GLPI retorna ordenado por data decrescente)
      let offset = 0;
      const pageSize = 1000;
      let hasMore = true;
      while (hasMore) {
        const logs = await glpiRequest<
          Array<{
            itemtype: string;
            items_id: number;
            id_search_option: number;
            old_value: string;
            new_value: string;
            date_mod: string;
          }> | { data?: Array<any> }
        >(
          input.baseUrl,
          input.appToken,
          sessionToken,
          `/Log?range=${offset}-${offset + pageSize - 1}&criteria[0][field]=itemtype&criteria[0][searchtype]=equals&criteria[0][value]=Computer`
        );
        const logList = collectionRows(logs);
        if (logList.length === 0) break;
        for (const log of logList) {
          const computerId = log.items_id;
          if (!computerId) continue;
          const entry = result.get(computerId) ?? { glpiLastUser: null, glpiCurrentUser: null };
          if (log.id_search_option === 7 && log.new_value && !entry.glpiLastUser) {
            entry.glpiLastUser = log.new_value.split("/")[0].trim();
          }
          if (log.id_search_option === 70 && log.new_value && !entry.glpiCurrentUser) {
            const cleaned = log.new_value.replace(/&nbsp;/g, " ").trim();
            entry.glpiCurrentUser = cleaned.split(" (")[0].trim();
          }
          result.set(computerId, entry);
        }
        if (logList.length < pageSize) break;
        offset += pageSize;
      }
    } catch {
      // Falha silenciosa: retorna mapa vazio
    }
    return result;
  });
}

// Mantém a função antiga para compatibilidade (agora delega para o mapa em memória se disponível)
export async function fetchGlpiComputerUserLogs(input: {
  baseUrl: string;
  appToken: string;
  userToken: string;
  computerId: number;
}): Promise<{ glpiLastUser: string | null; glpiCurrentUser: string | null }> {
  // Esta função não é mais usada no sync principal; mantida para uso pontual se necessário.
  // Faz uma busca direta (menos eficiente) como fallback.
  return withGlpiSession(input, async sessionToken => {
    try {
      const logs = await glpiRequest<
        Array<{
          itemtype: string;
          items_id: number;
          id_search_option: number;
          old_value: string;
          new_value: string;
          date_mod: string;
        }> | { data?: Array<any> }
      >(
        input.baseUrl,
        input.appToken,
        sessionToken,
        `/Log?range=0-500&criteria[0][field]=itemtype&criteria[0][searchtype]=equals&criteria[0][value]=Computer`
      );
      const logList = collectionRows(logs);
      let glpiLastUser: string | null = null;
      let glpiCurrentUser: string | null = null;
      for (const log of logList) {
        if (log.items_id !== input.computerId) continue;
        if (log.id_search_option === 7 && log.new_value && !glpiLastUser) {
          glpiLastUser = log.new_value.split("/")[0].trim();
        }
        if (log.id_search_option === 70 && log.new_value && !glpiCurrentUser) {
          const cleaned = log.new_value.replace(/&nbsp;/g, " ").trim();
          glpiCurrentUser = cleaned.split(" (")[0].trim();
        }
        if (glpiLastUser && glpiCurrentUser) break;
      }
      return { glpiLastUser, glpiCurrentUser };
    } catch {
      return { glpiLastUser: null, glpiCurrentUser: null };
    }
  });
}

export async function listGlpiComputerTypes(input: {
  baseUrl: string;
  appToken: string;
  userToken: string;
}) {
  return withGlpiSession(input, async sessionToken => {
    const rows = await glpiRequest<
      GlpiComputerTypeRow[] | { data?: GlpiComputerTypeRow[] }
    >(
      input.baseUrl,
      input.appToken,
      sessionToken,
      "/ComputerType?range=0-9999&expand_dropdowns=true"
    );
    return collectionRows(rows)
      .map(row => {
        const id = typeof row.id === "string" ? Number(row.id) : row.id;
        const name = textField(row.name) ?? textField(row.completename);
        return Number.isInteger(id) && id > 0 && name ? { id, name } : null;
      })
      .filter((row): row is GlpiComputerType => row !== null);
  });
}

export type ImportedGlpiComputer = {
  glpiId: number;
  glpiTypeId: number | null;
  glpiTypeName: string | null;
  name: string;
  serialNumber: string | null;
  manufacturer: string | null;
  model: string | null;
  osName: string | null;
  osVersion: string | null;
  domainName: string | null;
  ipAddress: string;
  location: string | null;
  deviceType: GlpiMappedDeviceType;
  // Novos campos sincronizados do GLPI
  dateMod: string | null;
  lastInventoryUpdate: string | null;
  lastBoot: string | null;
  state: string | null;
  contact: string | null;
  user: string | null;
  uuid: string | null;
  dateCreation: string | null;
  isDynamic: number | null;
  // Campos adicionais do GLPI
  comment: string | null;
  networkPortsCount: number | null;
  ipAddresses: string[] | null;
  hardware: GlpiHardwareInventory | null;
  // Usuários do histórico de inventário do GLPI (fallback do agente)
  glpiLastUser: string | null;
  glpiCurrentUser: string | null;
};

function textField(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function reference(value: unknown): { id: number | null; name: string | null } {
  if (typeof value === "number" && Number.isInteger(value) && value > 0)
    return { id: value, name: null };
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return { id: null, name: null };
    if (/^\d+$/.test(text)) return { id: Number(text), name: null };
    return { id: null, name: text };
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const idValue = record.id ?? record.value ?? record.computertypes_id;
    const parsedId = reference(idValue).id;
    const name =
      textField(record.name) ??
      textField(record.completename) ??
      textField(record.computer_type) ??
      textField(record.type);
    return { id: parsedId, name };
  }
  return { id: null, name: null };
}

function computerTypeReference(row: GlpiComputer) {
  const primary = reference(row.computertypes_id);
  const fallback = reference(row.computer_type ?? row.computertype ?? row.type);
  return {
    id: primary.id ?? fallback.id,
    name: primary.name ?? fallback.name,
  };
}

export function normalizeGlpiComputerType(
  value: unknown
): GlpiMappedDeviceType {
  const raw =
    typeof value === "object" && value !== null
      ? reference(value).name
      : textField(value);
  const normalized = normalizeGlpiComputerTypeName(raw);
  if (!normalized) return "other";

  if (/\b(vmware|esxi)\b/.test(normalized)) return "vmware";
  if (/\b(qemu|kvm)\b/.test(normalized)) return "qemu";
  if (/\b(hyper v|hyperv|hypervisor|proxmox|xen)\b/.test(normalized))
    return "hyper_v";
  if (/\b(docking station|dock station|dock)\b/.test(normalized))
    return "docking_station";
  if (/\b(rack mount|rackmount|rack server|blade)\b/.test(normalized))
    return "rack_mount_chassis";
  if (/\b(server|servidor)\b/.test(normalized)) return "server";
  if (
    /\b(notebook|laptop|ultrabook|portatil|mobile workstation)\b/.test(
      normalized
    )
  )
    return "notebook";
  if (
    /\b(desktop|workstation|all in one|aio|microcomputador|micro computer|pc)\b/.test(
      normalized
    )
  )
    return "desktop";
  if (/^(computer|computador|estacao|estacao de trabalho)$/.test(normalized))
    return "desktop";
  return "other";
}

export function normalizeGlpiComputerTypeName(value: unknown) {
  const raw = textField(value);
  return raw
    ?.toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_/-]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function mapGlpiComputer(
  row: GlpiComputer,
  typeCatalog: ReadonlyMap<number, GlpiComputerType> = new Map()
): ImportedGlpiComputer {
  const name = textField(row.name) ?? `Computador GLPI ${row.id}`;
  const serialNumber = textField(row.serial) ?? textField(row.otherserial);
  const ipAddress = textField(row.ipaddress) ?? textField(row.ip_address) ?? "";
  const typeReference = computerTypeReference(row);
  const catalogType = typeReference.id
    ? typeCatalog.get(typeReference.id)
    : undefined;
  const glpiTypeName =
    typeReference.name ??
    catalogType?.name ??
    (typeReference.id ? `GLPI #${typeReference.id}` : null);
  const glpiTypeId = typeReference.id ?? catalogType?.id ?? null;
  return {
    glpiId: row.id,
    glpiTypeId,
    glpiTypeName,
    name,
    serialNumber,
    // GLPI retorna manufacturers_id (expandido para o nome com expand_dropdowns=true)
    manufacturer: textField(row.manufacturers_id) ?? textField(row.manufacturer),
    model: textField(row.computermodels_id),
    // Campos de SO podem nao existir em VMs sem inventario completo
    osName: textField(row.operatingsystems_id),
    osVersion: textField(row.operatingsystemversions_id),
    domainName: textField(row.domains_id),
    ipAddress,
    location: textField(row.locations_id),
    deviceType: normalizeGlpiComputerType(glpiTypeName),
    // Novos campos sincronizados do GLPI
    dateMod: textField(row.date_mod),
    lastInventoryUpdate: textField(row.last_inventory_update),
    lastBoot: textField(row.last_boot),
    state: textField(row.states_id),
    contact: textField(row.contact),
    // users_id vem como "0" quando nao ha usuario vinculado
    user: textField(row.users_id) === "0" ? null : textField(row.users_id),
    uuid: textField(row.uuid),
    dateCreation: textField(row.date_creation),
    isDynamic: typeof row.is_dynamic === "number" ? row.is_dynamic : null,
    // Campos adicionais do GLPI
    comment: textField(row.comment),
    networkPortsCount: typeof row.networkPortsCount === "number" ? row.networkPortsCount : null,
    ipAddresses: Array.isArray(row.ipAddresses) ? row.ipAddresses : null,
    hardware:
      row.glpiHardware && typeof row.glpiHardware === "object"
        ? (row.glpiHardware as GlpiHardwareInventory)
        : null,
    // Usuários do histórico de inventário do GLPI (preenchidos no sync)
    glpiLastUser: null,
    glpiCurrentUser: null,
  };
}
