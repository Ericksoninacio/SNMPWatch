import { router } from "../_core/trpc";
import { addEmailNotificationRecipient, getEmailNotificationConfig, removeEmailNotificationRecipient } from "../infrastructure/repositories/email";

import { saveConfiguredEmail, testConfiguredEmail } from "../infrastructure/integrations/emailNotifications";
import { z } from "zod";
import { auditMiddleware, localAdminProcedure } from "./shared";

export const emailNotificationsRouter = router({
  config: localAdminProcedure.query(async () => {
    const { settings, recipients } = await getEmailNotificationConfig();
    return {
      smtpHost: settings?.smtpHost ?? "smtp.gmail.com",
      smtpPort: settings?.smtpPort ?? 465,
      security: settings?.security ?? "ssl",
      senderEmail: settings?.senderEmail ?? "",
      enabled: settings?.enabled === 1,
      hasAppPassword: Boolean(settings?.appPasswordEncrypted),
      recipients: recipients.map(item => ({
        id: item.id,
        email: item.email,
        enabled: item.enabled === 1,
      })),
    };
  }),
  save: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        smtpHost: z.literal("smtp.gmail.com"),
        smtpPort: z.union([z.literal(465), z.literal(587)]),
        security: z.enum(["ssl", "starttls"]),
        senderEmail: z.string().trim().email("Informe um e-mail válido"),
        appPassword: z.string().trim().min(8).max(256).optional(),
        enabled: z.boolean(),
      })
    )
    .mutation(async ({ input }) => {
      if (
        (input.smtpPort === 465 && input.security !== "ssl") ||
        (input.smtpPort === 587 && input.security !== "starttls")
      ) {
        throw new Error("A porta e a segurança selecionadas não combinam");
      }
      await saveConfiguredEmail(input);
      return { success: true } as const;
    }),
  addRecipient: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        email: z.string().trim().email("Informe um e-mail válido"),
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await addEmailNotificationRecipient(input.email.toLowerCase());
      } catch (error) {
        if (String(error).toLowerCase().includes("duplicate"))
          throw new Error("Este destinatário já está cadastrado");
        throw error;
      }
    }),
  removeRecipient: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(({ input }) => removeEmailNotificationRecipient(input.id)),
  test: localAdminProcedure
    .input(
      z.object({
        recipient: z.string().trim().email().optional(),
      })
    )
    .mutation(({ input }) => testConfiguredEmail(input.recipient)),
});
