// Uso: node scripts/probe-printer.mjs <ip> [community=public] [v1|v2c=v1] [porta=161]
// Lê as tabelas da Printer-MIB e imprime os valores brutos (sem expor a community),
// para validar o que cada impressora realmente informa.
import snmp from "net-snmp";

const [ip, community = "public", ver = "v1", port = "161"] = process.argv.slice(2);
if (!ip) {
  console.error("Uso: node scripts/probe-printer.mjs <ip> [community] [v1|v2c] [porta]");
  process.exit(1);
}
const session = snmp.createSession(ip, community, {
  port: Number(port),
  version: ver === "v2c" ? snmp.Version2c : snmp.Version1,
  timeout: 5000,
  retries: 2,
});
const tables = {
  "hrPrinter (status/erros)": "1.3.6.1.2.1.25.3.5.1",
  "Suprimentos (col 6=nome 7=unid 8=max 9=nível)": "1.3.6.1.2.1.43.11.1.1",
  "Cores": "1.3.6.1.2.1.43.12.1.1",
  "Bandejas (col 8=unid 9=max 10=nível 11=status 12=mídia 13=nome)": "1.3.6.1.2.1.43.8.2.1",
  "Contadores": "1.3.6.1.2.1.43.10.2.1",
  "Alertas": "1.3.6.1.2.1.43.18.1.1",
};
const show = v => (Buffer.isBuffer(v) ? `0x${v.toString("hex")} ("${v.toString("utf8").replace(/[^\x20-\x7e]/g, ".")}")` : String(v));
const walk = oid =>
  new Promise(resolve => {
    const rows = [];
    session.walk(oid, 10, vbs => vbs.forEach(v => !snmp.isVarbindError(v) && rows.push(v)), err =>
      resolve({ rows, err })
    );
  });
for (const [label, oid] of Object.entries(tables)) {
  console.log(`\n=== ${label} — ${oid}`);
  const { rows, err } = await walk(oid);
  if (err) console.log(`  erro: ${err.message}`);
  if (!rows.length && !err) console.log("  (sem dados)");
  rows.forEach(r => console.log(`  ${r.oid.replace(oid + ".", "")} = ${show(r.value)}`));
}
session.close();
