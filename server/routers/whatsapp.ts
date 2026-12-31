import { router } from "../_core/trpc";
import { getDb } from "../infrastructure/repositories/core";
import { resetWhatsAppData } from "../infrastructure/repositories/whatsapp";

import { whatsappService } from "../infrastructure/integrations/whatsapp/service";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { auditMiddleware, localAdminProcedure, localProcedure } from "./shared";

export const whatsappRouter = router({
  getStatus: localProcedure.query(({ ctx }) => {
    ctx.res.setHeader("Cache-Control", "no-store, private");
    return whatsappService.getStatus();
  }),
  getQr: localAdminProcedure.query(({ ctx }) => {
    ctx.res.setHeader("Cache-Control", "no-store, private");
    return { qr: whatsappService.getQr() };
  }),
  listMessages: localProcedure
    .input(
      z.object({
        conversationId: z.string().trim().max(64).optional(),
        phoneNumber: z.string().trim().max(64).optional(),
        limit: z.number().int().min(1).max(200).optional(),
        beforeId: z.number().int().positive().optional(),
        beforeCreatedAt: z.date().optional(),
      })
    )
    .query(({ ctx, input }) => {
      ctx.res.setHeader("Cache-Control", "no-store, private");
      try {
        return whatsappService.listMessages(input);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Número de telefone inválido",
        });
      }
    }),
  listContacts: localProcedure.query(({ ctx }) => {
    ctx.res.setHeader("Cache-Control", "no-store, private");
    return whatsappService.listContacts();
  }),
  getContactProfile: localProcedure
    .input(
      z.object({
        conversationId: z.string().trim().min(1).max(128),
      })
    )
    .query(async ({ ctx, input }) => {
      ctx.res.setHeader("Cache-Control", "no-store, private");
      try {
        return await whatsappService.getContactProfile(input);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Conversa inválida para consultar o perfil",
        });
      }
    }),
  getProfilePhotos: localProcedure
    .input(
      z.object({
        conversationIds: z.array(z.string().trim().min(1).max(128)).max(1000),
        refresh: z.boolean().optional(),
      })
    )
    .query(({ ctx, input }) => {
      ctx.res.setHeader("Cache-Control", "no-store, private");
      return whatsappService.getProfilePhotos(input);
    }),
  sendReaction: localProcedure
    .input(
      z.object({
        messageId: z.number().int().positive(),
        emoji: z.string().max(64),
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await whatsappService.sendReaction(input);
      } catch (error) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Não foi possível enviar a reação",
        });
      }
    }),
  deleteMessage: localAdminProcedure
    .input(
      z.object({
        messageId: z.number().int().positive(),
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await whatsappService.deleteMessage(input);
      } catch (error) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Não foi possível apagar a mensagem",
        });
      }
    }),
  send: localProcedure
    .input(
      z.object({
        phoneNumber: z.string().trim().min(1).max(64),
        message: z.string().trim().min(1).max(4000),
        replyToMessageId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await whatsappService.sendMessage({
          phoneNumber: input.phoneNumber,
          message: input.message,
          replyToMessageId: input.replyToMessageId,
          userId: ctx.user.id,
          userName: ctx.user.name,
        });
      } catch (error) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Não foi possível enviar a mensagem",
        });
      }
    }),
  sendAttachment: localProcedure
    .input(
      z.object({
        phoneNumber: z.string().trim().min(1).max(64),
        kind: z.enum(["image", "audio", "document", "video"]),
        fileName: z.string().trim().min(1).max(200),
        mimeType: z.string().trim().max(120).optional(),
        dataBase64: z.string().min(1).max(24_000_000),
        caption: z.string().trim().max(4000).optional(),
        ptt: z.boolean().optional(),
        replyToMessageId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await whatsappService.sendAttachment({
          phoneNumber: input.phoneNumber,
          kind: input.kind,
          fileName: input.fileName,
          mimeType: input.mimeType,
          dataBase64: input.dataBase64,
          caption: input.caption,
          ptt: input.ptt,
          replyToMessageId: input.replyToMessageId,
          userId: ctx.user.id,
          userName: ctx.user.name,
        });
      } catch (error) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Não foi possível enviar o anexo",
        });
      }
    }),
  checkNotifications: localProcedure.query(async ({ ctx }) => {
    ctx.res.setHeader("Cache-Control", "no-store, private");
    try {
      // Buscar mensagens não lidas das últimas 24 horas
      const { whatsappMessages, users } = await import("../../drizzle/schema");
      const { eq, and, gte, desc } = await import("drizzle-orm");
      const { getDb } = await import("../infrastructure/repositories/core");
      const db = await getDb();
      if (!db) return { notifications: [] };

      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const recentMessages = await db
        .select({
          id: whatsappMessages.id,
          conversationId: whatsappMessages.conversationId,
          contactName: whatsappMessages.contactName,
          content: whatsappMessages.content,
          mediaType: whatsappMessages.mediaType,
          createdAt: whatsappMessages.createdAt,
        })
        .from(whatsappMessages)
        .where(
          and(
            eq(whatsappMessages.direction, "inbound"),
            gte(whatsappMessages.createdAt, oneDayAgo)
          )
        )
        .orderBy(desc(whatsappMessages.createdAt))
        .limit(50);

      // Filtrar por conversas que o usuário pode notificar (não muted/archived)
      const { canNotifyConversation } = await import("../infrastructure/repositories/whatsapp");
      const notifications = [];
      for (const message of recentMessages) {
        const canNotify = await canNotifyConversation(
          message.conversationId,
          ctx.user.id
        );
        if (canNotify) {
          notifications.push({
            conversationId: message.conversationId,
            senderName: message.contactName || "Contato desconhecido",
            messagePreview: message.mediaType
              ? `[${message.mediaType}]`
              : message.content.slice(0, 60),
            senderAvatarUrl: null, // TODO: buscar avatar do contato
            timestamp: message.createdAt.toISOString(),
          });
        }
      }

      return { notifications: notifications.slice(0, 5) }; // Máximo 5 notificações
    } catch (error) {
      console.error("Erro ao verificar notificações:", error);
      return { notifications: [] };
    }
  }),
  disconnect: localAdminProcedure.mutation(async () => {
    try {
      await whatsappService.disconnectSession();
      return { success: true as const };
    } catch (error) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message:
          error instanceof Error
            ? error.message
            : "Não foi possível desconectar o WhatsApp",
      });
    }
  }),
  resetEverything: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        confirm: z.literal("APAGAR TUDO"),
      })
    )
    .mutation(async () => {
      try {
        await whatsappService.clearAllLocalDataForReset();
        await resetWhatsAppData();
        void whatsappService.start().catch(() => {
          // O serviço recalcula o estado e agenda novas tentativas.
        });
        return { success: true as const };
      } catch (error) {
        try {
          void whatsappService.start().catch(() => {
            // Mantém o serviço disponível para uma nova tentativa.
          });
        } catch {
          // Mantém o serviço disponível para uma nova tentativa.
        }
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Não foi possível apagar os dados do WhatsApp",
        });
      }
    }),
  resetSession: localAdminProcedure.mutation(async () => {
    try {
      await whatsappService.resetSession();
      return { success: true as const };
    } catch (error) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message:
          error instanceof Error
            ? error.message
            : "Não foi possível reiniciar o pareamento",
      });
    }
  }),
});
