import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  console.log("🔍 Adicionando colunas de agendamento de backup...\n");

  const columns = db.prepare(`PRAGMA table_info(devices)`).all() as Array<{ name: string }>;
  const columnNames = new Set(columns.map(col => col.name));

  const newColumns: Array<{ name: string; ddl: string }> = [
    { name: "backupAutoEnabled", ddl: "ALTER TABLE devices ADD COLUMN backupAutoEnabled INTEGER DEFAULT 0" },
    { name: "backupFrequency", ddl: "ALTER TABLE devices ADD COLUMN backupFrequency TEXT DEFAULT 'daily'" },
    { name: "backupHourlyInterval", ddl: "ALTER TABLE devices ADD COLUMN backupHourlyInterval INTEGER DEFAULT 24" },
    { name: "backupScheduleTime", ddl: "ALTER TABLE devices ADD COLUMN backupScheduleTime TEXT DEFAULT '02:00'" },
    { name: "backupWeeklyWeekday", ddl: "ALTER TABLE devices ADD COLUMN backupWeeklyWeekday INTEGER DEFAULT 1" },
    { name: "backupRetentionCount", ddl: "ALTER TABLE devices ADD COLUMN backupRetentionCount INTEGER DEFAULT 10" },
    { name: "backupRetentionDays", ddl: "ALTER TABLE devices ADD COLUMN backupRetentionDays INTEGER DEFAULT 0" },
    { name: "lastBackupStatus", ddl: "ALTER TABLE devices ADD COLUMN lastBackupStatus TEXT" },
    { name: "lastBackupError", ddl: "ALTER TABLE devices ADD COLUMN lastBackupError TEXT" },
    { name: "nextBackupAt", ddl: "ALTER TABLE devices ADD COLUMN nextBackupAt INTEGER" },
  ];

  for (const col of newColumns) {
    if (!columnNames.has(col.name)) {
      db.prepare(col.ddl).run();
      console.log(`✅ Coluna ${col.name} adicionada`);
    } else {
      console.log(`✓ Coluna ${col.name} já existe`);
    }
  }

  // Preenche backupAutoEnabled = 1 para os switches que já têm backupIntervalMinutes > 0
  const result = db.prepare(`
    UPDATE devices SET backupAutoEnabled = 1 WHERE backupIntervalMinutes > 0 AND backupAutoEnabled = 0
  `).run();
  if (result.changes > 0) {
    console.log(`\n✓ ${result.changes} switch(es) migrado(s) para backup automático ativo`);
  }

  console.log("\n✅ Migração concluída com sucesso!");
} catch (error) {
  console.error("❌ Erro ao executar migração:", error);
  process.exit(1);
} finally {
  db.close();
}
