/**
 * Registra a migração 0036 (campos de detalhes do GLPI) como aplicada no
 * banco de produção. As colunas já existem (foram aplicadas manualmente via
 * script), mas o Drizzle nunca soube — por isso o migrator tentava
 * reaplicar e falhava com "duplicate column name".
 *
 * Uso: npx tsx registrar_migracao_0036.ts
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { getDb } from "./server/infrastructure/repositories/core";

async function main() {
  const db = await getDb();
  if (!db) throw new Error("Banco nao disponivel");

  // Confere que as colunas realmente existem (seguranca antes de registrar)
  const cols = db.all<{ name: string }>(
    sql`PRAGMA table_info("devices")`
  );
  const esperadas = [
    "glpiDateMod",
    "glpiLastInventoryUpdate",
    "glpiLastBoot",
    "glpiState",
    "glpiContact",
    "glpiUser",
    "glpiUuid",
    "glpiDateCreation",
    "glpiIsDynamic",
  ];
  const faltando = esperadas.filter(
    (c) => !cols.some((col) => col.name === c)
  );
  if (faltando.length > 0)
    throw new Error(
      `Colunas ausentes no banco, migração NAO pode ser registrada: ${faltando.join(", ")}`
    );

  // Ja registrada?
  const existente = db.all<{ hash: string }>(
    sql`SELECT hash FROM "__drizzle_migrations" WHERE hash = 'manual:0036_add_glpi_details_fields'`
  );
  if (existente.length > 0) {
    console.log("Migracao 0036 ja registrada. Nada a fazer.");
    return;
  }

  db.run(
    sql`INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES ('manual:0036_add_glpi_details_fields', 1798500000003)`
  );
  console.log("Migracao 0036 registrada como aplicada (manual:0036_add_glpi_details_fields).");
}

main().catch((e) => {
  console.error("Erro:", e instanceof Error ? e.message : e);
  process.exit(1);
});