import { and, asc, eq, inArray } from "drizzle-orm";
import {
  deviceMetrics,
  devices,
  glpiComputerTypes,
  glpiSettings,
} from "../../../drizzle/schema";
import {
  normalizeGlpiComputerType,
  normalizeGlpiComputerTypeName,
} from "../integrations/glpi/glpi";
import type {
  GlpiMappedDeviceType,
  ImportedGlpiComputer,
} from "../integrations/glpi/glpi";
import { getDb } from "./core";
import { listDevices } from "./devices";
import { listActiveNetworkScopes, matchIpRangeScope } from "./network";
import type { NetworkScopeRange } from "./network";
import {
  laterDate,
  parseGlpiDateTime,
  resolveGlpiAvailability,
} from "../../domain/deviceAvailability";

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

/**
 * Rótulo legível ("Rede Local" / "VPN") para mensagens e registros de alerta,
 * usando a mesma classificação da página /computadores (faixas cadastradas >
 * tipo informado pelo agente > heurística). Retorna null quando não é possível
 * classificar — quem consome deve omitir a informação nesse caso.
 */
export async function getDeviceConnectionLabel(device: {
  id: number;
  ipAddress: string | null | undefined;
  status: string;
  agentLastSeenAt: Date | null;
}): Promise<"Rede Local" | "VPN" | null> {
  const db = await getDb();
  let connectionType = "";
  if (db) {
    const rows = await db
      .select({ valueText: deviceMetrics.valueText })
      .from(deviceMetrics)
      .where(
        and(
          eq(deviceMetrics.deviceId, device.id),
          eq(deviceMetrics.metricKey, "network_connection_type")
        )
      )
      .limit(1);
    connectionType = rows[0]?.valueText ?? "";
  }
  const ranges = await listActiveNetworkScopes();
  const classification = classifyGlpiConnectivity({
    ipAddress: device.ipAddress,
    status: device.status,
    agentLastSeenAt: device.agentLastSeenAt,
    connectionType,
    ranges,
  });
  if (classification === "local") return "Rede Local";
  if (classification === "vpn") return "VPN";
  return null;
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
    .select({
      id: devices.id,
      status: devices.status,
      agentLastSeenAt: devices.agentLastSeenAt,
      lastCheckedAt: devices.lastCheckedAt,
      lastSeenAt: devices.lastSeenAt,
      offlineSince: devices.offlineSince,
    })
    .from(devices)
    .where(eq(devices.glpiId, input.glpiId))
    .limit(1);
  const previous = current[0];
  // A "última atualização"/"último contato" do GLPI equivale ao momento em
  // que o agente enviou os dados. O computador fica online com contato do
  // agente Windows nos últimos 15 minutos OU do GLPI na última hora.
  const glpiLastUpdate =
    parseGlpiDateTime(input.lastInventoryUpdate) ??
    parseGlpiDateTime(input.dateMod);
  const { agentLastSeenAt, statusPatch } = resolveGlpiAvailability(
    previous,
    glpiLastUpdate
  );
  const lastCheckedAt = laterDate(previous?.lastCheckedAt, glpiLastUpdate);
  const lastSeenAt = laterDate(previous?.lastSeenAt, glpiLastUpdate);
  const values = {
    agentLastSeenAt,
    lastCheckedAt,
    lastSeenAt,
    ...statusPatch,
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
    // Novos campos sincronizados do GLPI
    glpiDateMod: input.dateMod,
    glpiLastInventoryUpdate: input.lastInventoryUpdate,
    glpiLastBoot: input.lastBoot,
    glpiState: input.state,
    glpiContact: input.contact,
    glpiUser: input.user,
    glpiUuid: input.uuid,
    glpiDateCreation: input.dateCreation,
    glpiIsDynamic: input.isDynamic,
    // Campos adicionais do GLPI
    glpiComment: input.comment,
    glpiNetworkPortsCount: input.networkPortsCount,
    glpiIpAddresses: input.ipAddresses ? JSON.stringify(input.ipAddresses) : null,
    glpiHardwareJson: input.hardware ? JSON.stringify(input.hardware) : null,
    // Usuários do histórico de inventário do GLPI (fallback do agente)
    glpiLastUser: input.glpiLastUser,
    glpiCurrentUser: input.glpiCurrentUser,
  };

  if (previous) {
    await db.update(devices).set(values).where(eq(devices.id, previous.id));
    return previous.id;
  }
  const result = await db.insert(devices).values(values);
  return Number(result.lastInsertRowid);
}
