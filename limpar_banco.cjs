// Limpa o banco de dados: remove tabela computerSoftware e coluna glpiSoftwareCount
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

const db = new Database("data/snmpwatch.sqlite");

console.log("=".repeat(80));
console.log("LIMPEZA DO BANCO DE DADOS");
console.log("=".repeat(80));

// 1. Remove a tabela computerSoftware
console.log("\n1. Removendo tabela computerSoftware...");
try {
  db.exec("DROP TABLE IF EXISTS computerSoftware");
  console.log("   ✅ Tabela removida");
} catch (e) {
  console.log("   ⚠️  Erro ao remover tabela:", e.message);
}

// 2. Remove a coluna glpiSoftwareCount da tabela devices
console.log("\n2. Removendo coluna glpiSoftwareCount da tabela devices...");
try {
  // SQLite não suporta DROP COLUMN diretamente, então criamos uma nova tabela
  // e copiamos os dados, removendo a coluna indesejada
  
  // Verifica se a coluna existe
  const columns = db.prepare("PRAGMA table_info(devices)").all();
  const hasColumn = columns.some(c => c.name === "glpiSoftwareCount");
  
  if (hasColumn) {
    console.log("   Coluna existe, removendo...");
    
    // Cria tabela temporária sem a coluna
    db.exec(`
      CREATE TABLE devices_temp AS 
      SELECT 
        id, name, ipAddress, source, glpiId, glpiTypeId, glpiTypeName,
        serialNumber, osName, osVersion, domainName, agentTokenHash,
        agentLastSeenAt, port, sshUsername, sshPasswordEncrypted,
        backupIntervalMinutes, backupAutoEnabled, backupFrequency,
        backupHourlyInterval, backupDaysInterval, backupScheduleTime,
        backupWeeklyWeekday, backupRetentionCount, backupRetentionDays,
        lastBackupAt, lastBackupPath, lastBackupStatus, lastBackupError,
        nextBackupAt, deviceType, manufacturer, model, location, department,
        groupName, topologyRole, snmpVersion, snmpCommunity, snmpProfileMode,
        manualSnmpProfileKey, ignoreAlerts, monitoringIntervalSec, status,
        lastSeenAt, lastCheckedAt, offlineSince, lastReachableAt, lastError,
        glpiDateMod, glpiLastInventoryUpdate, glpiLastBoot, glpiState,
        glpiContact, glpiUser, glpiUuid, glpiDateCreation, glpiIsDynamic,
        glpiComment, glpiNetworkPortsCount, glpiIpAddresses,
        createdAt, updatedAt
      FROM devices
    `);
    
    // Remove a tabela original
    db.exec("DROP TABLE devices");
    
    // Renomeia a temporária
    db.exec("ALTER TABLE devices_temp RENAME TO devices");
    
    console.log("   ✅ Coluna removida");
  } else {
    console.log("   ✅ Coluna já não existe");
  }
} catch (e) {
  console.log("   ⚠️  Erro ao remover coluna:", e.message);
}

// 3. Executa VACUUM para compactar o banco
console.log("\n3. Executando VACUUM para compactar o banco...");
try {
  db.exec("VACUUM");
  console.log("   ✅ Banco compactado");
} catch (e) {
  console.log("   ⚠️  Erro ao compactar:", e.message);
}

// 4. Verifica o tamanho final
const stats = fs.statSync("data/snmpwatch.sqlite");
const sizeInGB = (stats.size / (1024 ** 3)).toFixed(2);
console.log("\n4. Tamanho final do banco:", sizeInGB, "GB");

// 5. Conta registros
console.log("\n5. Registros nas tabelas principais:");
const deviceCount = db.prepare("SELECT COUNT(*) as count FROM devices").get();
console.log("   devices:", deviceCount.count.toLocaleString());

const metricsCount = db.prepare("SELECT COUNT(*) as count FROM deviceMetrics").get();
console.log("   deviceMetrics:", metricsCount.count.toLocaleString());

const alertsCount = db.prepare("SELECT COUNT(*) as count FROM alerts").get();
console.log("   alerts:", alertsCount.count.toLocaleString());

db.close();

console.log("\n" + "=".repeat(80));
console.log("✅ LIMPEZA CONCLUÍDA!");
console.log("=".repeat(80));