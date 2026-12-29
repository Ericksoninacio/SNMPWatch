import { eq } from "drizzle-orm";
import { devices } from "../drizzle/schema";
import { getDb } from "./db";
import { createDecipheriv, createCipheriv, randomBytes } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as net from "node:net";

export type BackupConfig = {
  deviceId: number;
  deviceName: string;
  ipAddress: string;
  sshUsername: string;
  sshPassword: string;
  backupIntervalMinutes: number;
  lastBackupAt: Date | null;
  lastBackupPath: string | null;
};

export type BackupResult = {
  success: boolean;
  filePath?: string;
  error?: string;
};

const ENCRYPTION_KEY = process.env.SNMPWATCH_SMTP_ENCRYPTION_KEY || "default-key-change-in-production";
const ENCRYPTION_ALGORITHM = "aes-256-gcm";

function encrypt(text: string): string {
  const iv = randomBytes(16);
  const key = Buffer.from(ENCRYPTION_KEY.padEnd(32, "0").slice(0, 32));
  const cipher = createCipheriv(ENCRYPTION_ALGORITHM, key, iv);
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}

function decrypt(encrypted: string): string {
  const [ivHex, authTagHex, encryptedText] = encrypted.split(":");
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const key = Buffer.from(ENCRYPTION_KEY.padEnd(32, "0").slice(0, 32));
  const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  let decrypted = decipher.update(encryptedText, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

/**
 * Cria o diretório de backup se não existir
 */
async function ensureBackupDirectory(): Promise<string> {
  const backupRoot = path.join(process.cwd(), "backup");
  try {
    await fs.mkdir(backupRoot, { recursive: true });
    return backupRoot;
  } catch (error) {
    throw new Error(`Falha ao criar diretório de backup: ${error}`);
  }
}

/**
 * Conecta via SSH e executa 'show running-config'
 */
async function fetchRunningConfig(
  ip: string,
  username: string,
  password: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const { Client } = require("ssh2");
    const conn = new Client();

    let config = "";
    let timeout: NodeJS.Timeout;

    conn
      .on("ready", () => {
        conn.exec("show running-config", (err: Error | undefined, stream: any) => {
          if (err) {
            conn.end();
            reject(err);
            return;
          }

          stream.on("close", () => {
            clearTimeout(timeout);
            conn.end();
            resolve(config);
          });

          stream.on("data", (data: Buffer) => {
            config += data.toString("utf8");
          });

          stream.stderr.on("data", (data: Buffer) => {
            console.error("SSH stderr:", data.toString());
          });
        });
      })
      .on("error", (err) => {
        clearTimeout(timeout);
        reject(err);
      })
      .connect({
        host: ip,
        port: 22,
        username,
        password,
        readyTimeout: 10000,
      });

    timeout = setTimeout(() => {
      conn.end();
      reject(new Error("Timeout ao conectar via SSH"));
    }, 15000);
  });
}

/**
 * Realiza o backup da configuração de um dispositivo
 */
export async function backupDevice(deviceId: number): Promise<BackupResult> {
  const db = await getDb();
  if (!db) throw new Error("Database não disponível");

  // Busca o dispositivo
  const device = await db
    .select()
    .from(devices)
    .where(eq(devices.id, deviceId))
    .limit(1);

  if (device.length === 0) {
    return { success: false, error: "Dispositivo não encontrado" };
  }

  const dev = device[0];

  // Verifica se tem credenciais SSH configuradas
  if (!dev.sshUsername || !dev.sshPasswordEncrypted) {
    return {
      success: false,
      error: "Credenciais SSH não configuradas para este dispositivo",
    };
  }

  try {
    // Descriptografa a senha
    const password = decrypt(dev.sshPasswordEncrypted);

    // Conecta via SSH e obtém o running-config
    const config = await fetchRunningConfig(
      dev.ipAddress,
      dev.sshUsername,
      password
    );

    // Cria o diretório de backup
    const backupRoot = await ensureBackupDirectory();

    // Cria subdiretório com o nome do dispositivo (sanitizado)
    const deviceFolderName = dev.name
      .replace(/[^a-zA-Z0-9-_]/g, "_")
      .substring(0, 50);
    const deviceBackupDir = path.join(backupRoot, deviceFolderName);
    await fs.mkdir(deviceBackupDir, { recursive: true });

    // Cria o nome do arquivo com timestamp
    const timestamp = new Date()
      .toISOString()
      .replace(/:/g, "-")
      .replace(/\..+/, "")
      .replace("T", "_");
    const fileName = `backup_${timestamp}.cfg`;
    const filePath = path.join(deviceBackupDir, fileName);

    // Salva o arquivo
    await fs.writeFile(filePath, config, "utf8");

    // Atualiza o registro no banco
    await db
      .update(devices)
      .set({
        lastBackupAt: new Date(),
        lastBackupPath: filePath,
        updatedAt: new Date(),
      })
      .where(eq(devices.id, deviceId));

    console.log(`✅ Backup realizado com sucesso: ${filePath}`);

    return { success: true, filePath };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Erro desconhecido";
    console.error(`❌ Erro ao fazer backup do dispositivo ${deviceId}:`, error);
    return { success: false, error: errorMessage };
  }
}

/**
 * Retorna a configuração de backup de um dispositivo
 */
export async function getBackupConfig(
  deviceId: number
): Promise<BackupConfig | null> {
  const db = await getDb();
  if (!db) return null;

  const device = await db
    .select()
    .from(devices)
    .where(eq(devices.id, deviceId))
    .limit(1);

  if (device.length === 0 || !device[0].sshUsername || !device[0].sshPasswordEncrypted) {
    return null;
  }

  const dev = device[0];

  return {
    deviceId: dev.id,
    deviceName: dev.name,
    ipAddress: dev.ipAddress,
    sshUsername: dev.sshUsername,
    sshPassword: decrypt(dev.sshPasswordEncrypted),
    backupIntervalMinutes: dev.backupIntervalMinutes || 0,
    lastBackupAt: dev.lastBackupAt,
    lastBackupPath: dev.lastBackupPath,
  };
}

/**
 * Configura as credenciais SSH de um dispositivo
 */
export async function setDeviceSSHCredentials(
  deviceId: number,
  username: string,
  password: string
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database não disponível");

  const encryptedPassword = encrypt(password);

  await db
    .update(devices)
    .set({
      sshUsername: username,
      sshPasswordEncrypted: encryptedPassword,
      updatedAt: new Date(),
    })
    .where(eq(devices.id, deviceId));
}

/**
 * Define o intervalo de backup de um dispositivo (em minutos, 0 = desabilitado)
 */
export async function setBackupInterval(
  deviceId: number,
  intervalMinutes: number
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database não disponível");

  if (intervalMinutes < 0) {
    throw new Error("Intervalo de backup deve ser >= 0");
  }

  await db
    .update(devices)
    .set({
      backupIntervalMinutes: intervalMinutes,
      updatedAt: new Date(),
    })
    .where(eq(devices.id, deviceId));
}

/**
 * Lista todos os dispositivos com backup habilitado
 */
export async function listBackupDevices(): Promise<
  Array<{
    id: number;
    name: string;
    ipAddress: string;
    backupIntervalMinutes: number;
    lastBackupAt: Date | null;
    lastBackupPath: string | null;
  }>
> {
  const db = await getDb();
  if (!db) return [];

  const results = await db
    .select({
      id: devices.id,
      name: devices.name,
      ipAddress: devices.ipAddress,
      backupIntervalMinutes: devices.backupIntervalMinutes,
      lastBackupAt: devices.lastBackupAt,
      lastBackupPath: devices.lastBackupPath,
    })
    .from(devices)
    .where(eq(devices.backupIntervalMinutes, 0));

  // Filtra apenas os que têm intervalo > 0
  return results
    .filter((r) => (r.backupIntervalMinutes || 0) > 0)
    .map((r) => ({
      id: r.id,
      name: r.name,
      ipAddress: r.ipAddress,
      backupIntervalMinutes: r.backupIntervalMinutes || 0,
      lastBackupAt: r.lastBackupAt,
      lastBackupPath: r.lastBackupPath,
    }));
}
