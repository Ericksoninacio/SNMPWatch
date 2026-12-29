import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  console.log("🔍 Verificando a escala do Diego...\n");

  // Busca o ID do Diego
  const diego = db.prepare(`
    SELECT id, name, username, shiftId 
    FROM users 
    WHERE name = 'Diego'
  `).get() as { id: number; name: string; username: string; shiftId: number | null } | undefined;

  if (!diego) {
    console.error("❌ Usuário Diego não encontrado!");
    process.exit(1);
  }

  console.log(`✅ Diego encontrado (ID: ${diego.id})\n`);

  // Busca o turno do Diego
  const diegoShift = diego.shiftId 
    ? db.prepare(`SELECT * FROM workShifts WHERE id = ?`).get(diego.shiftId)
    : null;

  console.log("📋 Turno do Diego:");
  if (diegoShift) {
    const hours = diegoShift.startTime && diegoShift.endTime 
      ? `${diegoShift.startTime} - ${diegoShift.endTime}`
      : "Variável";
    console.log(`   ${diegoShift.name} (${hours})`);
  } else {
    console.log("   Sem turno atribuído");
  }
  console.log();

  // Busca os dias de folga/home office do Diego
  const diegoDays = db.prepare(`
    SELECT weekday, status 
    FROM userShiftDays 
    WHERE userId = ?
    ORDER BY weekday
  `).all(diego.id) as Array<{ weekday: number; status: string }>;

  const weekdayNames = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
  
  console.log("📅 Grade semanal do Diego:");
  if (diegoDays.length === 0) {
    console.log("   (Sem exceções - segue padrão 5x2)");
  } else {
    diegoDays.forEach(day => {
      const statusLabel = day.status === "work" ? "Trabalha" : 
                          day.status === "home" ? "Home Office" : "Folga";
      console.log(`   ${weekdayNames[day.weekday]}: ${statusLabel}`);
    });
  }
  console.log();

  // Busca as coberturas do Diego
  const coverages = db.prepare(`
    SELECT 
      sc.weekday,
      sc.coverageType,
      u.name as coveredName
    FROM shiftCoverages sc
    JOIN users u ON sc.coveredUserId = u.id
    WHERE sc.coverUserId = ?
    ORDER BY sc.weekday
  `).all(diego.id) as Array<{
    weekday: number;
    coverageType: string;
    coveredName: string;
  }>;

  console.log("🔄 Coberturas do Diego:");
  if (coverages.length === 0) {
    console.log("   Nenhuma cobertura cadastrada");
  } else {
    coverages.forEach(cov => {
      const typeLabel = cov.coverageType === "replace" ? "Substitui" : "Acompanha";
      console.log(`   ${weekdayNames[cov.weekday]}: ${typeLabel} ${cov.coveredName}`);
    });
  }
  console.log();

  // Simula a escala de cada dia da semana
  console.log("📊 Escala semanal completa do Diego:\n");
  
  for (let weekday = 0; weekday <= 6; weekday++) {
    const coverage = coverages.find(c => c.weekday === weekday);
    const dayOverride = diegoDays.find(d => d.weekday === weekday);
    
    let status: string;
    let description: string;
    
    if (coverage) {
      if (coverage.coverageType === "replace") {
        status = "🏢 PRESENCIAL";
        description = `Substituindo ${coverage.coveredName}`;
      } else {
        status = "🏠 HOME OFFICE";
        description = `Acompanhando ${coverage.coveredName}`;
      }
    } else if (dayOverride) {
      if (dayOverride.status === "home") {
        status = "🏠 HOME OFFICE";
        description = "Configurado na grade semanal";
      } else if (dayOverride.status === "off") {
        status = "😴 FOLGA";
        description = "Configurado na grade semanal";
      } else {
        status = "🏢 PRESENCIAL";
        description = "Configurado na grade semanal";
      }
    } else {
      // Padrão 5x2
      if (weekday >= 1 && weekday <= 5) {
        status = "🏢 PRESENCIAL";
        description = "Padrão 5x2";
      } else {
        status = "😴 FOLGA";
        description = "Padrão 5x2";
      }
    }
    
    console.log(`   ${weekdayNames[weekday].padEnd(15)} ${status.padEnd(15)} ${description}`);
  }

  console.log("\n✅ Verificação concluída!");

} catch (error) {
  console.error("Erro ao verificar escala:", error);
  process.exit(1);
} finally {
  db.close();
}
