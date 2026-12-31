import { router } from "../_core/trpc";
import { getDeviceById } from "../infrastructure/repositories/devices";

import { openIdFaceDoor } from "../infrastructure/integrations/idface";
import { z } from "zod";
import { auditMiddleware, localProcedure } from "./shared";

export const facialRouter = router({
  openDoor: localProcedure
    .use(auditMiddleware)
    .input(z.object({ deviceId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const device = await getDeviceById(input.deviceId);
      if (!device) throw new Error("Dispositivo não encontrado");
      if (device.deviceType !== "facial")
        throw new Error(
          "O comando Abrir Porta só está disponível para iDFace"
        );
      return openIdFaceDoor(device.ipAddress);
    }),
});
