import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  // Verifica se a coluna já existe
  const tableInfo = db.prepare("PRAGMA table_info(shiftCoverages)").all() as Array<{
    name: string;
  }>;
  
  const hasCoverageType = tableInfo.some(col => col.name === "coverageType");
  
  if (hasCoverageType) {
    console.log("✓ Coluna coverageType já existe na tabela shiftCoverages");
  } else {
    // Adiciona a coluna
    db.prepare(`
      ALTER TABLE shiftCoverages 
      ADD COLUMN coverageType TEXT NOT NULL DEFAULT 'replace'
    `).run();
    
    console.log("✓ Coluna coverageType adicionada com sucesso");
    console.log("  - Tipo: TEXT");
    console.log("  - Valor padrão: 'replace'");
    console.log("  - Valores permitidos: 'replace' | 'accompany'");
  }
} catch (error) {
  console.error("Erro ao executar migração:", error);
  process.exit(1);
} finally {
  db.close();
}
