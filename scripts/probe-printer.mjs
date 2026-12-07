// Uso: node scripts/probe-printer.mjs <ip> [community=public] [v1|v2c=v2c] [porta=161]
// Diagnostica a impressora: testa GET, depois cada tabela da Printer-MIB com
// GETBULK (walk) e, se estourar o tempo, com GETNEXT. A community não é exibida.
import snmp from "net-snmp";

const [ip, community = "public", ver = "v2c", port = "161"] = process.argv.slice(2);
if (!ip) {
  console.error("Uso: node scripts/probe-printer.mjs <ip> [community] [v1|v2c] [porta]");
  process.exit(1);
}
const session = snmp.createSession(ip, community, {
  port: Number(port),
  version: ver === "v1" ? snmp.Version1 : snmp.Version2c,
  timeout: 4000,
  retries: 1,
});
const show = v =>
  Buffer.isBuffer(v) ? `0x${v.toString("hex")} ("${v.toString("utf8").replace(/[^\x20-\x7e]/g, ".")}")` : String(v);
const isTimeout = e => e && /timed out/i.test(e.message);

const get = oids =>
  new Promise(resolve => session.get(oids, (err, vbs) => resolve({ err, vbs })));
const walkBulk = oid =>
  new Promise(resolve => {
    const rows = [];
    session.walk(oid, 10, vbs => vbs.forEach(v => !snmp.isVarbindError(v) && rows.push(v)), err =>
      resolve({ rows, err })
    );
  });
const walkNext = async base => {
  const rows = [];
  let cur = base;
  for (let i = 0; i < 600; i++) {
    const { err, vbs } = await new Promise(r => session.getNext([cur], (err, vbs) => r({ err, vbs })));
    if (err) return { rows, err: isTimeout(err) ? err : null };
    const v = vbs?.[0];
    if (!v || snmp.isVarbindError(v) || !v.oid.startsWith(base + ".")) break;
    rows.push(v);
    cur = v.oid;
  }
  return { rows, err: null };
};

console.log(`Alvo: ${ip}:${port}  SNMP ${ver}  (community não exibida)\n`);
const sys = await get(["1.3.6.1.2.1.1.1.0", "1.3.6.1.2.1.1.5.0"]);
if (sys.err) {
  console.log(`GET sysDescr FALHOU: ${sys.err.message}`);
  console.log("→ Provavelmente community ou versão incorretas (o agente ignora em silêncio), ou ACL/rede.");
  console.log("  Tente: v1 em vez de v2c, e confira a community cadastrada no SNMPWatch.");
  session.close();
  process.exit(0);
}
sys.vbs.forEach(v => console.log(`GET ${v.oid} = ${show(v.value)}`));

const tables = {
  "hrPrinter (col 1=status, 2=erros)": "1.3.6.1.2.1.25.3.5.1",
  "Suprimentos (col 6=nome 7=unid 8=max 9=nível)": "1.3.6.1.2.1.43.11.1.1",
  "Cores": "1.3.6.1.2.1.43.12.1.1",
  "Bandejas (col 8=unid 9=max 10=nível 11=status 12=mídia 13=nome)": "1.3.6.1.2.1.43.8.2.1",
  "Contadores": "1.3.6.1.2.1.43.10.2.1",
  "Alertas": "1.3.6.1.2.1.43.18.1.1",
  "Brother (MIB própria, toner/contadores)": "1.3.6.1.4.1.2435.2.3.9.4.2.1.5",
};
for (const [label, oid] of Object.entries(tables)) {
  console.log(`\n=== ${label} — ${oid}`);
  let method = "GETBULK";
  let res = ver === "v1" ? { rows: [], err: null, skip: true } : await walkBulk(oid);
  if (res.skip || (res.err && isTimeout(res.err))) {
    if (!res.skip) console.log("  GETBULK: sem resposta (timeout) → tentando GETNEXT…");
    method = "GETNEXT";
    res = await walkNext(oid);
  }
  if (res.err) console.log(`  erro (${method}): ${res.err.message}`);
  else if (!res.rows.length) console.log(`  (sem dados via ${method})`);
  else console.log(`  [${method}] ${res.rows.length} OIDs`);
  res.rows.slice(0, 80).forEach(r => console.log(`  ${r.oid.replace(oid + ".", "")} = ${show(r.value)}`));
}
session.close();
