import * as net from "node:net";

const DEVICE_IP = "172.15.5.15";
const SNMP_PORT = 161;
const COMMUNITY = "zabbix";

console.log("🔍 Testando conectividade SNMP com", DEVICE_IP, "...\n");

// Teste 1: Ping ICMP (via TCP para verificar se o host está ativo)
async function testTCPConnection(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(5000);
    
    socket.on("connect", () => {
      console.log(`✅ Porta ${SNMP_PORT} TCP acessível (mas SNMP usa UDP)`);
      socket.destroy();
      resolve(true);
    });
    
    socket.on("timeout", () => {
      console.log(`⚠️  Timeout ao conectar na porta ${SNMP_PORT} TCP`);
      socket.destroy();
      resolve(false);
    });
    
    socket.on("error", (err) => {
      console.log(`❌ Erro de conexão TCP: ${err.message}`);
      socket.destroy();
      resolve(false);
    });
    
    socket.connect(SNMP_PORT, DEVICE_IP);
  });
}

// Teste 2: SNMP Query usando net-snmp (se disponível)
async function testSNMPQuery(): Promise<void> {
  const { exec } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execAsync = promisify(exec);
  
  try {
    // Tenta usar snmpwalk se disponível
    console.log("📡 Tentando consulta SNMP (snmpwalk)...");
    const { stdout, stderr } = await execAsync(
      `snmpwalk -v 2c -c ${COMMUNITY} ${DEVICE_IP} 1.0.0.1`,
      { timeout: 10000 }
    );
    
    if (stdout) {
      console.log("✅ SNMP respondeu!");
      console.log("Primeiras linhas da resposta:");
      console.log(stdout.split("\n").slice(0, 5).join("\n"));
    }
  } catch (error: any) {
    console.log(`❌ Erro no snmpwalk: ${error.message}`);
    if (error.code === "ENOENT") {
      console.log("   Dica: net-snmp não está instalado. Instale com: choco install netsnp");
    }
  }
}

// Teste 3: Verificar no banco de dados
async function checkDatabase(): Promise<void> {
  const Database = (await import("better-sqlite3")).default;
  const { existsSync } = await import("node:fs");
  
  const dbPath = process.env.SQLITE_DATABASE_PATH || "./data/snmpwatch.sqlite";
  
  if (!existsSync(dbPath)) {
    console.log("⚠️  Banco de dados não encontrado");
    return;
  }
  
  const db = new Database(dbPath);
  
  try {
    const device = db.prepare(`
      SELECT id, name, ipAddress, lastReachableAt, lastError
      FROM devices 
      WHERE ipAddress = ?
    `).get(DEVICE_IP) as {
      id: number;
      name: string;
      ipAddress: string;
      lastReachableAt: number | null;
      lastError: string | null;
    } | undefined;
    
    if (device) {
      console.log("\n📋 Equipamento no banco de dados:");
      console.log(`   ID: ${device.id}`);
      console.log(`   Nome: ${device.name}`);
      console.log(`   IP: ${device.ipAddress}`);
      
      if (device.lastReachableAt) {
        const lastSeen = new Date(device.lastReachableAt);
        console.log(`   Última vez visto: ${lastSeen.toLocaleString("pt-BR")}`);
      } else {
        console.log(`   Última vez visto: Nunca`);
      }
      
      if (device.lastError) {
        console.log(`   Último erro: ${device.lastError}`);
      }
    } else {
      console.log("\n❌ Equipamento não encontrado no banco de dados");
    }
    
    // Verifica perfis SNMP
    const profiles = db.prepare(`
      SELECT key, community FROM snmpProfiles
    `).all() as Array<{ key: string; community: string }>;
    
    console.log("\n⚙️  Perfis SNMP configurados:");
    profiles.forEach(profile => {
      console.log(`   ${profile.key}: community="${profile.community}"`);
    });
    
  } finally {
    db.close();
  }
}

// Executa todos os testes
async function main() {
  console.log("=" .repeat(60));
  console.log("DIAGNÓSTICO DE CONECTIVIDADE SNMP");
  console.log("=" .repeat(60));
  console.log();
  
  // Teste 1: Conexão TCP
  await testTCPConnection();
  
  // Teste 2: Consulta SNMP
  await testSNMPQuery();
  
  // Teste 3: Verificar no banco
  await checkDatabase();
  
  console.log("\n" + "=" .repeat(60));
  console.log("DIAGNÓSTICO CONCLUÍDO");
  console.log("=" .repeat(60));
  console.log();
  console.log("💡 Possíveis causas do problema:");
  console.log("   1. SNMP não está habilitado no switch");
  console.log("   2. Community string incorreta (esperado: 'zabbix')");
  console.log("   3. Firewall bloqueando UDP 161");
  console.log("   4. Switch offline ou inacessível");
  console.log("   5. ACL bloqueando SNMP no switch");
  console.log();
  console.log("🔧 Ações recomendadas:");
  console.log("   1. Acessar o switch via console/SSH");
  console.log("   2. Verificar se SNMP está habilitado: show snmp");
  console.log("   3. Verificar community string: show running-config | include snmp");
  console.log("   4. Testar conectividade: ping 172.15.5.15");
}

main().catch(console.error);
