// Limpa todo o inventário do SNMPWatch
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

async function main() {
  const db = new Database("data/snmpwatch.sqlite");

  console.log("=".repeat(80));
  console.log("LIMPANDO INVENTÁRIO DO SNMPWATCH");
  console.log("=".repeat(80));

  // 1. Conta registros antes
  console.log("\n1. CONTAGEM ANTES:");
  const devicesBefore = db.prepare("SELECT COUNT(*) as count FROM devices").get();
  console.log("   Devices:", devicesBefore.count);

  const metricsBefore = db.prepare("SELECT COUNT(*) as count FROM deviceMetrics").get();
  console.log("   Device Metrics:", metricsBefore.count);

  const alertsBefore = db.prepare("SELECT COUNT(*) as count FROM alerts").get();
  console.log("   Alerts:", alertsBefore.count);

  // 2. Apaga todos os devices (isso deve cascade para metrics e alerts)
  console.log("\n2. APAGANDO DISPOSITIVOS...");
  try {
    const result = db.prepare("DELETE FROM devices").run();
    console.log("   ✅ Devices apagados:", result.changes);
  } catch (e) {
    console.log("   ❌ Erro ao apagar devices:", e.message);
  }

  // 3. Verifica se as métricas e alertas foram apagadas (cascade)
  console.log("\n3. CONTAGEM DEPOIS:");
  const devicesAfter = db.prepare("SELECT COUNT(*) as count FROM devices").get();
  console.log("   Devices:", devicesAfter.count);

  const metricsAfter = db.prepare("SELECT COUNT(*) as count FROM deviceMetrics").get();
  console.log("   Device Metrics:", metricsAfter.count);

  const alertsAfter = db.prepare("SELECT COUNT(*) as count FROM alerts").get();
  console.log("   Alerts:", alertsAfter.count);

  // 4. Se as métricas e alertas não foram apagadas, apaga manualmente
  if (metricsAfter.count > 0) {
    console.log("\n4. APAGANDO MÉTRICAS ÓRFÃS...");
    try {
      const result = db.prepare("DELETE FROM deviceMetrics").run();
      console.log("   ✅ Métricas apagadas:", result.changes);
    } catch (e) {
      console.log("   ❌ Erro ao apagar métricas:", e.message);
    }
  }

  if (alertsAfter.count > 0) {
    console.log("\n5. APAGANDO ALERTAS ÓRFÃOS...");
    try {
      const result = db.prepare("DELETE FROM alerts").run();
      console.log("   ✅ Alertas apagados:", result.changes);
    } catch (e) {
      console.log("   ❌ Erro ao apagar alertas:", e.message);
    }
  }

  // 5. Verifica se restou algo
  console.log("\n6. VERIFICAÇÃO FINAL:");
  const finalDevices = db.prepare("SELECT COUNT(*) as count FROM devices").get();
  const finalMetrics = db.prepare("SELECT COUNT(*) as count FROM deviceMetrics").get();
  const finalAlerts = db.prepare("SELECT COUNT(*) as count FROM alerts").get();

  console.log("   Devices:", finalDevices.count);
  console.log("   Device Metrics:", finalMetrics.count);
  console.log("   Alerts:", finalAlerts.count);

  if (finalDevices.count === 0 && finalMetrics.count === 0 && finalAlerts.count === 0) {
    console.log("\n✅ INVENTÁRIO LIMPADO COM SUCESSO!");
  } else {
    console.log("\n⚠️  Alguns registros ainda existem. Verifique acima.");
  }

  // 6. Limpa também as configurações do GLPI (opcional)
  console.log("\n7. CONFIGURAÇÕES GLPI:");
  const glpiSettings = db.prepare("SELECT * FROM glpiSettings LIMIT 1").get();
  if (glpiSettings) {
    console.log("   Base URL:", glpiSettings.baseUrl);
    console.log("   Enabled:", glpiSettings.enabled === 1 ? "Sim" : "Não");
    console.log("   (Configurações mantidas - apague manualmente se desejar)");
  }

  db.close();
}

main().catch((e) => console.error("Erro:", e.message));