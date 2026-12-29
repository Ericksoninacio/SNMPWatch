import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  console.log("🔍 Verificando todas as coberturas cadastradas...\n");
  
  // Lista todas as coberturas
  const coverages = db.prepare(`
    SELECT 
      sc.id,
      sc.coverUserId,
      sc.coveredUserId,
      sc.weekday,
      sc.coverageType,
      u1.name as coverName,
      u2.name as coveredName
    FROM shiftCoverages sc
    JOIN users u1 ON sc.coverUserId = u1.id
    JOIN users u2 ON sc.coveredUserId = u2.id
    ORDER BY sc.weekday, sc.id
  `).all() as Array<{
    id: number;
    coverUserId: number;
    coveredUserId: number;
    weekday: number;
    coverageType: string;
    coverName: string;
    coveredName: string;
  }>;

  if (coverages.length === 0) {
    console.log("Nenhuma cobertura cadastrada.");
  } else {
    const weekdayNames = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
    
    console.log("📋 Coberturas atuais:\n");
    coverages.forEach(cov => {
      const typeLabel = cov.coverageType === "replace" ? "Substitui" : "Acompanha";
      console.log(`  ID ${cov.id}: ${weekdayNames[cov.weekday]} - ${cov.coverName} ${typeLabel} ${cov.coveredName}`);
      console.log(`    Tipo no banco: ${cov.coverageType}`);
    });
  }

  // Verifica se há coberturas sem tipo definido (NULL)
  const nullTypes = db.prepare(`
    SELECT COUNT(*) as count FROM shiftCoverages WHERE coverageType IS NULL
  `).get() as { count: number };

  if (nullTypes.count > 0) {
    console.log(`\n⚠️  Encontradas ${nullTypes.count} coberturas sem tipo definido.`);
    console.log("   Atualizando para 'replace'...\n");
    
    db.prepare(`
      UPDATE shiftCoverages SET coverageType = 'replace' WHERE coverageType IS NULL
    `).run();
    
    console.log("✓ Todas as coberturas sem tipo foram atualizadas para 'replace'\n");
  }

  console.log("✅ Verificação concluída!");

} catch (error) {
  console.error("Erro ao verificar coberturas:", error);
  process.exit(1);
} finally {
  db.close();
}
