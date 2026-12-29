import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import * as path from "node:path";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("❌ Banco de dados não encontrado em:", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  console.log("🔍 Verificando configuração do sistema de backup...\n");

  // Verifica se as colunas existem
  const columns = db.prepare(`
    PRAGMA table_info(devices)
  `).all() as Array<{ name: string; type: string }>;

  const columnNames = columns.map(col => col.name);
  const requiredColumns = [
    "sshUsername",
    "sshPasswordEncrypted",
    "backupIntervalMinutes",
    "lastBackupAt",
    "lastBackupPath",
  ];

  console.log("📋 Verificando colunas da tabela devices:");
  let allColumnsExist = true;
  
  for (const col of requiredColumns) {
    const exists = columnNames.includes(col);
    const status = exists ? "✅" : "❌";
    console.log(`   ${status} ${col}`);
    if (!exists) allColumnsExist = false;
  }

  if (!allColumnsExist) {
    console.log("\n⚠️  Algumas colunas não existem. Execute a migração:");
    console.log("   npx tsx scripts/add-backup-columns.ts");
    process.exit(1);
  }

  // Lista os switches (dispositivos do tipo network)
  const switches = db.prepare(`
    SELECT 
      id, 
      name, 
      ipAddress,
      sshUsername,
      backupIntervalMinutes,
      lastBackupAt,
      lastBackupPath
    FROM devices 
    WHERE deviceType = 'network'
    ORDER BY name
  `).all() as Array<{
    id: number;
    name: string;
    ipAddress: string;
    sshUsername: string | null;
    backupIntervalMinutes: number | null;
    lastBackupAt: number | null;
    lastBackupPath: string | null;
  }>;

  console.log(`\n📡 Switches cadastrados: ${switches.length}`);

  if (switches.length === 0) {
    console.log("   Nenhum switch cadastrado");
  } else {
    switches.forEach(sw => {
      console.log(`\n   📌 ${sw.name} (${sw.ipAddress})`);
      console.log(`      ID: ${sw.id}`);
      console.log(`      SSH Username: ${sw.sshUsername || "Não configurado"}`);
      console.log(`      Intervalo: ${sw.backupIntervalMinutes || 0} minutos`);
      
      if (sw.lastBackupAt) {
        const lastBackup = new Date(sw.lastBackupAt);
        console.log(`      Último backup: ${lastBackup.toLocaleString("pt-BR")}`);
      } else {
        console.log(`      Último backup: Nunca`);
      }
      
      if (sw.lastBackupPath) {
        console.log(`      Arquivo: ${sw.lastBackupPath}`);
      }
    });
  }

  // Verifica se a pasta de backup existe
  const backupDir = path.join(process.cwd(), "backup");
  const backupDirExists = existsSync(backupDir);
  
  console.log(`\n📁 Pasta de backup: ${backupDirExists ? "✅ Existe" : "⚠️  Não existe (será criada automaticamente)"}`);

  if (backupDirExists) {
    const fs = require("node:fs");
    const folders = fs.readdirSync(backupDir, { withFileTypes: true })
      .filter((dirent: any) => dirent.isDirectory())
      .map((dirent: any) => dirent.name);
    
    if (folders.length > 0) {
      console.log(`   Subpastas de backup: ${folders.length}`);
      folders.forEach((folder: string) => {
        const files = fs.readdirSync(path.join(backupDir, folder));
        console.log(`      📂 ${folder} (${files.length} arquivos)`);
      });
    }
  }

  // Estatísticas
  const stats = db.prepare(`
    SELECT 
      COUNT(*) as total,
      SUM(CASE WHEN sshUsername IS NOT NULL THEN 1 ELSE 0 END) as withCredentials,
      SUM(CASE WHEN backupIntervalMinutes > 0 THEN 1 ELSE 0 END) as withBackupEnabled,
      SUM(CASE WHEN lastBackupAt IS NOT NULL THEN 1 ELSE 0 END) as withBackupDone
    FROM devices 
    WHERE deviceType = 'network'
  `).get() as {
    total: number;
    withCredentials: number;
    withBackupEnabled: number;
    withBackupDone: number;
  };

  console.log("\n📊 Estatísticas:");
  console.log(`   Total de switches: ${stats.total}`);
  console.log(`   Com credenciais SSH: ${stats.withCredentials}`);
  console.log(`   Com backup habilitado: ${stats.withBackupEnabled}`);
  console.log(`   Já fizeram backup: ${stats.withBackupDone}`);

  console.log("\n✅ Verificação concluída!");

} catch (error) {
  console.error("❌ Erro ao verificar configuração:", error);
  process.exit(1);
} finally {
  db.close();
}
