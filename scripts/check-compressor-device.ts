import Database from "better-sqlite3";
import { existsSync } from "node:fs";

const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";

if (!existsSync(dbPath)) {
  console.error("Database not found at", dbPath);
  process.exit(1);
}

const db = new Database(dbPath);

try {
  console.log("🔍 Verificando equipamento COMPRESSOR (172.15.5.15)...\n");

  // Busca o equipamento
  const devices = db.prepare(`
    SELECT 
      id, 
      name, 
      ipAddress, 
      deviceType, 
      glpiId,
      lastReachableAt,
      lastError,
      createdAt,
      updatedAt
    FROM devices 
    WHERE ipAddress = '172.15.5.15' 
       OR name LIKE '%COMPRESSOR%'
       OR name LIKE '%SW-COMPRESSOR%'
  `).all() as Array<{
    id: number;
    name: string;
    ipAddress: string;
    deviceType: string;
    glpiId: number | null;
    lastReachableAt: string | null;
    lastError: string | null;
    createdAt: string;
    updatedAt: string;
  }>;

  if (devices.length === 0) {
    console.log("❌ Equipamento não encontrado no banco de dados!");
    process.exit(1);
  }

  devices.forEach(device => {
    console.log("📋 Equipamento encontrado:");
    console.log(`   ID: ${device.id}`);
    console.log(`   Nome: ${device.name}`);
    console.log(`   IP: ${device.ipAddress}`);
    console.log(`   Tipo: ${device.deviceType}`);
    console.log(`   GLPI ID: ${device.glpiId || 'N/A'}`);
    console.log(`   Última reachable: ${device.lastReachableAt || 'Nunca'}`);
    console.log(`   Último erro: ${device.lastError || 'Nenhum'}`);
    console.log(`   Criado em: ${device.createdAt}`);
    console.log(`   Atualizado em: ${device.updatedAt}`);
    console.log();
  });

  // Busca as últimas métricas coletadas
  const metrics = db.prepare(`
    SELECT 
      dm.collectedAt,
      dm.cpuUsage,
      dm.memoryUsage,
      dm.diskUsage,
      dm.temperature,
      dm.uptime
    FROM deviceMetrics dm
    WHERE dm.deviceId = ?
    ORDER BY dm.collectedAt DESC
    LIMIT 10
  `).all(devices[0].id) as Array<{
    collectedAt: string;
    cpuUsage: number | null;
    memoryUsage: number | null;
    diskUsage: number | null;
    temperature: number | null;
    uptime: string | null;
  }>;

  console.log("📊 Últimas métricas coletadas:");
  if (metrics.length === 0) {
    console.log("   Nenhuma métrica coletada ainda");
  } else {
    metrics.forEach(metric => {
      console.log(`   ${metric.collectedAt}:`);
      console.log(`      CPU: ${metric.cpuUsage ?? 'N/A'}%`);
      console.log(`      Memória: ${metric.memoryUsage ?? 'N/A'}%`);
      console.log(`      Disco: ${metric.diskUsage ?? 'N/A'}%`);
      console.log(`      Temperatura: ${metric.temperature ?? 'N/A'}°C`);
      console.log(`      Uptime: ${metric.uptime ?? 'N/A'}`);
    });
  }
  console.log();

  // Busca os alertas ativos
  const alerts = db.prepare(`
    SELECT 
      a.id,
      a.severity,
      a.status,
      a.title,
      a.message,
      a.createdAt,
      a.resolvedAt
    FROM alerts a
    WHERE a.deviceId = ?
    ORDER BY a.createdAt DESC
    LIMIT 5
  `).all(devices[0].id) as Array<{
    id: number;
    severity: string;
    status: string;
    title: string;
    message: string;
    createdAt: string;
    resolvedAt: string | null;
  }>;

  console.log("🚨 Últimos alertas:");
  if (alerts.length === 0) {
    console.log("   Nenhum alerta registrado");
  } else {
    alerts.forEach(alert => {
      console.log(`   [${alert.status.toUpperCase()}] ${alert.severity} - ${alert.title}`);
      console.log(`      ${alert.message}`);
      console.log(`      Criado: ${alert.createdAt}`);
      if (alert.resolvedAt) {
        console.log(`      Resolvido: ${alert.resolvedAt}`);
      }
      console.log();
    });
  }

  // Verifica configurações SNMP
  const profiles = db.prepare(`
    SELECT * FROM snmpProfiles
  `).all() as Array<Record<string, unknown>>;

  console.log("⚙️  Perfis SNMP configurados:");
  profiles.forEach(profile => {
    console.log(`   ${profile.key}: community=${profile.community}`);
  });

} catch (error) {
  console.error("❌ Erro ao verificar equipamento:", error);
  process.exit(1);
} finally {
  db.close();
}
