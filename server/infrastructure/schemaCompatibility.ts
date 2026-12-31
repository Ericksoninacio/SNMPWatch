import { sql, type SQL } from "drizzle-orm";

type Database = {
  all<T = unknown>(query: SQL): T[];
  run(query: SQL): unknown;
};

/**
 * Corrige bancos criados por versões antigas do projeto que aplicaram a
 * migration 0028 antes da coluna `coverageType` existir. A migration foi
 * corrigida para bancos novos, mas instalações já existentes não têm a coluna
 * (e o migrator não reaplica migrations antigas).
 */
export async function ensureSchemaCompatibility(db: Database) {
  const columns = db.all<{ name: string }>(
    sql`PRAGMA table_info("shiftCoverages")`
  );
  if (
    columns.length > 0 &&
    !columns.some(column => column.name === "coverageType")
  ) {
    db.run(
      sql`ALTER TABLE "shiftCoverages" ADD COLUMN "coverageType" TEXT NOT NULL DEFAULT 'replace'`
    );
  }
}
