import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  aiProviders,
  alerts,
  alertOccurrences,
  devices,
  deviceIdentitySettings,
  deviceMetrics,
  interfaceMetricHistory,
  emailNotificationRecipients,
  emailNotificationSettings,
  environmentAlertSettings,
  glpiComputerTypes,
  glpiSettings,
  aiProviders,
  InsertWhatsAppMessage,
  InsertDevice,
  InsertDeviceMetric,
  InsertNetworkRange,
  InsertUser,
  InsertWhatsAppContact,
  networkRanges,
  printerCollectionStates,
  snmpProfiles,
  stpPorts,
  stpSnapshots,
  topologyLinks,
  weatherSettings,
  whatsappContactSyncState,
  whatsappContacts,
  whatsappMessages,
  users,
} from "../drizzle/schema";
import {
  normalizeGlpiComputerType,
  normalizeGlpiComputerTypeName,
} from "./glpi";
import type { GlpiMappedDeviceType, ImportedGlpiComputer } from "./glpi";
import { ENV } from "./_core/env";
import { hashPassword } from "./passwords";
import { inferReverseNeighbors, mergeLldpLinks } from "./topologyInference";

let _db: ReturnType<typeof drizzle> | null = null;
let _sqlite: Database.Database | null = null;
const deletingDeviceIds = new Set<number>();

export async function getDb() {
  if (!_db) {
    try {
      const databasePath = resolve(
        process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite"
      );
      mkdirSync(dirname(databasePath), { recursive: true });
      const sqlite = new Database(databasePath);
      sqlite.pragma("journal_mode = WAL");
      sqlite.pragma("busy_timeout = 5000");
      _sqlite = sqlite;
      _db = drizzle(sqlite);
    } catch (error) {
      console.warn("[Database] Falha ao abrir o SQLite:", error);
      _sqlite = null;
      _db = null;
    }
  }
  return _db;
}

export function closeDb() {
  if (_sqlite) {
    _sqlite.close();
    _sqlite = null;
  }
  _db = null;
}

/**
 * Migração de dados da tabela legada `groqAiSettings` para `aiProviders`.
 * Preserva token cifrado, contador de requisições e data da última requisição.
 * Idempotente: só insere se ainda não existir provedor "groq" cadastrado.
 */
export async function migrateGroqAiSettingsToProviders() {
  const db = await getDb();
  if (!db) return;
  const existing = await db
    .select({ id: aiProviders.id })
    .from(aiProviders)
    .where(eq(aiProviders.provider, "groq"))
    .limit(1);
  if (existing.length > 0) return;
  const legacy = await db.select().from(groqAiSettings).limit(1);
  const row = legacy[0];
  if (!row) return;
  await db.insert(aiProviders).values({
    name: "Groq",
    provider: "groq",
    apiBaseUrl: row.apiBaseUrl,
    model: row.model,
    apiTokenEncrypted: row.apiTokenEncrypted ?? null,
    temperature: row.temperature,
    maxCompletionTokens: row.maxCompletionTokens,
    topP: 1,
    isActive: row.enabled === true,
    isDefault: row.enabled === true,
    requestCount: row.requestCount ?? 0,
    lastRequestAt: row.lastRequestAt ?? null,
    lastError: row.lastError ?? null,
  });
  console.log("[Database] Configuração Groq migrada para aiProviders");
}

export async function resetWhatsAppData() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  db.transaction(tx => {
    tx.delete(whatsappMessages).run();
    tx.delete(whatsappContacts).run();
    tx.delete(whatsappContactSyncState).run();
  });
  return { success: true as const };
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  type TextField = (typeof textFields)[number];

  const assignNullable = (field: TextField) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  };

  textFields.forEach(assignNullable);

  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }

  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();

  await db.insert(users).values(values).onConflictDoUpdate({
    target: users.openId,
    set: updateSet,
  });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;

  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function getUserByUsername(username: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(users)
    .where(eq(users.username, username))
    .limit(1);
  return result[0];
}

export async function ensureLocalAdmin() {
  const db = await getDb();
  if (!db) return;
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, "admin"))
    .limit(1);
  if (existing.length > 0) return;
  await db.insert(users).values({
    openId: "local:admin",
    username: "admin",
    passwordHash: await hashPassword("admin"),
    name: "Administrador",
    email: null,
    loginMethod: "local",
    role: "admin",
  });
  console.warn("[Auth] Usuário local inicial criado: admin/admin");
}

export async function createLocalUser(input: {
  username: string;
  passwordHash: string;
  name?: string | null;
  email?: string | null;
  role: "user" | "admin";
  phone?: string | null;
  whatsappAlerts?: boolean;
  glpiUserId?: number | null;
  glpiUserTokenEncrypted?: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(users).values({
    openId: `local:${input.username}`,
    username: input.username,
    passwordHash: input.passwordHash,
    name: input.name ?? input.username,
    email: input.email ?? null,
    loginMethod: "local",
    role: input.role,
    phone: input.phone ?? null,
    whatsappAlerts: input.whatsappAlerts ? 1 : 0,
    glpiUserId: input.glpiUserId ?? null,
    glpiUserTokenEncrypted: input.glpiUserTokenEncrypted ?? null,
  });
  return { success: true as const };
}

export async function getUserById(userId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0];
}

export async function listUsers() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: users.id,
      openId: users.openId,
      username: users.username,
      name: users.name,
      email: users.email,
      loginMethod: users.loginMethod,
      role: users.role,
      isActive: users.isActive,
      twoFactorStatus: sql<"enabled" | "pending" | "disabled">`CASE
        WHEN ${users.twoFactorEnabled} = 1 AND ${users.twoFactorConfirmedAt} IS NOT NULL THEN 'enabled'
        WHEN ${users.twoFactorPendingSecret} IS NOT NULL THEN 'pending'
        ELSE 'disabled'
      END`,
      phone: users.phone,
      whatsappAlerts: users.whatsappAlerts,
      glpiUserId: users.glpiUserId,
      // Nunca retornamos o token cifrado; apenas se ele existe.
      hasGlpiUserToken: sql<number>`CASE WHEN ${users.glpiUserTokenEncrypted} IS NOT NULL AND ${users.glpiUserTokenEncrypted} <> '' THEN 1 ELSE 0 END`,
      createdAt: users.createdAt,
      lastSignedIn: users.lastSignedIn,
    })
    .from(users)
    .orderBy(asc(users.id));
}

export async function updateUserRole(userId: number, role: "user" | "admin") {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const target = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!target[0]) throw new Error("Usuário não encontrado");
  if (target[0].role === "admin" && role === "user") {
    const adminCount = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "admin"));
    if (adminCount.length <= 1)
      throw new Error("Não é possível remover o último administrador");
  }
  await db.update(users).set({ role }).where(eq(users.id, userId));
  return { success: true as const };
}

export async function updateLocalUser(input: {
  userId: number;
  username: string;
  name?: string | null;
  email?: string | null;
  role: "user" | "admin";
  isActive: boolean;
  phone?: string | null;
  whatsappAlerts?: boolean;
  glpiUserId?: number | null;
  glpiUserTokenEncrypted?: string | null;
  passwordHash?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");

  const target = await db
    .select()
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  if (!target[0]) throw new Error("Usuário não encontrado");

  if (
    target[0].role === "admin" &&
    (!input.isActive || input.role !== "admin")
  ) {
    const activeAdminCount = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, "admin"), eq(users.isActive, 1)));
    if (activeAdminCount.length <= 1)
      throw new Error(
        "Não é possível remover ou inativar o último administrador ativo"
      );
  }

  const duplicate = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, input.username))
    .limit(1);
  if (duplicate[0] && duplicate[0].id !== input.userId)
    throw new Error("Este nome de usuário já está cadastrado");

  await db
    .update(users)
    .set({
      username: input.username,
      name: input.name ?? input.username,
      email: input.email ?? null,
      role: input.role,
      isActive: input.isActive ? 1 : 0,
      phone: input.phone ?? null,
      whatsappAlerts: input.whatsappAlerts ? 1 : 0,
      // undefined = mantém o valor atual; null limpa; valor = define.
      ...(input.glpiUserId !== undefined
        ? { glpiUserId: input.glpiUserId }
        : {}),
      ...(input.glpiUserTokenEncrypted !== undefined
        ? { glpiUserTokenEncrypted: input.glpiUserTokenEncrypted }
        : {}),
      ...(input.passwordHash ? { passwordHash: input.passwordHash } : {}),
    })
    .where(eq(users.id, input.userId));
  return { success: true as const };
}

export async function listDevices() {
  const db = await getDb();
  if (!db) return null;
  return db
    .select({
      id: devices.id,
      name: devices.name,
      ipAddress: devices.ipAddress,
      source: devices.source,
      glpiId: devices.glpiId,
      glpiTypeId: devices.glpiTypeId,
      glpiTypeName: devices.glpiTypeName,
      serialNumber: devices.serialNumber,
      osName: devices.osName,
      osVersion: devices.osVersion,
      domainName: devices.domainName,
      agentLastSeenAt: devices.agentLastSeenAt,
      port: devices.port,
      deviceType: devices.deviceType,
      manufacturer: devices.manufacturer,
      model: devices.model,
      location: devices.location,
      department: devices.department,
      groupName: devices.groupName,
      topologyRole: devices.topologyRole,
      snmpVersion: devices.snmpVersion,
      snmpProfileMode: devices.snmpProfileMode,
      manualSnmpProfileKey: devices.manualSnmpProfileKey,
      ignoreAlerts: devices.ignoreAlerts,
      monitoringIntervalSec: devices.monitoringIntervalSec,
      status: devices.status,
      lastSeenAt: devices.lastSeenAt,
      lastCheckedAt: devices.lastCheckedAt,
      offlineSince: devices.offlineSince,
      lastReachableAt: devices.lastReachableAt,
      lastError: devices.lastError,
      createdAt: devices.createdAt,
      updatedAt: devices.updatedAt,
    })
    .from(devices)
    .orderBy(asc(devices.id));
}

/** Escopo de uma faixa de rede cadastrada em /redes (redes monitoradas). */
export type NetworkRangeScope = "local" | "remoto";

type NetworkScopeRange = {
  cidr: string;
  scope: NetworkRangeScope;
};

function ipToInt(ip: string): number | null {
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

/**
 * Verifica se um endereço IPv4 pertence a uma faixa CIDR (ex.:
 * "172.15.20.0/24"). Função pura e testável, base da classificação de
 * computadores entre Rede local e Remoto (VPN).
 */
export function ipInCidr(ip: string, cidr: string): boolean {
  const [network, prefixRaw] = (cidr ?? "").trim().split("/");
  if (!network || !prefixRaw) return false;
  const prefix = Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const ipInt = ipToInt(ip);
  const networkInt = ipToInt(network);
  if (ipInt === null || networkInt === null) return false;
  if (prefix === 0) return true;
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (networkInt & mask);
}

/**
 * Escopo da faixa à qual o IP pertence. Se cair em mais de uma faixa,
 * "local" tem prioridade. Null quando o IP não pertence a nenhuma.
 */
export function matchIpRangeScope(
  ip: string,
  ranges: NetworkScopeRange[]
): NetworkRangeScope | null {
  let matchedRemoto = false;
  for (const range of ranges) {
    if (!ipInCidr(ip, range.cidr)) continue;
    if (range.scope === "local") return "local";
    matchedRemoto = true;
  }
  return matchedRemoto ? "remoto" : null;
}

/**
 * Faixas ativas (habilitadas) cadastradas em /redes. Consultado a cada
 * chamada — sem cache — para que alterações feitas na tela se reflitam
 * imediatamente na próxima atualização, sem reiniciar o servidor.
 */
export async function listActiveNetworkScopes(): Promise<NetworkScopeRange[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({
      cidr: networkRanges.cidr,
      scope: networkRanges.scope,
    })
    .from(networkRanges)
    .where(eq(networkRanges.enabled, 1));
  return rows.map(row => ({ cidr: row.cidr, scope: row.scope }));
}

/**
 * Classifica a conectividade de um computador GLPI para os contadores
 * "Rede local" e "VPN". A mesma regra é usada pela página /computadores e
 * pelo endpoint público da TV, garantindo contagem idêntica nos dois
 * lugares.
 *
 * Prioridade: faixas cadastradas em /redes (dinâmicas, sem faixa fixa no
 * código) > tipo de conexão informado pelo agente > heurística legítima
 * (equipamento online com IP fora de qualquer faixa cadastrada).
 */
export function classifyGlpiConnectivity(input: {
  ipAddress: string | null | undefined;
  status: string;
  agentLastSeenAt: Date | null;
  connectionType: string | null | undefined;
  ranges: NetworkScopeRange[];
}): "local" | "vpn" | "other" {
  const connection = input.connectionType ?? "";
  const isOnline = input.status === "online" && Boolean(input.agentLastSeenAt);
  const ip = (input.ipAddress ?? "").trim();
  const scope = ip ? matchIpRangeScope(ip, input.ranges) : null;
  const isLocal =
    scope === "local" || (!ip && connection.includes("REDE_LOCAL"));
  const isVpn =
    !isLocal &&
    (scope === "remoto" ||
      connection.includes("VPN") ||
      (!connection && isOnline && Boolean(ip)));
  if (isLocal) return "local";
  if (isVpn) return "vpn";
  return "other";
}

export type GlpiConnectivitySummary = {
  localNetwork: number;
  vpn: number;
};

/**
 * Conta os computadores GLPI por conectividade (rede local x VPN) sem
 * expor dados individuais — usado pelo resumo da página /computadores e
 * pelo endpoint público do painel da TV.
 */
export async function countGlpiConnectivity(): Promise<GlpiConnectivitySummary> {
  const db = await getDb();
  if (!db) return { localNetwork: 0, vpn: 0 };
  const computers = ((await listDevices()) ?? []).filter(
    device => device.source === "glpi"
  );
  if (computers.length === 0) return { localNetwork: 0, vpn: 0 };
  const connectionRows = await db
    .select({
      deviceId: deviceMetrics.deviceId,
      valueText: deviceMetrics.valueText,
    })
    .from(deviceMetrics)
    .where(
      and(
        inArray(
          deviceMetrics.deviceId,
          computers.map(device => device.id)
        ),
        eq(deviceMetrics.metricKey, "network_connection_type")
      )
    );
  const connectionByDevice = new Map<number, string>();
  for (const row of connectionRows)
    connectionByDevice.set(row.deviceId, row.valueText ?? "");
  const activeRanges = await listActiveNetworkScopes();
  let localNetwork = 0;
  let vpn = 0;
  for (const device of computers) {
    const classification = classifyGlpiConnectivity({
      ipAddress: device.ipAddress,
      status: device.status,
      agentLastSeenAt: device.agentLastSeenAt,
      connectionType: connectionByDevice.get(device.id) ?? "",
      ranges: activeRanges,
    });
    if (classification === "local") localNetwork += 1;
    else if (classification === "vpn") vpn += 1;
  }
  return { localNetwork, vpn };
}

export async function getWindowsComputerOverview() {
  const db = await getDb();
  if (!db)
    return {
      summary: {
        imported: 0,
        online: 0,
        offlineOrPending: 0,
        localNetwork: 0,
        vpn: 0,
      },
      computers: [],
    };
  const computers = ((await listDevices()) ?? []).filter(
    device => device.source === "glpi"
  );
  const ids = computers.map(device => device.id);
  if (ids.length === 0)
    return {
      summary: {
        imported: 0,
        online: 0,
        offlineOrPending: 0,
        localNetwork: 0,
        vpn: 0,
      },
      computers: [],
    };
  const currentMetrics = await db
    .select({
      deviceId: deviceMetrics.deviceId,
      category: deviceMetrics.category,
      metricKey: deviceMetrics.metricKey,
      valueNumeric: deviceMetrics.valueNumeric,
      valueText: deviceMetrics.valueText,
    })
    .from(deviceMetrics)
    .where(
      and(
        inArray(deviceMetrics.deviceId, ids),
        inArray(deviceMetrics.category, ["cpu", "memory", "disk", "network"])
      )
    );
  const byDevice = new Map<number, typeof currentMetrics>();
  for (const metric of currentMetrics) {
    const current = byDevice.get(metric.deviceId) ?? [];
    current.push(metric);
    byDevice.set(metric.deviceId, current);
  }
  const activeRanges = await listActiveNetworkScopes();
  let localNetwork = 0;
  let vpn = 0;
  const connectivityByDevice = new Map<number, "local" | "vpn" | "other">();
  for (const device of computers) {
    const values = byDevice.get(device.id) ?? [];
    const connection =
      values.find(metric => metric.metricKey === "network_connection_type")
        ?.valueText ?? "";
    const classification = classifyGlpiConnectivity({
      ipAddress: device.ipAddress,
      status: device.status,
      agentLastSeenAt: device.agentLastSeenAt,
      connectionType: connection,
      ranges: activeRanges,
    });
    connectivityByDevice.set(device.id, classification);
    if (classification === "local") localNetwork += 1;
    else if (classification === "vpn") vpn += 1;
  }
  const online = computers.filter(
    device => device.status === "online" && Boolean(device.agentLastSeenAt)
  ).length;
  const rows = computers.map(device => {
    const values = byDevice.get(device.id) ?? [];
    const numeric = (key: string) =>
      values.find(metric => metric.metricKey === key)?.valueNumeric ?? null;
    const diskMetric =
      values.find(metric => metric.metricKey === "disk_C_used_percent") ??
      values.find(
        metric =>
          metric.category === "disk" &&
          metric.metricKey.endsWith("_used_percent")
      );
    const networkConnectionType =
      values.find(metric => metric.metricKey === "network_connection_type")
        ?.valueText ?? null;
    return {
      ...device,
      resourceMetrics: {
        cpu: numeric("cpu_usage_percent"),
        memory: numeric("memory_used_percent"),
        disk: diskMetric?.valueNumeric ?? null,
      },
      networkConnectionType,
      connectivity: connectivityByDevice.get(device.id) ?? "other",
    };
  });
  return {
    summary: {
      imported: computers.length,
      online,
      offlineOrPending: computers.length - online,
      localNetwork,
      vpn,
    },
    computers: rows,
  };
}

export async function listDevicesForPolling() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(devices).orderBy(asc(devices.id));
}

export async function listNetworkRanges() {
  const db = await getDb();
  if (!db) return null;
  return db.select().from(networkRanges).orderBy(asc(networkRanges.id));
}

export async function createNetworkRange(input: InsertNetworkRange) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db.insert(networkRanges).values(input);
  const insertedId = Number(result.lastInsertRowid);
  const rows = await db
    .select()
    .from(networkRanges)
    .where(eq(networkRanges.id, insertedId))
    .limit(1);
  return rows[0];
}

export async function updateNetworkRange(
  id: number,
  input: Pick<InsertNetworkRange, "cidr" | "name" | "description"> & {
    scope?: NetworkRangeScope;
  }
) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.update(networkRanges).set(input).where(eq(networkRanges.id, id));
  return { id };
}

export async function deleteNetworkRange(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(networkRanges).where(eq(networkRanges.id, id));
  return { id };
}

export async function getDeviceById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(devices)
    .where(eq(devices.id, id))
    .limit(1);
  return result[0];
}

export async function getGlpiSettings() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(glpiSettings).limit(1);
  return rows[0];
}

export async function saveGlpiSettings(input: {
  baseUrl: string;
  appTokenEncrypted?: string;
  userTokenEncrypted?: string;
  enabled: boolean;
  syncIntervalMinutes: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await db.select().from(glpiSettings).limit(1);
  const values = {
    baseUrl: input.baseUrl,
    enabled: input.enabled ? 1 : 0,
    syncIntervalMinutes: input.syncIntervalMinutes,
  } as const;
  if (current[0]) {
    await db
      .update(glpiSettings)
      .set({
        ...values,
        ...(input.appTokenEncrypted
          ? { appTokenEncrypted: input.appTokenEncrypted }
          : {}),
        ...(input.userTokenEncrypted
          ? { userTokenEncrypted: input.userTokenEncrypted }
          : {}),
      })
      .where(eq(glpiSettings.id, current[0].id));
    return { id: current[0].id };
  }
  if (!input.appTokenEncrypted || !input.userTokenEncrypted)
    throw new Error(
      "Os tokens do GLPI são obrigatórios na primeira configuração"
    );
  const result = await db.insert(glpiSettings).values({
    ...values,
    appTokenEncrypted: input.appTokenEncrypted,
    userTokenEncrypted: input.userTokenEncrypted,
  });
  return { id: Number(result.lastInsertRowid) };
}

export async function markGlpiSync(input: {
  success: boolean;
  error?: string | null;
}) {
  const db = await getDb();
  if (!db) return;
  const current = await db
    .select({ id: glpiSettings.id })
    .from(glpiSettings)
    .limit(1);
  if (!current[0]) return;
  await db
    .update(glpiSettings)
    .set({
      lastSyncAt: new Date(),
      lastError: input.success ? null : (input.error ?? "Falha desconhecida"),
    })
    .where(eq(glpiSettings.id, current[0].id));
}

export async function listGlpiComputerTypes() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(glpiComputerTypes)
    .orderBy(asc(glpiComputerTypes.name));
}

export async function upsertGlpiComputerType(input: {
  glpiId: number | null;
  name: string;
  deviceType?: GlpiMappedDeviceType;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const name = input.name.trim();
  if (!name) throw new Error("O tipo do computador GLPI não pode ser vazio");
  const normalizedName =
    normalizeGlpiComputerTypeName(name) || `glpi-${input.glpiId ?? "unknown"}`;
  const deviceType = input.deviceType ?? normalizeGlpiComputerType(name);
  const byGlpiId = input.glpiId
    ? await db
        .select()
        .from(glpiComputerTypes)
        .where(eq(glpiComputerTypes.glpiId, input.glpiId))
        .limit(1)
    : [];
  const byName = byGlpiId[0]
    ? []
    : await db
        .select()
        .from(glpiComputerTypes)
        .where(eq(glpiComputerTypes.normalizedName, normalizedName))
        .limit(1);
  const current = byGlpiId[0] ?? byName[0];
  if (current) {
    await db
      .update(glpiComputerTypes)
      .set({
        glpiId: input.glpiId ?? current.glpiId,
        name,
        normalizedName,
        deviceType,
      })
      .where(eq(glpiComputerTypes.id, current.id));
    return { id: current.id, created: false as const, deviceType };
  }
  const result = await db.insert(glpiComputerTypes).values({
    glpiId: input.glpiId,
    name,
    normalizedName,
    deviceType,
  });
  return {
    id: Number(result.lastInsertRowid),
    created: true as const,
    deviceType,
  };
}

export async function upsertGlpiComputer(input: ImportedGlpiComputer) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await db
    .select({ id: devices.id })
    .from(devices)
    .where(eq(devices.glpiId, input.glpiId))
    .limit(1);
  const values = {
    name: input.name,
    ipAddress: input.ipAddress,
    source: "glpi",
    glpiId: input.glpiId,
    glpiTypeId: input.glpiTypeId,
    glpiTypeName: input.glpiTypeName,
    serialNumber: input.serialNumber,
    manufacturer: input.manufacturer,
    model: input.model,
    osName: input.osName,
    osVersion: input.osVersion,
    domainName: input.domainName,
    location: input.location,
    deviceType: input.deviceType,
  };
  if (current[0]) {
    await db.update(devices).set(values).where(eq(devices.id, current[0].id));
    return current[0].id;
  }
  const result = await db.insert(devices).values(values);
  return Number(result.lastInsertRowid);
}

export async function createDevice(input: InsertDevice) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");

  if (input.topologyRole === "core") {
    await db
      .update(devices)
      .set({ topologyRole: "automatic" })
      .where(eq(devices.deviceType, "network"));
  }
  const result = await db.insert(devices).values(input);
  const insertedId = Number(result.lastInsertRowid);
  return getDeviceById(insertedId);
}

export async function updateDevice(id: number, input: Partial<InsertDevice>) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  if (input.topologyRole === "core") {
    await db
      .update(devices)
      .set({ topologyRole: "automatic" })
      .where(eq(devices.deviceType, "network"));
  }
  await db.update(devices).set(input).where(eq(devices.id, id));
  return { id };
}

export async function deleteDevice(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  deletingDeviceIds.add(id);
  try {
    const deviceAlerts = await db
      .select({ id: alerts.id })
      .from(alerts)
      .where(eq(alerts.deviceId, id));
    if (deviceAlerts.length)
      await db.delete(alertOccurrences).where(
        inArray(
          alertOccurrences.alertId,
          deviceAlerts.map(alert => alert.id)
        )
      );
    await db.delete(alerts).where(eq(alerts.deviceId, id));
    await db.delete(deviceMetrics).where(eq(deviceMetrics.deviceId, id));
    await db.delete(devices).where(eq(devices.id, id));
  } finally {
    deletingDeviceIds.delete(id);
  }
  return { id };
}

export async function getDeviceForPolling(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(devices)
    .where(eq(devices.id, id))
    .limit(1);
  return rows[0];
}

export async function listDeviceMetrics(deviceId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(deviceMetrics)
    .where(eq(deviceMetrics.deviceId, deviceId))
    .orderBy(deviceMetrics.category, deviceMetrics.id);
}

export async function recordInterfaceMetricHistory(
  deviceId: number,
  metrics: Array<Omit<InsertDeviceMetric, "deviceId">>,
  observedAt = new Date()
) {
  const db = await getDb();
  if (!db || metrics.length === 0) return;
  const networkMetrics = metrics.filter(metric =>
    /^port_\d+_/.test(metric.metricKey)
  );
  if (networkMetrics.length === 0) return;
  await db.insert(interfaceMetricHistory).values(
    networkMetrics.map(metric => ({
      deviceId,
      metricKey: metric.metricKey,
      label: metric.label,
      category: metric.category,
      valueNumeric: metric.valueNumeric ?? null,
      valueText: metric.valueText ?? null,
      unit: metric.unit ?? null,
      observedAt,
    }))
  );
}

export async function listInterfaceMetricHistory(
  deviceId: number,
  since: Date,
  metricPrefix?: string
) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(interfaceMetricHistory)
    .where(
      metricPrefix
        ? and(
            eq(interfaceMetricHistory.deviceId, deviceId),
            gte(interfaceMetricHistory.observedAt, since),
            eq(interfaceMetricHistory.metricKey, metricPrefix)
          )
        : and(
            eq(interfaceMetricHistory.deviceId, deviceId),
            gte(interfaceMetricHistory.observedAt, since)
          )
    )
    .orderBy(asc(interfaceMetricHistory.observedAt));
}

/**
 * Grava o histórico ambiental (temperatura/umidade) dos termostatos na tabela
 * de histórico, usando a categoria "environment". Sem isso só existe o
 * snapshot atual; com ele é possível desenhar séries temporais (ex.: últimas
 * 12 horas).
 */
export async function recordEnvironmentMetricHistory(
  deviceId: number,
  metrics: Array<Omit<InsertDeviceMetric, "deviceId">>,
  observedAt = new Date()
) {
  const db = await getDb();
  if (!db || metrics.length === 0) return;
  const environmentMetrics = metrics.filter(
    metric => metric.category === "environment" && metric.valueNumeric !== null
  );
  if (environmentMetrics.length === 0) return;
  await db.insert(interfaceMetricHistory).values(
    environmentMetrics.map(metric => ({
      deviceId,
      metricKey: metric.metricKey,
      label: metric.label,
      category: metric.category,
      valueNumeric: metric.valueNumeric ?? null,
      valueText: metric.valueText ?? null,
      unit: metric.unit ?? null,
      observedAt,
    }))
  );
}

/** Lista o histórico ambiental (categoria "environment") de um dispositivo. */
export async function listEnvironmentMetricHistory(
  deviceId: number,
  since: Date
) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(interfaceMetricHistory)
    .where(
      and(
        eq(interfaceMetricHistory.deviceId, deviceId),
        gte(interfaceMetricHistory.observedAt, since),
        eq(interfaceMetricHistory.category, "environment")
      )
    )
    .orderBy(asc(interfaceMetricHistory.observedAt));
}

export async function upsertPrinterCollectionState(input: {
  deviceId: number;
  status:
    | "ok"
    | "not_reported"
    | "unsupported"
    | "communication_error"
    | "stale";
  lastAttemptAt: Date;
  lastSuccessAt?: Date | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  durationMs?: number | null;
}) {
  const db = await getDb();
  if (!db) return;
  const values = {
    deviceId: input.deviceId,
    status: input.status,
    lastAttemptAt: input.lastAttemptAt,
    lastSuccessAt: input.lastSuccessAt ?? null,
    errorCode: input.errorCode ?? null,
    errorMessage: input.errorMessage ?? null,
    durationMs: input.durationMs ?? null,
  };
  await db
    .insert(printerCollectionStates)
    .values(values)
    .onConflictDoUpdate({
      target: printerCollectionStates.deviceId,
      set: {
        status: values.status,
        lastAttemptAt: values.lastAttemptAt,
        errorCode: values.errorCode,
        errorMessage: values.errorMessage,
        durationMs: values.durationMs,
        ...(input.lastSuccessAt !== undefined
          ? { lastSuccessAt: values.lastSuccessAt }
          : {}),
      },
    });
}

export async function getPrinterCollectionState(deviceId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(printerCollectionStates)
    .where(eq(printerCollectionStates.deviceId, deviceId))
    .limit(1);
  return rows[0];
}

export type OperationalAlertSeverity = "info" | "warning" | "critical";

export async function listAlerts() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: alerts.id,
      deviceId: alerts.deviceId,
      deviceName: devices.name,
      deviceType: devices.deviceType,
      ipAddress: devices.ipAddress,
      location: devices.location,
      department: devices.department,
      type: alerts.type,
      severity: alerts.severity,
      description: alerts.description,
      status: alerts.status,
      openedAt: alerts.openedAt,
      firstSeenAt: alerts.firstSeenAt,
      lastSeenAt: alerts.lastSeenAt,
      occurrenceCount: alerts.occurrenceCount,
      detailsJson: alerts.detailsJson,
      acknowledgedAt: alerts.acknowledgedAt,
      resolvedAt: alerts.resolvedAt,
      updatedAt: alerts.updatedAt,
    })
    .from(alerts)
    .innerJoin(devices, eq(devices.id, alerts.deviceId))
    .orderBy(asc(alerts.id));
}

export async function getAlertById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(alerts).where(eq(alerts.id, id)).limit(1);
  return rows[0];
}

export async function listAlertOccurrences(alertId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(alertOccurrences)
    .where(eq(alertOccurrences.alertId, alertId))
    .orderBy(asc(alertOccurrences.id));
}

export async function openOperationalAlert(input: {
  deviceId: number;
  type: string;
  severity: OperationalAlertSeverity;
  description: string;
  details?: Record<string, unknown>;
  recordOccurrence?: boolean;
}) {
  const db = await getDb();
  if (!db) return undefined;
  if (deletingDeviceIds.has(input.deviceId)) return undefined;
  const device = await db
    .select({ source: devices.source, ignoreAlerts: devices.ignoreAlerts })
    .from(devices)
    .where(eq(devices.id, input.deviceId))
    .limit(1);
  // O equipamento continua sendo coletado e exibido, mas não gera incidentes,
  // ocorrências ou notificações enquanto esta opção estiver ativa.
  if (
    !device[0] ||
    device[0].ignoreAlerts ||
    deletingDeviceIds.has(input.deviceId)
  )
    return undefined;
  const now = new Date();
  const detailsJson = input.details ? JSON.stringify(input.details) : null;
  const existing = await db
    .select()
    .from(alerts)
    .where(
      and(
        eq(alerts.deviceId, input.deviceId),
        eq(alerts.type, input.type),
        inArray(alerts.status, ["open", "acknowledged", "resolved"])
      )
    )
    .orderBy(desc(alerts.lastSeenAt))
    .limit(1);

  if (existing[0]) {
    if (deletingDeviceIds.has(input.deviceId)) return undefined;
    const current = existing[0];
    const reopensResolvedIncident = current.status === "resolved";
    const shouldRecordOccurrence = Boolean(
      input.recordOccurrence || reopensResolvedIncident
    );
    const occurrenceCount =
      current.occurrenceCount + (shouldRecordOccurrence ? 1 : 0);
    await db
      .update(alerts)
      .set({
        severity: input.severity,
        description: input.description,
        status: reopensResolvedIncident ? "open" : current.status,
        lastSeenAt: now,
        resolvedAt: reopensResolvedIncident ? null : current.resolvedAt,
        acknowledgedAt: reopensResolvedIncident ? null : current.acknowledgedAt,
        openedAt: reopensResolvedIncident ? now : current.openedAt,
        detailsJson,
        occurrenceCount,
      })
      .where(eq(alerts.id, current.id));
    if (shouldRecordOccurrence)
      await db.insert(alertOccurrences).values({
        alertId: current.id,
        deviceId: input.deviceId,
        type: input.type,
        severity: input.severity,
        description: input.description,
        detailsJson,
        observedAt: now,
      });
    return {
      ...current,
      status: reopensResolvedIncident ? "open" : current.status,
      openedAt: reopensResolvedIncident ? now : current.openedAt,
      lastSeenAt: now,
      occurrenceCount,
    };
  }

  if (deletingDeviceIds.has(input.deviceId)) return undefined;
  const inserted = await db.insert(alerts).values({
    deviceId: input.deviceId,
    type: input.type,
    severity: input.severity,
    description: input.description,
    status: "open",
    openedAt: now,
    firstSeenAt: now,
    lastSeenAt: now,
    occurrenceCount: 1,
    detailsJson,
  });
  const id = Number(inserted.lastInsertRowid);
  await db.insert(alertOccurrences).values({
    alertId: id,
    deviceId: input.deviceId,
    type: input.type,
    severity: input.severity,
    description: input.description,
    detailsJson,
    observedAt: now,
  });
  return (await db.select().from(alerts).where(eq(alerts.id, id)).limit(1))[0];
}

export async function resolveOperationalAlert(deviceId: number, type: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(alerts)
    .set({ status: "resolved", resolvedAt: new Date(), lastSeenAt: new Date() })
    .where(
      and(
        eq(alerts.deviceId, deviceId),
        eq(alerts.type, type),
        inArray(alerts.status, ["open", "acknowledged"])
      )
    );
}

export async function acknowledgeAlert(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(alerts)
    .set({ status: "acknowledged", acknowledgedAt: new Date() })
    .where(and(eq(alerts.id, id), eq(alerts.status, "open")));
  return { id };
}

export async function resolveAlertById(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(alerts)
    .set({ status: "resolved", resolvedAt: new Date() })
    .where(eq(alerts.id, id));
  return { id };
}

export async function countRecentAlerts(
  deviceId: number,
  type: string,
  since: Date
) {
  const db = await getDb();
  if (!db) return 0;
  const rows = await db
    .select({ id: alerts.id })
    .from(alerts)
    .where(
      and(
        eq(alerts.deviceId, deviceId),
        eq(alerts.type, type),
        gte(alerts.openedAt, since)
      )
    );
  return rows.length;
}

export async function getEmailNotificationConfig() {
  const db = await getDb();
  if (!db) return { settings: undefined, recipients: [] };
  const settingsRows = await db
    .select()
    .from(emailNotificationSettings)
    .limit(1);
  const recipients = await db
    .select()
    .from(emailNotificationRecipients)
    .orderBy(emailNotificationRecipients.email);
  return { settings: settingsRows[0], recipients };
}

export async function saveEmailNotificationSettings(input: {
  smtpHost: string;
  smtpPort: number;
  security: "ssl" | "starttls";
  senderEmail: string;
  appPasswordEncrypted?: string;
  enabled: boolean;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await db.select().from(emailNotificationSettings).limit(1);
  const values = {
    smtpHost: input.smtpHost,
    smtpPort: input.smtpPort,
    security: input.security,
    senderEmail: input.senderEmail,
    enabled: input.enabled ? 1 : 0,
  } as const;
  if (current[0]) {
    await db
      .update(emailNotificationSettings)
      .set({
        ...values,
        ...(input.appPasswordEncrypted
          ? { appPasswordEncrypted: input.appPasswordEncrypted }
          : {}),
      })
      .where(eq(emailNotificationSettings.id, current[0].id));
    return { id: current[0].id };
  }
  if (!input.appPasswordEncrypted)
    throw new Error(
      "A senha de aplicativo é obrigatória na primeira configuração"
    );
  const result = await db.insert(emailNotificationSettings).values({
    ...values,
    appPasswordEncrypted: input.appPasswordEncrypted,
  });
  return { id: Number(result.lastInsertRowid) };
}

<<<<<<< HEAD
export type AiProviderRecord = typeof aiProviders.$inferSelect;

=======
>>>>>>> 901316c1ec8ea3a31088f55c4fbed0d53c42bbfd
export async function listAiProviders() {
  const db = await getDb();
  if (!db) return [];
  return db
<<<<<<< HEAD
    .select()
    .from(aiProviders)
    .orderBy(asc(aiProviders.id))
    .all();
}

export async function getAiProvider(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.id, id))
    .limit(1);
  return rows[0];
}

/**
 * Provedor padrão ativo usado para explicar alertas/diagnósticos. Retorna o
 * primeiro registro ativo marcado como padrão, ou o primeiro ativo qualquer,
 * ou undefined se não houver nenhum disponível.
 */
export async function getDefaultActiveAiProvider() {
  const db = await getDb();
  if (!db) return undefined;
  const defaults = await db
    .select()
    .from(aiProviders)
    .where(
      and(
        eq(aiProviders.isDefault, true),
        eq(aiProviders.isActive, true)
      )
    )
    .orderBy(asc(aiProviders.id))
    .limit(1);
  if (defaults[0]) return defaults[0];
  const anyActive = await db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.isActive, true))
    .orderBy(asc(aiProviders.id))
    .limit(1);
  return anyActive[0];
}

export async function saveAiProvider(input: {
  id?: number;
  name: string;
  provider: string;
  apiBaseUrl: string;
  model: string;
  apiTokenEncrypted?: string;
  temperature: number;
  maxCompletionTokens: number;
  topP?: number;
  extraPayloadJson?: string | null;
  isActive: boolean;
  isDefault?: boolean;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const values = {
    name: input.name,
    provider: input.provider,
    apiBaseUrl: input.apiBaseUrl,
    model: input.model,
    temperature: input.temperature,
    maxCompletionTokens: input.maxCompletionTokens,
    topP: input.topP ?? 1,
    extraPayloadJson: input.extraPayloadJson ?? null,
    isActive: input.isActive,
  } as const;
  if (input.id) {
    const current = await getAiProvider(input.id);
    if (!current) throw new Error("Provedor de IA não encontrado");
    await db
      .update(aiProviders)
      .set({
        ...values,
        ...(input.apiTokenEncrypted
          ? { apiTokenEncrypted: input.apiTokenEncrypted }
          : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        ...(input.isActive ? {} : { lastError: null }),
      })
      .where(eq(aiProviders.id, input.id));
    if (input.isDefault) await clearOtherDefaultProviders(input.id);
    return { id: input.id };
  }
  const existing = await db
    .select({ id: aiProviders.id })
    .from(aiProviders)
    .where(eq(aiProviders.name, input.name))
    .limit(1);
  if (existing[0]) throw new Error("Já existe um provedor com esse nome");
  if (input.isActive && !input.apiTokenEncrypted)
    throw new Error("Informe um token antes de ativar o provedor");
  const result = await db.insert(aiProviders).values({
    ...values,
    apiTokenEncrypted: input.apiTokenEncrypted ?? null,
    isDefault: input.isDefault ?? false,
  });
  const id = Number(result.lastInsertRowid);
  if (input.isDefault) await clearOtherDefaultProviders(id);
  return { id };
}

async function clearOtherDefaultProviders(keepId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(aiProviders)
    .set({ isDefault: false })
    .where(sql`${aiProviders.id} != ${keepId}`);
}

export async function setDefaultAiProvider(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await getAiProvider(id);
  if (!current) throw new Error("Provedor de IA não encontrado");
  await clearOtherDefaultProviders(id);
  await db
    .update(aiProviders)
    .set({ isDefault: true, isActive: true })
    .where(eq(aiProviders.id, id));
}

export async function setAiProviderActive(id: number, isActive: boolean) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await getAiProvider(id);
  if (!current) throw new Error("Provedor de IA não encontrado");
  await db
    .update(aiProviders)
    .set({ isActive, ...(isActive ? {} : { lastError: null }) })
    .where(eq(aiProviders.id, id));
  if (!isActive && current.isDefault)
    await db
      .update(aiProviders)
      .set({ isDefault: false })
      .where(eq(aiProviders.id, id));
}

export async function removeAiProviderToken(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await getAiProvider(id);
  if (!current) throw new Error("Provedor de IA não encontrado");
  await db
    .update(aiProviders)
    .set({ apiTokenEncrypted: null, isActive: false, isDefault: false })
    .where(eq(aiProviders.id, id));
}

export async function deleteAiProvider(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(aiProviders).where(eq(aiProviders.id, id));
}

export async function recordAiProviderRequest(input: {
  id: number;
  error?: string | null;
}) {
  const db = await getDb();
  if (!db) return;
  const current = await db
    .select({
      id: aiProviders.id,
      requestCount: aiProviders.requestCount,
    })
    .from(aiProviders)
    .where(eq(aiProviders.id, input.id))
    .limit(1);
  if (!current[0]) return;
  await db
    .update(aiProviders)
    .set({
      requestCount: current[0].requestCount + 1,
      lastRequestAt: new Date(),
      lastError: input.error ?? null,
    })
    .where(eq(aiProviders.id, input.id));
}

export async function getGroqAiSettings() {
=======
    .select({
      id: aiProviders.id,
      name: aiProviders.name,
      provider: aiProviders.provider,
      apiBaseUrl: aiProviders.apiBaseUrl,
      model: aiProviders.model,
      apiTokenEncrypted: aiProviders.apiTokenEncrypted,
      temperature: aiProviders.temperature,
      topP: aiProviders.topP,
      maxTokens: aiProviders.maxTokens,
      extraPayloadJson: aiProviders.extraPayloadJson,
      isActive: aiProviders.isActive,
      isDefault: aiProviders.isDefault,
      requestCount: aiProviders.requestCount,
      lastRequestAt: aiProviders.lastRequestAt,
      lastError: aiProviders.lastError,
      createdAt: aiProviders.createdAt,
      updatedAt: aiProviders.updatedAt,
    })
    .from(aiProviders)
    .orderBy(desc(aiProviders.isDefault), asc(aiProviders.id));
}

export async function getAiProvider(id: number) {
>>>>>>> 901316c1ec8ea3a31088f55c4fbed0d53c42bbfd
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(aiProviders)
<<<<<<< HEAD
    .where(eq(aiProviders.provider, "groq"))
    .orderBy(asc(aiProviders.id))
=======
    .where(eq(aiProviders.id, id))
>>>>>>> 901316c1ec8ea3a31088f55c4fbed0d53c42bbfd
    .limit(1);
  return rows[0];
}

export async function getDefaultAiProvider() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.isDefault, true))
    .orderBy(desc(aiProviders.isActive))
    .limit(1);
  return rows[0];
}

export async function saveAiProvider(input: {
  id?: number;
  name: string;
  provider: string;
  apiBaseUrl: string;
  model: string;
  apiTokenEncrypted?: string;
  temperature: number;
  topP?: number | null;
  maxTokens: number;
  extraPayloadJson?: string | null;
  isActive?: boolean;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
<<<<<<< HEAD
  const current = await db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.provider, "groq"))
    .orderBy(asc(aiProviders.id))
    .limit(1);
  if (current[0]) {
    await db
      .update(aiProviders)
      .set({
        isActive: input.enabled,
        apiBaseUrl: input.apiBaseUrl,
        model: input.model,
        temperature: input.temperature,
        maxCompletionTokens: input.maxCompletionTokens,
        ...(input.apiTokenEncrypted
          ? { apiTokenEncrypted: input.apiTokenEncrypted }
          : {}),
        ...(input.enabled ? {} : { lastError: null }),
      })
      .where(eq(aiProviders.id, current[0].id));
    return { id: current[0].id };
  }
  if (!input.apiTokenEncrypted)
    throw new Error("O token da Groq é obrigatório na primeira configuração");
  const result = await db.insert(aiProviders).values({
    name: "Groq",
    provider: "groq",
    apiBaseUrl: input.apiBaseUrl,
    model: input.model,
    temperature: input.temperature,
    maxCompletionTokens: input.maxCompletionTokens,
    apiTokenEncrypted: input.apiTokenEncrypted,
    isActive: input.enabled,
  });
=======
  const values = {
    name: input.name,
    provider: input.provider,
    apiBaseUrl: input.apiBaseUrl,
    model: input.model,
    temperature: input.temperature,
    topP: input.topP ?? null,
    maxTokens: input.maxTokens,
    extraPayloadJson: input.extraPayloadJson ?? null,
    isActive: input.isActive ?? false,
    ...(input.apiTokenEncrypted
      ? { apiTokenEncrypted: input.apiTokenEncrypted }
      : {}),
  } as const;
  if (input.id) {
    await db
      .update(aiProviders)
      .set(values)
      .where(eq(aiProviders.id, input.id));
    return { id: input.id };
  }
  const result = await db.insert(aiProviders).values(values);
>>>>>>> 901316c1ec8ea3a31088f55c4fbed0d53c42bbfd
  return { id: Number(result.lastInsertRowid) };
}

export async function setAiProviderActive(id: number, active: boolean) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(aiProviders)
    .set({ isActive: active })
    .where(eq(aiProviders.id, id));
  return { success: true as const };
}

export async function setDefaultAiProvider(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.transaction(tx => {
    tx.update(aiProviders)
      .set({ isDefault: false })
      .where(eq(aiProviders.id, id))
      .run();
    tx.update(aiProviders)
      .set({ isDefault: true, isActive: true })
      .where(eq(aiProviders.id, id))
      .run();
  });
  return { success: true as const };
}

export async function recordAiProviderRequest(input: {
  providerId: number;
  error?: string | null;
}) {
  const db = await getDb();
  if (!db) return;
<<<<<<< HEAD
  const current = await db
    .select({
      id: aiProviders.id,
      requestCount: aiProviders.requestCount,
    })
    .from(aiProviders)
    .where(eq(aiProviders.provider, "groq"))
    .orderBy(asc(aiProviders.id))
    .limit(1);
  if (!current[0]) return;
=======
>>>>>>> 901316c1ec8ea3a31088f55c4fbed0d53c42bbfd
  await db
    .update(aiProviders)
    .set({
      requestCount: sql`${aiProviders.requestCount} + 1`,
      lastRequestAt: new Date(),
      lastError: input.error ?? null,
    })
<<<<<<< HEAD
    .where(eq(aiProviders.id, current[0].id));
=======
    .where(eq(aiProviders.id, input.providerId));
>>>>>>> 901316c1ec8ea3a31088f55c4fbed0d53c42bbfd
}

export async function removeAiProviderToken(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
<<<<<<< HEAD
  const current = await db
    .select({ id: aiProviders.id })
    .from(aiProviders)
    .where(eq(aiProviders.provider, "groq"))
    .orderBy(asc(aiProviders.id))
    .limit(1);
  if (current[0])
    await db
      .update(aiProviders)
      .set({ apiTokenEncrypted: null, isActive: false })
      .where(eq(aiProviders.id, current[0].id));
=======
  await db
    .update(aiProviders)
    .set({ apiTokenEncrypted: null, isActive: false })
    .where(eq(aiProviders.id, id));
  return { success: true as const };
}

export async function deleteAiProvider(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(aiProviders).where(eq(aiProviders.id, id));
  return { success: true as const };
>>>>>>> 901316c1ec8ea3a31088f55c4fbed0d53c42bbfd
}

export async function getWeatherSettings() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(weatherSettings).limit(1);
  return rows[0];
}

export async function getDeviceIdentitySettings() {
  const db = await getDb();
  if (!db) return { autoUpdate: true };
  const rows = await db.select().from(deviceIdentitySettings).limit(1);
  return { autoUpdate: rows[0]?.autoUpdate ?? true };
}

export async function saveDeviceIdentitySettings(input: {
  autoUpdate: boolean;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await db
    .select({ id: deviceIdentitySettings.id })
    .from(deviceIdentitySettings)
    .limit(1);
  if (current[0]) {
    await db
      .update(deviceIdentitySettings)
      .set({ autoUpdate: input.autoUpdate })
      .where(eq(deviceIdentitySettings.id, current[0].id));
    return { id: current[0].id };
  }
  const result = await db.insert(deviceIdentitySettings).values(input);
  return { id: Number(result.lastInsertRowid) };
}

export async function saveWeatherSettings(input: {
  enabled: boolean;
  latitude: number;
  longitude: number;
  locationName: string;
  displayName?: string | null;
  timezone: string;
  refreshIntervalMinutes: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await db.select().from(weatherSettings).limit(1);
  const values = {
    enabled: input.enabled ? 1 : 0,
    latitude: input.latitude,
    longitude: input.longitude,
    locationName: input.locationName,
    displayName: input.displayName || null,
    timezone: input.timezone,
    refreshIntervalMinutes: input.refreshIntervalMinutes,
  } as const;
  if (current[0]) {
    await db
      .update(weatherSettings)
      .set(values)
      .where(eq(weatherSettings.id, current[0].id));
    return { id: current[0].id };
  }
  const result = await db.insert(weatherSettings).values(values);
  return { id: Number(result.lastInsertRowid) };
}

export type EnvironmentReadingSnapshot = {
  deviceName: string | null;
  temperature: number | null;
  humidity: number | null;
  observedAt: Date | null;
};

export async function getEnvironmentAlertSettings() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(environmentAlertSettings).limit(1);
  return rows[0];
}

export async function saveEnvironmentAlertSettings(input: {
  enabled: boolean;
  targetConversationId: string;
  targetLabel?: string | null;
  temperatureHigh: number;
  humidityHigh: number;
  repeatIntervalMinutes: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const values = {
    enabled: input.enabled ? 1 : 0,
    targetConversationId: input.targetConversationId,
    targetLabel: input.targetLabel || null,
    temperatureHigh: input.temperatureHigh,
    humidityHigh: input.humidityHigh,
    repeatIntervalMinutes: input.repeatIntervalMinutes,
  } as const;
  const current = await db.select().from(environmentAlertSettings).limit(1);
  if (current[0]) {
    await db
      .update(environmentAlertSettings)
      .set(values)
      .where(eq(environmentAlertSettings.id, current[0].id));
    return { id: current[0].id };
  }
  const result = await db.insert(environmentAlertSettings).values(values);
  return { id: Number(result.lastInsertRowid) };
}

export async function updateEnvironmentAlertDeliveryState(patch: {
  alertActive?: boolean;
  lastAlertAt?: Date | null;
  lastNormalizedAt?: Date | null;
}) {
  const db = await getDb();
  if (!db) return;
  const current = await db
    .select({ id: environmentAlertSettings.id })
    .from(environmentAlertSettings)
    .limit(1);
  if (!current[0]) return;
  await db
    .update(environmentAlertSettings)
    .set({
      ...(patch.alertActive !== undefined
        ? { alertActive: patch.alertActive ? 1 : 0 }
        : {}),
      ...(patch.lastAlertAt !== undefined
        ? { lastAlertAt: patch.lastAlertAt }
        : {}),
      ...(patch.lastNormalizedAt !== undefined
        ? { lastNormalizedAt: patch.lastNormalizedAt }
        : {}),
    })
    .where(eq(environmentAlertSettings.id, current[0].id));
}

export async function listEnvironmentReadings(): Promise<
  EnvironmentReadingSnapshot[]
> {
  const db = await getDb();
  if (!db) return [];
  const thermostatDevices = await db
    .select({ id: devices.id, name: devices.name })
    .from(devices)
    .where(eq(devices.deviceType, "thermostat"));
  const readings: EnvironmentReadingSnapshot[] = [];
  for (const device of thermostatDevices) {
    const metrics = await db
      .select()
      .from(deviceMetrics)
      .where(
        and(
          eq(deviceMetrics.deviceId, device.id),
          eq(deviceMetrics.category, "environment")
        )
      );
    if (metrics.length === 0) continue;
    const temperature =
      metrics.find(
        metric =>
          /temperature|temperatura/i.test(
            `${metric.metricKey} ${metric.label}`
          ) && metric.valueNumeric !== null
      )?.valueNumeric ?? null;
    const humidity =
      metrics.find(
        metric =>
          /humidity|umidade/i.test(`${metric.metricKey} ${metric.label}`) &&
          metric.valueNumeric !== null
      )?.valueNumeric ?? null;
    if (temperature === null && humidity === null) continue;
    const observedAt = metrics.reduce<Date | null>((latest, metric) => {
      if (!latest || metric.observedAt > latest) return metric.observedAt;
      return latest;
    }, null);
    readings.push({
      deviceName: device.name,
      temperature,
      humidity,
      observedAt,
    });
  }
  return readings;
}

export async function setDeviceLastReachableAt(id: number, value: Date | null) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(devices)
    .set({ lastReachableAt: value })
    .where(eq(devices.id, id));
}

export async function listWhatsAppGroupConversationIds(
  limit = 40
): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ conversationId: whatsappMessages.conversationId })
    .from(whatsappMessages)
    .where(sql`${whatsappMessages.conversationId} LIKE '%@g.us'`)
    .groupBy(whatsappMessages.conversationId)
    .orderBy(desc(sql`max(${whatsappMessages.createdAt})`))
    .limit(limit);
  return rows.map(row => row.conversationId);
}

export async function exportApplicationBackup() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const [
    deviceRows,
    metricRows,
    printerStateRows,
    alertRows,
    alertOccurrenceRows,
    emailSettingsRows,
    recipientRows,
    networkRows,
    weatherRows,
    deviceIdentitySettingRows,
    profileRows,
    glpiComputerTypeRows,
  ] = await Promise.all([
    db.select().from(devices),
    db.select().from(deviceMetrics),
    db.select().from(printerCollectionStates),
    db.select().from(alerts),
    db.select().from(alertOccurrences),
    db.select().from(emailNotificationSettings),
    db.select().from(emailNotificationRecipients),
    db.select().from(networkRanges),
    db.select().from(weatherSettings),
    db.select().from(deviceIdentitySettings),
    db.select().from(snmpProfiles),
    db.select().from(glpiComputerTypes),
  ]);
  return {
    version: 4 as const,
    exportedAt: new Date().toISOString(),
    tables: {
      devices: deviceRows,
      deviceMetrics: metricRows,
      printerCollectionStates: printerStateRows,
      alerts: alertRows,
      alertOccurrences: alertOccurrenceRows,
      emailNotificationSettings: emailSettingsRows.map(
        ({ appPasswordEncrypted: _secret, ...settings }) => settings
      ),
      emailNotificationRecipients: recipientRows,
      networkRanges: networkRows,
      weatherSettings: weatherRows,
      deviceIdentitySettings: deviceIdentitySettingRows,
      snmpProfiles: profileRows,
      glpiComputerTypes: glpiComputerTypeRows,
    },
  };
}

type BackupRow = Record<string, unknown>;
type ApplicationBackup = {
  version: 1 | 2 | 3 | 4;
  tables: Record<string, BackupRow[]>;
};

function restoreDate(value: unknown) {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
      throw new Error("O backup contém uma data inválida");
    return date;
  }
  if (value && typeof value === "object" && "$date" in value) {
    return restoreDate((value as { $date: unknown }).$date);
  }
  return value;
}

function normalizeRows(rows: BackupRow[]) {
  return rows.map(row => {
    const normalized = { ...row };
    for (const field of Object.keys(normalized)) {
      if (
        field.endsWith("At") &&
        normalized[field] !== null &&
        normalized[field] !== undefined
      ) {
        normalized[field] = restoreDate(normalized[field]);
      }
    }
    return normalized;
  });
}

function normalizeDeviceRows(rows: BackupRow[]) {
  return normalizeRows(rows).map(row => ({
    ...row,
    // Backups v1 predate the profile columns. Keep restored devices automatic.
    snmpProfileMode: row.snmpProfileMode ?? "automatic",
    manualSnmpProfileKey: row.manualSnmpProfileKey ?? null,
    ignoreAlerts: row.ignoreAlerts ?? false,
  }));
}

export async function restoreApplicationBackup(backup: ApplicationBackup) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const tables = backup.tables;
  const currentEmailSettings = await db
    .select({
      appPasswordEncrypted: emailNotificationSettings.appPasswordEncrypted,
    })
    .from(emailNotificationSettings)
    .limit(1);
  const preservedAppPassword = currentEmailSettings[0]?.appPasswordEncrypted;
  db.transaction(tx => {
    tx.delete(deviceMetrics).run();
    tx.delete(printerCollectionStates).run();
    tx.delete(alertOccurrences).run();
    tx.delete(alerts).run();
    tx.delete(devices).run();
    tx.delete(emailNotificationRecipients).run();
    tx.delete(emailNotificationSettings).run();
    tx.delete(networkRanges).run();
    tx.delete(weatherSettings).run();
    tx.delete(deviceIdentitySettings).run();
    tx.delete(snmpProfiles).run();
    tx.delete(glpiComputerTypes).run();
    if (tables.devices?.length)
      tx.insert(devices)
        .values(normalizeDeviceRows(tables.devices) as never)
        .run();
    if (tables.deviceMetrics?.length)
      tx.insert(deviceMetrics)
        .values(normalizeRows(tables.deviceMetrics) as never)
        .run();
    if (tables.printerCollectionStates?.length)
      tx.insert(printerCollectionStates)
        .values(normalizeRows(tables.printerCollectionStates) as never)
        .run();
    if (tables.alerts?.length)
      tx.insert(alerts)
        .values(normalizeRows(tables.alerts) as never)
        .run();
    if (tables.alertOccurrences?.length)
      tx.insert(alertOccurrences)
        .values(normalizeRows(tables.alertOccurrences) as never)
        .run();
    if (tables.emailNotificationSettings?.length) {
      const rows = normalizeRows(tables.emailNotificationSettings).map(row => ({
        ...row,
        appPasswordEncrypted: preservedAppPassword ?? "",
      }));
      if (rows.length && rows[0].appPasswordEncrypted)
        tx.insert(emailNotificationSettings)
          .values(rows as never)
          .run();
    }
    if (tables.emailNotificationRecipients?.length)
      tx.insert(emailNotificationRecipients)
        .values(normalizeRows(tables.emailNotificationRecipients) as never)
        .run();
    if (tables.networkRanges?.length)
      tx.insert(networkRanges)
        .values(normalizeRows(tables.networkRanges) as never)
        .run();
    if (tables.weatherSettings?.length)
      tx.insert(weatherSettings)
        .values(normalizeRows(tables.weatherSettings) as never)
        .run();
    if (tables.deviceIdentitySettings?.length)
      tx.insert(deviceIdentitySettings)
        .values(normalizeRows(tables.deviceIdentitySettings) as never)
        .run();
    if (tables.snmpProfiles?.length)
      tx.insert(snmpProfiles)
        .values(normalizeRows(tables.snmpProfiles) as never)
        .run();
    if (tables.glpiComputerTypes?.length)
      tx.insert(glpiComputerTypes)
        .values(normalizeRows(tables.glpiComputerTypes) as never)
        .run();
  });
  return { success: true as const };
}

export async function addEmailNotificationRecipient(email: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db.insert(emailNotificationRecipients).values({ email });
  return { id: Number(result.lastInsertRowid), email };
}

export async function removeEmailNotificationRecipient(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .delete(emailNotificationRecipients)
    .where(eq(emailNotificationRecipients.id, id));
  return { id };
}

export async function listNetworkTrafficSummaries(deviceIds: number[]) {
  const db = await getDb();
  if (!db || deviceIds.length === 0) return [];
  const rows = await db
    .select({
      deviceId: deviceMetrics.deviceId,
      metricKey: deviceMetrics.metricKey,
      label: deviceMetrics.label,
      valueNumeric: deviceMetrics.valueNumeric,
      valueText: deviceMetrics.valueText,
      observedAt: deviceMetrics.observedAt,
    })
    .from(deviceMetrics)
    .where(inArray(deviceMetrics.deviceId, deviceIds));
  const summaries = new Map<
    number,
    {
      deviceId: number;
      rxBps: number | null;
      txBps: number | null;
      peakBps: number | null;
      interfaceName: string | null;
      observedAt: Date | null;
      uptimeText: string | null;
      interfacesTotal: number | null;
      interfacesUp: number | null;
      totalRxBps: number | null;
      totalTxBps: number | null;
      peakUtilization: number | null;
      peakUtilizationInterface: string | null;
    }
  >();
  for (const row of rows) {
    const current = summaries.get(row.deviceId) ?? {
      deviceId: row.deviceId,
      rxBps: null,
      txBps: null,
      peakBps: null,
      interfaceName: null,
      observedAt: null,
      uptimeText: null,
      interfacesTotal: null,
      interfacesUp: null,
      totalRxBps: null,
      totalTxBps: null,
      peakUtilization: null,
      peakUtilizationInterface: null,
    };
    if (row.metricKey === "network_total_rx_bps")
      current.totalRxBps = row.valueNumeric;
    if (row.metricKey === "network_total_tx_bps")
      current.totalTxBps = row.valueNumeric;
    if (
      row.valueNumeric !== null &&
      row.metricKey.endsWith("_utilization") &&
      (current.peakUtilization === null ||
        row.valueNumeric > current.peakUtilization)
    ) {
      current.peakUtilization = row.valueNumeric;
      current.peakUtilizationInterface = row.label.split(" · ")[0] || null;
    }
    if (row.metricKey === "network_uptime") current.uptimeText = row.valueText;
    if (row.metricKey === "network_interfaces_total")
      current.interfacesTotal = row.valueNumeric;
    if (row.metricKey === "network_interfaces_up")
      current.interfacesUp = row.valueNumeric;
    if (
      row.valueNumeric !== null &&
      (row.metricKey.endsWith("_in_rate") ||
        row.metricKey.endsWith("_out_rate"))
    ) {
      const isRx = row.metricKey.endsWith("_in_rate");
      const isPeak =
        current.peakBps === null || row.valueNumeric > current.peakBps;
      if (isRx) current.rxBps = Math.max(current.rxBps ?? 0, row.valueNumeric);
      else current.txBps = Math.max(current.txBps ?? 0, row.valueNumeric);
      if (isPeak) {
        current.peakBps = row.valueNumeric;
        current.interfaceName = row.label.split(" · ")[0] || null;
      }
    }
    if (!current.observedAt || row.observedAt > current.observedAt)
      current.observedAt = row.observedAt;
    summaries.set(row.deviceId, current);
  }
  // Quando o coletor informa o total das portas físicas, ele é o tráfego real
  // do equipamento; sem ele, mantém o maior valor individual como antes.
  for (const summary of summaries.values()) {
    if (summary.totalRxBps !== null) summary.rxBps = summary.totalRxBps;
    if (summary.totalTxBps !== null) summary.txBps = summary.totalTxBps;
  }
  return deviceIds.map(
    deviceId =>
      summaries.get(deviceId) ?? {
        deviceId,
        rxBps: null,
        txBps: null,
        peakBps: null,
        interfaceName: null,
        observedAt: null,
        uptimeText: null,
        interfacesTotal: null,
        interfacesUp: null,
        totalRxBps: null,
        totalTxBps: null,
        peakUtilization: null,
        peakUtilizationInterface: null,
      }
  );
}

export async function replaceDeviceMetrics(
  deviceId: number,
  metrics: Omit<InsertDeviceMetric, "deviceId">[]
) {
  const db = await getDb();
  if (!db) return;
  // Alguns equipamentos devolvem a mesma métrica por mais de uma MIB.
  // A tabela possui uma chave única por dispositivo e metricKey; mantenha
  // a última leitura do lote para evitar falha na coleta inteira.
  const uniqueMetrics =
    metrics.length > 0
      ? [...new Map(metrics.map(metric => [metric.metricKey, metric])).values()]
      : [];
  db.transaction(tx => {
    tx.delete(deviceMetrics).where(eq(deviceMetrics.deviceId, deviceId)).run();
    if (uniqueMetrics.length > 0) {
      tx.insert(deviceMetrics)
        .values(uniqueMetrics.map(metric => ({ ...metric, deviceId })))
        .run();
    }
  });
}

export async function getStpSnapshot(deviceId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return (
    await db
      .select()
      .from(stpSnapshots)
      .where(eq(stpSnapshots.deviceId, deviceId))
      .limit(1)
  )[0];
}

export async function replaceTopology(
  deviceId: number,
  topology: {
    stp: {
      protocol: string;
      rootBridgeId: string | null;
      bridgeId: string | null;
      bridgePriority: number | null;
      bridgeMac: string | null;
      rootPort: number | null;
      rootPathCost: number | null;
      topologyChanges: number | null;
      lastTopologyChange: string | null;
      ports: Array<{
        portIndex: number;
        priority: number | null;
        state: string;
        role: string | null;
        pathCost: number | null;
        designatedBridge: string | null;
      }>;
    };
    lldp: Array<{
      localPort: number;
      remoteChassisId: string | null;
      remotePortId: string | null;
      remoteSystemName: string | null;
      remoteManagementAddress: string | null;
      capabilities: string | null;
    }>;
  }
) {
  const db = await getDb();
  if (!db) return;
  const observedAt = new Date();
  const { ports, ...snapshot } = topology.stp;
  const previousLinks = await db
    .select()
    .from(topologyLinks)
    .where(eq(topologyLinks.deviceId, deviceId));
  // Estabiliza o LLDP: uma leitura SNMP incompleta não pode apagar nem
  // "desidentificar" enlaces que estavam corretos há pouco tempo.
  const mergedLinks = mergeLldpLinks(previousLinks, topology.lldp, observedAt);
  db.transaction(tx => {
    tx.delete(stpSnapshots).where(eq(stpSnapshots.deviceId, deviceId)).run();
    tx.delete(stpPorts).where(eq(stpPorts.deviceId, deviceId)).run();
    tx.delete(topologyLinks).where(eq(topologyLinks.deviceId, deviceId)).run();
    tx.insert(stpSnapshots)
      .values({ deviceId, ...snapshot, observedAt })
      .run();
    if (ports.length)
      tx.insert(stpPorts)
        .values(ports.map(port => ({ deviceId, ...port, observedAt })))
        .run();
    if (mergedLinks.length)
      tx.insert(topologyLinks)
        .values(mergedLinks.map(link => ({ ...link, deviceId })))
        .run();
  });
}

function normalizeTopologyValue(value: string | null | undefined) {
  return (value ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function topologyIdentityKeys(value: string | null | undefined) {
  const raw = (value ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9._-]/g, "");
  if (!raw) return [];
  const keys = new Set([normalizeTopologyValue(raw)]);
  const hostname = raw.split(".")[0];
  if (hostname) keys.add(normalizeTopologyValue(hostname));
  return [...keys].filter(Boolean);
}

export async function listTopologyGraph() {
  const db = await getDb();
  if (!db) return { devices: [], stp: [], ports: [], links: [] };
  const [deviceRows, stpRows, portRows, linkRows, metricRows] =
    await Promise.all([
      db
        .select({
          id: devices.id,
          name: devices.name,
          ipAddress: devices.ipAddress,
          deviceType: devices.deviceType,
          manufacturer: devices.manufacturer,
          model: devices.model,
          topologyRole: devices.topologyRole,
          status: devices.status,
          lastCheckedAt: devices.lastCheckedAt,
        })
        .from(devices)
        .where(
          inArray(devices.deviceType, ["network", "router", "access_point"])
        ),
      db.select().from(stpSnapshots),
      db.select().from(stpPorts),
      db.select().from(topologyLinks),
      db
        .select({
          deviceId: deviceMetrics.deviceId,
          category: deviceMetrics.category,
          metricKey: deviceMetrics.metricKey,
          valueNumeric: deviceMetrics.valueNumeric,
          valueText: deviceMetrics.valueText,
        })
        .from(deviceMetrics),
    ]);
  const devicesByIp = new Map<string, (typeof deviceRows)[number]>();
  const devicesByName = new Map<string, (typeof deviceRows)[number]>();
  for (const device of deviceRows) {
    for (const key of topologyIdentityKeys(device.ipAddress))
      devicesByIp.set(key, device);
    for (const key of topologyIdentityKeys(device.name))
      devicesByName.set(key, device);
  }
  const devicesByMac = new Map<string, (typeof deviceRows)[number]>();
  for (const row of metricRows) {
    if (row.category !== "identification" || row.metricKey !== "network_mac")
      continue;
    const device = deviceRows.find(item => item.id === row.deviceId);
    if (device) {
      for (const key of topologyIdentityKeys(row.valueText))
        devicesByMac.set(key, device);
    }
  }
  for (const row of stpRows) {
    const device = deviceRows.find(item => item.id === row.deviceId);
    if (device) {
      for (const key of topologyIdentityKeys(row.bridgeMac))
        devicesByMac.set(key, device);
    }
  }

  const resolveTopologyRemote = (link: (typeof linkRows)[number]) => {
    for (const key of topologyIdentityKeys(link.remoteSystemName)) {
      const remote = devicesByName.get(key);
      if (remote) return { remote, matchMethod: "system-name" as const };
    }
    for (const key of topologyIdentityKeys(link.remoteManagementAddress)) {
      const remote = devicesByIp.get(key);
      if (remote) return { remote, matchMethod: "management-ip" as const };
    }
    for (const key of topologyIdentityKeys(link.remoteChassisId)) {
      const remote = devicesByMac.get(key);
      if (remote) return { remote, matchMethod: "chassis-mac" as const };
    }
    return { remote: undefined, matchMethod: null };
  };

  const neighborMetrics = new Map<
    string,
    Map<string, { valueNumeric: number | null; valueText: string | null }>
  >();
  for (const row of metricRows) {
    if (row.category !== "mikrotik_neighbors") continue;
    const match = /^mikrotik_neighbor_(\d+)_(ip|mac|identity|interface)$/.exec(
      row.metricKey
    );
    if (!match) continue;
    const groupKey = `${row.deviceId}:${match[1]}`;
    const fields = neighborMetrics.get(groupKey) ?? new Map();
    fields.set(match[2], {
      valueNumeric: row.valueNumeric,
      valueText: row.valueText,
    });
    neighborMetrics.set(groupKey, fields);
  }

  const syntheticLinks = [];
  let syntheticId = -1;
  for (const [groupKey, fields] of neighborMetrics) {
    const deviceId = Number(groupKey.split(":")[0]);
    const localDevice = deviceRows.find(device => device.id === deviceId);
    if (!localDevice) continue;
    const remoteIp = fields.get("ip")?.valueText;
    const remoteMac = fields.get("mac")?.valueText;
    const remoteIdentity = fields.get("identity")?.valueText;
    const remote =
      topologyIdentityKeys(remoteIp)
        .map(key => devicesByIp.get(key))
        .find(Boolean) ??
      topologyIdentityKeys(remoteMac)
        .map(key => devicesByMac.get(key))
        .find(Boolean) ??
      topologyIdentityKeys(remoteIdentity)
        .map(key => devicesByName.get(key))
        .find(Boolean);
    if (!remote || remote.id === localDevice.id) continue;
    const interfaceValue = fields.get("interface")?.valueNumeric;
    syntheticLinks.push({
      id: syntheticId--,
      deviceId: localDevice.id,
      localPort:
        interfaceValue !== null && interfaceValue !== undefined
          ? Math.max(0, Math.trunc(interfaceValue))
          : 0,
      localPortName: fields.get("interface")?.valueText ?? null,
      remoteChassisId: remoteMac || null,
      remotePortId: null,
      remoteSystemName: remote.name,
      remoteManagementAddress: remote.ipAddress,
      capabilities: null,
      source: "mikrotik-neighbor",
      observedAt: new Date(),
      remoteDeviceId: remote.id,
      matchMethod: "mikrotik-neighbor",
    });
  }
  const directLinks = linkRows.map(link => {
    const resolved = resolveTopologyRemote(link);
    return {
      ...link,
      remoteDeviceId: resolved.remote?.id ?? null,
      matchMethod: resolved.matchMethod as
        | "system-name"
        | "management-ip"
        | "chassis-mac"
        | "reverse-lldp"
        | null,
    };
  });
  // Switches que só informam o Port ID do vizinho: resolve pelo lado oposto.
  const reverseNeighbors = inferReverseNeighbors(directLinks);
  const resolvedLinks = directLinks.map(link => {
    const inferredId = reverseNeighbors.get(link.id);
    const remote =
      inferredId !== undefined
        ? deviceRows.find(device => device.id === inferredId)
        : undefined;
    if (!remote) return link;
    return {
      ...link,
      remoteSystemName: remote.name,
      remoteManagementAddress: remote.ipAddress,
      remoteDeviceId: remote.id,
      matchMethod: "reverse-lldp" as const,
    };
  });
  const macByDevice = new Map<number, string>();
  for (const row of metricRows) {
    if (row.metricKey !== "network_mac") continue;
    const macAddress = row.valueText?.trim();
    if (
      macAddress &&
      normalizeTopologyValue(macAddress) !== "naoinformadopeloequipamento"
    ) {
      macByDevice.set(row.deviceId, macAddress);
    }
  }
  for (const snapshot of stpRows) {
    if (!macByDevice.has(snapshot.deviceId) && snapshot.bridgeMac) {
      macByDevice.set(snapshot.deviceId, snapshot.bridgeMac);
    }
  }
  const latencyByDevice = new Map(
    metricRows
      .filter(row => row.metricKey === "device_snmp_latency")
      .map(row => [row.deviceId, row.valueNumeric])
  );
  return {
    devices: deviceRows.map(device => ({
      ...device,
      macAddress: macByDevice.get(device.id) ?? null,
      snmpLatencyMs: latencyByDevice.get(device.id) ?? null,
    })),
    stp: stpRows,
    ports: portRows,
    links: [...resolvedLinks, ...syntheticLinks],
  };
}

export async function recordDeviceCheck(
  id: number,
  result: { online: boolean | null; error?: string | null }
) {
  const db = await getDb();
  if (!db) return;
  const statusUpdate =
    result.online === null
      ? {}
      : result.online
        ? {
            status: "online" as const,
            lastSeenAt: new Date(),
            // Recuperação encerra o período offline ativo.
            offlineSince: null,
            lastReachableAt: null,
          }
        : {
            status: "offline" as const,
            // Retries consecutivos preservam o início real do downtime; o
            // timestamp só é gravado na transição para offline. O CASE é
            // avaliado com o valor antigo da linha (sem sobrescrever em
            // ciclos falhos subsequentes nem após restart do coletor).
            offlineSince: sql`CASE WHEN ${devices.status} = 'offline' THEN ${devices.offlineSince} ELSE ${Date.now()} END`,
          };
  await db
    .update(devices)
    .set({
      lastCheckedAt: new Date(),
      ...statusUpdate,
      lastError:
        result.online === true
          ? null
          : result.error || "Falha na consulta SNMP",
    })
    .where(eq(devices.id, id));
}

export async function expireStaleAgentDevices(maxAgeMs = 15 * 60 * 1000) {
  const db = await getDb();
  if (!db) return 0;
  const cutoff = new Date(Date.now() - maxAgeMs);
  const candidates = await db
    .select({ id: devices.id, agentLastSeenAt: devices.agentLastSeenAt })
    .from(devices)
    .where(and(eq(devices.source, "glpi"), eq(devices.status, "online")));
  const stale = candidates.filter(
    device => !device.agentLastSeenAt || device.agentLastSeenAt < cutoff
  );
  for (const device of stale) {
    await db
      .update(devices)
      .set({
        status: "offline",
        // O WHERE garante status anterior "online": transição única.
        offlineSince: new Date(),
        lastError: "Sem heartbeat do agente Windows",
      })
      .where(and(eq(devices.id, device.id), eq(devices.status, "online")));
  }
  return stale.length;
}

export async function getOverview() {
  const db = await getDb();
  if (!db) return { connected: false as const };

  const deviceRows = await db
    .select({
      status: devices.status,
      source: devices.source,
      agentLastSeenAt: devices.agentLastSeenAt,
    })
    .from(devices);
  const openAlertRows = await db
    .select({ id: alerts.id })
    .from(alerts)
    .leftJoin(devices, eq(devices.id, alerts.deviceId))
    .where(eq(alerts.status, "open"));

  const total = deviceRows.length;
  const operationalRows = deviceRows.filter(row => row.source !== "glpi");
  const computerRows = deviceRows.filter(row => row.source === "glpi");
  const online = operationalRows.filter(row => row.status === "online").length;
  const computersOnline = computerRows.filter(
    row => row.status === "online" && Boolean(row.agentLastSeenAt)
  ).length;
  const offline = operationalRows.filter(
    row => row.status === "offline"
  ).length;
  const printers = operationalRows.filter(
    row => row.status !== "unknown"
  ).length;

  return {
    connected: true as const,
    total,
    online,
    computersTotal: computerRows.length,
    computersOnline,
    offline,
    unknown: operationalRows.length - online - offline,
    printersWithAlerts: 0,
    lowSupplies: 0,
    equipmentFailures: offline,
    openAlerts: openAlertRows.length,
    availability:
      total > 0 ? Math.round(((online + computersOnline) / total) * 100) : null,
    knownStatuses: printers,
  };
}

export async function updateNetworkRangeDiscovery(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(networkRanges)
    .set({ lastDiscoveryAt: new Date() })
    .where(eq(networkRanges.id, id));
}

export async function createWhatsAppMessage(input: InsertWhatsAppMessage) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db.insert(whatsappMessages).values(input);
  return Number(result.lastInsertRowid);
}

export async function createIncomingWhatsAppMessage(
  input: InsertWhatsAppMessage
) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(whatsappMessages).values(input).onConflictDoNothing();
}

export async function getWhatsAppMessageById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.id, id))
    .limit(1);
  return rows[0];
}

export async function findWhatsAppMessageByWaId(waMessageId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.waMessageId, waMessageId))
    .limit(1);
  return rows[0];
}

export async function updateWhatsAppMessageMediaByWaId(
  waMessageId: string,
  media: {
    mediaType:
      | "image"
      | "sticker"
      | "audio"
      | "document"
      | "video"
      | "link_preview";
    mediaMimeType: string;
    mediaFileName: string;
    mediaOriginalName?: string | null;
    mediaSizeBytes?: number | null;
  }
) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(whatsappMessages)
    .set(media)
    .where(eq(whatsappMessages.waMessageId, waMessageId));
}

export async function updateWhatsAppMessageReactionsByWaId(
  waMessageId: string,
  reactions: string | null
) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(whatsappMessages)
    .set({ reactions })
    .where(eq(whatsappMessages.waMessageId, waMessageId));
}

export async function markWhatsAppMessageDeletedByWaId(waMessageId: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(whatsappMessages)
    .set({
      deletedAt: new Date(),
      content: "Mensagem apagada",
      mediaType: null,
      mediaMimeType: null,
      mediaFileName: null,
      mediaOriginalName: null,
      mediaSizeBytes: null,
      reactions: null,
    })
    .where(
      and(
        eq(whatsappMessages.waMessageId, waMessageId),
        isNull(whatsappMessages.deletedAt)
      )
    );
}

export async function updateWhatsAppMessage(
  id: number,
  update: Partial<
    Pick<InsertWhatsAppMessage, "waMessageId" | "status" | "failureReason">
  >
) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(whatsappMessages)
    .set(update)
    .where(eq(whatsappMessages.id, id));
}

export async function updateWhatsAppMessageStatusById(
  waMessageId: string,
  status: "delivered" | "read"
) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(whatsappMessages)
    .set({ status })
    .where(
      and(
        eq(whatsappMessages.waMessageId, waMessageId),
        eq(whatsappMessages.direction, "outbound")
      )
    );
}

export async function listWhatsAppMessages(input: {
  conversationId?: string;
  phoneNumber?: string;
  limit?: number;
  beforeId?: number;
  beforeCreatedAt?: Date;
}) {
  const db = await getDb();
  if (!db) return [];
  const limit = Math.max(1, Math.min(input.limit ?? 100, 200));
  const beforeCursor =
    input.beforeId && input.beforeCreatedAt
      ? or(
          lt(whatsappMessages.createdAt, input.beforeCreatedAt),
          and(
            eq(whatsappMessages.createdAt, input.beforeCreatedAt),
            lt(whatsappMessages.id, input.beforeId)
          )
        )
      : input.beforeId
        ? lt(whatsappMessages.id, input.beforeId)
        : undefined;
  const conversationId = input.conversationId ?? input.phoneNumber;
  return db
    .select()
    .from(whatsappMessages)
    .where(
      and(
        conversationId
          ? eq(whatsappMessages.conversationId, conversationId)
          : undefined,
        beforeCursor
      )
    )
    .orderBy(desc(whatsappMessages.createdAt), desc(whatsappMessages.id))
    .limit(limit);
}

export type WhatsAppContactUpsert = {
  phone: string;
  lid?: string | null;
  name?: string | null;
  notify?: string | null;
  username?: string | null;
};

export async function listWhatsAppContacts() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(whatsappContacts)
    .orderBy(asc(whatsappContacts.phone));
}

export async function getWhatsAppContactByPhone(phone: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(whatsappContacts)
    .where(eq(whatsappContacts.phone, phone))
    .limit(1);
  return rows[0];
}

export async function upsertWhatsAppContacts(inputs: WhatsAppContactUpsert[]) {
  const db = await getDb();
  if (!db || inputs.length === 0) return;
  const existingRows = await db.select().from(whatsappContacts);
  const existingByPhone = new Map(existingRows.map(row => [row.phone, row]));
  const mergedByPhone = new Map<string, InsertWhatsAppContact>();

  for (const input of inputs) {
    if (!input.phone) continue;
    const current =
      mergedByPhone.get(input.phone) ?? existingByPhone.get(input.phone);
    mergedByPhone.set(input.phone, {
      phone: input.phone,
      lid: input.lid !== undefined ? input.lid : (current?.lid ?? null),
      name: input.name !== undefined ? input.name : (current?.name ?? null),
      notify:
        input.notify !== undefined ? input.notify : (current?.notify ?? null),
      username:
        input.username !== undefined
          ? input.username
          : (current?.username ?? null),
      createdAt: current?.createdAt ?? new Date(),
      updatedAt: new Date(),
    });
  }

  const values = Array.from(mergedByPhone.values());
  for (let index = 0; index < values.length; index += 100) {
    const chunk = values.slice(index, index + 100);
    await db
      .insert(whatsappContacts)
      .values(chunk)
      .onConflictDoUpdate({
        target: whatsappContacts.phone,
        set: {
          lid: sql`excluded.lid`,
          name: sql`excluded.name`,
          notify: sql`excluded.notify`,
          username: sql`excluded.username`,
          updatedAt: sql`excluded.updatedAt`,
        },
      });
  }
}

export async function getWhatsAppContactSyncState() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(whatsappContactSyncState)
    .where(eq(whatsappContactSyncState.id, 1))
    .limit(1);
  return rows[0];
}

export async function recordWhatsAppContactSync(input: {
  success: boolean;
  snapshotCompleted?: boolean;
  error?: string | null;
}) {
  const db = await getDb();
  if (!db) return;
  const existing = await getWhatsAppContactSyncState();
  const now = new Date();
  const next = {
    id: 1,
    initialSnapshotCompletedAt: input.snapshotCompleted
      ? now
      : (existing?.initialSnapshotCompletedAt ?? null),
    lastSyncAt: input.success ? now : (existing?.lastSyncAt ?? null),
    lastError: input.success
      ? null
      : (input.error ?? "Falha ao sincronizar contatos do WhatsApp"),
  };
  await db
    .insert(whatsappContactSyncState)
    .values(next)
    .onConflictDoUpdate({
      target: whatsappContactSyncState.id,
      set: {
        initialSnapshotCompletedAt: next.initialSnapshotCompletedAt,
        lastSyncAt: next.lastSyncAt,
        lastError: next.lastError,
      },
    });
}
