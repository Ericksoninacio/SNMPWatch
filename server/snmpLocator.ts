import { makeSession } from "./snmp";

const ARP = "1.3.6.1.2.1.4.22.1.2";
const ARP_IP = "1.3.6.1.2.1.4.22.1.3";
const FDB_MAC = "1.3.6.1.2.1.17.4.3.1.1";
const FDB_PORT = "1.3.6.1.2.1.17.4.3.1.2";
const normMac = (v: unknown) => Buffer.isBuffer(v) ? v.toString("hex").match(/.{2}/g)?.join(":") ?? "" : String(v).replace(/[^0-9a-f]/gi, "").toLowerCase().match(/.{2}/g)?.join(":") ?? "";
const suffix = (oid: string, base: string) => oid.startsWith(`${base}.`) ? oid.slice(base.length + 1).split(".").map(Number) : [];
function walk(session: any, oid: string): Promise<Array<{ oid: string; value: any }>> {
  return new Promise(resolve => { const rows: Array<{oid:string;value:any}> = []; session.walk(oid, 20, (vb: any[]) => rows.push(...vb.map(v => ({ oid: v.oid, value: v.value }))), () => resolve(rows)); });
}
export async function collectNetworkLocator(device: { ipAddress: string; port: number; snmpCommunity?: string | null; snmpVersion: "v1" | "v2c" }) {
  const session = makeSession(device.ipAddress, device.snmpCommunity || "public", device.snmpVersion, device.port, 2500, 0);
  try {
    const [arpRows, arpIpRows, macRows, portRows] = await Promise.all([walk(session, ARP), walk(session, ARP_IP), walk(session, FDB_MAC), walk(session, FDB_PORT)]);
    const arp = arpRows.map(row => ({ ip: suffix(row.oid, ARP).slice(-4).join("."), mac: normMac(row.value) })).filter(x => x.ip && x.mac);
    const macByIndex = new Map(macRows.map(row => [suffix(row.oid, FDB_MAC).join("."), normMac(row.value)]));
    const portByIndex = new Map(portRows.map(row => [suffix(row.oid, FDB_PORT).join("."), Number(row.value)]));
    const fdb = [...macByIndex.entries()].map(([index, mac]) => ({ mac, port: portByIndex.get(index) ?? null })).filter(x => x.mac);
    session.close();
    return { device: device.ipAddress, arp, fdb };
  } finally { try { session.close(); } catch {} }
}
