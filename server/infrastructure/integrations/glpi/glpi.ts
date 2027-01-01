import crypto from "node:crypto";
import { ENV } from "../../../_core/env";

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

export async function listGlpiComputers(input: {
  baseUrl: string;
  appToken: string;
  userToken: string;
}) {
  return withGlpiSession(input, async sessionToken => {
    const rows = await glpiRequest<GlpiComputer[] | { data?: GlpiComputer[] }>(
      input.baseUrl,
      input.appToken,
      sessionToken,
      "/Computer?range=0-9999&expand_dropdowns=true"
    );
    const computers = collectionRows(rows);
    
    // Busca IPs, SO, Domínio e Usuário em lote para todos os computadores
    // GLPI nao retorna esses dados no endpoint Computer principal, precisa de chamadas separadas
    const detailPromises = computers.map(async (computer) => {
      const comp = computer as Record<string, unknown>;
      
      // 1. Busca IP (sub-recurso IPNetwork)
      try {
        type IpRow = { ipnetworks_id?: string; completename?: string; itemtype?: string; name?: string };
        const ipData = await glpiRequest<IpRow[] | { data?: IpRow[] }>(
          input.baseUrl,
          input.appToken,
          sessionToken,
          `/Computer/${computer.id}/IPNetwork?range=0-4`
        );
        const ips = collectionRows(ipData);
        const ip = ips.find((i) => i.itemtype === "IPv4" || !i.itemtype)?.name
          ?? ips[0]?.name
          ?? "";
        if (ip) comp.ipaddress = ip;
      } catch {
        // Ignora erro de IP para computadores especificos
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

      // 6. Busca softwares instalados (lista completa)
      try {
        type SoftwareRow = {
          id?: number;
          name?: string;
          manufacturers_id?: string;
          version?: string;
          installDate?: string;
          comment?: string;
          is_dynamic?: number;
          date_mod?: string;
          date_creation?: string;
        };
        const swData = await glpiRequest<SoftwareRow[] | { data?: SoftwareRow[] }>(
          input.baseUrl,
          input.appToken,
          sessionToken,
          `/Computer/${computer.id}/Software?range=0-9999&expand_dropdowns=true`
        );
        const softwareList = collectionRows(swData);
        comp.softwareCount = softwareList.length;
        // Armazena a lista completa de softwares
        comp.softwareList = softwareList.map(sw => ({
          glpiSoftwareId: sw.id,
          name: sw.name || "",
          manufacturer: sw.manufacturers_id || null,
          version: sw.version || null,
          installDate: sw.installDate || null,
          comment: sw.comment || null,
          isDynamic: sw.is_dynamic ?? 1,
          dateMod: sw.date_mod || null,
          dateCreation: sw.date_creation || null,
        }));
      } catch {
        // Ignora erro de softwares
      }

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

      // 8. Busca todos os IPs (já buscamos acima, mas guardamos a lista completa)
      // A lista de IPs já está em comp.ipaddress (string), mas vamos guardar a lista também
      try {
        type IpRow = { ipnetworks_id?: string; completename?: string; itemtype?: string; name?: string };
        const ipData = await glpiRequest<IpRow[] | { data?: IpRow[] }>(
          input.baseUrl,
          input.appToken,
          sessionToken,
          `/Computer/${computer.id}/IPNetwork?range=0-50`
        );
        const ips = collectionRows(ipData);
        comp.ipAddresses = ips.map(ip => ip.name || ip.completename || "").filter(Boolean);
      } catch {
        // Ignora erro de IPs
      }
    });
    
    await Promise.all(detailPromises);
    return computers;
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

export type GlpiSoftware = {
  glpiSoftwareId: number | null;
  name: string;
  manufacturer: string | null;
  version: string | null;
  installDate: string | null;
  comment: string | null;
  isDynamic: number;
  dateMod: string | null;
  dateCreation: string | null;
};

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
  softwareCount: number | null;
  networkPortsCount: number | null;
  ipAddresses: string[] | null;
  softwareList: GlpiSoftware[] | null;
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
    softwareCount: typeof row.softwareCount === "number" ? row.softwareCount : null,
    networkPortsCount: typeof row.networkPortsCount === "number" ? row.networkPortsCount : null,
    ipAddresses: Array.isArray(row.ipAddresses) ? row.ipAddresses : null,
    softwareList: Array.isArray(row.softwareList) ? row.softwareList : null,
  };
}
