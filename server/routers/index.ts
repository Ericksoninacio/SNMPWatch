import { systemRouter } from "../_core/systemRouter";
import { router } from "../_core/trpc";
import { authRouter } from "./auth";
import { securityRouter } from "./security";
import { usersRouter } from "./users";
import { shiftsRouter } from "./shifts";
import { tvRouter } from "./tv";
import { overviewRouter } from "./overview";
import { alertsRouter } from "./alerts";
import { aiRouter } from "./ai";
import { weatherRouter } from "./weather";
import { glpiRouter } from "./glpi";
import { facialRouter } from "./facial";
import { devicesRouter } from "./devices";
import { networkRangesRouter } from "./networkRanges";
import { deviceIdentitySyncRouter } from "./deviceIdentitySync";
import { emailNotificationsRouter } from "./emailNotifications";
import { environmentAlertsRouter } from "./environmentAlerts";
import { whatsappRouter } from "./whatsapp";
import { backupRouter } from "./backup";
import { discoveryRouter } from "./discovery";
import { deviceBackupRouter } from "./deviceBackup";
import { computerAlertsRouter } from "./computerAlerts";

export const appRouter = router({
  system: systemRouter,
  auth: authRouter,
  security: securityRouter,
  users: usersRouter,
  shifts: shiftsRouter,
  tv: tvRouter,
  overview: overviewRouter,
  alerts: alertsRouter,
  ai: aiRouter,
  weather: weatherRouter,
  glpi: glpiRouter,
  facial: facialRouter,
  devices: devicesRouter,
  networkRanges: networkRangesRouter,
  deviceIdentitySync: deviceIdentitySyncRouter,
  emailNotifications: emailNotificationsRouter,
  environmentAlerts: environmentAlertsRouter,
  whatsapp: whatsappRouter,
  backup: backupRouter,
  discovery: discoveryRouter,
  deviceBackup: deviceBackupRouter,
  computerAlerts: computerAlertsRouter,
});

export type AppRouter = typeof appRouter;
