import { afterEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { ensureSchemaCompatibility } from "./infrastructure/schemaCompatibility";

const tempDirs: string[] = [];

function createFreshDatabase() {
  const dir = mkdtempSync(join(tmpdir(), "snmpwatch-migrations-test-"));
  tempDirs.push(dir);
  const sqlite = new Database(join(dir, "snmpwatch.sqlite"));
  const db = drizzle(sqlite);
  migrate(db, {
    migrationsFolder: resolve(process.cwd(), "drizzle-sqlite"),
  });
  return { sqlite, db };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("migrations de um banco novo", () => {
  it("cria as tabelas e colunas usadas pelo schema atual", async () => {
    const { sqlite, db } = createFreshDatabase();

    const shiftCoverageColumns = sqlite
      .prepare(`PRAGMA table_info("shiftCoverages")`)
      .all()
      .map(column => (column as { name: string }).name);
    const whatsappParticipants = sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'conversation_participants'"
      )
      .get();

    expect(shiftCoverageColumns).toContain("coverageType");
    expect(whatsappParticipants).toBeDefined();

    sqlite.close();
  });

  it("completa bancos antigos sem a coluna coverageType", async () => {
    const { sqlite, db } = createFreshDatabase();
    // Simula um banco criado pela migration 0028 antiga.
    sqlite.exec(`DROP TABLE "shiftCoverages"`);
    sqlite.exec(`
      CREATE TABLE "shiftCoverages" (
        "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
        "coverUserId" integer NOT NULL,
        "coveredUserId" integer NOT NULL,
        "weekday" integer NOT NULL,
        "createdAt" integer DEFAULT (unixepoch() * 1000) NOT NULL
      )
    `);

    await ensureSchemaCompatibility(db);

    const columns = sqlite
      .prepare(`PRAGMA table_info("shiftCoverages")`)
      .all()
      .map(column => (column as { name: string }).name);
    expect(columns).toContain("coverageType");

    sqlite.close();
  });
});
