import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  console.log("🔍 Adicionando colunas de backup na tabela devices...\n");

  // Verifica se as colunas já existem
  const columns = db.prepare(`
    PRAGMA table_info(devices)
  `).all() as Array<{ name: string }>;

  const columnNames = columns.map(col => col.name);

  // Adiciona sshUsername se não existir
  if (!columnNames.includes("sshUsername")) {
    db.prepare(`
      ALTER TABLE devices ADD COLUMN sshUsername TEXT
    `).run();
    console.log("✅ Coluna sshUsername adicionada");
  } else {
    console.log("✓ Coluna sshUsername já existe");
  }

  // Adiciona sshPasswordEncrypted se não existir
  if (!columnNames.includes("sshPasswordEncrypted")) {
    db.prepare(`
      ALTER TABLE devices ADD COLUMN sshPasswordEncrypted TEXT
    `).run();
    console.log("✅ Coluna sshPasswordEncrypted adicionada");
  } else {
    console.log("✓ Coluna sshPasswordEncrypted já existe");
  }

  // Adiciona backupIntervalMinutes se não existir
  if (!columnNames.includes("backupIntervalMinutes")) {
    db.prepare(`
      ALTER TABLE devices ADD COLUMN backupIntervalMinutes INTEGER DEFAULT 0
    `).run();
    console.log("✅ Coluna backupIntervalMinutes adicionada");
  } else {
    console.log("✓ Coluna backupIntervalMinutes já existe");
  }

  // Adiciona lastBackupAt se não existir
  if (!columnNames.includes("lastBackupAt")) {
    db.prepare(`
      ALTER TABLE devices ADD COLUMN lastBackupAt INTEGER
    `).run();
    console.log("✅ Coluna lastBackupAt adicionada");
  } else {
    console.log("✓ Coluna lastBackupAt já existe");
  }

  // Adiciona lastBackupPath se não existir
  if (!columnNames.includes("lastBackupPath")) {
    db.prepare(`
      ALTER TABLE devices ADD COLUMN lastBackupPath TEXT
    `).run();
    console.log("✅ Coluna lastBackupPath adicionada");
  } else {
    console.log("✓ Coluna lastBackupPath já existe");
  }

  console.log("\n✅ Migração concluída com sucesso!");

  // Lista as colunas da tabela para verificação
  const finalColumns = db.prepare(`
    PRAGMA table_info(devices)
  `).all() as Array<{ name: string; type: string }>;

  console.log("\n📋 Colunas da tabela devices:");
  finalColumns.forEach(col => {
    if (col.name.includes("ssh") || col.name.includes("backup")) {
      console.log(`   ${col.name} (${col.type})`);
    }
  });

} catch (error) {
  console.error("❌ Erro ao executar migração:", error);
  process.exit(1);
} finally {
  db.close();
}
