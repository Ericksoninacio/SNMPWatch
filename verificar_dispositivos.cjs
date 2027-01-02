// Verifica todos os tipos de dispositivos no banco
const Database = require("better-sqlite3");
const fs = require("node:fs");

if (fs.existsSync(".env")) {
  fs.readFileSync(".env", "utf8")
    .split("\n")
    .forEach((line) => {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (m) process.env[m[1]] = m[2];
    });
}

const db = new Database("data/snmpwatch.sqlite", { readonly: true });

console.log("=".repeat(80));
console.log("DISPOSITIVOS NO BANCO DE DADOS");
console.log("=".repeat(80));

// Conta dispositivos por tipo
const types = db.prepare(`
  SELECT deviceType, COUNT(*) as count 
  FROM devices 
  GROUP BY deviceType 
  ORDER BY count DESC
`).all();

console.log("\nDispositivos por tipo:");
types.forEach(t => {
  console.log(`  ${t.deviceType.padEnd(20)} ${t.count.toLocaleString().padStart(10)}`);
});

// Conta dispositivos por source
const sources = db.prepare(`
  SELECT source, COUNT(*) as count 
  FROM devices 
  GROUP BY source 
  ORDER BY count DESC
`).all();

console.log("\nDispositivos por origem:");
sources.forEach(s => {
  console.log(`  ${s.source.padEnd(20)} ${s.count.toLocaleString().padStart(10)}`);
});

// Total geral
const total = db.prepare("SELECT COUNT(*) as count FROM devices").get();
console.log("\nTotal de dispositivos:", total.count.toLocaleString());

// Verifica se há dispositivos de tipos específicos
const specificTypes = ["ups", "printer", "facial", "thermostat"];
console.log("\nDispositivos específicos:");
specificTypes.forEach(type => {
  const count = db.prepare("SELECT COUNT(*) as count FROM devices WHERE deviceType = ?").get(type);
  console.log(`  ${type.padEnd(20)} ${count.count.toLocaleString().padStart(10)}`);
});

db.close();