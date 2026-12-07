import * as snmp from "net-snmp";
import type { Device, InsertDeviceMetric } from "../drizzle/schema";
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
  counters: Map<number, {
    inOctets: number | null;
    outOctets: number | null;
    inErrors: number | null;
    outDiscards: number | null;
  }>;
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
  // Tabelas completas da Printer-MIB (RFC 3805). Cada uma é lida com um único
  // walk, em vez de um walk por coluna.
  markerTable: "1.3.6.1.2.1.43.10.2.1", // col 3 = unidade, col 4 = contador de vida
  suppliesTable: "1.3.6.1.2.1.43.11.1.1",
  colorantTable: "1.3.6.1.2.1.43.12.1.1", // col 4 = prtMarkerColorantValue
  inputTable: "1.3.6.1.2.1.43.8.2.1",
  alertTable: "1.3.6.1.2.1.43.18.1.1",
  hrPrinterTable: "1.3.6.1.2.1.25.3.5.1", // col 1 = status, col 2 = erros
} as const;

// prtMarkerSuppliesEntry: 3 colorante, 5 tipo, 6 descrição, 7 unidade,
// 8 capacidade máxima, 9 nível atual.
const SUPPLY_COLUMNS = { colorant: 3, type: 5, name: 6, unit: 7, max: 8, level: 9 };
// prtMarkerSuppliesEntry em agentes antigos "deslocados": 3 nome, 4 unidade,
// 5 máximo, 6 nível. Só é usado quando a coluna 9 não existe.
const LEGACY_SUPPLY_COLUMNS = { name: 3, unit: 4, max: 5, level: 6 };
// prtInputEntry: 8 unidade, 9 capacidade máxima, 10 nível atual, 11 status,
// 12 nome da mídia, 13 nome da bandeja.
const INPUT_COLUMNS = { unit: 8, max: 9, level: 10, status: 11, media: 12, name: 13 };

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
      // Impressoras e outros agentes embarcados descartam datagramas quando
      // recebem várias sessões ao mesmo tempo; por isso as leituras opcionais
      // são feitas em sequência e herdam timeout/retries da consulta principal.
      const optionalRows: Array<[string, RawVarbind[]]> = [];
      for (const [oid, label] of optionalOids) {
        optionalRows.push([
          label,
          await readOidsSafely(target, community, version, port, [oid], label, {
            timeout,
            retries,
          }),
        ]);
      }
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
  oid: string
): Promise<RawVarbind[]> {
  return new Promise((resolve, reject) => {
    const session = makeSession(
      target,
      community,
      version,
      port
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
      50,
      varbinds =>
        rows.push(
          ...varbinds.map(varbind => ({
            oid: normalizeOid(varbind.oid),
            value: varbind.value,
          }))
        ),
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
  oids: string[],
  options: { timeout?: number; retries?: number } = {}
): Promise<RawVarbind[]> {
  return new Promise((resolve, reject) => {
    const session = makeSession(
      target,
      community,
      version,
      port,
      options.timeout,
      options.retries
    );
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
  label: string,
  options: { timeout?: number; retries?: number } = {}
) {
  try {
    const rows = await readOids(target, community, version, port, oids, options);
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
  try {
    const rows = await readSubtree(target, community, version, port, oid);
    console.log(`[SNMP] Printer-MIB ${oid}: ${rows.length} OIDs`);
    return rows;
  } catch (error) {
    console.warn(
      `[SNMP] Printer-MIB indisponível em ${target} (${oid}):`,
      error instanceof Error ? error.message : error
    );
    return [] as RawVarbind[];
  }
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
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .at(0)?.[0] ?? null;
}

function numericValue(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatSensorValue(value: number) {
  return Number(value.toFixed(2)).toString();
}

function printerSupplyUnit(value: number | null) {
  // RFC 3805 – PrtMarkerSuppliesSupplyUnitTC
  if (value === 19) return "%";
  if (value === 8) return "folhas";
  if (value === 7) return "impressões";
  if (value === 18) return "itens";
  if (value === 15) return "ml"; // décimos de mL
  if (value === 13) return "g"; // décimos de grama
  if (value === 11) return "h";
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

export type PrinterCollectionDiagnostics = {
  blocksAttempted: number;
  blocksFailed: number;
  blocksWithData: number;
  errors: string[];
  tookMs: number;
};

type PrinterReader = {
  get: (oids: string[]) => Promise<RawVarbind[]>;
  walk: (oid: string) => Promise<RawVarbind[]>;
  close: () => void;
};

// Uma única sessão UDP para toda a coleta: impressoras embarcadas (Brother,
// Canon) costumam descartar datagramas quando recebem dezenas de sessões
// simultâneas, o que aparecia como "sem leitura de suprimentos".
function openPrinterReader(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number,
  timeout: number,
  retries: number
): PrinterReader {
  const session = makeSession(
    target,
    community,
    version,
    port,
    timeout,
    retries
  ) as unknown as {
    get: (
      oids: string[],
      cb: (error: Error | null, varbinds: RawVarbind[]) => void
    ) => void;
    getNext: (
      oids: string[],
      cb: (error: Error | null, varbinds: RawVarbind[]) => void
    ) => void;
    walk: (
      oid: string,
      maxRepetitions: number,
      feed: (varbinds: RawVarbind[]) => void,
      done: (error: Error | null) => void
    ) => void;
    on: (event: "error", listener: (error: Error) => void) => void;
    close: () => void;
  };
  const isVarbindError = (
    snmp as unknown as { isVarbindError: (varbind: unknown) => boolean }
  ).isVarbindError;
  let socketError: Error | null = null;
  attachSessionError(session, error => {
    socketError = error;
  });
  const state = { useGetNext: version === "v1" };
  const isTimeout = (error: unknown) =>
    error instanceof Error &&
    (error.name === "RequestTimedOutError" || /timed out/i.test(error.message));
  const walkBulk = (oid: string) =>
    new Promise<RawVarbind[]>((resolve, reject) => {
      const rows: RawVarbind[] = [];
      session.walk(
        oid,
        10,
        varbinds => {
          for (const varbind of varbinds) {
            if (isVarbindError(varbind)) continue;
            rows.push({ oid: normalizeOid(varbind.oid), value: varbind.value });
          }
        },
        error => (error ? reject(error) : resolve(rows))
      );
    });
  const walkNext = async (base: string) => {
    const rows: RawVarbind[] = [];
    let current = base;
    for (let step = 0; step < 600; step += 1) {
      const varbinds = await new Promise<RawVarbind[] | null>(
        (resolve, reject) =>
          session.getNext([current], (error, result) => {
            // No SNMPv1 o fim da MIB volta como erro "noSuchName".
            if (error) return isTimeout(error) ? reject(error) : resolve(null);
            resolve(result);
          })
      );
      const varbind = varbinds?.[0];
      if (!varbind || isVarbindError(varbind)) break;
      const oid = normalizeOid(varbind.oid);
      if (!oid.startsWith(`${base}.`)) break;
      rows.push({ oid, value: varbind.value });
      current = oid;
    }
    return rows;
  };
  return {
    get: oids =>
      new Promise((resolve, reject) => {
        if (socketError) return reject(socketError);
        session.get(oids, (error, varbinds) => {
          if (error) return reject(error);
          resolve(
            varbinds
              .filter(varbind => !isVarbindError(varbind))
              .map(varbind => ({
                oid: normalizeOid(varbind.oid),
                value: varbind.value,
              }))
          );
        });
      }),
    walk: async oid => {
      if (socketError) throw socketError;
      // Alguns módulos de rede (ex.: Brother NC-xxxx) respondem GET e GETNEXT,
      // mas ignoram o GETBULK usado pelo walk do SNMPv2c. Se o walk em bulk
      // estourar o tempo, repete a mesma tabela com GETNEXT e passa a usar
      // GETNEXT nas tabelas seguintes.
      if (!state.useGetNext) {
        try {
          return await walkBulk(oid);
        } catch (error) {
          if (!isTimeout(error)) throw error;
          const rows = await walkNext(oid);
          state.useGetNext = true;
          return rows;
        }
      }
      return walkNext(oid);
    },
    close: () => session.close(),
  };
}

/** Agrupa as linhas de uma tabela SNMP em { índice → { coluna → valor } }. */
function groupTable(rows: RawVarbind[], tableOid: string) {
  const table = new Map<string, Map<number, unknown>>();
  const prefix = `${tableOid}.`;
  for (const row of rows) {
    if (!row.oid.startsWith(prefix)) continue;
    const [column, ...index] = row.oid.slice(prefix.length).split(".");
    const columnNumber = Number(column);
    if (!Number.isInteger(columnNumber) || index.length === 0) continue;
    const key = index.join(".");
    const entry = table.get(key) ?? new Map<number, unknown>();
    entry.set(columnNumber, row.value);
    table.set(key, entry);
  }
  return table;
}

const HR_PRINTER_STATUS: Record<number, string> = {
  1: "Outro",
  2: "Desconhecido",
  3: "Pronta",
  4: "Imprimindo",
  5: "Aquecendo",
};

// hrPrinterDetectedErrorState: o bit 0 é o bit mais significativo do 1º octeto.
const HR_PRINTER_ERRORS = [
  "Pouco papel",
  "Sem papel",
  "Toner baixo",
  "Sem toner",
  "Porta aberta",
  "Papel atolado",
  "Impressora offline",
  "Requer manutenção",
  "Bandeja de entrada ausente",
  "Bandeja de saída ausente",
  "Suprimento ausente",
  "Bandeja de saída quase cheia",
  "Bandeja de saída cheia",
  "Bandeja de entrada vazia",
  "Manutenção preventiva vencida",
];

function decodePrinterErrors(value: unknown) {
  const bytes =
    Buffer.isBuffer(value) || value instanceof Uint8Array
      ? [...(value as Uint8Array)]
      : [];
  const errors: string[] = [];
  HR_PRINTER_ERRORS.forEach((label, bit) => {
    const byte = bytes[Math.floor(bit / 8)];
    if (byte !== undefined && (byte & (0x80 >> bit % 8)) !== 0)
      errors.push(label);
  });
  return errors;
}

// prtAlertSeverityLevel: 1 outro, 3 crítico, 4 aviso
const ALERT_SEVERITY: Record<number, string> = {
  1: "Info",
  3: "Crítico",
  4: "Aviso",
};

export async function collectPrinterMetrics(
  input: {
    ipAddress: string;
    port: number;
    snmpVersion: "v1" | "v2c";
    community: string;
    sysDescr?: string | null;
    sysName?: string | null;
    timeoutMs?: number;
    retries?: number;
  },
  report?: (diagnostics: PrinterCollectionDiagnostics) => void
) {
  const startedAt = Date.now();
  const reader = openPrinterReader(
    input.ipAddress,
    input.community,
    input.snmpVersion,
    input.port,
    input.timeoutMs ?? 5000,
    input.retries ?? 2
  );
  const diagnostics: PrinterCollectionDiagnostics = {
    blocksAttempted: 0,
    blocksFailed: 0,
    blocksWithData: 0,
    errors: [],
    tookMs: 0,
  };
  // Cada bloco é independente: a falha de um não apaga os demais.
  const block = async (
    label: string,
    reading: () => Promise<RawVarbind[]>
  ): Promise<RawVarbind[]> => {
    diagnostics.blocksAttempted += 1;
    try {
      const rows = await reading();
      if (rows.length > 0) diagnostics.blocksWithData += 1;
      console.log(`[SNMP] Printer-MIB ${label}: ${rows.length} OIDs`);
      return rows;
    } catch (error) {
      diagnostics.blocksFailed += 1;
      const message = error instanceof Error ? error.message : String(error);
      diagnostics.errors.push(`${label}: ${message}`.slice(0, 200));
      console.warn(
        `[SNMP] Printer-MIB indisponível em ${input.ipAddress} (${label}):`,
        message
      );
      return [];
    }
  };

  let general: RawVarbind[] = [];
  let hrPrinter: RawVarbind[] = [];
  let supplyRowsRaw: RawVarbind[] = [];
  let colorantRowsRaw: RawVarbind[] = [];
  let inputRowsRaw: RawVarbind[] = [];
  let markerRowsRaw: RawVarbind[] = [];
  let alertRowsRaw: RawVarbind[] = [];
  try {
    // Em SNMPv1 um OID inexistente derruba o GET inteiro; por isso, se o GET
    // conjunto falhar, tenta cada OID isoladamente.
    general = await block("identificação", async () => {
      try {
        return await reader.get([PRINTER_OIDS.model, PRINTER_OIDS.serial]);
      } catch {
        const rows: RawVarbind[] = [];
        for (const oid of [PRINTER_OIDS.model, PRINTER_OIDS.serial])
          rows.push(...(await reader.get([oid]).catch(() => [])));
        return rows;
      }
    });
    // Sem resposta nem ao GET simples: evita esperar timeout em cada tabela.
    const reachable = !(general.length === 0 && diagnostics.blocksFailed > 0);
    if (reachable) {
    hrPrinter = await block("estado (hrPrinter)", () =>
      reader.walk(PRINTER_OIDS.hrPrinterTable)
    );
    supplyRowsRaw = await block("suprimentos", () =>
      reader.walk(PRINTER_OIDS.suppliesTable)
    );
    colorantRowsRaw = await block("cores", () =>
      reader.walk(PRINTER_OIDS.colorantTable)
    );
    inputRowsRaw = await block("bandejas", () =>
      reader.walk(PRINTER_OIDS.inputTable)
    );
    markerRowsRaw = await block("contadores", () =>
      reader.walk(PRINTER_OIDS.markerTable)
    );
    alertRowsRaw = await block("alertas", () =>
      reader.walk(PRINTER_OIDS.alertTable)
    );
    }
  } finally {
    reader.close();
    diagnostics.tookMs = Date.now() - startedAt;
    report?.(diagnostics);
  }

  const metrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  const generalMap = valueMap(general);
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

  // --- Contador de páginas
  const markers = groupTable(markerRowsRaw, PRINTER_OIDS.markerTable);
  for (const entry of markers.values()) {
    const count = numericValue(entry.get(4));
    if (count === null || count < 0) continue;
    const unit = numericValue(entry.get(3));
    metrics.push(
      metric("usage", "printer_page_count", "Contagem total de páginas", {
        valueNumeric: count,
        unit: unit === 7 ? "impressões" : unit === 8 ? "folhas" : "unidades",
      })
    );
    break;
  }

  // --- Estado operacional e erros
  const hrEntry = groupTable(hrPrinter, PRINTER_OIDS.hrPrinterTable)
    .values()
    .next().value as Map<number, unknown> | undefined;
  const hrStatusCode = numericValue(hrEntry?.get(1));
  const errorStates = decodePrinterErrors(hrEntry?.get(2));
  const alerts = [...groupTable(alertRowsRaw, PRINTER_OIDS.alertTable).values()]
    .map(entry => ({
      severity: numericValue(entry.get(2)),
      code: numericValue(entry.get(7)),
      description: textValue(entry.get(8)).trim(),
    }))
    .filter(alert => alert.description || alert.code !== null)
    .filter(alert => alert.severity === 3 || alert.severity === 4);
  const hasCriticalAlert = alerts.some(alert => alert.severity === 3);
  const stoppedErrors = errorStates.filter(error =>
    ["Sem papel", "Papel atolado", "Porta aberta", "Sem toner", "Impressora offline", "Requer manutenção"].includes(error)
  );
  const operationalLabel =
    hrStatusCode === null
      ? "Não informado pelo equipamento"
      : stoppedErrors.length > 0 || hasCriticalAlert
        ? "Atenção"
        : (HR_PRINTER_STATUS[hrStatusCode] ?? "Desconhecido");
  metrics.push(
    metric("status", "printer_status", "Estado operacional", {
      valueNumeric: hrStatusCode,
      valueText: operationalLabel,
    })
  );
  if (errorStates.length > 0)
    metrics.push(
      metric("status", "printer_errors", "Erros detectados", {
        valueNumeric: errorStates.length,
        valueText: errorStates.join(" · "),
      })
    );
  if (alerts.length > 0)
    metrics.push(
      metric("status", "printer_alerts", "Alertas da impressora", {
        valueNumeric: alerts.length,
        valueText: alerts
          .slice(0, 4)
          .map(
            alert =>
              `${ALERT_SEVERITY[alert.severity ?? 1] ?? "Info"}: ${alert.description || `código ${alert.code}`}`
          )
          .join(" · ")
          .slice(0, 400),
      })
    );

  // --- Suprimentos
  const colorants = groupTable(colorantRowsRaw, PRINTER_OIDS.colorantTable);
  const colorName = (index: number | null) =>
    index === null
      ? ""
      : textValue(colorants.get(String(index))?.get(4)).trim();
  const supplies = groupTable(supplyRowsRaw, PRINTER_OIDS.suppliesTable);
  const hasStandardLevel = [...supplies.values()].some(entry =>
    entry.has(SUPPLY_COLUMNS.level)
  );
  const cols = hasStandardLevel ? SUPPLY_COLUMNS : null;
  for (const [key, entry] of supplies) {
    const index = Number(key.split(".").at(-1));
    if (!Number.isInteger(index) || index <= 0) continue;
    const rawName = textValue(
      entry.get(cols ? cols.name : LEGACY_SUPPLY_COLUMNS.name)
    ).trim();
    const level = numericValue(
      entry.get(cols ? cols.level : LEGACY_SUPPLY_COLUMNS.level)
    );
    const max = numericValue(
      entry.get(cols ? cols.max : LEGACY_SUPPLY_COLUMNS.max)
    );
    const rawUnit = numericValue(
      entry.get(cols ? cols.unit : LEGACY_SUPPLY_COLUMNS.unit)
    );
    // No layout deslocado a coluna 6 pode ser a descrição textual; ignora.
    if (!cols && level === null) continue;
    const unit = printerSupplyUnit(rawUnit);
    const typeName = printerSupplyType(numericValue(entry.get(SUPPLY_COLUMNS.type)));
    const name =
      rawName && !/^-?\d+$/.test(rawName)
        ? rawName
        : colorName(numericValue(entry.get(SUPPLY_COLUMNS.colorant))) ||
          typeName ||
          `Suprimento ${index}`;
    // Printer-MIB: -1 outro, -2 desconhecido, -3 "há pelo menos uma unidade".
    const validLevel = level !== null && level >= 0;
    const percentage =
      validLevel && max !== null && max > 0
        ? Math.max(0, Math.min(100, (level! / max) * 100))
        : null;
    const valueNumeric =
      unit === "%" || (unit === null && max === 100)
        ? (percentage ?? (validLevel ? level : null))
        : percentage;
    const resolvedUnit =
      valueNumeric !== null && percentage !== null ? "%" : unit;
    const statusText =
      level === -3
        ? "OK (sem percentual informado)"
        : valueNumeric === null
          ? validLevel && unit
            ? `${level} ${unit}`
            : "Nível não informado pelo equipamento"
          : (colorName(numericValue(entry.get(SUPPLY_COLUMNS.colorant))) ||
              null);
    metrics.push(
      metric("supplies", `supply_${index}`, name, {
        valueNumeric: valueNumeric === null ? null : Math.round(valueNumeric * 10) / 10,
        valueText: statusText,
        unit: resolvedUnit,
      })
    );
  }

  // --- Bandejas de papel (prtInputTable, colunas 8–13)
  const inputs = groupTable(inputRowsRaw, PRINTER_OIDS.inputTable);
  for (const [key, entry] of inputs) {
    const index = Number(key.split(".").at(-1));
    if (!Number.isInteger(index) || index <= 0) continue;
    const tray =
      textValue(entry.get(INPUT_COLUMNS.name)).trim() || `Bandeja ${index}`;
    const media = textValue(entry.get(INPUT_COLUMNS.media)).trim();
    const level = numericValue(entry.get(INPUT_COLUMNS.level));
    const max = numericValue(entry.get(INPUT_COLUMNS.max));
    const unit = numericValue(entry.get(INPUT_COLUMNS.unit));
    const unitName = unit === 8 ? "folhas" : unit === 19 ? "%" : "folhas";
    if (level !== null && level >= 0)
      metrics.push(
        metric("trays", `tray_${index}_level`, `${tray} · quantidade`, {
          valueNumeric: level,
          valueText: max !== null && max > 0 ? `máx. ${max}` : null,
          unit: unitName,
        })
      );
    else if (level === -3)
      // O equipamento garante que há papel, mas não informa a quantidade.
      metrics.push(
        metric("trays", `tray_${index}_state`, `${tray} · estado`, {
          valueText: "Com papel",
        })
      );
    if (media)
      metrics.push(
        metric("trays", `tray_${index}_media`, `${tray} · mídia`, {
          valueText: media,
        })
      );
  }
  const noPaper =
    errorStates.includes("Sem papel") ||
    errorStates.includes("Bandeja de entrada vazia");
  metrics.push(
    metric("status", "paper_status", "Papel", {
      valueText: noPaper
        ? "Sem papel"
        : errorStates.includes("Pouco papel")
          ? "Pouco papel"
          : metrics.some(item => item.category === "trays")
            ? "Informado pelas bandejas"
            : "Quantidade não informada pelo equipamento",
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
  lldpChassisId: "1.0.8802.1.1.2.1.4.1.1.5",
  lldpSystemName: "1.0.8802.1.1.2.1.4.1.1.9",
  lldpManagementAddress: "1.0.8802.1.1.2.1.4.1.1.12",
};

function topologyText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const bytes = [...value];
    const text = Buffer.from(bytes).toString("utf8").replace(/[\0\u0001-\u001f]/g, "").trim();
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
      const mac = bytes.slice(-6).map(byte => byte.toString(16).padStart(2, "0")).join(":");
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
    if (Number.isInteger(index) && index > 0 && name)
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
    port.state = normalized === "forwarding"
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
  return [...ports.values()].sort((left, right) => left.portIndex - right.portIndex);
}

export async function collectTopology(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
  profileKey?: string | null;
}): Promise<TopologyCollection> {
  const scalarRows = await readOidsSafely(input.ipAddress, input.community, input.snmpVersion, input.port, [
    TOPOLOGY_OIDS.bridgeAddress, TOPOLOGY_OIDS.stpPriority, TOPOLOGY_OIDS.stpRoot,
    TOPOLOGY_OIDS.stpRootCost, TOPOLOGY_OIDS.stpRootPort, TOPOLOGY_OIDS.stpChanges,
    TOPOLOGY_OIDS.stpLastChange,
  ], "topology-scalars");
  const [portRows, roleRows, lldpRows, intelbrasStpRows] = await Promise.all([
    readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, TOPOLOGY_OIDS.stpPortTable),
    readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, TOPOLOGY_OIDS.rstpPortRole),
    Promise.all([
      readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, TOPOLOGY_OIDS.lldpPortId),
      readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, TOPOLOGY_OIDS.lldpChassisId),
      readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, TOPOLOGY_OIDS.lldpSystemName),
      readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, TOPOLOGY_OIDS.lldpManagementAddress),
    ]),
    input.profileKey === INTELBRAS_SG1002_OIDS.profileKey
      ? Promise.all([
          readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, INTELBRAS_SG1002_OIDS.stpState),
          readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, INTELBRAS_SG1002_OIDS.stpPortId),
          readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, INTELBRAS_SG1002_OIDS.stpPathCost),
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
  const stateNames: Record<number, string> = { 1: "Disabled", 2: "Blocking/Discarding", 3: "Listening", 4: "Learning", 5: "Forwarding", 6: "Broken" };
  const roleNames: Record<number, string> = { 1: "Unknown", 2: "Alternate", 3: "Root", 4: "Designated", 5: "Backup" };
  const standardPorts: StpPortObservation[] = Array.from(columns.entries()).map(([portIndex, values]) => ({
    portIndex,
    priority: numericValue(values.get(2)),
    state: stateNames[numericValue(values.get(3)) ?? 0] ?? "Unknown",
    role: roleNames[numericValue(roles.get(portIndex)) ?? 0] ?? null,
    pathCost: numericValue(values.get(5)),
    designatedBridge: topologyBridgeId(values.get(8)),
  }));
  const intelbrasPorts = intelbrasStpRows.length === 3
    ? parseIntelbrasSg1002StpRows(
        intelbrasStpRows[0],
        intelbrasStpRows[1],
        intelbrasStpRows[2]
      ).map(port => ({
        portIndex: port.portIndex,
        priority: port.portId ? numericValue(port.portId.split(".")[0]) : null,
        state: port.state,
        role: null,
        pathCost: port.pathCost,
        designatedBridge: null,
      }))
    : [];
  const ports = intelbrasPorts.length > 0 ? intelbrasPorts : standardPorts;
  const lldpByPort = new Map<number, LldpObservation>();
  const readLldp = (rows: RawVarbind[], field: Exclude<keyof LldpObservation, "localPort">, base: string) => {
    for (const row of rows) {
      const suffix = topologySuffix(row.oid, base);
      const localPort = suffix[1] ?? suffix.at(-2);
      if (!localPort) continue;
      const current: LldpObservation = lldpByPort.get(localPort) ?? { localPort, remoteChassisId: null, remotePortId: null, remoteSystemName: null, remoteManagementAddress: null, capabilities: null };
      current[field] = topologyText(row.value);
      lldpByPort.set(localPort, current);
    }
  };
  readLldp(lldpRows[0], "remotePortId", TOPOLOGY_OIDS.lldpPortId);
  readLldp(lldpRows[1], "remoteChassisId", TOPOLOGY_OIDS.lldpChassisId);
  readLldp(lldpRows[2], "remoteSystemName", TOPOLOGY_OIDS.lldpSystemName);
  readLldp(lldpRows[3], "remoteManagementAddress", TOPOLOGY_OIDS.lldpManagementAddress);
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
      lastTopologyChange: topologyText(scalars.get(TOPOLOGY_OIDS.stpLastChange)),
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

  const [processorRows, storageTypes, storageDescriptions, storageSizes, storageUsed] = await Promise.all([
    readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, HOST_RESOURCE_OIDS.processorLoad),
    readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, HOST_RESOURCE_OIDS.storageType),
    readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, HOST_RESOURCE_OIDS.storageDescription),
    readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, HOST_RESOURCE_OIDS.storageSize),
    readSubtreeSafely(input.ipAddress, input.community, input.snmpVersion, input.port, HOST_RESOURCE_OIDS.storageUsed),
  ]);
  const metrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  const processorLoads = processorRows
    .map(row => numericValue(row.value))
    .filter((value): value is number => value !== null && value >= 0 && value <= 100);
  if (processorLoads.length) {
    const cpu = processorLoads.reduce((sum, value) => sum + value, 0) / processorLoads.length;
    metrics.push(
      metric("health", "device_cpu_usage", "Uso de CPU", {
        valueNumeric: cpu,
        valueText: `${formatSensorValue(cpu)} %`,
        unit: " %",
      })
    );
  }

  const storage = new Map<number, { type: number | null; description: string; size: number | null; used: number | null }>();
  for (const row of storageTypes) {
    const index = indexFromOid(row.oid);
    if (Number.isInteger(index)) storage.set(index, { type: numericValue(row.value), description: "", size: null, used: null });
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
  const ram = [...storage.values()].find(item =>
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
  ] = await Promise.all(
    Object.values(IF_OIDS).map((oid, index) =>
      readSubtreeSafely(
        input.ipAddress,
        input.community,
        input.snmpVersion,
        input.port,
        oid
      ).then(rows => ({ index, rows }))
    )
  );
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
    mostFrequentMacAddress([...rowsByIndex.values()].map(row => row.physAddress)) ??
    mostFrequentMacAddress(intelbrasMacRows.map(row => row.value));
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
  const total = rowsByIndex.size;
  const up = [...rowsByIndex.values()].filter(
    row => numericValue(row.operStatus) === 1
  ).length;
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
  for (const [index, row] of rowsByIndex) {
    const name =
      intelbrasInterfaceNames.get(index) ||
      textValue(row.name) ||
      textValue(row.description) ||
      `Interface ${index}`;
    const alias = textValue(row.alias) || "—";
    const operStatus = numericValue(row.operStatus);
    const speed =
      numericValue(row.highSpeed) ?? scaledNumber(row.speed, 1_000_000);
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
          valueText: duplex === 2 ? "Half-duplex" : duplex === 3 ? "Full-duplex" : "Desconhecido",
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
    if (rxRate !== null)
      metrics.push(
        metric("traffic", `port_${index}_in_rate`, `${name} · entrada`, {
          valueNumeric: rxRate,
          valueText: `${rxRate.toFixed(0)} bps`,
          unit: " bps",
        })
      );
    if (txRate !== null)
      metrics.push(
        metric("traffic", `port_${index}_out_rate`, `${name} · saída`, {
          valueNumeric: txRate,
          valueText: `${txRate.toFixed(0)} bps`,
          unit: " bps",
        })
      );
    const utilization =
      speed !== null && speed > 0 && rxRate !== null && txRate !== null
        ? Math.min(100, ((rxRate + txRate) / (speed * 1_000_000)) * 100)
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
      current === null || previous === null || current < previous ? null : current - previous;
    const errorDelta = counterDelta(errors, previousCounters?.inErrors ?? null);
    const discardDelta = counterDelta(discards, previousCounters?.outDiscards ?? null);
    if (errorDelta !== null)
      metrics.push(
        metric("traffic", `port_${index}_in_errors_delta`, `${name} · novos erros`, {
          valueNumeric: errorDelta,
        })
      );
    if (discardDelta !== null)
      metrics.push(
        metric("traffic", `port_${index}_out_discards_delta`, `${name} · novos descartes`, {
          valueNumeric: discardDelta,
        })
      );
    const perMinute = (delta: number | null) =>
      delta === null || !elapsedSeconds || elapsedSeconds <= 0
        ? null
        : (delta / elapsedSeconds) * 60;
    const errorRate = perMinute(errorDelta);
    const discardRate = perMinute(discardDelta);
    if (errorRate !== null)
      metrics.push(
        metric("traffic", `port_${index}_in_errors_rate`, `${name} · erros por minuto`, {
          valueNumeric: errorRate,
          valueText: `${errorRate.toFixed(2)} /min`,
          unit: " /min",
        })
      );
    if (discardRate !== null)
      metrics.push(
        metric("traffic", `port_${index}_out_discards_rate`, `${name} · descartes por minuto`, {
          valueNumeric: discardRate,
          valueText: `${discardRate.toFixed(2)} /min`,
          unit: " /min",
        })
      );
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
        metric("health", `device_fan_rpm_${index}`, `Sensor ${index} · ventoinha`, {
          valueNumeric: value,
          valueText: `${formatSensorValue(value)} RPM`,
          unit: " RPM",
        })
      );
    } else if (sensorType === 3 || sensorType === 4) {
      metrics.push(
        metric("health", `device_power_voltage_${index}`, `Sensor ${index} · fonte`, {
          valueNumeric: value,
          valueText: `${formatSensorValue(value)} V`,
          unit: " V",
        })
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
  // Impressoras (principalmente jato de tinta em economia de energia) demoram
  // a responder e perdem datagramas: mais tempo e uma retransmissão evitam
  // marcar o equipamento como offline por uma única perda de pacote.
  const isPrinterDevice = device.deviceType === "printer";
  const result = await testSnmpConnection({
    ipAddress: device.ipAddress,
    port: device.port,
    snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
    community: device.snmpCommunity,
    tolerateMalformed: true,
    timeoutMs: isPrinterDevice ? 5000 : undefined,
    retries: isPrinterDevice ? 2 : undefined,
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
      const [networkMetrics, systemHealthMetrics] = await Promise.all([
        collectNetworkMetrics({
          ipAddress: device.ipAddress,
          port: device.port,
          snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
          community: device.snmpCommunity,
          sysDescr: result.sysDescr,
          sysObjectID: result.sysObjectID,
          sysUpTime: result.sysUpTime,
          profileKey: resolvedProfile.profile.key,
        }),
        collectSystemHealthMetrics({
          ipAddress: device.ipAddress,
          port: device.port,
          snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
          community: device.snmpCommunity,
        }),
      ]);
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
    let printerDiagnostics: PrinterCollectionDiagnostics | undefined;
    const printerMetrics = await collectPrinterMetrics(
      {
        ipAddress: device.ipAddress,
        port: device.port,
        snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
        community: device.snmpCommunity,
        sysDescr: result.sysDescr,
        sysName: result.sysName,
      },
      report => {
        printerDiagnostics = report;
      }
    );
    // Só considera "ok" quando algum bloco da Printer-MIB devolveu dado útil.
    // Assim, uma coleta vazia (timeout parcial, OID não suportado) não apaga o
    // último snapshot conhecido de suprimentos e bandejas.
    const hasPrinterData = printerMetrics.some(
      item =>
        ["supplies", "trays", "usage"].includes(item.category) ||
        (item.category === "status" &&
          item.metricKey === "printer_status" &&
          item.valueNumeric !== null)
    );
    const allBlocksFailed =
      printerDiagnostics !== undefined &&
      printerDiagnostics.blocksAttempted > 0 &&
      printerDiagnostics.blocksFailed === printerDiagnostics.blocksAttempted;
    return {
      ...profiledResult,
      printerMetrics,
      printerCollectionStatus: hasPrinterData
        ? ("ok" as const)
        : allBlocksFailed
          ? ("communication_error" as const)
          : ("not_reported" as const),
      printerCollectionError: hasPrinterData
        ? null
        : (printerDiagnostics?.errors.slice(0, 3).join(" | ") ?? null),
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
