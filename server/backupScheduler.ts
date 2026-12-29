import cron from "node-cron";
import { listBackupDevices, backupDevice } from "./backup";

let schedulerRunning = false;
let cronJob: cron.ScheduledTask | null = null;

/**
 * Inicia o agendador de backups
 */
export async function startBackupScheduler(): Promise<void> {
  if (schedulerRunning) {
    console.log("⚠️  Agendador de backup já está rodando");
    return;
  }

  console.log("🚀 Iniciando agendador de backups...");

  // Executa a cada 5 minutos para verificar quais dispositivos precisam de backup
  cronJob = cron.schedule("*/5 * * * *", async () => {
    console.log("🔍 Verificando dispositivos que precisam de backup...");

    try {
      const backupDevices = await listBackupDevices();

      if (backupDevices.length === 0) {
        console.log("   Nenhum dispositivo com backup habilitado");
        return;
      }

      const now = new Date();

      for (const device of backupDevices) {
        const intervalMs = device.backupIntervalMinutes * 60 * 1000;
        const lastBackup = device.lastBackupAt
          ? new Date(device.lastBackupAt).getTime()
          : 0;
        const timeSinceLastBackup = now.getTime() - lastBackup;

        // Verifica se já passou o tempo desde o último backup
        if (timeSinceLastBackup >= intervalMs) {
          console.log(
            `📦 Iniciando backup de ${device.name} (${device.ipAddress})...`
          );

          const result = await backupDevice(device.id);

          if (result.success) {
            console.log(`✅ Backup concluído: ${result.filePath}`);
          } else {
            console.error(`❌ Erro no backup: ${result.error}`);
          }
        }
      }
    } catch (error) {
      console.error("❌ Erro no agendador de backup:", error);
    }
  });

  schedulerRunning = true;
  console.log("✅ Agendador de backups iniciado (verificação a cada 5 minutos)");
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
