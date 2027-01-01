// Diagnostica por que a sincronização retorna 0 computadores
const fs = require("node:fs");
const crypto = require("node:crypto");
const Database = require("better-sqlite3");

if (fs.existsSync(".env")) {
  fs.readFileSync(".env", "utf8")
    .split("\n")
    .forEach((line) => {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (m) process.env[m[1]] = m[2];
    });
}

function getKey() {
  return crypto
    .createHash("sha256")
    .update(process.env.SNMPWATCH_SMTP_ENCRYPTION_KEY || "snmpwatch-development-key")
    .digest();
}

function decrypt(value) {
  const parts = value.split(":");
  const isLegacy = parts[0] === "snmpwatch" && parts[1] === "v1";
  const offset = isLegacy ? 2 : 1;
  const iv = Buffer.from(parts[offset], "base64url");
  const tag = Buffer.from(parts[offset + 1], "base64url");
  const enc = Buffer.from(parts[offset + 2], "base64url");
  const d = crypto.createDecipheriv("aes-256-gcm", getKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

async function main() {
  const db = new Database("data/snmpwatch.sqlite", { readonly: true });

  console.log("=".repeat(80));
  console.log("DIAGNOSTICO DA SINCRONIZACAO GLPI");
  console.log("=".repeat(80));

  // 1. Verifica configurações
  console.log("\n1. CONFIGURAÇÕES GLPI:");
  const settings = db.prepare("SELECT * FROM glpiSettings LIMIT 1").get();
  if (!settings) {
    console.log("   ❌ Nenhuma configuração GLPI encontrada!");
    return;
  }
  console.log("   Base URL:", settings.baseUrl);
  console.log("   Enabled:", settings.enabled === 1 ? "Sim" : "Não");
  console.log("   Sync interval:", settings.syncIntervalMinutes, "minutos");
  console.log("   Última sincronização:", settings.lastSyncAt);
  console.log("   Último erro:", settings.lastError || "(nenhum)");
  console.log("   Tem App Token:", !!settings.appTokenEncrypted);
  console.log("   Tem User Token:", !!settings.userTokenEncrypted);

  // 2. Testa conexão com GLPI
  console.log("\n2. TESTE DE CONEXÃO COM GLPI:");
  try {
    const baseUrl = settings.baseUrl.replace(/\/+$/, "");
    const appToken = decrypt(settings.appTokenEncrypted);
    const userToken = decrypt(settings.userTokenEncrypted);

    const initRes = await fetch(baseUrl + "/initSession", {
      method: "POST",
      headers: {
        "App-Token": appToken,
        Authorization: "user_token " + userToken,
      },
    });

    if (!initRes.ok) {
      console.log("   ❌ Falha ao iniciar sessão:", initRes.status, await initRes.text());
      return;
    }

    const { session_token } = await initRes.json();
    console.log("   ✅ Sessão iniciada com sucesso");

    const H = { "App-Token": appToken, "Session-Token": session_token };

    // 3. Lista computadores
    console.log("\n3. LISTA DE COMPUTADORES:");
    const compRes = await fetch(baseUrl + "/Computer?range=0-9999&expand_dropdowns=true", { headers: H });
    if (!compRes.ok) {
      console.log("   ❌ Falha ao listar computadores:", compRes.status, await compRes.text());
      return;
    }

    const compData = await compRes.json();
    const computers = Array.isArray(compData) ? compData : compData.data || [];
    console.log("   ✅ Computadores retornados:", computers.length);

    if (computers.length > 0) {
      console.log("   Primeiros 3:");
      computers.slice(0, 3).forEach((c, i) => {
        console.log(`     ${i + 1}. ID=${c.id} Nome="${c.name}"`);
      });
    }

    // 4. Verifica dados no banco
    console.log("\n4. DADOS NO BANCO:");
    const deviceCount = db.prepare("SELECT COUNT(*) as count FROM devices WHERE source = 'glpi'").get();
    console.log("   Computadores GLPI no banco:", deviceCount.count);

    const recentSync = db.prepare("SELECT * FROM devices WHERE source = 'glpi' ORDER BY updatedAt DESC LIMIT 3").all();
    if (recentSync.length > 0) {
      console.log("   Últimos sincronizados:");
      recentSync.forEach((d, i) => {
        const updatedAt = new Date(d.updatedAt).toISOString();
        console.log(`     ${i + 1}. ${d.name} (GLPI ID: ${d.glpiId}) - Atualizado: ${updatedAt}`);
      });
    }

    // 5. Verifica se há erros recentes
    console.log("\n5. VERIFICANDO ERROS RECENTES:");
    const lastError = settings.lastError;
    if (lastError) {
      console.log("   ❌ Último erro:", lastError);
    } else {
      console.log("   ✅ Nenhum erro recente");
    }

    // 6. Testa busca de um computador específico
    console.log("\n6. TESTE DE BUSCA DE COMPUTADOR ESPECÍFICO:");
    if (computers.length > 0) {
      const firstComp = computers[0];
      console.log("   Testando computador:", firstComp.name, "(ID:", firstComp.id, ")");

      // Testa sub-recursos
      const subResources = [
        { name: "IPNetwork", path: `/Computer/${firstComp.id}/IPNetwork?range=0-4` },
        { name: "OperatingSystem", path: `/Computer/${firstComp.id}/OperatingSystem?range=0-4` },
        { name: "Domain", path: `/Computer/${firstComp.id}/Domain?range=0-4` },
        { name: "User", path: `/Computer/${firstComp.id}/User?range=0-4` },
        { name: "Software", path: `/Computer/${firstComp.id}/Software?range=0-4` },
        { name: "NetworkPort", path: `/Computer/${firstComp.id}/NetworkPort?range=0-4` },
      ];

      for (const sub of subResources) {
        try {
          const res = await fetch(baseUrl + sub.path, { headers: H });
          const data = await res.json();
          const list = Array.isArray(data) ? data : data.data || [];
          console.log(`   ✅ ${sub.name}: ${list.length} itens`);
        } catch (e) {
          console.log(`   ❌ ${sub.name}: erro - ${e.message}`);
        }
      }
    }

    // Encerra sessão
    await fetch(baseUrl + "/killSession", { method: "POST", headers: H }).catch(() => {});
  } catch (e) {
    console.log("   ❌ Erro ao testar conexão:", e.message);
  }

  console.log("\n" + "=".repeat(80));
  console.log("CONCLUSÃO:");
  console.log("=".repeat(80));
  console.log("Se a sincronização retorna 0 computadores, pode ser:");
  console.log("1. Configuração desabilitada (enabled = 0)");
  console.log("2. Erro de conexão com GLPI");
  console.log("3. Erro ao buscar sub-recursos");
  console.log("4. Erro ao salvar no banco de dados");
  console.log("\nVerifique os logs do servidor para mais detalhes.");

  db.close();
}

main().catch((e) => console.error("Erro:", e.message));