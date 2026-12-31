import { router } from "../_core/trpc";
import { getGlpiSettings, saveGlpiSettings } from "../infrastructure/repositories/glpi";
import { getUserById } from "../infrastructure/repositories/users";

import { decryptGlpiSecret, encryptGlpiSecret, testGlpiConnection } from "../infrastructure/integrations/glpi/glpi";
import { syncConfiguredGlpi } from "../infrastructure/integrations/glpi/glpiSync";
import { createGlpiTicket, debugGlpiRawPath, getGlpiPersonalTickets, getGlpiTicketDetails, listGlpiTicketCategories, listGlpiTickets, listGlpiUsers } from "../infrastructure/integrations/glpi/glpiTickets";
import { z } from "zod";
import { auditMiddleware, localAdminProcedure, localProcedure } from "./shared";

export const glpiRouter = router({
  config: localAdminProcedure.query(async () => {
    const settings = await getGlpiSettings();
    return settings
      ? {
          baseUrl: settings.baseUrl,
          enabled: settings.enabled === 1,
          syncIntervalMinutes: settings.syncIntervalMinutes,
          hasAppToken: Boolean(settings.appTokenEncrypted),
          hasUserToken: Boolean(settings.userTokenEncrypted),
          lastSyncAt: settings.lastSyncAt,
          lastError: settings.lastError,
        }
      : {
          baseUrl: "",
          enabled: false,
          syncIntervalMinutes: 30,
          hasAppToken: false,
          hasUserToken: false,
          lastSyncAt: null,
          lastError: null,
        };
  }),
  save: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        baseUrl: z.string().trim().url().max(300),
        appToken: z.string().trim().max(500).optional(),
        userToken: z.string().trim().max(500).optional(),
        enabled: z.boolean(),
        syncIntervalMinutes: z.union([
          z.literal(15),
          z.literal(30),
          z.literal(60),
        ]),
      })
    )
    .mutation(async ({ input }) => {
      await saveGlpiSettings({
        baseUrl: input.baseUrl,
        appTokenEncrypted: input.appToken
          ? encryptGlpiSecret(input.appToken)
          : undefined,
        userTokenEncrypted: input.userToken
          ? encryptGlpiSecret(input.userToken)
          : undefined,
        enabled: input.enabled,
        syncIntervalMinutes: input.syncIntervalMinutes,
      });
      return { success: true as const };
    }),
  test: localAdminProcedure.mutation(async () => {
    const settings = await getGlpiSettings();
    if (!settings) throw new Error("Configure o GLPI antes de testar");
    return testGlpiConnection({
      baseUrl: settings.baseUrl,
      appToken: decryptGlpiSecret(settings.appTokenEncrypted),
      userToken: decryptGlpiSecret(settings.userTokenEncrypted),
    });
  }),
  sync: localAdminProcedure.mutation(async () => {
    const settings = await getGlpiSettings();
    if (!settings) throw new Error("Configure o GLPI antes de sincronizar");
    const result = await syncConfiguredGlpi({ force: true });
    if (result.error) throw new Error(result.error);
    return { success: true as const, ...result };
  }),
  // Diretório de usuários do GLPI (nome + e-mail) usado no formulário de
  // usuários para vincular cada cadastro ao usuário GLPI correspondente.
  // Reservado a administradores (gestão de usuários).
  userDirectory: localAdminProcedure.query(() => listGlpiUsers()),
  // TEMPORÁRIO: resposta bruta de um caminho da API GLPI (depuração em
  // produção, ex.: #7066). Remover após depurar o parsing.
  debugRaw: localAdminProcedure
    .input(z.object({ path: z.string().trim().min(1).max(300) }))
    .query(({ input }) => debugGlpiRawPath(input.path)),
  // Chamados (Tickets) do GLPI reutilizando a URL base e os tokens já
  // configurados. Visível a todos os usuários logados (mesmo escopo do menu
  // "Assistência"); os tokens nunca são expostos ao frontend.
  tickets: router({
    // A visão pessoal usa o vínculo gravado no cadastro (glpiUserId) para
    // filtrar os observados e o token individual (quando houver) para abrir
    // a sessão como o usuário; o token de sistema fica como fallback.
    personal: localProcedure.query(async ({ ctx }) => {
      const user = ctx.user ? await getUserById(ctx.user.id) : undefined;
      let glpiUserToken: string | null = null;
      if (user?.glpiUserTokenEncrypted) {
        try {
          glpiUserToken = decryptGlpiSecret(user.glpiUserTokenEncrypted);
        } catch {
          glpiUserToken = null;
        }
      }
      return getGlpiPersonalTickets({
        glpiUserId: user?.glpiUserId ?? null,
        glpiUserToken,
      });
    }),
    list: localProcedure
      .input(
        z
          .object({
            status: z.number().int().min(1).max(5).optional(),
            search: z.string().trim().max(120).optional(),
            page: z.number().int().min(1).optional(),
            pageSize: z.number().int().min(1).max(100).optional(),
          })
          .optional()
      )
      .query(({ input }) => listGlpiTickets(input ?? {})),
    details: localProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .query(({ input }) => getGlpiTicketDetails(input.id)),
    categories: localProcedure.query(async () => {
      try {
        return await listGlpiTicketCategories();
      } catch {
        return [];
      }
    }),
    create: localProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          name: z.string().trim().min(1).max(255),
          content: z.string().trim().min(1).max(20000),
          type: z.number().int().min(1).max(2),
          priority: z.number().int().min(1).max(6),
          urgency: z.number().int().min(1).max(6),
          itilcategories_id: z.number().int().positive().optional(),
        })
      )
      .mutation(({ input }) => createGlpiTicket(input)),
  }),
});
