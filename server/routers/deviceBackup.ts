import { router } from "../_core/trpc";
import { getDeviceById } from "../infrastructure/repositories/devices";

import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { auditMiddleware, localAdminProcedure, localProcedure } from "./shared";

export const deviceBackupRouter = router({
  /**
   * Configura as credenciais SSH de um dispositivo para backup
   */
  setCredentials: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        deviceId: z.number().int().positive(),
        username: z.string().trim().min(1).max(100),
        password: z.string().trim().min(1).max(200),
      })
    )
    .mutation(async ({ input }) => {
      const { setDeviceSSHCredentials } = await import("../infrastructure/integrations/backup");
      await setDeviceSSHCredentials(input.deviceId, input.username, input.password);
      return { success: true };
    }),

  /**
   * Define o intervalo de backup de um dispositivo (em minutos, 0 = desabilitado).
   * Mantido para compatibilidade; prefira setSchedule.
   */
  setInterval: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        deviceId: z.number().int().positive(),
        intervalMinutes: z.number().int().min(0).max(10080),
      })
    )
    .mutation(async ({ input }) => {
      const { setBackupSchedule } = await import("../infrastructure/integrations/backup");
      await setBackupSchedule(input.deviceId, {
        autoEnabled: input.intervalMinutes > 0,
        frequency: "hourly",
        hourlyInterval: Math.max(1, Math.round(input.intervalMinutes / 60)),
      });
      return { success: true };
    }),

  /**
   * Configura o agendamento automático de backup de um dispositivo
   */
  setSchedule: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        deviceId: z.number().int().positive(),
        autoEnabled: z.boolean(),
        frequency: z.enum(["daily", "weekly", "hourly", "days"]),
        hourlyInterval: z.number().int().min(1).max(168).optional(),
        daysInterval: z.number().int().min(1).max(365).optional(),
        scheduleTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
        weeklyWeekday: z.number().int().min(0).max(6).optional(),
        retentionCount: z.number().int().min(0).max(999).optional(),
        retentionDays: z.number().int().min(0).max(3650).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const { setBackupSchedule } = await import("../infrastructure/integrations/backup");
      await setBackupSchedule(input.deviceId, {
        autoEnabled: input.autoEnabled,
        frequency: input.frequency,
        hourlyInterval: input.hourlyInterval,
        daysInterval: input.daysInterval,
        scheduleTime: input.scheduleTime,
        weeklyWeekday: input.weeklyWeekday,
        retentionCount: input.retentionCount,
        retentionDays: input.retentionDays,
      });
      return { success: true };
    }),

  /**
   * Realiza o backup imediato de um dispositivo
   */
  backupNow: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ deviceId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const { backupDevice } = await import("../infrastructure/integrations/backup");
      const result = await backupDevice(input.deviceId);
      if (!result.success) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: result.error || "Erro ao realizar backup",
        });
      }
      return { success: true, filePath: result.filePath };
    }),

  /**
   * Realiza backup em todos os switches com credenciais configuradas
   */
  backupAll: localAdminProcedure
    .use(auditMiddleware)
    .mutation(async () => {
      const { backupAllSwitches } = await import("../infrastructure/integrations/backup");
      return await backupAllSwitches();
    }),

  /**
   * Lista todos os switches com suas configurações de backup
   */
  list: localProcedure.query(async () => {
    const { listBackupDevices } = await import("../infrastructure/integrations/backup");
    return await listBackupDevices();
  }),

  /**
   * Retorna a configuração de backup de um dispositivo
   */
  getConfig: localProcedure
    .input(z.object({ deviceId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const { getBackupConfig } = await import("../infrastructure/integrations/backup");
      return await getBackupConfig(input.deviceId);
    }),

  /**
   * Lista os arquivos de backup disponíveis de um dispositivo
   */
  listFiles: localProcedure
    .input(z.object({ deviceId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const { getDeviceById } = await import("../infrastructure/repositories/devices");
      const fs = await import("node:fs/promises");
      const path = await import("node:path");

      const device = await getDeviceById(input.deviceId);
      if (!device) throw new TRPCError({ code: "NOT_FOUND", message: "Dispositivo não encontrado" });

      const deviceFolderName = device.name.replace(/[^a-zA-Z0-9-_]/g, "_").substring(0, 50);
      const deviceBackupDir = path.join(process.cwd(), "backup", deviceFolderName);

      try {
        const files = await fs.readdir(deviceBackupDir);
        const backupFiles = files
          .filter(f => f.startsWith("backup_") && f.endsWith(".cfg"))
          .sort()
          .reverse();

        const results = await Promise.all(
          backupFiles.map(async (f) => {
            const filePath = path.join(deviceBackupDir, f);
            const stat = await fs.stat(filePath);
            return { name: f, size: stat.size, modifiedAt: stat.mtimeMs };
          })
        );

        return results;
      } catch {
        return [];
      }
    }),

  /**
   * Baixa o conteúdo de um arquivo de backup
   */
  downloadFile: localProcedure
    .input(z.object({ deviceId: z.number().int().positive(), fileName: z.string().trim().min(1).max(200) }))
    .query(async ({ input }) => {
      const { getDeviceById } = await import("../infrastructure/repositories/devices");
      const fs = await import("node:fs/promises");
      const path = await import("node:path");

      const device = await getDeviceById(input.deviceId);
      if (!device) throw new TRPCError({ code: "NOT_FOUND", message: "Dispositivo não encontrado" });

      // Previne path traversal
      const safeName = path.basename(input.fileName);
      if (!safeName.startsWith("backup_") || !safeName.endsWith(".cfg")) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Nome de arquivo inválido" });
      }

      const deviceFolderName = device.name.replace(/[^a-zA-Z0-9-_]/g, "_").substring(0, 50);
      const filePath = path.join(process.cwd(), "backup", deviceFolderName, safeName);

      try {
        const content = await fs.readFile(filePath, "utf-8");
        return { fileName: safeName, content };
      } catch {
        throw new TRPCError({ code: "NOT_FOUND", message: "Arquivo de backup não encontrado" });
      }
    }),
});
