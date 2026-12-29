import { Client } from "ssh2";

const IP = "172.15.5.7";
const USER = "admin";
const PASS = "SW@jmLink-2026@#@";

console.log(`🔍 Testando conexão SSH com ${IP}...\n`);

// Teste 1: Conexão básica com múltiplas tentativas
function testBasicConnection(): Promise<void> {
  return new Promise((resolve, reject) => {
    let attempt = 0;
    const maxAttempts = 3;

    function tryConnect() {
      attempt++;
      const conn = new Client();
      console.log(`Teste 1: Tentativa ${attempt}/${maxAttempts} (algoritmos padrão)...`);

      conn
        .on("ready", () => {
          console.log("✅ Conexão SSH estabelecida!");
          conn.end();
          resolve();
        })
        .on("error", (err) => {
          console.log(`❌ Erro: ${err.message}`);
          if (attempt < maxAttempts) {
            console.log("   Aguardando 3s antes de tentar novamente...");
            setTimeout(tryConnect, 3000);
          } else {
            reject(err);
          }
        })
        .connect({
          host: IP,
          port: 22,
          username: USER,
          password: PASS,
          readyTimeout: 10000,
          hostVerifier: () => true,
          tryKeyboard: true,
        });
    }

    tryConnect();
  });
}

// Teste 2: Com algoritmos antigos
function testOldAlgorithms(): Promise<void> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    console.log("\nTeste 2: Algoritmos antigos (diffie-hellman-group1-sha1)...");

    conn
      .on("ready", () => {
        console.log("✅ Conexão SSH estabelecida!");
        conn.end();
        resolve();
      })
      .on("error", (err) => {
        console.log(`❌ Erro: ${err.message}`);
        reject(err);
      })
      .connect({
        host: IP,
        port: 22,
        username: USER,
        password: PASS,
        readyTimeout: 10000,
        hostVerifier: () => true,
        algorithms: {
          kex: [
            "diffie-hellman-group14-sha1",
            "diffie-hellman-group1-sha1",
            "ecdh-sha2-nistp256",
          ],
          serverHostKey: ["ssh-rsa", "ssh-dss", "ecdsa-sha2-nistp256"],
          cipher: ["aes128-cbc", "aes256-cbc", "3des-cbc", "aes128-ctr"],
        },
      });
  });
}

// Teste 3: Com ssh-rsa apenas
function testSshRsaOnly(): Promise<void> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    console.log("\nTeste 3: Apenas ssh-rsa + diffie-hellman-group14-sha1...");

    conn
      .on("ready", () => {
        console.log("✅ Conexão SSH estabelecida!");
        conn.end();
        resolve();
      })
      .on("error", (err) => {
        console.log(`❌ Erro: ${err.message}`);
        reject(err);
      })
      .connect({
        host: IP,
        port: 22,
        username: USER,
        password: PASS,
        readyTimeout: 10000,
        hostVerifier: () => true,
        algorithms: {
          kex: ["diffie-hellman-group14-sha1"],
          serverHostKey: ["ssh-rsa"],
          cipher: ["aes128-cbc"],
        },
      });
  });
}

// Teste 4: Shell interativo
function testShell(): Promise<void> {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let output = "";
    let step = 0;

    console.log("\nTeste 4: Shell interativo...");

    conn
      .on("ready", () => {
        console.log("✅ SSH conectado, abrindo shell...");
        conn.shell((err, stream) => {
          if (err) {
            console.log(`❌ Erro no shell: ${err.message}`);
            conn.end();
            reject(err);
            return;
          }

          stream.on("data", (data: Buffer) => {
            const chunk = data.toString("utf8");
            output += chunk;
            console.log(`[RECEBIDO]: ${JSON.stringify(chunk)}`);

            if (chunk.includes("Press <Enter>")) {
              console.log(">> Enviando Enter...");
              setTimeout(() => stream.write("\n"), 500);
            } else if (chunk.match(/>\s*$/) && step === 0) {
              step = 1;
              console.log(">> Prompt '>' detectado, enviando 'enable'...");
              setTimeout(() => stream.write("enable\n"), 500);
            } else if (chunk.includes("Password:") && step === 1) {
              step = 2;
              console.log(">> Senha solicitada, enviando...");
              setTimeout(() => stream.write(PASS + "\n"), 500);
            } else if (chunk.match(/#\s*$/) && step === 2) {
              console.log(">> Prompt '#' detectado, enviando 'show running-config'...");
              setTimeout(() => stream.write("show running-config\n"), 500);
              step = 3;
            } else if (step === 3 && chunk.match(/#\s*$/)) {
              console.log(">> Configuração recebida, encerrando...");
              setTimeout(() => {
                stream.write("exit\n");
                stream.end();
              }, 1000);
            }
          });

          stream.on("close", () => {
            console.log("\n✅ Shell fechado");
            conn.end();
            console.log(`\n📋 Output total: ${output.length} chars`);
            resolve();
          });
        });
      })
      .on("error", (err) => {
        console.log(`❌ Erro: ${err.message}`);
        reject(err);
      })
      .connect({
        host: IP,
        port: 22,
        username: USER,
        password: PASS,
        readyTimeout: 10000,
        hostVerifier: () => true,
        tryKeyboard: true,
      });
  });
}

async function main() {
  try {
    await testBasicConnection();
  } catch {}

  try {
    await testOldAlgorithms();
  } catch {}

  try {
    await testSshRsaOnly();
  } catch {}

  try {
    await testShell();
  } catch {}

  console.log("\n" + "=".repeat(50));
  console.log("Testes concluídos");
}

main();
