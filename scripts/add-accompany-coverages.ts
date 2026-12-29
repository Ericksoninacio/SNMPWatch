import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  // Primeiro, vamos verificar os IDs dos usuários
  const users = db.prepare(`
    SELECT id, name, username 
    FROM users 
    WHERE name IN ('Diego', 'Erickson')
  `).all() as Array<{ id: number; name: string; username: string }>;

  if (users.length < 2) {
    console.error("Erro: Usuários Diego e Erickson não encontrados");
    process.exit(1);
  }

  const diego = users.find(u => u.name === "Diego");
  const erickson = users.find(u => u.name === "Erickson");

  if (!diego || !erickson) {
    console.error("Erro: Usuários Diego ou Erickson não encontrados");
    process.exit(1);
  }

  console.log(`Diego: ID ${diego.id}`);
  console.log(`Erickson: ID ${erickson.id}`);

  // Adiciona a regra de cobertura do tipo "accompany" para quinta-feira
  const insertCoverage = db.prepare(`
    INSERT INTO shiftCoverages (coverUserId, coveredUserId, weekday, coverageType)
    VALUES (?, ?, ?, ?)
  `);

  // Quinta-feira (weekday = 4)
  const existingThursday = db.prepare(`
    SELECT id FROM shiftCoverages 
    WHERE coverUserId = ? AND coveredUserId = ? AND weekday = ?
  `).get(diego.id, erickson.id, 4);

  if (!existingThursday) {
    insertCoverage.run(diego.id, erickson.id, 4, "accompany");
    console.log("✓ Cobertura adicionada: Quinta-feira - Diego acompanha Erickson");
  } else {
    console.log("⚠ Cobertura já existe: Quinta-feira - Diego acompanha Erickson");
  }

  // Configura os dias da semana do Diego:
  // - Sexta-feira (weekday = 5): Home office
  // - Sábado (weekday = 6): Folga
  // - Domingo (weekday = 0): Folga
  
  const insertOrUpdateDay = db.prepare(`
    INSERT INTO userShiftDays (userId, weekday, status)
    VALUES (?, ?, ?)
    ON CONFLICT(userId, weekday) 
    DO UPDATE SET status = excluded.status
  `);

  // Sexta-feira: Home office
  insertOrUpdateDay.run(diego.id, 5, "home");
  console.log("✓ Diego: Sexta-feira configurada como Home Office");

  // Sábado: Folga
  insertOrUpdateDay.run(diego.id, 6, "off");
  console.log("✓ Diego: Sábado configurado como Folga");

  // Domingo: Folga
  insertOrUpdateDay.run(diego.id, 0, "off");
  console.log("✓ Diego: Domingo configurado como Folga");

  console.log("\n✓ Migração concluída com sucesso!");
  
  // Lista todas as coberturas para verificação
  const coverages = db.prepare(`
    SELECT 
      sc.id,
      u1.name as coverName,
      u2.name as coveredName,
      sc.weekday,
      sc.coverageType
    FROM shiftCoverages sc
    JOIN users u1 ON sc.coverUserId = u1.id
    JOIN users u2 ON sc.coveredUserId = u2.id
    ORDER BY sc.weekday, sc.id
  `).all() as Array<{
    id: number;
    coverName: string;
    coveredName: string;
    weekday: number;
    coverageType: string;
  }>;

  console.log("\n📋 Todas as coberturas cadastradas:");
  const weekdayNames = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  
  coverages.forEach(cov => {
    const typeLabel = cov.coverageType === "replace" ? "Substitui" : "Acompanha";
    console.log(`  ${weekdayNames[cov.weekday]}: ${cov.coverName} ${typeLabel} ${cov.coveredName}`);
  });

} catch (error) {
  console.error("Erro ao executar migração:", error);
  process.exit(1);
} finally {
  db.close();
}
