import { adminProcedure, protectedProcedure, router } from "../_core/trpc";
import { createLocalUser, getUserById, listUsers, updateLocalUser, updateUserRole } from "../infrastructure/repositories/users";

import { encryptGlpiSecret } from "../infrastructure/integrations/glpi/glpi";
import { hashPassword } from "../services/passwords";
import { isValidBrazilianPhone, normalizeBrazilianAlertPhone, normalizeBrazilianPhone } from "../domain/phone";
import { createRecoveryCodes, decryptSecret, enableTwoFactor, generateTotpSecret, getTwoFactor, recordAudit, saveTwoFactorSecret, verifyTotp } from "../services/security";
import { whatsappService } from "../infrastructure/integrations/whatsapp/service";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { auditMiddleware } from "./shared";

function assertCanManageUser(
  actor: { id: number; role: "user" | "admin" },
  targetUserId: number
) {
  if (actor.role !== "admin" && actor.id !== targetUserId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Você só pode acessar ou editar seu próprio usuário",
    });
  }
}

export const usersRouter = router({
  list: protectedProcedure.query(({ ctx }) =>
    ctx.user.role === "admin" ? listUsers() : listUsers(ctx.user.id)
  ),
  twoFactorSetup: protectedProcedure
    .input(z.object({ userId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      assertCanManageUser(ctx.user, input.userId);
      const target = await getUserById(input.userId);
      if (!target)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Usuário não encontrado",
        });
      const secret = generateTotpSecret();
      await saveTwoFactorSecret(target.id, secret);
      await recordAudit({
        eventType: "ADMIN_ACTION",
        result: "SUCCESS",
        description: "Cadastro 2FA criado ou renovado por administrador",
        userId: ctx.user.id,
        username: ctx.user.username,
      });
      return {
        secret,
        account: target.username || target.email || String(target.id),
        otpauthUrl: `otpauth://totp/SNMPWatch:${encodeURIComponent(target.username || String(target.id))}?secret=${secret}&issuer=SNMPWatch`,
      };
    }),
  twoFactorConfirm: protectedProcedure
    .input(
      z.object({
        userId: z.number().int().positive(),
        code: z.string().regex(/^\d{6}$/),
      })
    )
    .mutation(async ({ input, ctx }) => {
      assertCanManageUser(ctx.user, input.userId);
      const target = await getUserById(input.userId);
      if (!target)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Usuário não encontrado",
        });
      const factor = await getTwoFactor(target.id);
      if (!factor?.pendingSecretEncrypted)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Inicie a configuração do 2FA",
        });
      const step = verifyTotp(
        decryptSecret(factor.pendingSecretEncrypted),
        input.code
      );
      if (step === null)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Código inválido",
        });
      await enableTwoFactor(target.id, factor.pendingSecretEncrypted);
      const codes = await createRecoveryCodes(target.id);
      await recordAudit({
        eventType: "ADMIN_ACTION",
        result: "SUCCESS",
        description: `2FA ativado pelo administrador para ${target.username || target.id}`,
        userId: ctx.user.id,
        username: ctx.user.username,
      });
      return { codes };
    }),
  create: adminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        username: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .regex(/^[a-zA-Z0-9._-]+$/),
        password: z.string().min(1).max(200),
        name: z.string().trim().max(120).optional(),
        email: z
          .string()
          .trim()
          .email("Informe um e-mail válido")
          .max(200)
          .optional(),
        role: z.enum(["user", "admin"]),
        phone: z.string().trim().optional(),
        whatsappAlerts: z.boolean().default(false),
        glpiUserId: z.number().int().positive().nullish(),
        glpiUserToken: z.string().trim().max(500).optional(),
      })
    )
    .mutation(async ({ input }) =>
      createLocalUser({
        username: input.username,
        passwordHash: await hashPassword(input.password),
        name: input.name,
        email: input.email ? input.email.toLowerCase() : null,
        role: input.role,
        phone: input.phone ? normalizeBrazilianPhone(input.phone) : null,
        whatsappAlerts: input.whatsappAlerts,
        glpiUserId: input.glpiUserId ?? null,
        glpiUserTokenEncrypted: input.glpiUserToken
          ? encryptGlpiSecret(input.glpiUserToken)
          : null,
      })
    ),
  testWhatsApp: protectedProcedure
    .input(z.object({ userId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      assertCanManageUser(ctx.user, input.userId);
      const user = await getUserById(input.userId);
      if (
        !user ||
        user.whatsappAlerts !== 1 ||
        !isValidBrazilianPhone(user.phone)
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "O usuário precisa ter WhatsApp habilitado e telefone válido",
        });
      }
      return whatsappService.sendAlertMessage({
        phoneNumber: normalizeBrazilianAlertPhone(user.phone!),
        message: `Teste de alerta do SNMPWatch para ${user.name || user.username || "o usuário"}.`,
        userId: user.id,
        userName: user.name,
      });
    }),
  setRole: adminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        userId: z.number().int().positive(),
        role: z.enum(["user", "admin"]),
      })
    )
    .mutation(({ input, ctx }) => {
      if (input.userId === ctx.user.id && input.role !== "admin")
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "Você não pode remover sua própria permissão de administrador",
        });
      return updateUserRole(input.userId, input.role);
    }),
  update: protectedProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        userId: z.number().int().positive(),
        username: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .regex(/^[a-zA-Z0-9._-]+$/),
        name: z.string().trim().max(120).optional(),
        email: z
          .string()
          .trim()
          .email("Informe um e-mail válido")
          .max(200)
          .optional(),
        role: z.enum(["user", "admin"]),
        isActive: z.boolean(),
        phone: z.string().trim().optional(),
        whatsappAlerts: z.boolean().default(false),
        glpiUserId: z.number().int().positive().nullish(),
        glpiUserToken: z.string().trim().max(500).optional(),
        password: z.string().max(200).optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const isAdmin = ctx.user.role === "admin";
      if (!isAdmin) {
        assertCanManageUser(ctx.user, input.userId);
        const current = await getUserById(input.userId);
        if (!current)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Usuário não encontrado",
          });
        await updateLocalUser({
          userId: input.userId,
          username: input.username,
          name: input.name,
          email: input.email ? input.email.toLowerCase() : null,
          // Perfil, status e vínculo GLPI só podem ser alterados por
          // administradores; o assistente edita apenas os próprios dados.
          role: current.role,
          isActive: Boolean(current.isActive),
          phone: input.phone ? normalizeBrazilianPhone(input.phone) : null,
          whatsappAlerts: input.whatsappAlerts,
          passwordHash: input.password
            ? await hashPassword(input.password)
            : undefined,
        });
        return { success: true as const };
      }
      if (input.userId === ctx.user.id && !input.isActive)
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Você não pode inativar o próprio usuário",
        });
      await updateLocalUser({
        userId: input.userId,
        username: input.username,
        name: input.name,
        email: input.email ? input.email.toLowerCase() : null,
        role: input.role,
        isActive: input.isActive,
        phone: input.phone ? normalizeBrazilianPhone(input.phone) : null,
        whatsappAlerts: input.whatsappAlerts,
        glpiUserId: input.glpiUserId ?? null,
        // Token só é regravado quando um novo é informado; senão mantém o
        // atual (undefined = não altera).
        glpiUserTokenEncrypted: input.glpiUserToken
          ? encryptGlpiSecret(input.glpiUserToken)
          : undefined,
        passwordHash: input.password
          ? await hashPassword(input.password)
          : undefined,
      });
      return { success: true as const };
    }),
});
