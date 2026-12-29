import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  console.log("🔍 Adicionando cobertura de sexta-feira (Acompanha)...\n");

  // Busca os IDs dos usuários
  const users = db.prepare(`
    SELECT id, name, username 
    FROM users 
    WHERE name IN ('Diego', 'Erickson')
  `).all() as Array<{ id: number; name: string; username: string }>;

  if (users.length < 2) {
    console.error("❌ Erro: Usuários Diego e Erickson não encontrados");
    process.exit(1);
  }

  const diego = users.find(u => u.name === "Diego");
  const erickson = users.find(u => u.name === "Erickson");

  if (!diego || !erickson) {
    console.error("❌ Erro: Usuários Diego ou Erickson não encontrados");
    process.exit(1);
  }

  console.log(`Diego: ID ${diego.id}`);
  console.log(`Erickson: ID ${erickson.id}\n`);

  // Verifica se já existe cobertura de sexta-feira
  const existingFriday = db.prepare(`
    SELECT id, coverageType FROM shiftCoverages 
    WHERE coverUserId = ? AND coveredUserId = ? AND weekday = ?
  `).get(diego.id, erickson.id, 5) as { id: number; coverageType: string } | undefined;

  if (existingFriday) {
    // Atualiza para o tipo "accompany"
    db.prepare(`
      UPDATE shiftCoverages 
      SET coverageType = 'accompany'
      WHERE id = ?
    `).run(existingFriday.id);
    console.log("✓ Cobertura de sexta-feira atualizada para tipo 'Acompanha'");
  } else {
    // Insere nova cobertura
    db.prepare(`
      INSERT INTO shiftCoverages (coverUserId, coveredUserId, weekday, coverageType)
      VALUES (?, ?, ?, ?)
    `).run(diego.id, erickson.id, 5, "accompany");
    console.log("✓ Cobertura adicionada: Sexta-feira - Diego Acompanha Erickson");
  }

  // Remove a configuração de home office da sexta-feira do Diego
  // (pois agora ele vai acompanhar Erickson, que já define o comportamento)
  db.prepare(`
    DELETE FROM userShiftDays 
    WHERE userId = ? AND weekday = ?
  `).run(diego.id, 5);
  console.log("✓ Configuração de home office da sexta-feira removida do Diego");
  console.log("  (A cobertura 'Acompanha' já define que ele ficará em home office)");

  console.log("\n✅ Migração concluída com sucesso!\n");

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

  console.log("📋 Todas as coberturas cadastradas:");
  const weekdayNames = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  
  coverages.forEach(cov => {
    const typeLabel = cov.coverageType === "replace" ? "Substitui" : "Acompanha";
    console.log(`  ${weekdayNames[cov.weekday]}: ${cov.coverName} ${typeLabel} ${cov.coveredName}`);
  });

} catch (error) {
  console.error("❌ Erro ao executar migração:", error);
  process.exit(1);
} finally {
  db.close();
}
