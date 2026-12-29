import { eq, ne } from "drizzle-orm";
import { devices } from "../drizzle/schema";
import { getDb } from "./db";
import { createDecipheriv, createCipheriv, randomBytes } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Client as SSHClient } from "ssh2";

export type BackupConfig = {
  deviceId: number;
  deviceName: string;
  ipAddress: string;
  sshUsername: string;
  sshPassword: string;
  backupIntervalMinutes: number;
  backupAutoEnabled: boolean;
  backupFrequency: "daily" | "weekly" | "hourly";
  backupHourlyInterval: number;
  backupScheduleTime: string;
  backupWeeklyWeekday: number;
  backupRetentionCount: number;
  backupRetentionDays: number;
  lastBackupAt: Date | null;
  lastBackupPath: string | null;
  lastBackupStatus: string | null;
  lastBackupError: string | null;
  nextBackupAt: Date | null;
};

export type BackupResult = {
  success: boolean;
  filePath?: string;
  error?: string;
};

export type BatchBackupResult = {
  total: number;
  succeeded: number;
  failed: number;
  results: Array<{ deviceId: number; deviceName: string; success: boolean; error?: string; filePath?: string }>;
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

async function ensureBackupDirectory(): Promise<string> {
  const backupRoot = path.join(process.cwd(), "backup");
  try {
    await fs.mkdir(backupRoot, { recursive: true });
    return backupRoot;
  } catch (error) {
    throw new Error(`Falha ao criar diretório de backup: ${error}`);
  }
}

async function fetchRunningConfig(
  ip: string,
  username: string,
  password: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const conn = new SSHClient();
    let config = "";
    let timeout: ReturnType<typeof setTimeout>;

    conn
      .on("ready", () => {
        conn.exec("show running-config", (err, stream) => {
          if (err) {
            conn.end();
            reject(err);
            return;
          }
          if (!stream) {
            conn.end();
            reject(new Error("Stream SSH não retornado"));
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
          stream.stderr?.on("data", (data: Buffer) => {
            console.error("SSH stderr:", data.toString());
          });
        });
      })
      .on("error", (err: Error) => {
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

function sanitizeDeviceName(name: string): string {
  return name.replace(/[^a-zA-Z0-9-_]/g, "_").substring(0, 50);
}

/**
 * Aplica a política de retenção: remove os backups mais antigos
 * que excedem o limite de quantidade ou idade configurados.
 */
async function applyRetentionPolicy(
  deviceBackupDir: string,
  retentionCount: number,
  retentionDays: number
): Promise<void> {
  try {
    const files = await fs.readdir(deviceBackupDir);
    const backupFiles = files
      .filter(f => f.startsWith("backup_") && f.endsWith(".cfg"))
      .map(f => ({ name: f, path: path.join(deviceBackupDir, f) }));

    if (backupFiles.length === 0) return;

    // Ordena por nome (timestamp no nome garante ordenação cronológica)
    backupFiles.sort((a, b) => a.name.localeCompare(b.name));

    let toRemove: string[] = [];

    // Retenção por quantidade
    if (retentionCount > 0 && backupFiles.length > retentionCount) {
      const excess = backupFiles.slice(0, backupFiles.length - retentionCount);
      toRemove = excess.map(f => f.path);
    }

    // Retenção por idade
    if (retentionDays > 0) {
      const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
      for (const file of backupFiles) {
        try {
          const stat = await fs.stat(file.path);
          if (stat.mtimeMs < cutoff) {
            if (!toRemove.includes(file.path)) toRemove.push(file.path);
          }
        } catch {
          // ignora arquivo inacessível
        }
      }
    }

    for (const filePath of toRemove) {
      await fs.unlink(filePath);
    }

    if (toRemove.length > 0) {
      console.log(`🧹 Retenção: ${toRemove.length} backup(s) antigo(s) removido(s)`);
    }
  } catch (error) {
    console.error("Erro ao aplicar política de retenção:", error);
  }
}

/**
 * Calcula o próximo horário de execução baseado na configuração.
 */
export function computeNextBackupAt(config: {
  backupAutoEnabled: boolean | number | null;
  backupFrequency: string | null;
  backupHourlyInterval: number | null;
  backupDaysInterval?: number | null;
  backupScheduleTime: string | null;
  backupWeeklyWeekday: number | null;
}): Date | null {
  if (!config.backupAutoEnabled) return null;

  const now = new Date();

  if (config.backupFrequency === "hourly") {
    const intervalMs = config.backupHourlyInterval * 60 * 60 * 1000;
    return new Date(now.getTime() + intervalMs);
  }

  // daily / weekly / days: parse do horário "HH:MM"
  const [hours, minutes] = (config.backupScheduleTime || "02:00").split(":").map(Number);

  // Constrói a data alvo
  const target = new Date(now);
  target.setHours(hours, minutes, 0, 0);

  if (config.backupFrequency === "weekly") {
    const currentWeekday = now.getDay();
    const targetWeekday = config.backupWeeklyWeekday;
    let daysAhead = targetWeekday - currentWeekday;
    if (daysAhead <= 0 || (daysAhead === 0 && now >= target)) {
      daysAhead += 7;
    }
    target.setDate(target.getDate() + daysAhead);
  } else if (config.backupFrequency === "days") {
    const daysInterval = config.backupDaysInterval ?? 30;
    target.setDate(target.getDate() + daysInterval);
  } else {
    // daily: se já passou hoje, agenda para amanhã
    if (now >= target) {
      target.setDate(target.getDate() + 1);
    }
  }

  return target;
}

/**
 * Realiza o backup da configuração de um dispositivo
 */
export async function backupDevice(deviceId: number): Promise<BackupResult> {
  const db = await getDb();
  if (!db) throw new Error("Database não disponível");

  const device = await db
    .select()
    .from(devices)
    .where(eq(devices.id, deviceId))
    .limit(1);

  if (device.length === 0) {
    return { success: false, error: "Dispositivo não encontrado" };
  }

  const dev = device[0];

  if (!dev.sshUsername || !dev.sshPasswordEncrypted) {
    return {
      success: false,
      error: "Credenciais SSH não configuradas para este dispositivo",
    };
  }

  try {
    const password = decrypt(dev.sshPasswordEncrypted);
    const config = await fetchRunningConfig(dev.ipAddress, dev.sshUsername, password);

    const backupRoot = await ensureBackupDirectory();
    const deviceFolderName = sanitizeDeviceName(dev.name);
    const deviceBackupDir = path.join(backupRoot, deviceFolderName);
    await fs.mkdir(deviceBackupDir, { recursive: true });

    const timestamp = new Date()
      .toISOString()
      .replace(/:/g, "-")
      .replace(/\..+/, "")
      .replace("T", "_");
    const fileName = `backup_${timestamp}.cfg`;
    const filePath = path.join(deviceBackupDir, fileName);

    await fs.writeFile(filePath, config, "utf8");

    const nextBackupAt = computeNextBackupAt(dev);

    await db
      .update(devices)
      .set({
        lastBackupAt: new Date(),
        lastBackupPath: filePath,
        lastBackupStatus: "success",
        lastBackupError: null,
        nextBackupAt,
        updatedAt: new Date(),
      })
      .where(eq(devices.id, deviceId));

    // Aplica retenção após o backup
    await applyRetentionPolicy(
      deviceBackupDir,
      dev.backupRetentionCount ?? 10,
      dev.backupRetentionDays ?? 0
    );

    console.log(`✅ Backup realizado com sucesso: ${filePath}`);
    return { success: true, filePath };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Erro desconhecido";

    // Registra o erro no banco
    const nextBackupAt = computeNextBackupAt(dev);
    await db
      .update(devices)
      .set({
        lastBackupStatus: "error",
        lastBackupError: errorMessage,
        nextBackupAt,
        updatedAt: new Date(),
      })
      .where(eq(devices.id, deviceId));

    console.error(`❌ Erro ao fazer backup do dispositivo ${deviceId}:`, error);
    return { success: false, error: errorMessage };
  }
}

/**
 * Realiza backup em todos os switches com credenciais configuradas
 */
export async function backupAllSwitches(): Promise<BatchBackupResult> {
  const db = await getDb();
  if (!db) throw new Error("Database não disponível");

  const allSwitches = await db
    .select({
      id: devices.id,
      name: devices.name,
      sshUsername: devices.sshUsername,
    })
    .from(devices)
    .where(eq(devices.deviceType, "network" as any));

  const withCredentials = allSwitches.filter(s => s.sshUsername !== null);
  const results: BatchBackupResult["results"] = [];

  for (const sw of withCredentials) {
    const result = await backupDevice(sw.id);
    results.push({
      deviceId: sw.id,
      deviceName: sw.name,
      success: result.success,
      filePath: result.filePath,
      error: result.error,
    });
  }

  return {
    total: withCredentials.length,
    succeeded: results.filter(r => r.success).length,
    failed: results.filter(r => !r.success).length,
    results,
  };
}

export async function getBackupConfig(deviceId: number): Promise<BackupConfig | null> {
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
  const sshUsername = dev.sshUsername!;
  const sshPasswordEncrypted = dev.sshPasswordEncrypted!;

  return {
    deviceId: dev.id,
    deviceName: dev.name,
    ipAddress: dev.ipAddress,
    sshUsername,
    sshPassword: decrypt(sshPasswordEncrypted),
    backupIntervalMinutes: dev.backupIntervalMinutes || 0,
    backupAutoEnabled: Boolean(dev.backupAutoEnabled),
    backupFrequency: (dev.backupFrequency as "daily" | "weekly" | "hourly") || "daily",
    backupHourlyInterval: dev.backupHourlyInterval ?? 24,
    backupScheduleTime: dev.backupScheduleTime || "02:00",
    backupWeeklyWeekday: dev.backupWeeklyWeekday ?? 1,
    backupRetentionCount: dev.backupRetentionCount ?? 10,
    backupRetentionDays: dev.backupRetentionDays ?? 0,
    lastBackupAt: dev.lastBackupAt,
    lastBackupPath: dev.lastBackupPath,
    lastBackupStatus: dev.lastBackupStatus,
    lastBackupError: dev.lastBackupError,
    nextBackupAt: dev.nextBackupAt,
  };
}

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

export async function setBackupSchedule(
  deviceId: number,
  input: {
    autoEnabled: boolean;
    frequency: "daily" | "weekly" | "hourly" | "days";
    hourlyInterval?: number;
    daysInterval?: number;
    scheduleTime?: string;
    weeklyWeekday?: number;
    retentionCount?: number;
    retentionDays?: number;
  }
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database não disponível");

  const device = await db
    .select()
    .from(devices)
    .where(eq(devices.id, deviceId))
    .limit(1);

  if (device.length === 0) throw new Error("Dispositivo não encontrado");

  const nextBackupAt = input.autoEnabled
    ? computeNextBackupAt({
        backupAutoEnabled: true,
        backupFrequency: input.frequency,
        backupHourlyInterval: input.hourlyInterval ?? 24,
        backupDaysInterval: input.daysInterval ?? 30,
        backupScheduleTime: input.scheduleTime ?? "02:00",
        backupWeeklyWeekday: input.weeklyWeekday ?? 1,
      })
    : null;

  // Mantém compatibilidade com o campo antigo
  let intervalMinutes = 0;
  if (input.autoEnabled) {
    if (input.frequency === "hourly") {
      intervalMinutes = (input.hourlyInterval ?? 24) * 60;
    } else if (input.frequency === "days") {
      intervalMinutes = (input.daysInterval ?? 30) * 24 * 60;
    } else {
      intervalMinutes = 1440; // daily ou weekly
    }
  }

  await db
    .update(devices)
    .set({
      backupAutoEnabled: input.autoEnabled,
      backupFrequency: input.frequency,
      backupHourlyInterval: input.hourlyInterval ?? 24,
      backupDaysInterval: input.daysInterval ?? 30,
      backupScheduleTime: input.scheduleTime ?? "02:00",
      backupWeeklyWeekday: input.weeklyWeekday ?? 1,
      backupRetentionCount: input.retentionCount ?? 10,
      backupRetentionDays: input.retentionDays ?? 0,
      backupIntervalMinutes: intervalMinutes,
      nextBackupAt,
      updatedAt: new Date(),
    })
    .where(eq(devices.id, deviceId));
}

export async function listBackupDevices(): Promise<
  Array<{
    id: number;
    name: string;
    ipAddress: string;
    backupIntervalMinutes: number;
    backupAutoEnabled: boolean;
    backupFrequency: string;
    backupScheduleTime: string;
    backupHourlyInterval: number;
    backupWeeklyWeekday: number;
    backupRetentionCount: number;
    backupRetentionDays: number;
    lastBackupAt: Date | null;
    lastBackupPath: string | null;
    lastBackupStatus: string | null;
    lastBackupError: string | null;
    nextBackupAt: Date | null;
    hasCredentials: boolean;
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
      backupAutoEnabled: devices.backupAutoEnabled,
      backupFrequency: devices.backupFrequency,
      backupHourlyInterval: devices.backupHourlyInterval,
      backupDaysInterval: devices.backupDaysInterval,
      backupScheduleTime: devices.backupScheduleTime,
      backupWeeklyWeekday: devices.backupWeeklyWeekday,
      backupRetentionCount: devices.backupRetentionCount,
      backupRetentionDays: devices.backupRetentionDays,
      lastBackupAt: devices.lastBackupAt,
      lastBackupPath: devices.lastBackupPath,
      lastBackupStatus: devices.lastBackupStatus,
      lastBackupError: devices.lastBackupError,
      nextBackupAt: devices.nextBackupAt,
      sshUsername: devices.sshUsername,
    })
    .from(devices)
    .where(eq(devices.deviceType, "network" as any))
    .orderBy(devices.id);

  return results.map(r => ({
    id: r.id,
    name: r.name,
    ipAddress: r.ipAddress,
    backupIntervalMinutes: r.backupIntervalMinutes || 0,
    backupAutoEnabled: Boolean(r.backupAutoEnabled),
    backupFrequency: r.backupFrequency || "daily",
    backupScheduleTime: r.backupScheduleTime || "02:00",
    backupHourlyInterval: r.backupHourlyInterval ?? 24,
    backupDaysInterval: r.backupDaysInterval ?? 30,
    backupWeeklyWeekday: r.backupWeeklyWeekday ?? 1,
    backupRetentionCount: r.backupRetentionCount ?? 10,
    backupRetentionDays: r.backupRetentionDays ?? 0,
    lastBackupAt: r.lastBackupAt,
    lastBackupPath: r.lastBackupPath,
    lastBackupStatus: r.lastBackupStatus,
    lastBackupError: r.lastBackupError,
    nextBackupAt: r.nextBackupAt,
    hasCredentials: r.sshUsername !== null,
  }));
}
