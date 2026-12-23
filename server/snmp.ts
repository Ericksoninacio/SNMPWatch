import * as snmp from "net-snmp";
import type { Device, InsertDeviceMetric } from "../drizzle/schema";
import { decodeLldpCapabilities, decodeLldpManagementAddress, lldpPortLabel } from "./lldp";
import { resolveSnmpProfile } from "./snmpProfiles";

const SYS_OIDS = {
  sysDescr: "1.3.6.1.2.1.1.1.0",
  sysObjectID: "1.3.6.1.2.1.1.2.0",
  sysUpTime: "1.3.6.1.2.1.1.3.0",
  sysName: "1.3.6.1.2.1.1.5.0",
  sysLocation: "1.3.6.1.2.1.1.6.0",
  sysContact: "1.3.6.1.2.1.1.4.0",
};

const IF_OIDS = {
  description: "1.3.6.1.2.1.2.2.1.2",
  name: "1.3.6.1.2.1.31.1.1.1.1",
  alias: "1.3.6.1.2.1.31.1.1.1.18",
  physAddress: "1.3.6.1.2.1.2.2.1.6",
  operStatus: "1.3.6.1.2.1.2.2.1.8",
  highSpeed: "1.3.6.1.2.1.31.1.1.1.15",
  speed: "1.3.6.1.2.1.2.2.1.5",
  inOctets: "1.3.6.1.2.1.31.1.1.1.6",
  outOctets: "1.3.6.1.2.1.31.1.1.1.10",
  inOctets32: "1.3.6.1.2.1.2.2.1.10",
  outOctets32: "1.3.6.1.2.1.2.2.1.16",
  inErrors: "1.3.6.1.2.1.2.2.1.14",
  outDiscards: "1.3.6.1.2.1.2.2.1.19",
  duplexStatus: "1.3.6.1.2.1.10.7.2.1.19",
  ifType: "1.3.6.1.2.1.2.2.1.3",
};

const HOST_RESOURCE_OIDS = {
  processorLoad: "1.3.6.1.2.1.25.3.3.1.2",
  storageType: "1.3.6.1.2.1.25.2.1.2",
  storageDescription: "1.3.6.1.2.1.25.2.1.3",
  storageSize: "1.3.6.1.2.1.25.2.1.5",
  storageUsed: "1.3.6.1.2.1.25.2.1.6",
};

type NetworkCounterSample = {
  observedAt: number;
  counters: Map<
    number,
    {
      inOctets: number | null;
      outOctets: number | null;
      inErrors: number | null;
      outDiscards: number | null;
    }
  >;
};

const networkCounterSamples = new Map<string, NetworkCounterSample>();
const systemHealthSamples = new Map<
  string,
  { observedAt: number; metrics: Omit<InsertDeviceMetric, "deviceId">[] }
>();
const SYSTEM_HEALTH_CACHE_MS = 60_000;

const ENVIRONMENT_OIDS = {
  sensorType: "1.3.6.1.2.1.99.1.1.1.1",
  sensorScale: "1.3.6.1.2.1.99.1.1.1.2",
  sensorValue: "1.3.6.1.2.1.99.1.1.1.4",
};

const MIKROTIK_OIDS = {
  enterprise: "1.3.6.1.4.1.14988",
  health: "1.3.6.1.4.1.14988.1.1.3",
  healthScalars: {
    coreVoltage: "1.3.6.1.4.1.14988.1.1.3.1.0",
    threeDotThreeVoltage: "1.3.6.1.4.1.14988.1.1.3.2.0",
    fiveVoltage: "1.3.6.1.4.1.14988.1.1.3.3.0",
    twelveVoltage: "1.3.6.1.4.1.14988.1.1.3.4.0",
    sensorTemperature: "1.3.6.1.4.1.14988.1.1.3.5.0",
    cpuTemperature: "1.3.6.1.4.1.14988.1.1.3.6.0",
    boardTemperature: "1.3.6.1.4.1.14988.1.1.3.7.0",
    voltage: "1.3.6.1.4.1.14988.1.1.3.8.0",
    temperature: "1.3.6.1.4.1.14988.1.1.3.10.0",
    processorTemperature: "1.3.6.1.4.1.14988.1.1.3.11.0",
    power: "1.3.6.1.4.1.14988.1.1.3.12.0",
    current: "1.3.6.1.4.1.14988.1.1.3.13.0",
    processorFrequency: "1.3.6.1.4.1.14988.1.1.3.14.0",
    powerSupplyState: "1.3.6.1.4.1.14988.1.1.3.15.0",
    fanSpeed1: "1.3.6.1.4.1.14988.1.1.3.17.0",
    fanSpeed2: "1.3.6.1.4.1.14988.1.1.3.18.0",
  },
  serial: "1.3.6.1.4.1.14988.1.1.7.3.0",
  firmware: "1.3.6.1.4.1.14988.1.1.7.4.0",
  boardName: "1.3.6.1.4.1.14988.1.1.7.9.0",
  dhcpLeaseCount: "1.3.6.1.4.1.14988.1.1.6.1.0",
  simpleQueue: "1.3.6.1.4.1.14988.1.1.2",
  queueTree: "1.3.6.1.4.1.14988.1.1.2.2",
  neighbor: "1.3.6.1.4.1.14988.1.1.11",
  interfaceStats: "1.3.6.1.4.1.14988.1.1.14",
} as const;

type MikrotikTableColumn = {
  key: string;
  oid: string;
  kind: "text" | "number" | "mac";
};

const MIKROTIK_SIMPLE_QUEUE_COLUMNS: MikrotikTableColumn[] = [
  { key: "name", oid: `${MIKROTIK_OIDS.simpleQueue}.1.1.2`, kind: "text" },
  {
    key: "interface",
    oid: `${MIKROTIK_OIDS.simpleQueue}.1.1.7`,
    kind: "number",
  },
  { key: "bytesIn", oid: `${MIKROTIK_OIDS.simpleQueue}.1.1.8`, kind: "number" },
  {
    key: "bytesOut",
    oid: `${MIKROTIK_OIDS.simpleQueue}.1.1.9`,
    kind: "number",
  },
  {
    key: "packetsIn",
    oid: `${MIKROTIK_OIDS.simpleQueue}.1.1.10`,
    kind: "number",
  },
  {
    key: "packetsOut",
    oid: `${MIKROTIK_OIDS.simpleQueue}.1.1.11`,
    kind: "number",
  },
  {
    key: "droppedIn",
    oid: `${MIKROTIK_OIDS.simpleQueue}.1.1.14`,
    kind: "number",
  },
  {
    key: "droppedOut",
    oid: `${MIKROTIK_OIDS.simpleQueue}.1.1.15`,
    kind: "number",
  },
];
const MIKROTIK_QUEUE_TREE_COLUMNS: MikrotikTableColumn[] = [
  { key: "name", oid: `${MIKROTIK_OIDS.queueTree}.1.1.2`, kind: "text" },
  { key: "flow", oid: `${MIKROTIK_OIDS.queueTree}.1.1.3`, kind: "text" },
  { key: "parent", oid: `${MIKROTIK_OIDS.queueTree}.1.1.4`, kind: "number" },
  { key: "bytes", oid: `${MIKROTIK_OIDS.queueTree}.1.1.7`, kind: "number" },
  { key: "packets", oid: `${MIKROTIK_OIDS.queueTree}.1.1.8`, kind: "number" },
  { key: "pcqQueues", oid: `${MIKROTIK_OIDS.queueTree}.1.1.9`, kind: "number" },
];
const MIKROTIK_NEIGHBOR_COLUMNS: MikrotikTableColumn[] = [
  { key: "ip", oid: `${MIKROTIK_OIDS.neighbor}.1.1.2`, kind: "text" },
  { key: "mac", oid: `${MIKROTIK_OIDS.neighbor}.1.1.3`, kind: "mac" },
  { key: "version", oid: `${MIKROTIK_OIDS.neighbor}.1.1.4`, kind: "text" },
  { key: "platform", oid: `${MIKROTIK_OIDS.neighbor}.1.1.5`, kind: "text" },
  { key: "identity", oid: `${MIKROTIK_OIDS.neighbor}.1.1.6`, kind: "text" },
  { key: "interface", oid: `${MIKROTIK_OIDS.neighbor}.1.1.9`, kind: "text" },
];
const MIKROTIK_INTERFACE_STATS_COLUMNS: MikrotikTableColumn[] = [
  { key: "name", oid: `${MIKROTIK_OIDS.interfaceStats}.1.1.2`, kind: "text" },
  {
    key: "rxFcsErrors",
    oid: `${MIKROTIK_OIDS.interfaceStats}.1.1.45`,
    kind: "number",
  },
  {
    key: "rxAlignErrors",
    oid: `${MIKROTIK_OIDS.interfaceStats}.1.1.46`,
    kind: "number",
  },
  {
    key: "rxDrop",
    oid: `${MIKROTIK_OIDS.interfaceStats}.1.1.55`,
    kind: "number",
  },
  {
    key: "txDrop",
    oid: `${MIKROTIK_OIDS.interfaceStats}.1.1.85`,
    kind: "number",
  },
  {
    key: "txCollisions",
    oid: `${MIKROTIK_OIDS.interfaceStats}.1.1.76`,
    kind: "number",
  },
  {
    key: "linkDowns",
    oid: `${MIKROTIK_OIDS.interfaceStats}.1.1.90`,
    kind: "number",
  },
];

const DCM_SE10_OIDS = {
  temperature: "1.3.6.1.4.1.49542.1.1.0",
  humidity: "1.3.6.1.4.1.49542.1.2.0",
};

const INTELBRAS_SG1002_OIDS = {
  profileKey: "generic-sg-1002",
  baseMac: "1.3.6.1.4.1.26138.10.1.47.101.1.5.6.1.0",
  alternateBaseMac: "1.3.6.1.4.1.26138.10.1.47.101.1.46.1.8.0",
  interfaceName: "1.3.6.1.4.1.26138.10.1.47.101.1.2.1.1.2",
  stpState: "1.3.6.1.4.1.26138.10.1.47.101.1.1.7.1.1.1",
  stpPortId: "1.3.6.1.4.1.26138.10.1.47.101.1.1.7.1.1.2",
  stpPathCost: "1.3.6.1.4.1.26138.10.1.47.101.1.1.7.1.1.4",
} as const;

const PRINTER_OIDS = {
  model: "1.3.6.1.2.1.43.5.1.1.16.1",
  serial: "1.3.6.1.2.1.43.5.1.1.17.1",
  markerLifeCount: "1.3.6.1.2.1.43.10.2.1.4",
  markerCounterUnit: "1.3.6.1.2.1.43.10.2.1.3",
  // Printer-MIB (RFC 3805): description, unit, max capacity and level are
  // columns 6, 7, 8 and 9. Canon, Brother and HP agents commonly expose this
  // standard layout; the old shifted layout below remains as fallback.
  supplyColorantIndex: "1.3.6.1.2.1.43.11.1.1.3",
  supplyType: "1.3.6.1.2.1.43.11.1.1.5",
  supplyName: "1.3.6.1.2.1.43.11.1.1.6",
  supplyUnit: "1.3.6.1.2.1.43.11.1.1.7",
  supplyMax: "1.3.6.1.2.1.43.11.1.1.8",
  supplyLevel: "1.3.6.1.2.1.43.11.1.1.9",
  colorName: "1.3.6.1.2.1.43.12.1.1.4",
  trayMedia: "1.3.6.1.2.1.43.8.2.1.9",
  trayName: "1.3.6.1.2.1.43.8.2.1.3",
  trayMax: "1.3.6.1.2.1.43.8.2.1.10",
  trayLevel: "1.3.6.1.2.1.43.8.2.1.11",
  // A few older agents expose a vendor-shifted layout used by the previous
  // collector. Keep it as a fallback without mixing it with the standard OIDs.
  legacySupplyName: "1.3.6.1.2.1.43.11.1.1.3",
  legacySupplyUnit: "1.3.6.1.2.1.43.11.1.1.4",
  legacySupplyMax: "1.3.6.1.2.1.43.11.1.1.5",
  legacySupplyLevel: "1.3.6.1.2.1.43.11.1.1.6",
  legacyTrayMedia: "1.3.6.1.2.1.43.8.2.1.12",
  legacyTrayName: "1.3.6.1.2.1.43.8.2.1.13",
};

const UPS_OIDS = {
  manufacturer: "1.3.6.1.2.1.33.1.1.1.0",
  model: "1.3.6.1.2.1.33.1.1.2.0",
  firmware: "1.3.6.1.2.1.33.1.1.3.0",
  batteryStatus: "1.3.6.1.2.1.33.1.2.1.0",
  secondsOnBattery: "1.3.6.1.2.1.33.1.2.2.0",
  minutesRemaining: "1.3.6.1.2.1.33.1.2.3.0",
  chargeRemaining: "1.3.6.1.2.1.33.1.2.4.0",
  batteryVoltage: "1.3.6.1.2.1.33.1.2.5.0",
  batteryCurrent: "1.3.6.1.2.1.33.1.2.6.0",
  batteryTemperature: "1.3.6.1.2.1.33.1.2.7.0",
  outputSource: "1.3.6.1.2.1.33.1.4.1.0",
  inputVoltage: "1.3.6.1.2.1.33.1.3.3.1.3.1",
  outputFrequency: "1.3.6.1.2.1.33.1.4.2.0",
  outputVoltage: "1.3.6.1.2.1.33.1.4.5.0",
  outputCurrent: "1.3.6.1.2.1.33.1.4.6.0",
  outputPower: "1.3.6.1.2.1.33.1.4.7.0",
  outputLoad: "1.3.6.1.2.1.33.1.4.9.0",
};

type RawVarbind = { oid: string; value: unknown };

function humanRate(bps: number) {
  if (bps >= 1_000_000_000) return `${(bps / 1_000_000_000).toFixed(2)} Gbps`;
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  if (bps >= 1_000) return `${(bps / 1_000).toFixed(1)} Kbps`;
  return `${bps.toFixed(0)} bps`;
}

function normalizeOid(oid: string) {
  return oid.replace(/^\.+/, "");
}

export type SnmpResult = {
  sysName: string | null;
  sysDescr: string | null;
  sysLocation: string | null;
  sysContact: string | null;
  sysObjectID: string | null;
  sysUpTime: string | null;
  profileKey?: string;
  profileSource?: "manual" | "automatic" | "default";
  printerMetrics?: Omit<InsertDeviceMetric, "deviceId">[];
  upsMetrics?: Omit<InsertDeviceMetric, "deviceId">[];
  networkMetrics?: Omit<InsertDeviceMetric, "deviceId">[];
  environmentMetrics?: Omit<InsertDeviceMetric, "deviceId">[];
  systemHealthMetrics?: Omit<InsertDeviceMetric, "deviceId">[];
  snmpLatencyMs?: number;
  topology?: TopologyCollection;
  printerCollectionStatus?:
    | "ok"
    | "not_reported"
    | "unsupported"
    | "communication_error";
  printerCollectionError?: string | null;
};

export type StpPortObservation = {
  portIndex: number;
  priority: number | null;
  state: string;
  role: string | null;
  pathCost: number | null;
  designatedBridge: string | null;
};

export type LldpObservation = {
  localPort: number;
  remoteChassisId: string | null;
  remotePortId: string | null;
  remoteSystemName: string | null;
  remoteManagementAddress: string | null;
  capabilities: string | null;
};

export type TopologyCollection = {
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
    ports: StpPortObservation[];
  };
  lldp: LldpObservation[];
};

type SnmpConnectionResult = Omit<SnmpResult, "printerMetrics"> & {
  reachable: boolean;
  partial: boolean;
  error?: string;
};

export function makeSession(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number,
  timeout = 3000,
  retries = 0
) {
  return snmp.createSession(target, community, {
    port,
    version: version === "v1" ? snmp.Version1 : snmp.Version2c,
    timeout,
    retries,
  });
}

function attachSessionError(session: unknown, handler: (error: Error) => void) {
  const eventSession = session as {
    on?: (event: "error", listener: (error: Error) => void) => void;
  };
  eventSession.on?.("error", handler);
}

function readSession(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number,
  timeout = 3000,
  retries = 0
): Promise<Omit<SnmpResult, "printerMetrics">> {
  return new Promise((resolve, reject) => {
    const session = makeSession(
      target,
      community,
      version,
      port,
      timeout,
      retries
    );
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      session.close();
      reject(error);
    };
    attachSessionError(session, fail);
    session.get([SYS_OIDS.sysDescr], async (error, varbinds) => {
      if (settled) return;
      settled = true;
      session.close();
      if (error) return reject(error);
      const values = new Map(
        varbinds.map(varbind => [normalizeOid(varbind.oid), varbind.value])
      );
      const value = (oid: string) => {
        const result = values.get(oid);
        return result === undefined || result === null ? null : String(result);
      };
      const optionalOids: Array<[string, string]> = [
        [SYS_OIDS.sysObjectID, "sysObjectID"],
        [SYS_OIDS.sysUpTime, "sysUpTime"],
        [SYS_OIDS.sysName, "sysName"],
        [SYS_OIDS.sysLocation, "sysLocation"],
        [SYS_OIDS.sysContact, "sysContact"],
      ];
      const optionalRows: Array<[string, RawVarbind[]]> = await Promise.all(
        optionalOids.map(
          async ([oid, label]) =>
            [
              label,
              await readOidsSafely(
                target,
                community,
                version,
                port,
                [oid],
                label
              ),
            ] as [string, RawVarbind[]]
        )
      );
      const optionalValues = new Map(
        optionalRows.map(([label, rows]) => [
          label,
          rows.length > 0 ? String(rows[0].value) : null,
        ])
      );
      resolve({
        sysDescr: value(SYS_OIDS.sysDescr),
        sysObjectID: optionalValues.get("sysObjectID") ?? null,
        sysUpTime: optionalValues.get("sysUpTime") ?? null,
        sysName: optionalValues.get("sysName") ?? null,
        sysLocation: optionalValues.get("sysLocation") ?? null,
        sysContact: optionalValues.get("sysContact") ?? null,
      });
    });
  });
}

function readSubtree(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number,
  oid: string,
  options: { maxRepetitions?: number; timeout?: number; retries?: number } = {}
): Promise<RawVarbind[]> {
  return new Promise((resolve, reject) => {
    const session = makeSession(
      target,
      community,
      version,
      port,
      options.timeout ?? 5000,
      options.retries ?? 1
    ) as unknown as {
      walk: (
        oid: string,
        maxRepetitions: number,
        feed: (varbinds: RawVarbind[]) => void,
        done: (error: Error | null) => void
      ) => void;
      on: (event: "error", listener: (error: Error) => void) => void;
      close: () => void;
    };
    const rows: RawVarbind[] = [];
    const prefix = `${normalizeOid(oid)}.`;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      session.close();
      reject(error);
    };
    attachSessionError(session, fail);
    // Alguns switches Dell N-Series retornam somente o primeiro lote quando
    // o agente recebe um GETBULK pequeno. 50 cobre modelos de 48 portas e
    // continua sendo apenas o tamanho do lote; o walk segue até o fim da MIB.
    session.walk(
      oid,
      options.maxRepetitions ?? 50,
      varbinds => {
        if (settled) return;
        // Alguns agentes (ex.: Intelbras SG 1002 sem ifXTable) respondem com
        // OIDs de OUTRAS tabelas quando a subárvore pedida não existe, e o
        // net-snmp repassa essas linhas. Só aceitamos o que está sob o OID
        // pedido e encerramos a leitura assim que sair da subárvore.
        for (const varbind of varbinds) {
          const rowOid = normalizeOid(varbind.oid);
          if (!rowOid.startsWith(prefix)) {
            settled = true;
            session.close();
            resolve(rows);
            return;
          }
          rows.push({ oid: rowOid, value: varbind.value });
        }
      },
      error => {
        if (settled) return;
        settled = true;
        session.close();
        if (error) reject(error);
        else resolve(rows);
      }
    );
  });
}

function readOids(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number,
  oids: string[]
): Promise<RawVarbind[]> {
  return new Promise((resolve, reject) => {
    const session = makeSession(target, community, version, port);
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      session.close();
      reject(error);
    };
    attachSessionError(session, fail);
    session.get(oids, (error, varbinds) => {
      if (settled) return;
      settled = true;
      session.close();
      if (error) return reject(error);
      const isVarbindError = (
        snmp as unknown as {
          isVarbindError: (varbind: unknown) => boolean;
        }
      ).isVarbindError;
      resolve(
        varbinds
          .filter(varbind => !isVarbindError(varbind))
          .map(varbind => ({
            oid: normalizeOid(varbind.oid),
            value: varbind.value,
          }))
      );
    });
  });
}

async function readOidsSafely(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number,
  oids: string[],
  label: string
) {
  try {
    const rows = await readOids(target, community, version, port, oids);
    console.log(`[SNMP] Printer-MIB ${label}: ${rows.length} OIDs`);
    return rows;
  } catch (error) {
    console.warn(
      `[SNMP] Printer-MIB indisponível em ${target} (${label}):`,
      error instanceof Error ? error.message : error
    );
    return [] as RawVarbind[];
  }
}

async function readSubtreeSafely(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number,
  oid: string
) {
  // Equipamentos pequenos (ex.: Intelbras SG 1002) descartam GETBULKs grandes
  // ou respondem devagar. Tentamos lotes menores e, por fim, GETNEXT (SNMPv1).
  const attempts: Array<{
    version: "v1" | "v2c";
    maxRepetitions: number;
    timeout: number;
  }> = [
    { version, maxRepetitions: 50, timeout: 5000 },
    { version, maxRepetitions: 10, timeout: 8000 },
    { version: "v1", maxRepetitions: 1, timeout: 8000 },
  ];
  let lastError: unknown = null;
  for (const attempt of attempts) {
    try {
      const rows = await readSubtree(
        target,
        community,
        attempt.version,
        port,
        oid,
        { maxRepetitions: attempt.maxRepetitions, timeout: attempt.timeout }
      );
      console.log(
        `[SNMP] ${target} ${oid}: ${rows.length} OIDs (${attempt.version}, bulk ${attempt.maxRepetitions})`
      );
      return rows;
    } catch (error) {
      lastError = error;
      console.warn(
        `[SNMP] falha em ${target} (${oid}) com ${attempt.version}/bulk ${attempt.maxRepetitions}:`,
        error instanceof Error ? error.message : error
      );
    }
  }
  console.warn(
    `[SNMP] OID indisponível em ${target} (${oid}):`,
    lastError instanceof Error ? lastError.message : lastError
  );
  return [] as RawVarbind[];
}

function indexFromOid(oid: string) {
  const last = oid.split(".").at(-1);
  return last ? Number(last) : NaN;
}

function valueMap(rows: RawVarbind[]) {
  return new Map(rows.map(row => [row.oid, row.value]));
}

function textValue(value: unknown) {
  return value === undefined || value === null ? "" : String(value);
}

function formatMacAddress(value: unknown) {
  if (value === undefined || value === null) return null;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const bytes = [...value];
    if (bytes.length !== 6 || bytes.every(byte => byte === 0)) return null;
    return bytes.map(byte => byte.toString(16).padStart(2, "0")).join(":");
  }
  const text = String(value).trim();
  if (!text || /^0x0+$/i.test(text)) return null;
  return text;
}

function mostFrequentMacAddress(values: unknown[]) {
  const counts = new Map<string, number>();
  for (const value of values) {
    const mac = formatMacAddress(value);
    if (!mac) continue;
    const normalized = mac.toLowerCase();
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }
  return (
    [...counts.entries()]
      .sort((left, right) => right[1] - left[1])
      .at(0)?.[0] ?? null
  );
}

function numericValue(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatSensorValue(value: number) {
  return Number(value.toFixed(2)).toString();
}

function printerSupplyUnit(value: number | null) {
  if (value === 19) return "%";
  if (value === 10) return "folhas";
  if (value === 20) return "unidades";
  return null;
}

function printerSupplyType(value: number | null) {
  const types: Record<number, string> = {
    3: "Toner",
    4: "Toner residual",
    5: "Tinta",
    6: "Cartucho de tinta",
    8: "Tinta residual",
    9: "Unidade fotocondutora",
    10: "Revelador",
    15: "Fusor",
    21: "Cartucho de toner",
  };
  return value === null ? null : (types[value] ?? null);
}

function metric(
  category: string,
  metricKey: string,
  label: string,
  values: Pick<InsertDeviceMetric, "valueNumeric" | "valueText" | "unit">
): Omit<InsertDeviceMetric, "deviceId"> {
  return {
    category,
    metricKey,
    label,
    valueNumeric: values.valueNumeric ?? null,
    valueText: values.valueText ?? null,
    unit: values.unit ?? null,
    observedAt: new Date(),
  };
}

export async function collectPrinterMetrics(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
  sysDescr?: string | null;
  sysName?: string | null;
}) {
  const [
    general,
    markerLifeCounts,
    markerCounterUnits,
    supplyColorantIndices,
    supplyTypes,
    supplyNames,
    supplyUnits,
    supplyMaxes,
    supplyLevels,
    colors,
    traysMedia,
    traysNames,
    traysMaxes,
    traysLevels,
    legacySupplyNames,
    legacySupplyUnits,
    legacySupplyMaxes,
    legacySupplyLevels,
    legacyTraysMedia,
    legacyTraysNames,
  ] = await Promise.all([
    readOidsSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      [PRINTER_OIDS.model, PRINTER_OIDS.serial],
      "identificação"
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.markerLifeCount
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.markerCounterUnit
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.supplyColorantIndex
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.supplyType
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.supplyName
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.supplyUnit
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.supplyMax
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.supplyLevel
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.colorName
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.trayMedia
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.trayName
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.trayMax
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.trayLevel
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.legacySupplyName
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.legacySupplyUnit
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.legacySupplyMax
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.legacySupplyLevel
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.legacyTrayMedia
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      PRINTER_OIDS.legacyTrayName
    ),
  ]);
  const metrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  const generalMap = valueMap(general);
  const supplyRows = new Map<number, Record<string, unknown>>();
  const colorMap = new Map<number, string>();
  const trayRows = new Map<number, Record<string, unknown>>();
  const hasStandardSupplyData =
    supplyLevels.length > 0 ||
    (legacySupplyLevels.length === 0 &&
      supplyNames.length +
        supplyUnits.length +
        supplyMaxes.length +
        supplyLevels.length >
        0);
  const supplySources = hasStandardSupplyData
    ? [supplyNames, supplyUnits, supplyMaxes, supplyLevels]
    : [
        legacySupplyNames,
        legacySupplyUnits,
        legacySupplyMaxes,
        legacySupplyLevels,
      ];
  const supplyColumns = hasStandardSupplyData
    ? [
        PRINTER_OIDS.supplyName,
        PRINTER_OIDS.supplyUnit,
        PRINTER_OIDS.supplyMax,
        PRINTER_OIDS.supplyLevel,
      ]
    : [
        PRINTER_OIDS.legacySupplyName,
        PRINTER_OIDS.legacySupplyUnit,
        PRINTER_OIDS.legacySupplyMax,
        PRINTER_OIDS.legacySupplyLevel,
      ];
  const supplies = supplySources.flat();
  const hasStandardTrayData =
    traysLevels.length > 0 ||
    (legacyTraysMedia.length + legacyTraysNames.length === 0 &&
      traysMedia.length +
        traysNames.length +
        traysMaxes.length +
        traysLevels.length >
        0);
  const trays = hasStandardTrayData
    ? [...traysMedia, ...traysNames, ...traysMaxes, ...traysLevels]
    : [...legacyTraysMedia, ...legacyTraysNames];
  const trayColumns = hasStandardTrayData
    ? [
        PRINTER_OIDS.trayMedia,
        PRINTER_OIDS.trayName,
        PRINTER_OIDS.trayMax,
        PRINTER_OIDS.trayLevel,
      ]
    : [PRINTER_OIDS.legacyTrayMedia, PRINTER_OIDS.legacyTrayName];

  for (const row of colors) {
    if (row.oid.startsWith(PRINTER_OIDS.colorName + ".")) {
      colorMap.set(indexFromOid(row.oid), textValue(row.value));
    }
  }
  for (const row of supplies) {
    const index = indexFromOid(row.oid);
    const entry = supplyRows.get(index) ?? {};
    if (row.oid.startsWith(supplyColumns[0] + ".")) entry.name = row.value;
    else if (row.oid.startsWith(supplyColumns[1] + ".")) entry.unit = row.value;
    else if (row.oid.startsWith(supplyColumns[2] + ".")) entry.max = row.value;
    else if (row.oid.startsWith(supplyColumns[3] + "."))
      entry.level = row.value;
    else continue;
    if (Number.isInteger(index) && index > 0) supplyRows.set(index, entry);
  }
  if (hasStandardSupplyData) {
    for (const row of supplyColorantIndices) {
      const index = indexFromOid(row.oid);
      const entry = supplyRows.get(index) ?? {};
      entry.colorantIndex = row.value;
      supplyRows.set(index, entry);
    }
    for (const row of supplyTypes) {
      const index = indexFromOid(row.oid);
      const entry = supplyRows.get(index) ?? {};
      entry.type = row.value;
      supplyRows.set(index, entry);
    }
  }
  for (const row of trays) {
    const index = indexFromOid(row.oid);
    const entry = trayRows.get(index) ?? {};
    if (row.oid.startsWith(trayColumns[0] + ".")) entry.media = row.value;
    if (row.oid.startsWith(trayColumns[1] + ".")) entry.name = row.value;
    if (hasStandardTrayData && row.oid.startsWith(trayColumns[2] + "."))
      entry.max = row.value;
    if (hasStandardTrayData && row.oid.startsWith(trayColumns[3] + "."))
      entry.level = row.value;
    trayRows.set(index, entry);
  }

  const model = textValue(generalMap.get(PRINTER_OIDS.model));
  const serial = textValue(generalMap.get(PRINTER_OIDS.serial));
  if (input.sysDescr)
    metrics.push(
      metric("identification", "printer_sys_descr", "Descrição SNMP", {
        valueText: input.sysDescr,
      })
    );
  if (input.sysName)
    metrics.push(
      metric("identification", "printer_sys_name", "Nome SNMP", {
        valueText: input.sysName,
      })
    );
  if (model)
    metrics.push(
      metric("identification", "printer_model", "Modelo", { valueText: model })
    );
  if (serial)
    metrics.push(
      metric("identification", "printer_serial", "Número de série", {
        valueText: serial,
      })
    );

  const markerCount = numericValue(markerLifeCounts[0]?.value);
  const markerUnit = numericValue(markerCounterUnits[0]?.value);
  if (markerCount !== null)
    metrics.push(
      metric("usage", "printer_page_count", "Contagem total de páginas", {
        valueNumeric: markerCount,
        unit: markerUnit === 7 ? "impressões" : "unidades",
      })
    );

  for (const [index, entry] of supplyRows) {
    const rawName = textValue(entry.name).trim();
    const colorantIndex = numericValue(entry.colorantIndex);
    const colorName = textValue(colorMap.get(colorantIndex ?? index)).trim();
    const typeName = printerSupplyType(numericValue(entry.type));
    const name =
      rawName && !/^-?\d+$/.test(rawName)
        ? rawName
        : colorName || typeName || `Suprimento ${index}`;
    const level = numericValue(entry.level);
    const max = numericValue(entry.max);
    const rawUnit = numericValue(entry.unit);
    const unit = printerSupplyUnit(rawUnit);
    const validLevel = level !== null && level >= 0;
    const percentage =
      validLevel && max !== null && max > 0
        ? Math.max(0, Math.min(100, (level! / max) * 100))
        : null;
    const valueNumeric =
      unit === "%"
        ? (percentage ?? (validLevel ? level : null))
        : validLevel
          ? level
          : null;
    metrics.push(
      metric("supplies", `supply_${index}`, name, {
        valueNumeric,
        valueText:
          valueNumeric === null
            ? "Nível não informado pelo equipamento"
            : (colorMap.get(index) ?? null),
        unit,
      })
    );
  }
  for (const [index, entry] of trayRows) {
    const tray = textValue(entry.name) || `Bandeja ${index}`;
    const media = textValue(entry.media);
    const level = numericValue(entry.level);
    const max = numericValue(entry.max);
    if (level !== null && level >= 0)
      metrics.push(
        metric("trays", `tray_${index}_level`, `${tray} · quantidade`, {
          valueNumeric: level,
          valueText: max !== null && max >= 0 ? `máx. ${max}` : null,
          unit: "folhas",
        })
      );
    if (media)
      metrics.push(
        metric("trays", `tray_${index}_media`, `${tray} · mídia`, {
          valueText: media,
        })
      );
  }
  metrics.push(
    metric("status", "printer_status", "Estado operacional", {
      valueText: "Não informado pelo equipamento",
    })
  );
  metrics.push(
    metric("status", "paper_status", "Papel", {
      valueText: "Quantidade não informada pelo equipamento",
    })
  );
  return metrics;
}

const UPS_BATTERY_STATUS: Record<number, string> = {
  1: "Desconhecido",
  2: "Em bateria",
  3: "Bateria baixa",
  4: "Carregando",
  5: "Flutuando",
  6: "Em repouso",
};

const UPS_OUTPUT_SOURCE: Record<number, string> = {
  1: "Outro",
  2: "Nenhum",
  3: "Rede elétrica",
  4: "Bypass",
  5: "Bateria",
  6: "Booster",
  7: "Buck",
};

function scaledNumber(value: unknown, scale = 1) {
  const number = numericValue(value);
  return number === null ? null : number / scale;
}

const TOPOLOGY_OIDS = {
  bridgeAddress: "1.3.6.1.2.1.17.1.1.0",
  stpPriority: "1.3.6.1.2.1.17.2.1.0",
  stpRoot: "1.3.6.1.2.1.17.2.1.1.0",
  stpRootCost: "1.3.6.1.2.1.17.2.1.4.0",
  stpRootPort: "1.3.6.1.2.1.17.2.1.5.0",
  stpChanges: "1.3.6.1.2.1.17.2.1.6.0",
  stpLastChange: "1.3.6.1.2.1.17.2.1.7.0",
  stpPortTable: "1.3.6.1.2.1.17.2.15.1.1",
  rstpPortRole: "1.3.6.1.2.1.17.8.1.1.1.7",
  lldpPortId: "1.0.8802.1.1.2.1.4.1.1.7",
  lldpPortDescription: "1.0.8802.1.1.2.1.4.1.1.8",
  lldpChassisId: "1.0.8802.1.1.2.1.4.1.1.5",
  lldpSystemName: "1.0.8802.1.1.2.1.4.1.1.9",
  lldpCapabilities: "1.0.8802.1.1.2.1.4.1.1.12",
  lldpManagementAddress: "1.0.8802.1.1.2.1.4.2.1.4",
};

function topologyText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const bytes = [...value];
    const text = Buffer.from(bytes)
      .toString("utf8")
      .replace(/[\0\u0001-\u001f]/g, "")
      .trim();
    return text && /^[\x20-\x7e]+$/.test(text)
      ? text
      : bytes.map(byte => byte.toString(16).padStart(2, "0")).join(":");
  }
  return String(value);
}

function topologyBridgeId(value: unknown): string | null {
  if (!value) return null;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const bytes = [...value];
    if (bytes.length >= 8) {
      const priority = bytes[0] * 256 + bytes[1];
      const mac = bytes
        .slice(-6)
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join(":");
      return `${priority}.${mac}`;
    }
  }
  return topologyText(value);
}

function topologySuffix(oid: string, base: string) {
  return normalizeOid(oid).replace(`${base}.`, "").split(".").map(Number);
}

export function parseIntelbrasSg1002InterfaceNames(rows: RawVarbind[]) {
  const names = new Map<number, string>();
  for (const row of rows) {
    const index = indexFromOid(row.oid);
    const name = textValue(row.value).trim();
    // Alguns firmwares devolvem velocidade/estado/MTU/porta nessa coluna.
    const looksLikeName =
      /[a-z]/i.test(name) && !/^(disabled|enabled|up|down)$/i.test(name);
    if (Number.isInteger(index) && index > 0 && looksLikeName)
      names.set(index, name);
  }
  return names;
}

type IntelbrasSg1002StpPort = {
  portIndex: number;
  state: string;
  portId: string | null;
  pathCost: number | null;
};

export function parseIntelbrasSg1002StpRows(
  stateRows: RawVarbind[],
  portIdRows: RawVarbind[],
  pathCostRows: RawVarbind[]
) {
  const ports = new Map<number, IntelbrasSg1002StpPort>();
  const ensure = (portIndex: number) => {
    const current = ports.get(portIndex) ?? {
      portIndex,
      state: "Unknown",
      portId: null,
      pathCost: null,
    };
    ports.set(portIndex, current);
    return current;
  };
  const readColumn = (
    rows: RawVarbind[],
    apply: (port: IntelbrasSg1002StpPort, value: unknown) => void
  ) => {
    for (const row of rows) {
      const portIndex = indexFromOid(row.oid);
      if (Number.isInteger(portIndex) && portIndex > 0)
        apply(ensure(portIndex), row.value);
    }
  };
  readColumn(stateRows, (port, value) => {
    const normalized = textValue(value).trim().toLowerCase();
    port.state =
      normalized === "forwarding"
        ? "Forwarding"
        : normalized === "disabled"
          ? "Disabled"
          : textValue(value).trim() || "Unknown";
  });
  readColumn(portIdRows, (port, value) => {
    port.portId = textValue(value).trim() || null;
  });
  readColumn(pathCostRows, (port, value) => {
    port.pathCost = numericValue(value);
  });
  return [...ports.values()].sort(
    (left, right) => left.portIndex - right.portIndex
  );
}

export async function collectTopology(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
  profileKey?: string | null;
}): Promise<TopologyCollection> {
  const scalarRows = await readOidsSafely(
    input.ipAddress,
    input.community,
    input.snmpVersion,
    input.port,
    [
      TOPOLOGY_OIDS.bridgeAddress,
      TOPOLOGY_OIDS.stpPriority,
      TOPOLOGY_OIDS.stpRoot,
      TOPOLOGY_OIDS.stpRootCost,
      TOPOLOGY_OIDS.stpRootPort,
      TOPOLOGY_OIDS.stpChanges,
      TOPOLOGY_OIDS.stpLastChange,
    ],
    "topology-scalars"
  );
  const [portRows, roleRows, lldpRows, intelbrasStpRows] = await Promise.all([
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      TOPOLOGY_OIDS.stpPortTable
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      TOPOLOGY_OIDS.rstpPortRole
    ),
    (async () => {
      // Primeiro coleta as colunas que identificam vizinhos; depois busca os
      // metadados, limitando a concorrência nos agentes SNMP mais lentos.
      const identityColumns = await Promise.all([
        readSubtreeSafely(
          input.ipAddress,
          input.community,
          input.snmpVersion,
          input.port,
          TOPOLOGY_OIDS.lldpPortId
        ),
        readSubtreeSafely(
          input.ipAddress,
          input.community,
          input.snmpVersion,
          input.port,
          TOPOLOGY_OIDS.lldpChassisId
        ),
        readSubtreeSafely(
          input.ipAddress,
          input.community,
          input.snmpVersion,
          input.port,
          TOPOLOGY_OIDS.lldpSystemName
        ),
      ]);
      const metadataColumns = await Promise.all([
        readSubtreeSafely(
          input.ipAddress,
          input.community,
          input.snmpVersion,
          input.port,
          TOPOLOGY_OIDS.lldpPortDescription
        ),
        readSubtreeSafely(
          input.ipAddress,
          input.community,
          input.snmpVersion,
          input.port,
          TOPOLOGY_OIDS.lldpCapabilities
        ),
        readSubtreeSafely(
          input.ipAddress,
          input.community,
          input.snmpVersion,
          input.port,
          TOPOLOGY_OIDS.lldpManagementAddress
        ),
      ]);
      return [...identityColumns, ...metadataColumns];
    })(),
    input.profileKey === INTELBRAS_SG1002_OIDS.profileKey
      ? Promise.all([
          readSubtreeSafely(
            input.ipAddress,
            input.community,
            input.snmpVersion,
            input.port,
            INTELBRAS_SG1002_OIDS.stpState
          ),
          readSubtreeSafely(
            input.ipAddress,
            input.community,
            input.snmpVersion,
            input.port,
            INTELBRAS_SG1002_OIDS.stpPortId
          ),
          readSubtreeSafely(
            input.ipAddress,
            input.community,
            input.snmpVersion,
            input.port,
            INTELBRAS_SG1002_OIDS.stpPathCost
          ),
        ])
      : Promise.resolve([] as RawVarbind[][]),
  ]);
  const scalars = valueMap(scalarRows);
  const columns = new Map<number, Map<number, unknown>>();
  for (const row of portRows) {
    const suffix = topologySuffix(row.oid, TOPOLOGY_OIDS.stpPortTable);
    const column = suffix.at(-1 - 1);
    const portIndex = suffix.at(-1);
    if (!column || !portIndex) continue;
    const values = columns.get(portIndex) ?? new Map<number, unknown>();
    values.set(column, row.value);
    columns.set(portIndex, values);
  }
  const roles = new Map<number, unknown>();
  for (const row of roleRows) {
    const portIndex = Number(row.oid.split(".").at(-1));
    if (Number.isFinite(portIndex)) roles.set(portIndex, row.value);
  }
  const stateNames: Record<number, string> = {
    1: "Disabled",
    2: "Blocking/Discarding",
    3: "Listening",
    4: "Learning",
    5: "Forwarding",
    6: "Broken",
  };
  const roleNames: Record<number, string> = {
    1: "Unknown",
    2: "Alternate",
    3: "Root",
    4: "Designated",
    5: "Backup",
  };
  const standardPorts: StpPortObservation[] = Array.from(columns.entries()).map(
    ([portIndex, values]) => ({
      portIndex,
      priority: numericValue(values.get(2)),
      state: stateNames[numericValue(values.get(3)) ?? 0] ?? "Unknown",
      role: roleNames[numericValue(roles.get(portIndex)) ?? 0] ?? null,
      pathCost: numericValue(values.get(5)),
      designatedBridge: topologyBridgeId(values.get(8)),
    })
  );
  const intelbrasPorts =
    intelbrasStpRows.length === 3
      ? parseIntelbrasSg1002StpRows(
          intelbrasStpRows[0],
          intelbrasStpRows[1],
          intelbrasStpRows[2]
        ).map(port => ({
          portIndex: port.portIndex,
          priority: port.portId
            ? numericValue(port.portId.split(".")[0])
            : null,
          state: port.state,
          role: null,
          pathCost: port.pathCost,
          designatedBridge: null,
        }))
      : [];
  const ports = intelbrasPorts.length > 0 ? intelbrasPorts : standardPorts;
  const lldpByPort = new Map<number, LldpObservation>();
  const readLldp = (
    rows: RawVarbind[],
    field: Exclude<keyof LldpObservation, "localPort">,
    base: string,
    parseValue: (value: unknown, suffix: number[]) => string | null = value =>
      topologyText(value)
  ) => {
    for (const row of rows) {
      const suffix = topologySuffix(row.oid, base);
      const localPort = suffix[1] ?? suffix.at(-2);
      if (!Number.isInteger(localPort) || localPort < 1) continue;
      const current: LldpObservation = lldpByPort.get(localPort) ?? {
        localPort,
        remoteChassisId: null,
        remotePortId: null,
        remoteSystemName: null,
        remoteManagementAddress: null,
        capabilities: null,
      };
      const parsedValue = parseValue(row.value, suffix);
      if (parsedValue !== null && parsedValue !== "") current[field] = parsedValue;
      lldpByPort.set(localPort, current);
    }
  };
  const readPortDescriptions = (rows: RawVarbind[]) => {
    for (const row of rows) {
      const suffix = topologySuffix(row.oid, TOPOLOGY_OIDS.lldpPortDescription);
      const localPort = suffix[1] ?? suffix.at(-2);
      const description = topologyText(row.value)?.trim() ?? "";
      if (!Number.isInteger(localPort) || localPort < 1 || !description) continue;
      const current: LldpObservation = lldpByPort.get(localPort) ?? {
        localPort,
        remoteChassisId: null,
        remotePortId: null,
        remoteSystemName: null,
        remoteManagementAddress: null,
        capabilities: null,
      };
      current.remotePortId = lldpPortLabel(current.remotePortId, description);
      lldpByPort.set(localPort, current);
    }
  };
  // Alguns switches respondem o Port ID mas perdem as colunas de identidade
  // quando os walks LLDP rodam em paralelo (timeout/descarte).
  // Se faltou Chassis ID ou System Name, repete essas colunas uma a uma.
  if (!lldpRows[0].length && lldpRows.slice(1).some(rows => rows.length > 0)) {
    console.warn(`[SNMP] ${input.ipAddress} LLDP sem Port ID, mas com outras colunas; repetindo Port ID`);
    lldpRows[0] = await readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      TOPOLOGY_OIDS.lldpPortId
    );
  }
  if (lldpRows[0].length > 0) {
    const retryColumns: Array<[number, string]> = [
      [1, TOPOLOGY_OIDS.lldpChassisId],
      [2, TOPOLOGY_OIDS.lldpSystemName],
      [3, TOPOLOGY_OIDS.lldpPortDescription],
    ];
    for (const [position, oid] of retryColumns) {
      if (lldpRows[position].length > 0) continue;
      console.warn(`[SNMP] ${input.ipAddress} ${oid}: vazio com Port ID presente; repetindo em sequência`);
      lldpRows[position] = await readSubtreeSafely(
        input.ipAddress,
        input.community,
        input.snmpVersion,
        input.port,
        oid
      );
    }
  }
  readLldp(lldpRows[0], "remotePortId", TOPOLOGY_OIDS.lldpPortId);
  readPortDescriptions(lldpRows[3]);
  readLldp(lldpRows[1], "remoteChassisId", TOPOLOGY_OIDS.lldpChassisId);
  readLldp(lldpRows[2], "remoteSystemName", TOPOLOGY_OIDS.lldpSystemName);
  readLldp(
    lldpRows[4],
    "capabilities",
    TOPOLOGY_OIDS.lldpCapabilities,
    decodeLldpCapabilities
  );
  readLldp(
    lldpRows[5],
    "remoteManagementAddress",
    TOPOLOGY_OIDS.lldpManagementAddress,
    (value, suffix) => decodeLldpManagementAddress(suffix, value)
  );
  return {
    stp: {
      protocol: ports.some(port => port.role) ? "RSTP/802.1w" : "STP/802.1D",
      rootBridgeId: topologyBridgeId(scalars.get(TOPOLOGY_OIDS.stpRoot)),
      bridgeId: topologyBridgeId(scalars.get(TOPOLOGY_OIDS.bridgeAddress)),
      bridgePriority: numericValue(scalars.get(TOPOLOGY_OIDS.stpPriority)),
      bridgeMac: formatMacAddress(scalars.get(TOPOLOGY_OIDS.bridgeAddress)),
      rootPort: numericValue(scalars.get(TOPOLOGY_OIDS.stpRootPort)),
      rootPathCost: numericValue(scalars.get(TOPOLOGY_OIDS.stpRootCost)),
      topologyChanges: numericValue(scalars.get(TOPOLOGY_OIDS.stpChanges)),
      lastTopologyChange: topologyText(
        scalars.get(TOPOLOGY_OIDS.stpLastChange)
      ),
      ports,
    },
    lldp: Array.from(lldpByPort.values()),
  };
}

export async function collectSystemHealthMetrics(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
}) {
  const sampleKey = `${input.ipAddress}:${input.port}`;
  const cached = systemHealthSamples.get(sampleKey);
  if (cached && Date.now() - cached.observedAt < SYSTEM_HEALTH_CACHE_MS)
    return cached.metrics;

  const [
    processorRows,
    storageTypes,
    storageDescriptions,
    storageSizes,
    storageUsed,
  ] = await Promise.all([
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      HOST_RESOURCE_OIDS.processorLoad
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      HOST_RESOURCE_OIDS.storageType
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      HOST_RESOURCE_OIDS.storageDescription
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      HOST_RESOURCE_OIDS.storageSize
    ),
    readSubtreeSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      HOST_RESOURCE_OIDS.storageUsed
    ),
  ]);
  const metrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  const processorLoads = processorRows
    .map(row => numericValue(row.value))
    .filter(
      (value): value is number => value !== null && value >= 0 && value <= 100
    );
  if (processorLoads.length) {
    const cpu =
      processorLoads.reduce((sum, value) => sum + value, 0) /
      processorLoads.length;
    metrics.push(
      metric("health", "device_cpu_usage", "Uso de CPU", {
        valueNumeric: cpu,
        valueText: `${formatSensorValue(cpu)} %`,
        unit: " %",
      })
    );
  }

  const storage = new Map<
    number,
    {
      type: number | null;
      description: string;
      size: number | null;
      used: number | null;
    }
  >();
  for (const row of storageTypes) {
    const index = indexFromOid(row.oid);
    if (Number.isInteger(index))
      storage.set(index, {
        type: numericValue(row.value),
        description: "",
        size: null,
        used: null,
      });
  }
  for (const row of storageDescriptions) {
    const index = indexFromOid(row.oid);
    const current = storage.get(index);
    if (current) current.description = textValue(row.value);
  }
  for (const row of storageSizes) {
    const index = indexFromOid(row.oid);
    const current = storage.get(index);
    if (current) current.size = numericValue(row.value);
  }
  for (const row of storageUsed) {
    const index = indexFromOid(row.oid);
    const current = storage.get(index);
    if (current) current.used = numericValue(row.value);
  }
  const ram = [...storage.values()].find(
    item =>
      (item.type === 2 || /ram|memory|memória/i.test(item.description)) &&
      item.size &&
      item.size > 0 &&
      item.used !== null
  );
  if (ram?.size && ram.used !== null) {
    const memory = Math.min(100, Math.max(0, (ram.used / ram.size) * 100));
    metrics.push(
      metric("health", "device_memory_usage", "Uso de memória", {
        valueNumeric: memory,
        valueText: `${formatSensorValue(memory)} %`,
        unit: " %",
      })
    );
  }

  try {
    metrics.push(...(await collectEnvironmentMetrics(input)));
  } catch {
    // Sensores ambientais são opcionais; falha nessa MIB não invalida a coleta.
  }
  systemHealthSamples.set(sampleKey, { observedAt: Date.now(), metrics });
  return metrics;
}

export type MikrotikTableRow = Record<string, unknown> & { index: number };

export function parseMikrotikTableRows(
  rowsByColumn: Array<{ column: MikrotikTableColumn; rows: RawVarbind[] }>
): MikrotikTableRow[] {
  const result = new Map<number, MikrotikTableRow>();
  for (const { column, rows } of rowsByColumn) {
    for (const row of rows) {
      const prefix = `${normalizeOid(column.oid)}.`;
      if (!normalizeOid(row.oid).startsWith(prefix)) continue;
      const suffix = normalizeOid(row.oid).slice(prefix.length).split(".");
      const index = Number(suffix.at(-1));
      if (!Number.isInteger(index) || index <= 0) continue;
      const current = result.get(index) ?? { index };
      current[column.key] = row.value;
      result.set(index, current);
    }
  }
  return [...result.values()].sort((left, right) => left.index - right.index);
}

function mikrotikText(value: unknown) {
  return textValue(value).replace(/\0/g, "").trim();
}

function mikrotikHealthMetric(
  key: string,
  label: string,
  raw: number | null,
  unit: string,
  divisor = 1
) {
  if (raw === null) return null;
  const value = raw / divisor;
  return metric("mikrotik_health", key, label, {
    valueNumeric: value,
    valueText: `${formatSensorValue(value)} ${unit}`,
    unit: ` ${unit}`,
  });
}

async function collectMikrotikTable(
  input: {
    ipAddress: string;
    port: number;
    snmpVersion: "v1" | "v2c";
    community: string;
  },
  columns: MikrotikTableColumn[]
) {
  return Promise.all(
    columns.map(async column => ({
      column,
      rows: await readSubtreeSafely(
        input.ipAddress,
        input.community,
        input.snmpVersion,
        input.port,
        column.oid
      ),
    }))
  );
}

export async function collectMikrotikMetrics(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
}) {
  const scalarOids = [
    ...Object.values(MIKROTIK_OIDS.healthScalars),
    MIKROTIK_OIDS.serial,
    MIKROTIK_OIDS.firmware,
    MIKROTIK_OIDS.boardName,
    MIKROTIK_OIDS.dhcpLeaseCount,
  ];
  const [
    scalarRows,
    simpleQueueColumns,
    queueTreeColumns,
    neighborColumns,
    interfaceStatColumns,
  ] = await Promise.all([
    readOidsSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      scalarOids,
      "MIKROTIK-MIB escalares"
    ),
    collectMikrotikTable(input, MIKROTIK_SIMPLE_QUEUE_COLUMNS),
    collectMikrotikTable(input, MIKROTIK_QUEUE_TREE_COLUMNS),
    collectMikrotikTable(input, MIKROTIK_NEIGHBOR_COLUMNS),
    collectMikrotikTable(input, MIKROTIK_INTERFACE_STATS_COLUMNS),
  ]);
  const values = valueMap(scalarRows);
  const metrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  const scalar = (oid: string) => numericValue(values.get(oid));
  const textScalar = (oid: string) => mikrotikText(values.get(oid));
  const add = (value: Omit<InsertDeviceMetric, "deviceId"> | null) => {
    if (value) metrics.push(value);
  };

  const health = MIKROTIK_OIDS.healthScalars;
  add(
    mikrotikHealthMetric(
      "mikrotik_cpu_temperature",
      "Temperatura da CPU MikroTik",
      scalar(health.cpuTemperature),
      "°C",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_board_temperature",
      "Temperatura da placa MikroTik",
      scalar(health.boardTemperature),
      "°C",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_sensor_temperature",
      "Temperatura do sensor MikroTik",
      scalar(health.sensorTemperature),
      "°C",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_temperature",
      "Temperatura geral MikroTik",
      scalar(health.temperature),
      "°C",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_processor_temperature",
      "Temperatura do processador MikroTik",
      scalar(health.processorTemperature),
      "°C",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_voltage",
      "Tensão principal MikroTik",
      scalar(health.voltage),
      "V",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_core_voltage",
      "Tensão core MikroTik",
      scalar(health.coreVoltage),
      "V",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_3v3_voltage",
      "Tensão 3,3 V MikroTik",
      scalar(health.threeDotThreeVoltage),
      "V",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_5v_voltage",
      "Tensão 5 V MikroTik",
      scalar(health.fiveVoltage),
      "V",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_12v_voltage",
      "Tensão 12 V MikroTik",
      scalar(health.twelveVoltage),
      "V",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_power",
      "Consumo de energia MikroTik",
      scalar(health.power),
      "W",
      10
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_current",
      "Corrente MikroTik",
      scalar(health.current),
      "mA"
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_processor_frequency",
      "Frequência do processador MikroTik",
      scalar(health.processorFrequency),
      "MHz"
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_fan_speed_1",
      "Ventoinha 1 MikroTik",
      scalar(health.fanSpeed1),
      "RPM"
    )
  );
  add(
    mikrotikHealthMetric(
      "mikrotik_fan_speed_2",
      "Ventoinha 2 MikroTik",
      scalar(health.fanSpeed2),
      "RPM"
    )
  );
  const powerSupply = scalar(health.powerSupplyState);
  if (powerSupply !== null)
    metrics.push(
      metric(
        "mikrotik_health",
        "mikrotik_power_supply_state",
        "Estado da fonte MikroTik",
        {
          valueNumeric: powerSupply,
          valueText: powerSupply === 1 ? "OK" : "Falha",
        }
      )
    );

  const identity = [
    ["mikrotik_serial", "Número de série MikroTik", MIKROTIK_OIDS.serial],
    ["mikrotik_firmware", "Firmware RouterOS", MIKROTIK_OIDS.firmware],
    ["mikrotik_board_name", "Board name MikroTik", MIKROTIK_OIDS.boardName],
  ] as const;
  for (const [key, label, oid] of identity) {
    const value = textScalar(oid);
    if (value)
      metrics.push(
        metric("mikrotik_identity", key, label, { valueText: value })
      );
  }
  const leaseCount = scalar(MIKROTIK_OIDS.dhcpLeaseCount);
  if (leaseCount !== null)
    metrics.push(
      metric("mikrotik_dhcp", "mikrotik_dhcp_lease_count", "Leases DHCP", {
        valueNumeric: leaseCount,
        unit: " leases",
      })
    );

  const appendTableMetrics = (
    rows: MikrotikTableRow[],
    prefix: string,
    category: string,
    labelField: string,
    hiddenFields: Set<string> = new Set()
  ) => {
    for (const row of rows) {
      const label = mikrotikText(row[labelField]) || `Índice ${row.index}`;
      for (const [key, raw] of Object.entries(row)) {
        if (key === "index" || hiddenFields.has(key)) continue;
        const numeric = numericValue(raw);
        const valueText =
          key === "mac"
            ? (formatMacAddress(raw) ?? mikrotikText(raw))
            : mikrotikText(raw);
        metrics.push(
          metric(
            category,
            `${prefix}_${row.index}_${key}`,
            `${label} · ${key}`,
            {
              valueNumeric: numeric,
              valueText: numeric === null ? valueText || null : null,
            }
          )
        );
      }
    }
  };
  appendTableMetrics(
    parseMikrotikTableRows(simpleQueueColumns),
    "mikrotik_simple_queue",
    "mikrotik_queues",
    "name",
    new Set(["name"])
  );
  appendTableMetrics(
    parseMikrotikTableRows(queueTreeColumns),
    "mikrotik_queue_tree",
    "mikrotik_queues",
    "name",
    new Set(["name"])
  );
  appendTableMetrics(
    parseMikrotikTableRows(neighborColumns),
    "mikrotik_neighbor",
    "mikrotik_neighbors",
    "identity"
  );
  appendTableMetrics(
    parseMikrotikTableRows(interfaceStatColumns),
    "mikrotik_interface_stats",
    "mikrotik_interface_stats",
    "name",
    new Set(["name"])
  );
  return metrics;
}

export async function collectNetworkMetrics(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
  sysDescr: string | null;
  sysObjectID: string | null;
  sysUpTime: string | null;
  profileKey?: string | null;
}) {
  const [
    descriptions,
    names,
    aliases,
    physAddresses,
    statuses,
    highSpeeds,
    speeds,
    inOctets,
    outOctets,
    inOctets32,
    outOctets32,
    inErrors,
    outDiscards,
    duplexes,
    ifTypes,
  ] = await (async () => {
    // Sequencial: dispositivos de borda não toleram 14 walks simultâneos.
    const results: Array<{ index: number; rows: RawVarbind[] }> = [];
    let index = 0;
    for (const oid of Object.values(IF_OIDS)) {
      results.push({
        index,
        rows: await readSubtreeSafely(
          input.ipAddress,
          input.community,
          input.snmpVersion,
          input.port,
          oid
        ),
      });
      index += 1;
    }
    return results;
  })();
  const [intelbrasInterfaceRows, intelbrasMacRows] =
    input.profileKey === INTELBRAS_SG1002_OIDS.profileKey
      ? await Promise.all([
          readSubtreeSafely(
            input.ipAddress,
            input.community,
            input.snmpVersion,
            input.port,
            INTELBRAS_SG1002_OIDS.interfaceName
          ),
          readOidsSafely(
            input.ipAddress,
            input.community,
            input.snmpVersion,
            input.port,
            [
              INTELBRAS_SG1002_OIDS.baseMac,
              INTELBRAS_SG1002_OIDS.alternateBaseMac,
            ],
            "Intelbras SG 1002 MAC-base"
          ),
        ])
      : ([[], []] as [RawVarbind[], RawVarbind[]]);
  const intelbrasInterfaceNames = parseIntelbrasSg1002InterfaceNames(
    intelbrasInterfaceRows
  );
  const rowsByIndex = new Map<number, Record<string, unknown>>();
  const sources = [
    descriptions,
    names,
    aliases,
    physAddresses,
    statuses,
    highSpeeds,
    speeds,
    inOctets,
    outOctets,
    inOctets32,
    outOctets32,
    inErrors,
    outDiscards,
    duplexes,
    ifTypes,
  ];
  const keys = [
    "description",
    "name",
    "alias",
    "physAddress",
    "operStatus",
    "highSpeed",
    "speed",
    "inOctets",
    "outOctets",
    "inOctets32",
    "outOctets32",
    "inErrors",
    "outDiscards",
    "duplexStatus",
    "ifType",
  ] as const;
  sources.forEach(({ rows }, sourceIndex) => {
    for (const row of rows) {
      const index = indexFromOid(row.oid);
      if (!Number.isInteger(index) || index <= 0) continue;
      const entry = rowsByIndex.get(index) ?? {};
      entry[keys[sourceIndex]] = row.value;
      rowsByIndex.set(index, entry);
    }
  });
  const metrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  const sampleKey = `${input.ipAddress}:${input.port}`;
  const observedAt = Date.now();
  const previousSample = networkCounterSamples.get(sampleKey);
  const elapsedSeconds = previousSample
    ? (observedAt - previousSample.observedAt) / 1000
    : null;
  const currentCounters = new Map<
    number,
    {
      inOctets: number | null;
      outOctets: number | null;
      inErrors: number | null;
      outDiscards: number | null;
    }
  >();
  for (const [index, row] of rowsByIndex) {
    currentCounters.set(index, {
      inOctets: numericValue(row.inOctets ?? row.inOctets32),
      outOctets: numericValue(row.outOctets ?? row.outOctets32),
      inErrors: numericValue(row.inErrors),
      outDiscards: numericValue(row.outDiscards),
    });
  }
  networkCounterSamples.set(sampleKey, {
    observedAt,
    counters: currentCounters,
  });
  const counterRate = (current: number | null, previous: number | null) => {
    if (
      current === null ||
      previous === null ||
      !elapsedSeconds ||
      elapsedSeconds <= 0
    )
      return null;
    // Queda do contador indica reset ou wrap; não converter em pico falso.
    if (current < previous) return null;
    return ((current - previous) * 8) / elapsedSeconds;
  };
  const uptimeTicks = numericValue(input.sysUpTime);
  const uptimeSeconds =
    uptimeTicks === null ? null : Math.floor(uptimeTicks / 100);
  const uptimeText =
    uptimeSeconds === null
      ? "Não informado pelo equipamento"
      : `${Math.floor(uptimeSeconds / 86400)}d ${Math.floor((uptimeSeconds % 86400) / 3600)}h ${Math.floor((uptimeSeconds % 3600) / 60)}min`;
  // Alguns switches, como o Intelbras SG 1002, expõem um MAC por porta
  // e repetem o MAC-base nas interfaces de uplink/CPU. Preferimos o valor
  // mais frequente em vez do primeiro ifIndex, que pode ser apenas uma porta.
  const deviceMac =
    mostFrequentMacAddress(
      [...rowsByIndex.values()].map(row => row.physAddress)
    ) ?? mostFrequentMacAddress(intelbrasMacRows.map(row => row.value));
  metrics.push(
    metric("identification", "network_sys_descr", "Descrição do sistema", {
      valueText: input.sysDescr || "Não informado pelo equipamento",
    })
  );
  metrics.push(
    metric("identification", "network_sys_object_id", "Object ID", {
      valueText: input.sysObjectID || "Não informado pelo equipamento",
    })
  );
  metrics.push(
    metric("system", "network_uptime", "Tempo ligado", {
      valueNumeric: uptimeSeconds,
      valueText: uptimeText,
      unit: uptimeSeconds === null ? null : " s",
    })
  );
  metrics.push(
    metric("system", "network_mac", "MAC do dispositivo", {
      valueText: deviceMac ?? "Não informado pelo equipamento",
    })
  );
  // Portas reais = interfaces Ethernet físicas (ifType 6/62/69/117) presentes.
  // Exclui VLAN, loopback, agregados (LAG) e interfaces notPresent (status 6).
  // Se o equipamento não informar ifType, a interface é considerada real.
  const PHYSICAL_IF_TYPES = new Set([6, 62, 69, 117]);
  const isRealPort = (row: Record<string, unknown>) => {
    const type = numericValue(row.ifType);
    const status = numericValue(row.operStatus);
    if (status === 6) return false;
    return type === null || PHYSICAL_IF_TYPES.has(type);
  };
  const realPorts = [...rowsByIndex.values()].filter(isRealPort);
  const total = realPorts.length;
  const up = realPorts.filter(row => numericValue(row.operStatus) === 1).length;
  metrics.push(
    metric("interfaces", "network_interfaces_total", "Interfaces detectadas", {
      valueNumeric: total,
      unit: " portas",
    })
  );
  metrics.push(
    metric("interfaces", "network_interfaces_up", "Portas ativas", {
      valueNumeric: up,
      valueText: `${up}/${total} ativas`,
      unit: " portas",
    })
  );
  // Tráfego total do equipamento = soma das portas físicas (exclui VLAN,
  // loopback e agregados, que repetiriam o mesmo tráfego).
  let totalRxBps = 0;
  let totalTxBps = 0;
  let totalRateSamples = 0;
  for (const [index, row] of rowsByIndex) {
    if (numericValue(row.operStatus) === 6) continue; // notPresent
    const isRealName = (value: unknown) => {
      const text = textValue(value).trim();
      return /[a-z]/i.test(text) && !/^(disabled|enabled)$/i.test(text)
        ? text
        : "";
    };
    const name =
      isRealName(row.name) ||
      isRealName(row.description) ||
      intelbrasInterfaceNames.get(index) ||
      `Interface ${index}`;
    const alias = textValue(row.alias) || "—";
    const rawOperStatus = numericValue(row.operStatus);
    const operStatus =
      rawOperStatus !== null && rawOperStatus >= 1 && rawOperStatus <= 7
        ? rawOperStatus
        : null;
    // ifSpeed satura em 4294967295 (~4,29 Gbps) em portas de 10G: nesse caso
    // só ifHighSpeed é confiável, então o valor saturado é descartado.
    const ifSpeedBps = numericValue(row.speed);
    const rawSpeed =
      numericValue(row.highSpeed) ??
      (ifSpeedBps === 4_294_967_295
        ? null
        : scaledNumber(row.speed, 1_000_000));
    // Velocidades acima de 400 Gbps ou abaixo de 1 Mbps são lixo de agente.
    const speed =
      rawSpeed !== null && rawSpeed >= 1 && rawSpeed <= 400_000
        ? rawSpeed
        : null;
    metrics.push(
      metric("interfaces", `port_${index}_status`, `${name} · estado`, {
        valueText:
          operStatus === 1
            ? "Ativa"
            : operStatus === 2
              ? "Inativa"
              : "Desconhecida",
      })
    );
    metrics.push(
      metric("interfaces", `port_${index}_alias`, `${name} · descrição`, {
        valueText: alias,
      })
    );
    if (speed !== null && speed > 0)
      metrics.push(
        metric("interfaces", `port_${index}_speed`, `${name} · velocidade`, {
          valueNumeric: speed,
          unit: " Mbps",
        })
      );
    const duplex = numericValue(row.duplexStatus);
    if (duplex !== null && duplex > 1)
      metrics.push(
        metric("interfaces", `port_${index}_duplex`, `${name} · duplex`, {
          valueNumeric: duplex,
          valueText:
            duplex === 2
              ? "Half-duplex"
              : duplex === 3
                ? "Full-duplex"
                : "Desconhecido",
        })
      );
    const errors = numericValue(row.inErrors);
    const discards = numericValue(row.outDiscards);
    const previousCounters = previousSample?.counters.get(index);
    const rxRate = counterRate(
      currentCounters.get(index)?.inOctets ?? null,
      previousCounters?.inOctets ?? null
    );
    const txRate = counterRate(
      currentCounters.get(index)?.outOctets ?? null,
      previousCounters?.outOctets ?? null
    );
    if (isRealPort(row) && rxRate !== null && txRate !== null) {
      totalRxBps += rxRate;
      totalTxBps += txRate;
      totalRateSamples += 1;
    }
    if (rxRate !== null)
      metrics.push(
        metric("traffic", `port_${index}_in_rate`, `${name} · entrada`, {
          valueNumeric: rxRate,
          valueText: humanRate(rxRate),
          unit: " bps",
        })
      );
    if (txRate !== null)
      metrics.push(
        metric("traffic", `port_${index}_out_rate`, `${name} · saída`, {
          valueNumeric: txRate,
          valueText: humanRate(txRate),
          unit: " bps",
        })
      );
    // Enlaces Ethernet full-duplex têm a capacidade em CADA sentido: a
    // utilização é a do sentido mais carregado, não a soma de entrada + saída.
    // Só em half-duplex (ifMauType/duplex = 2) as duas direções dividem o meio.
    const isHalfDuplex = numericValue(row.duplexStatus) === 2;
    const utilization =
      speed !== null && speed > 0 && rxRate !== null && txRate !== null
        ? Math.min(
            100,
            ((isHalfDuplex ? rxRate + txRate : Math.max(rxRate, txRate)) /
              (speed * 1_000_000)) *
              100
          )
        : null;
    if (utilization !== null)
      metrics.push(
        metric("traffic", `port_${index}_utilization`, `${name} · utilização`, {
          valueNumeric: utilization,
          valueText: `${utilization.toFixed(1)} %`,
          unit: " %",
        })
      );
    if (errors !== null)
      metrics.push(
        metric(
          "traffic",
          `port_${index}_in_errors`,
          `${name} · erros de entrada`,
          { valueNumeric: errors }
        )
      );
    if (discards !== null)
      metrics.push(
        metric(
          "traffic",
          `port_${index}_out_discards`,
          `${name} · descartes de saída`,
          { valueNumeric: discards }
        )
      );
    const counterDelta = (current: number | null, previous: number | null) =>
      current === null || previous === null || current < previous
        ? null
        : current - previous;
    const errorDelta = counterDelta(errors, previousCounters?.inErrors ?? null);
    const discardDelta = counterDelta(
      discards,
      previousCounters?.outDiscards ?? null
    );
    if (errorDelta !== null)
      metrics.push(
        metric(
          "traffic",
          `port_${index}_in_errors_delta`,
          `${name} · novos erros`,
          {
            valueNumeric: errorDelta,
          }
        )
      );
    if (discardDelta !== null)
      metrics.push(
        metric(
          "traffic",
          `port_${index}_out_discards_delta`,
          `${name} · novos descartes`,
          {
            valueNumeric: discardDelta,
          }
        )
      );
    const perMinute = (delta: number | null) =>
      delta === null || !elapsedSeconds || elapsedSeconds <= 0
        ? null
        : (delta / elapsedSeconds) * 60;
    const errorRate = perMinute(errorDelta);
    const discardRate = perMinute(discardDelta);
    if (errorRate !== null)
      metrics.push(
        metric(
          "traffic",
          `port_${index}_in_errors_rate`,
          `${name} · erros por minuto`,
          {
            valueNumeric: errorRate,
            valueText: `${errorRate.toFixed(2)} /min`,
            unit: " /min",
          }
        )
      );
    if (discardRate !== null)
      metrics.push(
        metric(
          "traffic",
          `port_${index}_out_discards_rate`,
          `${name} · descartes por minuto`,
          {
            valueNumeric: discardRate,
            valueText: `${discardRate.toFixed(2)} /min`,
            unit: " /min",
          }
        )
      );
  }
  if (totalRateSamples > 0) {
    metrics.push(
      metric(
        "traffic",
        "network_total_rx_bps",
        "Total de entrada do equipamento",
        {
          valueNumeric: totalRxBps,
          valueText: humanRate(totalRxBps),
          unit: " bps",
        }
      ),
      metric(
        "traffic",
        "network_total_tx_bps",
        "Total de saída do equipamento",
        {
          valueNumeric: totalTxBps,
          valueText: humanRate(totalTxBps),
          unit: " bps",
        }
      )
    );
  }
  const isMikrotik = /mikrotik|routeros|14988/i.test(
    `${input.sysDescr ?? ""} ${input.sysObjectID ?? ""}`
  );
  if (isMikrotik) {
    try {
      metrics.push(
        ...(await collectMikrotikMetrics(input)).map(item => ({ ...item }))
      );
    } catch (error) {
      console.warn(
        `[SNMP] MIKROTIK-MIB indisponível em ${input.ipAddress}:`,
        error
      );
    }
  }
  return metrics;
}

const SENSOR_SCALE: Record<number, number> = {
  [-24]: -24,
  [-21]: -21,
  [-18]: -18,
  [-15]: -15,
  [-12]: -12,
  [-9]: -9,
  [-6]: -6,
  [-3]: -3,
  [0]: 0,
  [3]: 3,
  [6]: 6,
  [9]: 9,
};

export async function collectEnvironmentMetrics(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
}) {
  const dcmRows = await readOidsSafely(
    input.ipAddress,
    input.community,
    input.snmpVersion,
    input.port,
    Object.values(DCM_SE10_OIDS),
    "DCM SE-10"
  );
  const dcmValues = valueMap(dcmRows);
  const dcmMetrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  const dcmTemperature = numericValue(dcmValues.get(DCM_SE10_OIDS.temperature));
  const dcmHumidity = numericValue(dcmValues.get(DCM_SE10_OIDS.humidity));
  if (dcmTemperature !== null)
    dcmMetrics.push(
      metric("environment", "dcm_se10_temperature", "Temperatura", {
        valueNumeric: dcmTemperature,
        valueText: `${formatSensorValue(dcmTemperature)} °C`,
        unit: " °C",
      })
    );
  if (dcmHumidity !== null)
    dcmMetrics.push(
      metric("environment", "dcm_se10_humidity", "Umidade", {
        valueNumeric: dcmHumidity,
        valueText: `${formatSensorValue(dcmHumidity)} %`,
        unit: " %",
      })
    );
  if (dcmMetrics.length > 0) return dcmMetrics;

  const [types, scales, values] = await Promise.all(
    [
      ENVIRONMENT_OIDS.sensorType,
      ENVIRONMENT_OIDS.sensorScale,
      ENVIRONMENT_OIDS.sensorValue,
    ].map(oid =>
      readSubtreeSafely(
        input.ipAddress,
        input.community,
        input.snmpVersion,
        input.port,
        oid
      )
    )
  );
  const typeByIndex = new Map<number, number>();
  const scaleByIndex = new Map<number, number>();
  for (const row of types) {
    const index = indexFromOid(row.oid);
    const type = numericValue(row.value);
    if (Number.isInteger(index) && type !== null) typeByIndex.set(index, type);
  }
  for (const row of scales) {
    const index = indexFromOid(row.oid);
    const scale = numericValue(row.value);
    if (
      Number.isInteger(index) &&
      scale !== null &&
      SENSOR_SCALE[scale] !== undefined
    )
      scaleByIndex.set(index, SENSOR_SCALE[scale]);
  }
  const metrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  for (const row of values) {
    const index = indexFromOid(row.oid);
    const rawValue = numericValue(row.value);
    const sensorType = typeByIndex.get(index);
    if (
      !Number.isInteger(index) ||
      rawValue === null ||
      sensorType === undefined
    )
      continue;
    const value = rawValue * 10 ** (scaleByIndex.get(index) ?? 0);
    if (sensorType === 8) {
      metrics.push(
        metric(
          "environment",
          `thermostat_temperature_${index}`,
          `Sensor ${index} · temperatura`,
          {
            valueNumeric: value,
            valueText: `${formatSensorValue(value)} °C`,
            unit: " °C",
          }
        )
      );
    } else if (sensorType === 22) {
      metrics.push(
        metric(
          "environment",
          `thermostat_humidity_${index}`,
          `Sensor ${index} · umidade`,
          {
            valueNumeric: value,
            valueText: `${formatSensorValue(value)} %`,
            unit: " %",
          }
        )
      );
    } else if (sensorType === 10) {
      metrics.push(
        metric(
          "health",
          `device_fan_rpm_${index}`,
          `Sensor ${index} · ventoinha`,
          {
            valueNumeric: value,
            valueText: `${formatSensorValue(value)} RPM`,
            unit: " RPM",
          }
        )
      );
    } else if (sensorType === 3 || sensorType === 4) {
      metrics.push(
        metric(
          "health",
          `device_power_voltage_${index}`,
          `Sensor ${index} · fonte`,
          {
            valueNumeric: value,
            valueText: `${formatSensorValue(value)} V`,
            unit: " V",
          }
        )
      );
    }
  }
  return metrics;
}

export async function collectUpsMetrics(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
}) {
  const rows = await readOidsSafely(
    input.ipAddress,
    input.community,
    input.snmpVersion,
    input.port,
    Object.values(UPS_OIDS),
    "UPS-MIB"
  );
  const values = valueMap(rows);
  const get = (key: keyof typeof UPS_OIDS) => values.get(UPS_OIDS[key]);
  const metrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  const text = (key: keyof typeof UPS_OIDS) => textValue(get(key));
  const number = (key: keyof typeof UPS_OIDS, scale = 1) =>
    scaledNumber(get(key), scale);

  if (text("manufacturer"))
    metrics.push(
      metric("identification", "ups_manufacturer", "Fabricante", {
        valueText: text("manufacturer"),
      })
    );
  if (text("model"))
    metrics.push(
      metric("identification", "ups_model", "Modelo", {
        valueText: text("model"),
      })
    );
  if (text("firmware"))
    metrics.push(
      metric("identification", "ups_firmware", "Firmware", {
        valueText: text("firmware"),
      })
    );

  const batteryStatus = number("batteryStatus");
  metrics.push(
    metric("status", "ups_battery_status", "Estado da bateria", {
      valueText:
        batteryStatus === null
          ? "Não informado pelo equipamento"
          : (UPS_BATTERY_STATUS[batteryStatus] ?? `Código ${batteryStatus}`),
    })
  );
  const outputSource = number("outputSource");
  const inputVoltage = number("inputVoltage", 10);
  metrics.push(
    metric("status", "ups_output_source", "Fonte de saída", {
      valueText:
        outputSource === null
          ? "Não informado pelo equipamento"
          : (UPS_OUTPUT_SOURCE[outputSource] ?? `Código ${outputSource}`),
    })
  );

  const charge = number("chargeRemaining");
  metrics.push(
    metric("battery", "ups_charge", "Carga da bateria", {
      valueNumeric: charge,
      unit: charge === null ? null : "%",
    })
  );
  const minutes = number("minutesRemaining");
  metrics.push(
    metric("battery", "ups_runtime", "Autonomia estimada", {
      valueNumeric: minutes,
      unit: minutes === null ? null : " min",
    })
  );
  const seconds = number("secondsOnBattery");
  metrics.push(
    metric("battery", "ups_seconds_on_battery", "Tempo em bateria", {
      valueNumeric: seconds,
      unit: seconds === null ? null : " s",
    })
  );
  const temperature = number("batteryTemperature");
  metrics.push(
    metric("battery", "ups_temperature", "Temperatura da bateria", {
      valueNumeric: temperature,
      unit: temperature === null ? null : " °C",
    })
  );
  const batteryVoltage = number("batteryVoltage", 10);
  metrics.push(
    metric("battery", "ups_battery_voltage", "Tensão da bateria", {
      valueNumeric: batteryVoltage,
      unit: batteryVoltage === null ? null : " V",
    })
  );
  const batteryCurrent = number("batteryCurrent", 10);
  metrics.push(
    metric("battery", "ups_battery_current", "Corrente da bateria", {
      valueNumeric: batteryCurrent,
      unit: batteryCurrent === null ? null : " A",
    })
  );

  const voltage = number("outputVoltage", 10);
  metrics.push(
    metric("energy", "ups_input_voltage", "Tensão de entrada", {
      valueNumeric: inputVoltage,
      unit: inputVoltage === null ? null : "V",
    })
  );
  metrics.push(
    metric("energy", "ups_output_voltage", "Tensão de saída", {
      valueNumeric: voltage,
      unit: voltage === null ? null : " V",
    })
  );
  const current = number("outputCurrent", 10);
  metrics.push(
    metric("energy", "ups_output_current", "Corrente de saída", {
      valueNumeric: current,
      unit: current === null ? null : " A",
    })
  );
  const frequency = number("outputFrequency", 10);
  metrics.push(
    metric("energy", "ups_output_frequency", "Frequência de saída", {
      valueNumeric: frequency,
      unit: frequency === null ? null : " Hz",
    })
  );
  const power = number("outputPower");
  metrics.push(
    metric("energy", "ups_output_power", "Potência de saída", {
      valueNumeric: power,
      unit: power === null ? null : " W",
    })
  );
  const load = number("outputLoad");
  metrics.push(
    metric("energy", "ups_output_load", "Carga de saída", {
      valueNumeric: load,
      unit: load === null ? null : "%",
    })
  );
  return metrics;
}

export async function testSnmpConnection(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
  timeoutMs?: number;
  retries?: number;
  tolerateMalformed?: boolean;
}): Promise<SnmpConnectionResult> {
  try {
    const result = await readSession(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      input.timeoutMs,
      input.retries
    );
    return { ...result, reachable: true, partial: false };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Falha na consulta SNMP";
    if (
      input.tolerateMalformed &&
      /Value read as integer .* is not an integer/i.test(message)
    )
      return {
        sysName: null,
        sysDescr: null,
        sysLocation: null,
        sysContact: null,
        sysObjectID: null,
        sysUpTime: null,
        reachable: true,
        partial: true,
        error: message,
      };
    throw error;
  }
}

export type DiscoveryResult = {
  ipAddress: string;
  name: string;
  sysName: string | null;
  sysDescr: string | null;
  sysLocation: string | null;
  manufacturer: string | null;
  model: string | null;
  deviceType:
    | "printer"
    | "network"
    | "router"
    | "access_point"
    | "ups"
    | "server"
    | "facial"
    | "thermostat"
    | "other";
};

function classifyDevice(result: Pick<SnmpResult, "sysDescr" | "sysName">) {
  const text = `${result.sysDescr ?? ""} ${result.sysName ?? ""}`.toLowerCase();
  if (
    /printer|impressora|laserjet|deskjet|inkjet|canon|xerox|brother|epson|lexmark|kyocera|ricoh/.test(
      text
    )
  )
    return "printer" as const;
  if (/ups|nobreak|no-break|uninterruptible|apc|eaton|nhs|sms/.test(text))
    return "ups" as const;
  if (/access.?point|wireless|wi-?fi|aruba|unifi|cisco aironet/.test(text))
    return "access_point" as const;
  if (
    /thermostat|termostato|temperature controller|humidity controller|se-?10/.test(
      text
    )
  )
    return "thermostat" as const;
  if (/idface|facial|biometric|biometria|face recognition/.test(text))
    return "facial" as const;
  if (/router|roteador|gateway|mikrotik|fortigate|firewall/.test(text))
    return "router" as const;
  if (
    /switch|bridge|ethernet|catalyst|procurve|aruba cx|cisco|dell networking|n[12]\d{3}|sg[- ]?\d+/.test(
      text
    )
  )
    return "network" as const;
  if (/windows|linux|unix|server|servidor|vmware|hyper-v|proxmox/.test(text))
    return "server" as const;
  return "other" as const;
}

export function inferManufacturer(text: string) {
  const brands = [
    "Canon",
    "Xerox",
    "Brother",
    "Epson",
    "Lexmark",
    "Kyocera",
    "Ricoh",
    "HP",
    "Hewlett-Packard",
    "Cisco",
    "Intelbras",
    "Aruba",
    "MikroTik",
    "Fortinet",
    "APC",
    "Eaton",
    "NHS",
    "SMS",
    "Dell",
    "Lenovo",
    "Windows",
    "Linux",
  ];
  return (
    brands.find(brand => text.toLowerCase().includes(brand.toLowerCase())) ??
    null
  );
}

export function inferDeviceIdentity(input: {
  sysDescr: string | null;
  sysName: string | null;
  sysObjectID: string | null;
}) {
  const description = input.sysDescr?.trim() ?? "";
  const text = `${description} ${input.sysName ?? ""}`;
  const objectId = normalizeOid(input.sysObjectID ?? "");
  const enterpriseManufacturer = [
    ["1.3.6.1.4.1.9", "Cisco"],
    ["1.3.6.1.4.1.674", "Dell"],
    ["1.3.6.1.4.1.26138", "Intelbras"],
    ["1.3.6.1.4.1.14988", "MikroTik"],
    ["1.3.6.1.4.1.41112", "Ubiquiti"],
    ["1.3.6.1.4.1.11863", "TP-Link"],
    ["1.3.6.1.4.1.11", "HP"],
  ].find(([prefix]) => objectId === prefix || objectId.startsWith(`${prefix}.`))?.[1];
  return {
    manufacturer: enterpriseManufacturer ?? inferManufacturer(text),
    model: description.slice(0, 160) || null,
  };
}

export async function discoverHost(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
  timeoutMs: number;
  retries: number;
}): Promise<DiscoveryResult | null> {
  try {
    const result = await readSession(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      input.timeoutMs,
      input.retries
    );
    const text = `${result.sysDescr ?? ""} ${result.sysName ?? ""}`;
    const normalizedObjectId = normalizeOid(result.sysObjectID ?? "");
    const isDcmSe10 = normalizedObjectId.startsWith("1.3.6.1.4.1.49542");
    const deviceType = isDcmSe10 ? "thermostat" : classifyDevice(result);
    return {
      ipAddress: input.ipAddress,
      name: result.sysName || result.sysDescr?.slice(0, 80) || input.ipAddress,
      sysName: result.sysName,
      sysDescr: result.sysDescr,
      sysLocation: result.sysLocation,
      manufacturer: isDcmSe10 ? "DCM Tecnologia" : inferManufacturer(text),
      model: isDcmSe10 ? "SE-10" : result.sysDescr?.slice(0, 160) || null,
      deviceType,
    };
  } catch {
    return null;
  }
}

export function expandIpv4Cidr(cidr: string, maxHosts = 4096) {
  const [address, prefixText] = cidr.split("/");
  const prefix = Number(prefixText);
  const octets = address.split(".").map(Number);
  const base =
    ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>>
    0;
  const size = 2 ** (32 - prefix);
  if (size > maxHosts + 2)
    throw new Error(
      `A rede possui ${size - 2} endereços; o limite da descoberta é ${maxHosts}.`
    );
  const first = prefix >= 31 ? base : base + 1;
  const last = prefix >= 31 ? base + size - 1 : base + size - 2;
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => {
    const value = first + index;
    return `${value >>> 24}.${(value >>> 16) & 255}.${(value >>> 8) & 255}.${value & 255}`;
  });
}

export async function pollDevice(
  device: Pick<
    Device,
    | "ipAddress"
    | "port"
    | "snmpVersion"
    | "snmpCommunity"
    | "deviceType"
    | "snmpProfileMode"
    | "manualSnmpProfileKey"
    | "manufacturer"
    | "model"
  >
) {
  const snmpStartedAt = Date.now();
  const result = await testSnmpConnection({
    ipAddress: device.ipAddress,
    port: device.port,
    snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
    community: device.snmpCommunity,
    tolerateMalformed: true,
  });
  const resolvedProfile = resolveSnmpProfile({
    mode: device.snmpProfileMode,
    manualProfileKey: device.manualSnmpProfileKey,
    deviceType: device.deviceType,
    sysObjectID: result.sysObjectID,
    sysDescr: result.sysDescr,
    sysName: result.sysName,
    manufacturer: device.manufacturer,
    model: device.model,
  });
  const profiledResult = {
    ...result,
    profileKey: resolvedProfile.profile.key,
    profileSource: resolvedProfile.source,
    snmpLatencyMs: Date.now() - snmpStartedAt,
  };
  const collectsNetworkMetrics =
    ["network", "router", "access_point"].includes(device.deviceType) ||
    classifyDevice({
      sysDescr: result.sysDescr,
      sysName: result.sysName,
    }) === "network";
  const collectsSystemHealth = [
    "network",
    "router",
    "access_point",
    "server",
  ].includes(device.deviceType);
  if (
    device.deviceType !== "printer" &&
    device.deviceType !== "ups" &&
    device.deviceType !== "thermostat" &&
    !collectsNetworkMetrics &&
    !collectsSystemHealth
  )
    return profiledResult;
  try {
    if (collectsNetworkMetrics) {
      // Sequencial para não sobrecarregar o agente SNMP do equipamento.
      const networkMetrics = await collectNetworkMetrics({
        ipAddress: device.ipAddress,
        port: device.port,
        snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
        community: device.snmpCommunity,
        sysDescr: result.sysDescr,
        sysObjectID: result.sysObjectID,
        sysUpTime: result.sysUpTime,
        profileKey: resolvedProfile.profile.key,
      });
      const systemHealthMetrics = await collectSystemHealthMetrics({
        ipAddress: device.ipAddress,
        port: device.port,
        snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
        community: device.snmpCommunity,
      });
      return {
        ...profiledResult,
        networkMetrics: [...networkMetrics, ...systemHealthMetrics],
        systemHealthMetrics,
        topology: await collectTopology({
          ipAddress: device.ipAddress,
          port: device.port,
          snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
          community: device.snmpCommunity,
          profileKey: resolvedProfile.profile.key,
        }),
      };
    }
    if (device.deviceType === "server") {
      return {
        ...profiledResult,
        systemHealthMetrics: await collectSystemHealthMetrics({
          ipAddress: device.ipAddress,
          port: device.port,
          snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
          community: device.snmpCommunity,
        }),
      };
    }
    if (device.deviceType === "ups") {
      return {
        ...profiledResult,
        upsMetrics: await collectUpsMetrics({
          ipAddress: device.ipAddress,
          port: device.port,
          snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
          community: device.snmpCommunity,
        }),
      };
    }
    if (device.deviceType === "thermostat") {
      return {
        ...profiledResult,
        environmentMetrics: await collectEnvironmentMetrics({
          ipAddress: device.ipAddress,
          port: device.port,
          snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
          community: device.snmpCommunity,
        }),
      };
    }
    const printerMetrics = await collectPrinterMetrics({
      ipAddress: device.ipAddress,
      port: device.port,
      snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
      community: device.snmpCommunity,
      sysDescr: result.sysDescr,
      sysName: result.sysName,
    });
    const hasPrinterData = printerMetrics.some(
      item => item.category !== "status"
    );
    return {
      ...profiledResult,
      printerMetrics,
      printerCollectionStatus: hasPrinterData
        ? ("ok" as const)
        : ("not_reported" as const),
      printerCollectionError: null,
    };
  } catch (error) {
    if (device.deviceType === "ups") {
      console.warn(
        `[SNMP] UPS-MIB indisponível em ${device.ipAddress}:`,
        error
      );
      return { ...profiledResult, upsMetrics: [] };
    }
    console.warn(
      `[SNMP] Printer-MIB indisponível em ${device.ipAddress}:`,
      error
    );
    return {
      ...profiledResult,
      printerMetrics: [],
      printerCollectionStatus: "communication_error" as const,
      printerCollectionError:
        error instanceof Error
          ? error.message.slice(0, 500)
          : "Falha na Printer-MIB",
    };
  }
}
