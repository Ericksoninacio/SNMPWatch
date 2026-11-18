import * as snmp from "net-snmp";
import type { Device, InsertDeviceMetric } from "../drizzle/schema";

const SYS_OIDS = {
  sysDescr: "1.3.6.1.2.1.1.1.0",
  sysName: "1.3.6.1.2.1.1.5.0",
  sysLocation: "1.3.6.1.2.1.1.6.0",
  sysContact: "1.3.6.1.2.1.1.4.0",
};

const PRINTER_OIDS = {
  model: "1.3.6.1.2.1.43.5.1.1.16.1",
  serial: "1.3.6.1.2.1.43.5.1.1.17.1",
  supplyName: "1.3.6.1.2.1.43.11.1.1.6.1",
  supplyUnit: "1.3.6.1.2.1.43.11.1.1.7.1",
  supplyMax: "1.3.6.1.2.1.43.11.1.1.8.1",
  supplyLevel: "1.3.6.1.2.1.43.11.1.1.9.1",
  colorName: "1.3.6.1.2.1.43.12.1.1.4.1",
  trayMedia: "1.3.6.1.2.1.43.8.2.1.12.1",
  trayName: "1.3.6.1.2.1.43.8.2.1.13.1",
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
  printerMetrics?: Omit<InsertDeviceMetric, "deviceId">[];
};

function makeSession(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number
) {
  return snmp.createSession(target, community, {
    port,
    version: version === "v1" ? snmp.Version1 : snmp.Version2c,
    timeout: 3000,
    retries: 0,
  });
}

function readSession(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number
): Promise<Omit<SnmpResult, "printerMetrics">> {
  return new Promise((resolve, reject) => {
    const session = makeSession(target, community, version, port);
    session.get(Object.values(SYS_OIDS), (error, varbinds) => {
      session.close();
      if (error) return reject(error);
      const values = new Map(
        varbinds.map(varbind => [normalizeOid(varbind.oid), varbind.value])
      );
      const value = (oid: string) => {
        const result = values.get(oid);
        return result === undefined || result === null ? null : String(result);
      };
      resolve({
        sysDescr: value(SYS_OIDS.sysDescr),
        sysName: value(SYS_OIDS.sysName),
        sysLocation: value(SYS_OIDS.sysLocation),
        sysContact: value(SYS_OIDS.sysContact),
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
      close: () => void;
    };
    const rows: RawVarbind[] = [];
    session.walk(
      oid,
      20,
      varbinds =>
        rows.push(
          ...varbinds.map(varbind => ({
            oid: normalizeOid(varbind.oid),
            value: varbind.value,
          }))
        ),
      error => {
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
    session.get(oids, (error, varbinds) => {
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

function numericValue(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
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
}) {
  const indexes = Array.from({ length: 5 }, (_, index) => index + 1);
  const [general, supplies, colors, trays] = await Promise.all([
    readOidsSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      [PRINTER_OIDS.model, PRINTER_OIDS.serial],
      "identificação"
    ),
    readOidsSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      indexes.flatMap(index => [
        `${PRINTER_OIDS.supplyName}.${index}`,
        `${PRINTER_OIDS.supplyUnit}.${index}`,
        `${PRINTER_OIDS.supplyMax}.${index}`,
        `${PRINTER_OIDS.supplyLevel}.${index}`,
      ]),
      "suprimentos"
    ),
    readOidsSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      indexes.map(index => `${PRINTER_OIDS.colorName}.${index}`),
      "cores"
    ),
    readOidsSafely(
      input.ipAddress,
      input.community,
      input.snmpVersion,
      input.port,
      indexes.flatMap(index => [
        `${PRINTER_OIDS.trayMedia}.${index}`,
        `${PRINTER_OIDS.trayName}.${index}`,
      ]),
      "bandejas"
    ),
  ]);
  const metrics: Omit<InsertDeviceMetric, "deviceId">[] = [];
  const generalMap = valueMap(general);
  const supplyRows = new Map<number, Record<string, unknown>>();
  const colorMap = new Map<number, string>();
  const trayRows = new Map<number, Record<string, unknown>>();

  for (const row of colors) {
    if (row.oid.startsWith(PRINTER_OIDS.colorName + ".")) {
      colorMap.set(indexFromOid(row.oid), textValue(row.value));
    }
  }
  for (const row of supplies) {
    const index = indexFromOid(row.oid);
    const entry = supplyRows.get(index) ?? {};
    if (row.oid.startsWith(PRINTER_OIDS.supplyName + "."))
      entry.name = row.value;
    else if (row.oid.startsWith(PRINTER_OIDS.supplyUnit + "."))
      entry.unit = row.value;
    else if (row.oid.startsWith(PRINTER_OIDS.supplyMax + "."))
      entry.max = row.value;
    else if (row.oid.startsWith(PRINTER_OIDS.supplyLevel + "."))
      entry.level = row.value;
    else continue;
    if (Number.isInteger(index) && index > 0) supplyRows.set(index, entry);
  }
  for (const row of trays) {
    const index = indexFromOid(row.oid);
    const entry = trayRows.get(index) ?? {};
    if (row.oid.startsWith(PRINTER_OIDS.trayMedia + "."))
      entry.media = row.value;
    if (row.oid.startsWith(PRINTER_OIDS.trayName + ".")) entry.name = row.value;
    trayRows.set(index, entry);
  }

  const model = textValue(generalMap.get(PRINTER_OIDS.model));
  const serial = textValue(generalMap.get(PRINTER_OIDS.serial));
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

  for (const [index, entry] of supplyRows) {
    const name = textValue(entry.name) || `Suprimento ${index}`;
    const level = numericValue(entry.level);
    const max = numericValue(entry.max);
    const unit = numericValue(entry.unit) === 19 && max ? "%" : null;
    metrics.push(
      metric("supplies", `supply_${index}`, name, {
        valueNumeric: level,
        valueText: colorMap.get(index) ?? null,
        unit,
      })
    );
  }
  for (const [index, entry] of trayRows) {
    const tray = textValue(entry.name) || `Bandeja ${index}`;
    const media = textValue(entry.media);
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

export async function testSnmpConnection(input: {
  ipAddress: string;
  port: number;
  snmpVersion: "v1" | "v2c";
  community: string;
}) {
  const result = await readSession(
    input.ipAddress,
    input.community,
    input.snmpVersion,
    input.port
  );
  return { ...result, reachable: true };
}

export async function pollDevice(
  device: Pick<
    Device,
    "ipAddress" | "port" | "snmpVersion" | "snmpCommunity" | "deviceType"
  >
) {
  const result = await testSnmpConnection({
    ipAddress: device.ipAddress,
    port: device.port,
    snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
    community: device.snmpCommunity,
  });
  if (device.deviceType !== "printer") return result;
  try {
    return {
      ...result,
      printerMetrics: await collectPrinterMetrics({
        ipAddress: device.ipAddress,
        port: device.port,
        snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
        community: device.snmpCommunity,
      }),
    };
  } catch (error) {
    console.warn(
      `[SNMP] Printer-MIB indisponível em ${device.ipAddress}:`,
      error
    );
    return { ...result, printerMetrics: [] };
  }
}
