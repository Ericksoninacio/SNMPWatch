import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  // Busca os IDs dos usuários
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

  // Atualiza a cobertura de quinta-feira para o tipo "accompany"
  const updateCoverage = db.prepare(`
    UPDATE shiftCoverages 
    SET coverageType = 'accompany'
    WHERE coverUserId = ? AND coveredUserId = ? AND weekday = ?
  `);

  const result = updateCoverage.run(diego.id, erickson.id, 4);

  if (result.changes > 0) {
    console.log("✓ Cobertura de quinta-feira atualizada para tipo 'Acompanha'");
  } else {
    console.log("⚠ Nenhuma cobertura encontrada para atualizar");
  }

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
