import { asc, eq, inArray } from "drizzle-orm";
import { deviceMetrics, networkRanges, InsertNetworkRange } from "../../../drizzle/schema";
import { getDb } from "./core";

/** Escopo de uma faixa de rede cadastrada em /redes (redes monitoradas). */
export type NetworkRangeScope = "local" | "remoto";

export type NetworkScopeRange = {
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

export async function updateNetworkRangeDiscovery(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(networkRanges)
    .set({ lastDiscoveryAt: new Date() })
    .where(eq(networkRanges.id, id));
}
