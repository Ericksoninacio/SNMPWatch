/**
 * Script para limpar alertas órfãos de equipamentos que estão online
 * mas ainda têm alertas críticos abertos.
 * 
 * Uso: npx tsx scripts/fix-orphaned-alerts.ts
 */

import { closeDb, getDb } from "../server/infrastructure/repositories/core";
import { listDevices } from "../server/infrastructure/repositories/devices";

import { alerts } from "../drizzle/schema";
import { eq, and, inArray } from "drizzle-orm";

async function fixOrphanedAlerts() {
  console.log("🔍 Buscando equipamentos online com alertas abertos...");
  
  const db = await getDb();
  if (!db) {
    console.error("❌ Banco de dados não disponível");
    process.exit(1);
  }

  // Buscar todos os dispositivos
  const devices = await listDevices();
  const onlineDevices = devices.filter(d => d.status === "online");
  
  console.log(`📊 Total de equipamentos: ${devices.length}`);
  console.log(`🟢 Equipamentos online: ${onlineDevices.length}`);

  let fixedCount = 0;

  for (const device of onlineDevices) {
    // Buscar alertas abertos para este dispositivo
    const openAlerts = await db
      .select()
      .from(alerts)
      .where(
        and(
          eq(alerts.deviceId, device.id),
          inArray(alerts.status, ["open", "acknowledged"])
        )
      );

    if (openAlerts.length > 0) {
      console.log(`\n⚠️  ${device.name} (${device.ipAddress}) está online mas tem ${openAlerts.length} alerta(s) aberto(s):`);
      
      for (const alert of openAlerts) {
        console.log(`   - ${alert.type}: ${alert.description}`);
        console.log(`     Aberto desde: ${alert.openedAt}`);
        console.log(`     Última ocorrência: ${alert.lastSeenAt}`);
      }

      // Resolver todos os alertas abertos
      const now = new Date();
      await db
        .update(alerts)
        .set({ 
          status: "resolved", 
          resolvedAt: now,
          lastSeenAt: now 
        })
        .where(
          and(
            eq(alerts.deviceId, device.id),
            inArray(alerts.status, ["open", "acknowledged"])
          )
        );

      console.log(`   ✅ ${openAlerts.length} alerta(s) resolvido(s)`);
      fixedCount += openAlerts.length;
    }
  }

  console.log(`\n✨ Total de alertas resolvidos: ${fixedCount}`);
  
  closeDb();
}

fixOrphanedAlerts()
  .then(() => {
    console.log("✅ Script concluído com sucesso");
    process.exit(0);
  })
  .catch(error => {
    console.error("❌ Erro ao executar script:", error);
    process.exit(1);
  });