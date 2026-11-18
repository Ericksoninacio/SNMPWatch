import * as snmp from "net-snmp";
import type { Device } from "../drizzle/schema";

const SYS_OIDS = {
  sysDescr: "1.3.6.1.2.1.1.1.0",
  sysName: "1.3.6.1.2.1.1.5.0",
  sysLocation: "1.3.6.1.2.1.1.6.0",
  sysContact: "1.3.6.1.2.1.1.4.0",
};

export type SnmpResult = {
  sysName: string | null;
  sysDescr: string | null;
  sysLocation: string | null;
  sysContact: string | null;
};

function readSession(
  target: string,
  community: string,
  version: "v1" | "v2c",
  port: number
): Promise<SnmpResult> {
  return new Promise((resolve, reject) => {
    const session = snmp.createSession(target, community, {
      port,
      version: version === "v1" ? snmp.Version1 : snmp.Version2c,
      timeout: 3000,
      retries: 0,
    });
    session.get(Object.values(SYS_OIDS), (error, varbinds) => {
      session.close();
      if (error) return reject(error);
      const values = new Map(
        varbinds.map(varbind => [varbind.oid, varbind.value])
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
  device: Pick<Device, "ipAddress" | "port" | "snmpVersion" | "snmpCommunity">
) {
  return testSnmpConnection({
    ipAddress: device.ipAddress,
    port: device.port,
    snmpVersion: device.snmpVersion === "v1" ? "v1" : "v2c",
    community: device.snmpCommunity,
  });
}
