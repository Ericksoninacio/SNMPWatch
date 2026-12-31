import cron from "node-cron";
import { listBackupDevices, backupDevice } from "../integrations/backup";

let schedulerRunning = false;
let cronJob: ReturnType<typeof cron.schedule> | null = null;

/** America/Cuiaba = UTC-4, sem horário de verão. */
const TZ = "America/Cuiaba";

/**
 * Verifica se um switch está pronto para backup com base no agendamento.
 */
function isBackupDue(device: {
  backupAutoEnabled: boolean;
  backupFrequency: string;
  backupHourlyInterval: number;
  backupScheduleTime: string;
  backupWeeklyWeekday: number;
  lastBackupAt: Date | null;
  nextBackupAt: Date | null;
}): boolean {
  if (!device.backupAutoEnabled) return false;

  // Se tem nextBackupAt e ainda não chegou, não é hora
  if (device.nextBackupAt) {
    const next = new Date(device.nextBackupAt);
    if (next.getTime() > Date.now()) return false;
  }

  // Se nunca fez backup, é hora
  if (!device.lastBackupAt) return true;

  // Para frequência horária: verifica se já passou o intervalo desde o último backup
  if (device.backupFrequency === "hourly") {
    const intervalMs = device.backupHourlyInterval * 60 * 60 * 1000;
    const lastTime = new Date(device.lastBackupAt).getTime();
    return Date.now() - lastTime >= intervalMs;
  }

  // Para daily/weekly: verifica se o horário atual bate com o agendado
  const now = new Date();
  const nowInTZ = new Date(now.toLocaleString("en-US", { timeZone: TZ }));
  const [scheduledHour, scheduledMinute] = device.backupScheduleTime.split(":").map(Number);

  // Verifica se estamos no minuto correto (tolerância de ±2 minutos)
  const currentMinutes = nowInTZ.getHours() * 60 + nowInTZ.getMinutes();
  const scheduledMinutes = scheduledHour * 60 + scheduledMinute;
  if (Math.abs(currentMinutes - scheduledMinutes) > 2) return false;

  // Para weekly: verifica o dia da semana
  if (device.backupFrequency === "weekly") {
    if (nowInTZ.getDay() !== device.backupWeeklyWeekday) return false;
  }

  // Evita executar duas vezes no mesmo dia
  const lastBackupDate = new Date(device.lastBackupAt);
  if (
    lastBackupDate.getDate() === nowInTZ.getDate() &&
    lastBackupDate.getMonth() === nowInTZ.getMonth() &&
    lastBackupDate.getFullYear() === nowInTZ.getFullYear()
  ) {
    return false;
  }

  return true;
}

/**
 * Inicia o agendador de backups
 */
export async function startBackupScheduler(): Promise<void> {
  if (schedulerRunning) {
    console.log("⚠️  Agendador de backup já está rodando");
    return;
  }

  console.log("🚀 Iniciando agendador de backups...");

  // Executa a cada 2 minutos para verificar quais dispositivos precisam de backup
  cronJob = cron.schedule("*/2 * * * *", async () => {
    try {
      const allDevices = await listBackupDevices();
      const autoEnabled = allDevices.filter(d => d.backupAutoEnabled);

      if (autoEnabled.length === 0) {
        return;
      }

      let backupCount = 0;

      for (const device of autoEnabled) {
        if (!device.hasCredentials) continue;

        if (isBackupDue(device)) {
          console.log(
            `📦 [Agendador] Iniciando backup de ${device.name} (${device.ipAddress})...`
          );

          const result = await backupDevice(device.id);

          if (result.success) {
            console.log(`✅ [Agendador] Backup concluído: ${result.filePath}`);
            backupCount++;
          } else {
            console.error(`❌ [Agendador] Erro no backup: ${result.error}`);
          }
        }
      }

      if (backupCount > 0) {
        console.log(`📊 [Agendador] ${backupCount} backup(s) realizado(s) nesta execução`);
      }
    } catch (error) {
      console.error("❌ Erro no agendador de backup:", error);
    }
  });

  schedulerRunning = true;
  console.log("✅ Agendador de backups iniciado (verificação a cada 2 minutos, fuso America/Cuiaba)");
}

/**
 * Para o agendador de backups
 */
export function stopBackupScheduler(): void {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
    schedulerRunning = false;
    console.log("🛑 Agendador de backups parado");
  }
}

/**
 * Verifica se o agendador está rodando
 */
export function isBackupSchedulerRunning(): boolean {
  return schedulerRunning;
}
