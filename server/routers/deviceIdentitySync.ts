import { router } from "../_core/trpc";
import { getDeviceIdentitySettings, saveDeviceIdentitySettings } from "../infrastructure/repositories/devices";

import { z } from "zod";
import { auditMiddleware, localAdminProcedure } from "./shared";

export const deviceIdentitySyncRouter = router({
  config: localAdminProcedure.query(() => getDeviceIdentitySettings()),
  save: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ autoUpdate: z.boolean() }))
    .mutation(({ input }) => saveDeviceIdentitySettings(input)),
});
