import crypto from "node:crypto";
import { ENV } from "./_core/env";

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
  computertypes_id?: number | string;
  computer_type?: string;
  type?: string;
  entities_id?: number | string;
  contact?: string;
  contact_num?: string;
  users_id?: number | string;
  [key: string]: unknown;
};

type GlpiSession = { session_token?: string };

function key() {
  return crypto
    .createHash("sha256")
    .update(ENV.smtpEncryptionKey || "snmpwatch-development-key")
    .digest();
}

export function encryptGlpiSecret(value: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [PREFIX, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(":");
}

export function decryptGlpiSecret(value: string) {
  const parts = value.split(":");
  const isLegacy = parts[0] === "snmpwatch" && parts[1] === "v1";
  const prefix = isLegacy ? LEGACY_PREFIX : parts[0];
  const offset = isLegacy ? 2 : 1;
  const ivText = parts[offset];
  const tagText = parts[offset + 1];
  const encryptedText = parts[offset + 2];
  if ((prefix !== PREFIX && prefix !== LEGACY_PREFIX) || !ivText || !tagText || !encryptedText)
    throw new Error("Credencial GLPI armazenada em formato inválido");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function normalizeBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, "");
}

async function glpiRequest<T>(baseUrl: string, appToken: string, sessionToken: string | null, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("App-Token", appToken);
  if (sessionToken) headers.set("Session-Token", sessionToken);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(10000),
  });
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try { body = JSON.parse(text); } catch { body = text; }
  }
  if (!response.ok)
    throw new Error(`GLPI respondeu HTTP ${response.status}${typeof body === "string" ? `: ${body.slice(0, 180)}` : ""}`);
  return body as T;
}

export async function testGlpiConnection(input: { baseUrl: string; appToken: string; userToken: string }) {
  const session = await glpiRequest<GlpiSession>(input.baseUrl, input.appToken, null, "/initSession", {
    method: "POST",
    headers: { Authorization: `user_token ${input.userToken}` },
  });
  if (!session.session_token) throw new Error("O GLPI não retornou um token de sessão");
  try {
    const config = await glpiRequest<Record<string, unknown>>(input.baseUrl, input.appToken, session.session_token, "/getMyProfiles");
    return { success: true as const, profiles: Array.isArray(config) ? config.length : 0 };
  } finally {
    await glpiRequest(input.baseUrl, input.appToken, session.session_token, "/killSession", { method: "POST" }).catch(() => undefined);
  }
}

export async function listGlpiComputers(input: { baseUrl: string; appToken: string; userToken: string }) {
  const session = await glpiRequest<GlpiSession>(input.baseUrl, input.appToken, null, "/initSession", {
    method: "POST",
    headers: { Authorization: `user_token ${input.userToken}` },
  });
  if (!session.session_token) throw new Error("O GLPI não retornou um token de sessão");
  try {
    const rows = await glpiRequest<GlpiComputer[] | { data?: GlpiComputer[] }>(input.baseUrl, input.appToken, session.session_token, "/Computer?range=0-9999&expand_dropdowns=true");
    return Array.isArray(rows) ? rows : rows.data ?? [];
  } finally {
    await glpiRequest(input.baseUrl, input.appToken, session.session_token, "/killSession", { method: "POST" }).catch(() => undefined);
  }
}

export type ImportedGlpiComputer = {
  glpiId: number;
  name: string;
  serialNumber: string | null;
  manufacturer: string | null;
  model: string | null;
  osName: string | null;
  osVersion: string | null;
  domainName: string | null;
  ipAddress: string;
  location: string | null;
  deviceType: "hyper_v" | "vmware" | "desktop" | "notebook" | "qemu" | "docking_station" | "rack_mount_chassis" | "other";
};

function textField(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function normalizeGlpiComputerType(value: unknown) {
  const normalized = textField(value)?.toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!normalized) return "other" as const;
  if (["hyper-v", "hyper v", "hyperv"].includes(normalized)) return "hyper_v" as const;
  if (normalized === "vmware") return "vmware" as const;
  if (normalized === "desktop") return "desktop" as const;
  if (["notebook", "laptop"].includes(normalized)) return "notebook" as const;
  if (normalized === "qemu") return "qemu" as const;
  if (["docking station", "docking_station"].includes(normalized)) return "docking_station" as const;
  if (["rack mount chassis", "rack_mount_chassis"].includes(normalized)) return "rack_mount_chassis" as const;
  return "other" as const;
}

export function mapGlpiComputer(row: GlpiComputer): ImportedGlpiComputer {
  const name = textField(row.name) ?? `Computador GLPI ${row.id}`;
  const serialNumber = textField(row.serial) ?? textField(row.otherserial);
  const ipAddress = textField(row.ipaddress) ?? textField(row.ip_address) ?? "";
  return {
    glpiId: row.id,
    name,
    serialNumber,
    manufacturer: textField(row.manufacturer),
    model: textField(row.computermodels_id),
    osName: textField(row.operatingsystems_id),
    osVersion: textField(row.operatingsystemversions_id),
    domainName: textField(row.domains_id),
    ipAddress,
    location: textField(row.locations_id),
    deviceType: normalizeGlpiComputerType(row.computertypes_id ?? row.computer_type ?? row.type),
  };
}
