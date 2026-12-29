import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  console.log("🔍 Verificando schema da tabela deviceMetrics...\n");

  const columns = db.prepare(`
    PRAGMA table_info(deviceMetrics)
  `).all() as Array<{
    cid: number;
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
    pk: number;
  }>;

  console.log("📋 Colunas da tabela deviceMetrics:");
  columns.forEach(col => {
    console.log(`   ${col.name} (${col.type})`);
  });

  // Busca algumas métricas do equipamento 266 (SW-COMPRESSOR)
  const metrics = db.prepare(`
    SELECT * FROM deviceMetrics 
    WHERE deviceId = 266
    ORDER BY timestamp DESC
    LIMIT 3
  `).all() as Array<Record<string, unknown>>;

  console.log("\n📊 Últimas métricas do SW-COMPRESSOR (ID 266):");
  if (metrics.length === 0) {
    console.log("   Nenhuma métrica encontrada");
  } else {
    metrics.forEach((metric, index) => {
      console.log(`\n   Métrica ${index + 1}:`);
      Object.entries(metric).forEach(([key, value]) => {
        if (value !== null && value !== undefined) {
          console.log(`      ${key}: ${value}`);
        }
      });
    });
  }

} catch (error) {
  console.error("❌ Erro:", error);
  process.exit(1);
} finally {
  db.close();
}
