// Uso: npx tsx scripts/snmp-dump.ts <ip> <community> [v1|v2c] [porta]
// Gera snmp-dump-<ip>.txt com a resposta CRUA do equipamento (IF-MIB, ifXTable,
// Q-BRIDGE/LLDP básicos e a tabela privada Intelbras) para diagnosticar mapeamentos.
import * as snmp from "net-snmp";
import { writeFileSync } from "node:fs";

const [ip, community, ver = "v2c", portArg = "161"] = process.argv.slice(2);
if (!ip || !community) {
  console.error("Uso: npx tsx scripts/snmp-dump.ts <ip> <community> [v1|v2c] [porta]");
  process.exit(1);
}
const OIDS: Record<string, string> = {
  system: "1.3.6.1.2.1.1",
  ifNumber: "1.3.6.1.2.1.2.1",
  ifTable: "1.3.6.1.2.1.2.2.1",
  ifXTable: "1.3.6.1.2.1.31.1.1.1",
  intelbrasInterfaceTable: "1.3.6.1.4.1.26138.10.1.47.101.1.2",
  intelbrasStp: "1.3.6.1.4.1.26138.10.1.47.101.1.1.7",
};
const lines: string[] = [];
const walk = (name: string, oid: string, bulk: boolean) =>
  new Promise<void>(resolve => {
    const session = snmp.createSession(ip, community, {
      port: Number(portArg),
      version: ver === "v1" ? snmp.Version1 : snmp.Version2c,
      timeout: 8000,
      retries: 1,
    }) as any;
    lines.push(`\n### ${name} (${oid}) ${bulk ? "getbulk" : "getnext"}`);
    console.log(`Consultando ${name} (${oid})...`);
    const feed = (vbs: any[]) =>
      vbs.forEach(v => {
        if (snmp.isVarbindError(v)) return;
        const val = Buffer.isBuffer(v.value) ? `hex:${v.value.toString("hex")} str:${v.value.toString("utf8").replace(/[^\x20-\x7e]/g, ".")}` : String(v.value);
        lines.push(`${v.oid} = type ${v.type}: ${val}`);
      });
    const done = (err: Error | null) => {
      if (err) {
        lines.push(`ERRO: ${err.message}`);
        console.log(`  erro em ${name}: ${err.message}`);
      }
      session.close();
      resolve();
    };
    session.on("error", (e: Error) => done(e));
    session.walk(oid, bulk ? 20 : 1, feed, done);
  });
(async () => {
  for (const [name, oid] of Object.entries(OIDS)) {
    await walk(name, oid, ver !== "v1");
  }
  const file = `snmp-dump-${ip}.txt`;
  console.log("Finalizando...");
  writeFileSync(file, lines.join("\n"));
  console.log(`Gerado ${file} (${lines.length} linhas)`);
})();
