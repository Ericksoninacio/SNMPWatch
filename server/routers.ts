import { COOKIE_NAME } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import {
  adminProcedure,
  protectedProcedure,
  publicProcedure,
  router,
  t,
} from "./_core/trpc";
import { auditInfo } from "./auditTrail";
import { startBackupScheduler } from "./backupScheduler";
import {
  createDevice,
  deleteDevice,
  countGlpiConnectivity,
  createNetworkRange,
  addEmailNotificationRecipient,
  getDeviceById,
  getAlertById,
  getEmailNotificationConfig,
  getOverview,
  getUserById,
  acknowledgeAlert,
  getPrinterCollectionState,
  listAlertOccurrences,
  listAlerts,
  listDeviceMetrics,
  listEnvironmentMetricHistory,
  listInterfaceMetricHistory,
  listNetworkTrafficSummaries,
  listDevices,
  listNetworkRanges,
  recordDeviceCheck,
  replaceDeviceMetrics,
  replaceTopology,
  resolveAlertById,
  resolveOperationalAlert,
  listTopologyGraph,
  upsertPrinterCollectionState,
  removeEmailNotificationRecipient,
  updateDevice,
  updateNetworkRangeDiscovery,
  updateNetworkRange,
  deleteNetworkRange,
  getWeatherSettings,
  saveWeatherSettings,
  getDeviceIdentitySettings,
  saveDeviceIdentitySettings,
  getEnvironmentAlertSettings,
  saveEnvironmentAlertSettings,
  getGlpiSettings,
  getWindowsComputerOverview,
  saveGlpiSettings,
  exportApplicationBackup,
  restoreApplicationBackup,
  resetWhatsAppData,
  listUsers,
  updateLocalUser,
  updateUserRole,
  createLocalUser,
  getDb,
  listAiProviders,
  getAiProvider,
  saveAiProvider,
  setAiProviderActive,
  setDefaultAiProvider,
  removeAiProviderToken,
  deleteAiProvider,
} from "./db";
import { and, desc, eq, gte, like, lte, or, sql } from "drizzle-orm";
import { authSessions, securityAuditLogs } from "../drizzle/schema";
import {
  getComputerAnalytics,
  listDeviceAuditSnapshots,
  listDeviceMetricSnapshots,
} from "./agentDb";
import { saveConfiguredEmail, testConfiguredEmail } from "./emailNotifications";
import {
  discoverHost,
  expandIpv4Cidr,
  inferManufacturer,
  pollDevice,
  testSnmpConnection,
} from "./snmp";
import { openIdFaceDoor } from "./idface";
import { DEFAULT_WEATHER_SETTINGS, getLocalWeatherForecast } from "./weather";
import { BUILTIN_SNMP_PROFILES } from "./snmpProfiles";
import {
  authenticateLocalUser,
  createLocalSession,
  revokeLocalSession,
  LOCAL_COOKIE_NAME,
  createTwoFactorChallenge,
  verifyTwoFactorChallenge,
} from "./_core/localAuth";
import { hashPassword } from "./passwords";
import {
  normalizeBrazilianAlertPhone,
  normalizeBrazilianPhone,
  isValidBrazilianPhone,
} from "./phone";
import { runDiagnostic } from "./diagnostics";
import { collectNetworkLocator } from "./snmpLocator";
import {
  addShiftCoverage,
  addVacation,
  createWorkShift,
  deleteWorkShift,
  getShiftOverview,
  removeShiftCoverage,
  removeVacation,
  setEmployeeShift,
  setShiftDayStatus,
  toISODateLocal,
  updateWorkShift,
} from "./shifts";
import { buildTvSummary, getTvEnvironment, getTvUpsStatus } from "./tv";
import { buildTemperaturePoints } from "./thermostatHistory";
import {
  decryptGlpiSecret,
  encryptGlpiSecret,
  testGlpiConnection,
} from "./glpi";
import { syncConfiguredGlpi } from "./glpiSync";
import {
  createGlpiTicket,
  debugGlpiRawPath,
  getGlpiPersonalTickets,
  getGlpiTicketDetails,
  listGlpiTicketCategories,
  listGlpiTickets,
  listGlpiUsers,
} from "./glpiTickets";
import {
  AI_PROVIDER_DEFAULTS,
  decryptAiToken,
  encryptAiToken,
  explainWithAi,
  listAiProvidersForClient,
  testAiConnection,
} from "./aiProviders";
import {
  deleteAiProvider,
  getAiProvider,
  listAiProviders,
  removeAiProviderToken,
  saveAiProvider,
  setAiProviderActive,
  setDefaultAiProvider,
} from "./db";
import { whatsappService } from "./whatsapp/service";
import {
  listEnvironmentAlertTargets,
  normalizeEnvironmentAlertTarget,
} from "./environmentAlerts";
import {
  checkLoginAllowed,
  clearLoginFailures,
  createRecoveryCodes,
  decryptSecret,
  enableTwoFactor,
  generateTotpSecret,
  getTwoFactor,
  recordAudit,
  recordLoginFailure,
  resetTwoFactor,
  saveTwoFactorSecret,
  verifyTotp,
} from "./security";

// Funções auxiliares para sugerir configurações de modelos
interface ModelInfo {
  id: string;
  context_window?: number;
  model_type?: string;
  supports_thinking?: boolean;
  supports_tools?: boolean;
}

function getSuggestedConfig(model: ModelInfo, isNvidia: boolean, isGroq: boolean) {
  const lowerId = model.id.toLowerCase();
  const modelType = model.model_type?.toLowerCase() || "";
  
  // Se a API fornece informações estruturadas, use-as
  if (model.context_window || model.model_type) {
    const extraPayload: Record<string, unknown> = {};
    
    // Adicionar enable_thinking se suportado
    if (model.supports_thinking) {
      extraPayload.chat_template_kwargs = { enable_thinking: true };
    }
    
    // Adicionar parallel_tool_calls se suportado e for NVIDIA
    if (model.supports_tools && isNvidia) {
      extraPayload.parallel_tool_calls = true;
    }
    
    // Determinar maxTokens baseado no context_window
    let maxTokens = 2048;
    if (model.context_window) {
      // Usar 50% do context_window, mas máximo de 8192
      maxTokens = Math.min(Math.floor(model.context_window * 0.5), 8192);
      maxTokens = Math.max(maxTokens, 512); // Mínimo de 512
    }
    
    // Determinar temperatura baseado no tipo de modelo
    let temperature = 0.5;
    if (modelType === "vlm" || lowerId.includes("vision") || lowerId.includes("vl")) {
      temperature = isNvidia ? 1 : 0.5;
    } else if (modelType === "reasoning" || lowerId.includes("reason") || lowerId.includes("nemotron")) {
      temperature = 1;
    } else if (lowerId.includes("embed")) {
      temperature = 0;
      maxTokens = Math.min(maxTokens, 512);
    }
    
    return {
      temperature,
      topP: isNvidia && (modelType === "vlm" || modelType === "reasoning") ? 0.95 : 1,
      maxCompletionTokens: maxTokens,
      extraPayloadJson: Object.keys(extraPayload).length > 0 ? JSON.stringify(extraPayload) : null,
    };
  }
  
  // Fallback: usar heurísticas baseadas no nome do modelo
  if (isNvidia) {
    // Modelos de visão (VLM)
    if (lowerId.includes("vl") || lowerId.includes("vision")) {
      return {
        temperature: 1,
        topP: 0.95,
        maxCompletionTokens: 4096,
        extraPayloadJson: JSON.stringify({
          chat_template_kwargs: { enable_thinking: true },
          parallel_tool_calls: true,
        }),
      };
    }
    
    // Modelos de raciocínio (reasoning)
    if (lowerId.includes("reason") || lowerId.includes("nemotron")) {
      return {
        temperature: 1,
        topP: 0.95,
        maxCompletionTokens: 8192,
        extraPayloadJson: JSON.stringify({
          chat_template_kwargs: { enable_thinking: true },
        }),
      };
    }
    
    // Modelos de embedding
    if (lowerId.includes("embed")) {
      return {
        temperature: 0,
        topP: 1,
        maxCompletionTokens: 512,
        extraPayloadJson: null,
      };
    }
  }
  
  if (isGroq) {
    // Modelos Llama grandes
    if (lowerId.includes("llama-3.3") || lowerId.includes("70b")) {
      return {
        temperature: 0.5,
        topP: 1,
        maxCompletionTokens: 8192,
        extraPayloadJson: null,
      };
    }
    
    // Modelos de visão
    if (lowerId.includes("vision")) {
      return {
        temperature: 0.5,
        topP: 1,
        maxCompletionTokens: 4096,
        extraPayloadJson: null,
      };
    }
    
    // Modelos menores/rápidos
    if (lowerId.includes("8b") || lowerId.includes("9b")) {
      return {
        temperature: 0.7,
        topP: 1,
        maxCompletionTokens: 4096,
        extraPayloadJson: null,
      };
    }
  }
  
  // Configuração padrão
  return {
    temperature: 0.5,
    topP: 1,
    maxCompletionTokens: 2048,
    extraPayloadJson: null,
  };
}

const deviceTypeSchema = z.enum([
  "printer",
  "network",
  "router",
  "access_point",
  "ups",
  "server",
  "hyper_v",
  "vmware",
  "desktop",
  "notebook",
  "qemu",
  "docking_station",
  "rack_mount_chassis",
  "facial",
  "thermostat",
  "other",
]);
const snmpVersionSchema = z.enum(["v1", "v2c", "v3"]);
const snmpProfileModeSchema = z.enum(["automatic", "manual"]);
/** Horário de turno no formato HH:MM; string vazia vira null (horário variável). */
const shiftTimeSchema = z
  .string()
  .trim()
  .max(5)
  .refine(
    value => value === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(value),
    "Use o formato HH:MM (24 horas)"
  )
  .transform(value => (value === "" ? null : value));
const ipv4CidrSchema = z
  .string()
  .trim()
  .regex(
    /^(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/,
    "Use o formato IPv4/CIDR, como 192.168.1.0/24"
  )
  .refine(value => {
    const [ip, prefix] = value.split("/");
    const octets = ip.split(".").map(Number);
    return (
      octets.every(octet => octet >= 0 && octet <= 255) && Number(prefix) <= 32
    );
  }, "Informe uma rede IPv4 válida com prefixo entre /0 e /32");
const localProcedure = protectedProcedure;
const localAdminProcedure = adminProcedure;
function requestIp(req: { ip?: string; headers: Record<string, unknown> }) {
  const forwarded = req.headers["x-forwarded-for"];
  return (
    (typeof forwarded === "string" ? forwarded.split(",")[0] : req.ip) ||
    "unknown"
  );
}

/**
 * Converte uma falha em motivo legível para a auditoria. O tRPC embrulha
 * erros de validação do zod como causa; extraímos as mensagens dos issues
 * para o registro não ficar com JSON cru.
 */
function describeAuditFailure(error: unknown): string {
  if (!(error instanceof Error)) return "erro desconhecido";
  const cause = error.cause as
    | { issues?: Array<{ message?: string }> }
    | undefined
    | null;
  const issues = cause?.issues;
  if (Array.isArray(issues) && issues.length > 0) {
    const messages = issues
      .map(issue => issue?.message)
      .filter((message): message is string => Boolean(message));
    if (messages.length > 0) return messages.join("; ").slice(0, 300);
  }
  return (error.message || "erro desconhecido").slice(0, 300);
}

/**
 * Registra automaticamente na central de auditoria as mutações administrativas
 * que usam este middleware: quem executou, quando, de qual IP/navegador e o
 * resultado (sucesso ou falha com o motivo). Consultas não são auditadas.
 * Falha de gravação na auditoria nunca bloqueia a operação de negócio.
 */
const auditMiddleware = t.middleware(async ({ ctx, next, type, path }) => {
  if (type !== "mutation") return next();
  const info = auditInfo(path);
  // A inspeção da requisição é defensiva: auditoria nunca pode quebrar a
  // operação (contextos de teste podem não expor todos os métodos).
  let auditBase: {
    userId: number | null;
    username: string | null;
    ipAddress: string | null;
    userAgent: string | null;
  };
  try {
    auditBase = {
      userId: ctx.user?.id ?? null,
      username: ctx.user?.username ?? null,
      ipAddress: requestIp(ctx.req),
      userAgent: ctx.req.get?.("user-agent") ?? null,
    };
  } catch {
    auditBase = {
      userId: ctx.user?.id ?? null,
      username: ctx.user?.username ?? null,
      ipAddress: null,
      userAgent: null,
    };
  }
  const recordFailure = async (reason: string) => {
    try {
      await recordAudit({
        ...auditBase,
        eventType: info.eventType,
        result: "FAILURE",
        description: `${info.description} — falha: ${reason.slice(0, 300)}`,
      });
    } catch (auditError) {
      console.warn("[Audit] Falha ao registrar evento de falha:", auditError);
    }
  };
  try {
    const result = await next();
    // No tRPC v11, falhas a jusante chegam como resultado { ok: false }
    // (o callRecursive converte exceções dos middlewares em resultado a
    // cada nível), e não como exceção atravessando o next().
    if (result.ok) {
      try {
        await recordAudit({
          ...auditBase,
          eventType: info.eventType,
          result: "SUCCESS",
          description: info.description,
        });
      } catch (error) {
        console.warn("[Audit] Falha ao registrar evento de sucesso:", error);
      }
    } else {
      await recordFailure(describeAuditFailure(result.error));
    }
    return result;
  } catch (error) {
    await recordFailure(describeAuditFailure(error));
    throw error;
  }
});

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => {
      if (!opts.ctx.user) return null;
      const {
        passwordHash: _passwordHash,
        twoFactorSecret: _twoFactorSecret,
        twoFactorPendingSecret: _twoFactorPendingSecret,
        ...safeUser
      } = opts.ctx.user;
      return safeUser;
    }),
    localLogin: publicProcedure
      .input(
        z.object({
          username: z.string().trim().min(1).max(80),
          password: z.string().min(1).max(200),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const ipAddress = requestIp(ctx.req);
        const allowed = await checkLoginAllowed(input.username, ipAddress);
        if (!allowed.allowed) {
          await recordAudit({
            eventType: "LOGIN_BLOCKED",
            result: "BLOCKED",
            description: "Tentativa bloqueada por excesso de falhas",
            username: input.username,
            ipAddress,
            userAgent: ctx.req.get("user-agent"),
          });
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: "Não foi possível autenticar. Tente novamente mais tarde.",
          });
        }
        const user = await authenticateLocalUser(
          input.username,
          input.password
        );
        if (!user) {
          const failure = await recordLoginFailure(input.username, ipAddress);
          await recordAudit({
            eventType: failure.blocked ? "LOGIN_BLOCKED" : "LOGIN_FAILED",
            result: failure.blocked ? "BLOCKED" : "FAILURE",
            description: "Credenciais inválidas",
            username: input.username,
            ipAddress,
            userAgent: ctx.req.get("user-agent"),
          });
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Usuário ou senha inválidos",
          });
        }
        await clearLoginFailures(input.username, ipAddress);
        const factor = await getTwoFactor(user.id);
        // SECURITY RISK: the requested admin/admin bypass remains only for the
        // initial account before 2FA is confirmed. It must never skip an active factor.
        const bypassUsername =
          process.env.SNMPWATCH_2FA_BYPASS_USERNAME || "admin";
        const bypassPassword =
          process.env.SNMPWATCH_2FA_BYPASS_PASSWORD || "admin";
        const hasConfirmedTwoFactor = Boolean(
          factor?.enabled && factor.confirmedAt && factor.secretEncrypted
        );
        const bypassTwoFactorForInitialAdmin =
          !hasConfirmedTwoFactor &&
          user.username === bypassUsername &&
          input.password === bypassPassword;
        if (bypassTwoFactorForInitialAdmin) {
          console.warn(
            "[Security] RISCO: bypass 2FA admin/admin usado. Não exponha o SNMPWatch publicamente; configure SNMPWATCH_2FA_BYPASS_USERNAME/PASSWORD."
          );
        }
        if (hasConfirmedTwoFactor)
          return {
            success: true as const,
            requiresTwoFactor: true as const,
            challengeToken: await createTwoFactorChallenge(user.id),
          };
        const token = await createLocalSession(user.username!, {
          ipAddress,
          userAgent: ctx.req.get("user-agent"),
        });
        ctx.res.cookie(LOCAL_COOKIE_NAME, token, {
          ...getSessionCookieOptions(ctx.req),
          maxAge: 8 * 60 * 60 * 1000,
        });
        await recordAudit({
          eventType: "LOGIN_SUCCESS",
          result: "SUCCESS",
          description: bypassTwoFactorForInitialAdmin
            ? "Login local do administrador inicial concluído sem 2FA"
            : "Login local concluído",
          userId: user.id,
          username: user.username,
          ipAddress,
          userAgent: ctx.req.get("user-agent"),
        });
        return { success: true as const, requiresTwoFactor: false as const };
      }),
    verifyTwoFactor: publicProcedure
      .input(
        z.object({
          challengeToken: z.string().min(1),
          code: z.string().trim().min(6).max(20),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const userId = await verifyTwoFactorChallenge(
          input.challengeToken,
          input.code
        );
        if (!userId)
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Código inválido ou expirado",
          });
        const user = await getUserById(userId);
        if (!user || user.isActive !== 1 || !user.username)
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Não foi possível concluir a autenticação",
          });
        const token = await createLocalSession(user.username, {
          ipAddress: requestIp(ctx.req),
          userAgent: ctx.req.get("user-agent"),
        });
        ctx.res.cookie(LOCAL_COOKIE_NAME, token, {
          ...getSessionCookieOptions(ctx.req),
          maxAge: 8 * 60 * 60 * 1000,
        });
        await recordAudit({
          eventType: "LOGIN_SUCCESS",
          result: "SUCCESS",
          description: "Login com 2FA concluído",
          userId: user.id,
          username: user.username,
          ipAddress: requestIp(ctx.req),
          userAgent: ctx.req.get("user-agent"),
        });
        return { success: true as const };
      }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const localCookie = ctx.req.headers.cookie?.match(
        /(?:^|;\s*)snmpwatch_local_session=([^;]+)/
      )?.[1];
      revokeLocalSession(localCookie);
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      ctx.res.clearCookie(LOCAL_COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
    twoFactorSetup: protectedProcedure.mutation(async ({ ctx }) => {
      const secret = generateTotpSecret();
      await saveTwoFactorSecret(ctx.user.id, secret);
      return {
        secret,
        issuer: "SNMPWatch",
        account: ctx.user.username || ctx.user.email || String(ctx.user.id),
        otpauthUrl: `otpauth://totp/SNMPWatch:${encodeURIComponent(ctx.user.username || String(ctx.user.id))}?secret=${secret}&issuer=SNMPWatch`,
      };
    }),
    twoFactorStatus: protectedProcedure.query(async ({ ctx }) => {
      const factor = await getTwoFactor(ctx.user.id);
      return {
        enabled: Boolean(
          factor?.enabled && factor.confirmedAt && factor.secretEncrypted
        ),
        confirmedAt: factor?.confirmedAt ?? null,
        setupPending: Boolean(factor?.pendingSecretEncrypted),
      };
    }),
    twoFactorConfirm: protectedProcedure
      .input(z.object({ code: z.string().regex(/^\d{6}$/) }))
      .mutation(async ({ input, ctx }) => {
        const factor = await getTwoFactor(ctx.user.id);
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
        await enableTwoFactor(ctx.user.id, factor.pendingSecretEncrypted);
        const codes = await createRecoveryCodes(ctx.user.id);
        await recordAudit({
          eventType: "2FA_ENABLED",
          result: "SUCCESS",
          description: "Segundo fator ativado",
          userId: ctx.user.id,
          username: ctx.user.username,
        });
        return { codes };
      }),
    twoFactorReset: protectedProcedure.mutation(async ({ ctx }) => {
      await resetTwoFactor(ctx.user.id);
      await recordAudit({
        eventType: "2FA_DISABLED",
        result: "SUCCESS",
        description: "Segundo fator removido pelo próprio usuário",
        userId: ctx.user.id,
        username: ctx.user.username,
      });
      return { success: true as const };
    }),
  }),

  security: router({
    audit: localAdminProcedure
      .input(
        z
          .object({
            userId: z.number().int().positive().optional(),
            actor: z.string().trim().max(120).optional(),
            eventType: z.string().max(60).optional(),
            result: z.string().max(20).optional(),
            from: z.coerce.date().optional(),
            to: z.coerce.date().optional(),
            limit: z.number().int().min(1).max(500).default(100),
          })
          .optional()
      )
      .query(async ({ input, ctx }) => {
        const db = await getDb();
        if (!db) return [];
        await recordAudit({
          eventType: "AUDIT_VIEWED",
          result: "SUCCESS",
          description: "Consulta da central de auditoria",
          userId: ctx.user.id,
          username: ctx.user.username,
        });
        const filters = [
          input?.userId
            ? eq(securityAuditLogs.userId, input.userId)
            : undefined,
          // Filtro por Usuário / IP: casa com o nome do usuário ou com o IP
          // de origem (parcial, case-insensitive no SQLite para ASCII).
          input?.actor
            ? or(
                like(securityAuditLogs.username, `%${input.actor}%`),
                like(securityAuditLogs.ipAddress, `%${input.actor}%`)
              )
            : undefined,
          input?.eventType
            ? eq(securityAuditLogs.eventType, input.eventType)
            : undefined,
          input?.result
            ? eq(securityAuditLogs.result, input.result)
            : undefined,
          input?.from
            ? gte(securityAuditLogs.occurredAt, input.from)
            : undefined,
          input?.to ? lte(securityAuditLogs.occurredAt, input.to) : undefined,
        ].filter(Boolean) as any[];
        return db
          .select()
          .from(securityAuditLogs)
          .where(filters.length ? and(...filters) : undefined)
          .orderBy(desc(securityAuditLogs.occurredAt))
          .limit(input?.limit ?? 100);
      }),
    sessions: localAdminProcedure.query(async () => {
      const db = await getDb();
      if (!db) return [];
      return db
        .select()
        .from(authSessions)
        .where(
          sql`${authSessions.revokedAt} IS NULL AND ${authSessions.expiresAt} > unixepoch() * 1000`
        )
        .orderBy(desc(authSessions.lastSeenAt));
    }),
    revokeSession: localAdminProcedure
      .input(z.object({ id: z.string().uuid() }))
      .mutation(async ({ input, ctx }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        await db
          .update(authSessions)
          .set({ revokedAt: new Date() })
          .where(eq(authSessions.id, input.id));
        await recordAudit({
          eventType: "SESSION_REVOKED",
          result: "SUCCESS",
          description: "Sessão revogada pelo administrador",
          userId: ctx.user.id,
          username: ctx.user.username,
          sessionId: input.id,
        });
        return { success: true as const };
      }),
  }),

  users: router({
    list: adminProcedure.query(() => listUsers()),
    twoFactorSetup: adminProcedure
      .input(z.object({ userId: z.number().int().positive() }))
      .mutation(async ({ input, ctx }) => {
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
    twoFactorConfirm: adminProcedure
      .input(
        z.object({
          userId: z.number().int().positive(),
          code: z.string().regex(/^\d{6}$/),
        })
      )
      .mutation(async ({ input, ctx }) => {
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
    testWhatsApp: adminProcedure
      .input(z.object({ userId: z.number().int().positive() }))
      .mutation(async ({ input }) => {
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
    update: adminProcedure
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
  }),

  shifts: router({
    // Sem `date` usa o dia atual; com `date` (AAAA-MM-DD) consulta outra data
    // (ex.: planejar cobertura de férias). Férias só afetam o dia consultado.
    overview: localProcedure
      .input(
        z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).optional()
      )
      .query(({ input }) => {
        if (input?.date) {
          // Para a data de hoje, usa o instante real (marcador "Agora" e
          // faixas de deslocamento corretos); demais datas usam o meio-dia
          // local para evitar deslocamento de fuso.
          if (input.date === toISODateLocal(new Date()))
            return getShiftOverview();
          const queried = new Date(`${input.date}T12:00:00`);
          if (Number.isNaN(queried.getTime()))
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Data inválida",
            });
          return getShiftOverview(queried);
        }
        return getShiftOverview();
      }),
    createShift: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          name: z.string().trim().min(1).max(80),
          startTime: shiftTimeSchema,
          endTime: shiftTimeSchema,
        })
      )
      .mutation(async ({ input }) => {
        try {
          return await createWorkShift(input);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "Erro ao criar turno",
          });
        }
      }),
    updateShift: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          id: z.number().int().positive(),
          name: z.string().trim().min(1).max(80),
          startTime: shiftTimeSchema,
          endTime: shiftTimeSchema,
        })
      )
      .mutation(async ({ input }) => {
        try {
          return await updateWorkShift(input.id, input);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "Erro ao salvar turno",
          });
        }
      }),
    deleteShift: localAdminProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        try {
          return await deleteWorkShift(input.id);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "Erro ao excluir turno",
          });
        }
      }),
    setEmployeeShift: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          userId: z.number().int().positive(),
          shiftId: z.number().int().positive().nullable(),
        })
      )
      .mutation(async ({ input }) => {
        try {
          return await setEmployeeShift(input.userId, input.shiftId);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "Erro ao salvar turno",
          });
        }
      }),
    setDayStatus: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          userId: z.number().int().positive(),
          weekday: z.number().int().min(0).max(6),
          status: z.enum(["work", "home", "off"]),
        })
      )
      .mutation(async ({ input }) => {
        try {
          return await setShiftDayStatus(
            input.userId,
            input.weekday,
            input.status
          );
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "Erro ao salvar escala",
          });
        }
      }),
    addCoverage: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          coverUserId: z.number().int().positive(),
          coveredUserId: z.number().int().positive(),
          weekday: z.number().int().min(0).max(6),
          coverageType: z.enum(["replace", "accompany"]).optional().default("replace"),
        })
      )
      .mutation(async ({ input }) => {
        try {
          return await addShiftCoverage(input);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error
                ? error.message
                : "Erro ao salvar cobertura",
          });
        }
      }),
    removeCoverage: localAdminProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        try {
          return await removeShiftCoverage(input.id);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error
                ? error.message
                : "Erro ao remover cobertura",
          });
        }
      }),
    addVacation: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          userId: z.number().int().positive(),
          startDate: z
            .string()
            .trim()
            .regex(/^\d{4}-\d{2}-\d{2}$/),
          endDate: z
            .string()
            .trim()
            .regex(/^\d{4}-\d{2}-\d{2}$/),
        })
      )
      .mutation(async ({ input }) => {
        try {
          return await addVacation(input);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error
                ? error.message
                : "Erro ao cadastrar férias",
          });
        }
      }),
    removeVacation: localAdminProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        try {
          return await removeVacation(input.id);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "Erro ao remover férias",
          });
        }
      }),
  }),

  // Painel público para TV (wallboard). Não exige autenticação; os dados são
  // sanitizados em server/tv.ts (sem IP, credenciais ou nomes de usuário).
  tv: router({
    summary: publicProcedure.query(async () => {
      const [overview, allAlerts, shiftOverview, ups, environment, computers] =
        await Promise.all([
          getOverview(),
          listAlerts(),
          getShiftOverview(),
          getTvUpsStatus(),
          getTvEnvironment(),
          countGlpiConnectivity(),
        ]);
      return buildTvSummary({
        now: new Date(),
        overview,
        alerts: allAlerts,
        ups,
        environment,
        computers,
        shift: {
          dateLabel: shiftOverview.today.dateLabel,
          weekday: shiftOverview.today.weekday,
          currentShiftIds: shiftOverview.today.currentShiftIds,
          shifts: shiftOverview.shifts.map(shift => ({
            id: shift.id,
            name: shift.name,
            startTime: shift.startTime,
            endTime: shift.endTime,
            hoursLabel: shift.hoursLabel,
          })),
          entries: shiftOverview.today.entries.map(entry => ({
            userId: entry.userId,
            name: entry.name,
            shiftId: entry.shiftId,
            shiftName: entry.shiftName,
            shiftHours: entry.shiftHours,
            status: entry.status,
            onVacation: entry.onVacation,
            vacationReturn: entry.vacationReturn,
            coverageNeeded: entry.coverageNeeded,
            covering: entry.covering,
            coveredBy: entry.coveredBy,
          })),
        },
      });
    }),
  }),

  overview: router({
    summary: localProcedure.query(() => getOverview()),
  }),

  alerts: router({
    list: localProcedure.query(() => listAlerts()),
    occurrences: localProcedure
      .input(z.object({ alertId: z.number().int().positive() }))
      .query(({ input }) => listAlertOccurrences(input.alertId)),
    acknowledge: localAdminProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input }) => acknowledgeAlert(input.id)),
    resolve: localAdminProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input }) => resolveAlertById(input.id)),
    explain: localProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        const alert = await getAlertById(input.id);
        if (!alert)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Alerta não encontrado",
          });
        const explanation = await explainWithAi({
          alerta: {
            id: alert.id,
            tipo: alert.type,
            severidade: alert.severity,
            descricaoOriginal: alert.description,
            status: alert.status,
            abertoEm: alert.openedAt,
            ultimaOcorrencia: alert.lastSeenAt,
            ocorrencias: alert.occurrenceCount,
            detalhes: alert.detailsJson ? JSON.parse(alert.detailsJson) : null,
          },
        });
        if (!explanation)
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "A integração de IA está desabilitada",
          });
        return explanation;
      }),
  }),

  ai: router({
    /** Lista todos os provedores cadastrados (sem expor tokens). */
    providers: localAdminProcedure.query(() => listAiProvidersForClient()),
    /** Presets disponíveis para adicionar um novo provedor. */
    presets: localAdminProcedure.query(() => AI_PROVIDER_DEFAULTS),
    /** Lista modelos disponíveis baseado no endereço da API. */
    listModels: localAdminProcedure
      .input(z.object({ 
        apiBaseUrl: z.string().url(), 
        token: z.string().optional(),
        hasStoredToken: z.boolean().optional()
      }))
      .query(async ({ input }) => {
        const baseUrl = input.apiBaseUrl.replace(/\/chat\/completions\/?$/, "").replace(/\/$/, "");
        
        // Determinar tipo de API baseado na URL
        const isNvidia = baseUrl.includes("integrate.api.nvidia.com");
        const isGroq = baseUrl.includes("api.groq.com");
        
        // Groq requer token (novo ou armazenado)
        if (isGroq && !input.token && !input.hasStoredToken) {
          return { models: [], source: "groq", requiresToken: true };
        }
        
        try {
          const headers: Record<string, string> = { "Accept": "application/json" };
          
          // Adicionar token se fornecido
          if (input.token) {
            headers["Authorization"] = `Bearer ${input.token}`;
          }
          
          const response = await fetch(`${baseUrl}/models`, {
            headers,
            signal: AbortSignal.timeout(10_000),
          });
          
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }
          
          const data = await response.json() as { 
            data?: Array<{ 
              id: string;
              context_window?: number;
              model_type?: string;
              supports_thinking?: boolean;
              supports_tools?: boolean;
            }> 
          };
          
          // Retorna modelos com sugestões de configuração baseadas nas informações da API
          return {
            models: (data.data || []).map(model => ({
              id: model.id,
              name: model.id,
              suggestedConfig: getSuggestedConfig(model, isNvidia, isGroq),
            })).sort((a, b) => a.id.localeCompare(b.id)),
            source: isNvidia ? "nvidia" : isGroq ? "groq" : "unknown",
            requiresToken: false,
          };
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Erro ao buscar modelos: ${error instanceof Error ? error.message : "erro desconhecido"}`,
          });
        }
      }),
    /** Salva/cria um provedor. Token vazio mantém o já armazenado. */
    save: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          id: z.number().int().positive().optional(),
          name: z.string().trim().min(1).max(120),
          provider: z.string().trim().min(1).max(60),
          apiBaseUrl: z.string().trim().url().max(300),
          model: z.string().trim().min(1).max(160),
          token: z.string().trim().max(1000).optional(),
          temperature: z.number().min(0).max(2),
          maxCompletionTokens: z.number().int().min(128).max(8192),
          topP: z.number().min(0).max(1).optional(),
          extraPayloadJson: z.string().max(4000).nullable().optional(),
          isActive: z.boolean(),
          isDefault: z.boolean().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const current = input.id ? await getAiProvider(input.id) : undefined;
        if (input.isActive && !input.token && !current?.apiTokenEncrypted)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Informe um token válido antes de ativar o provedor",
          });
        await saveAiProvider({
          id: input.id,
          name: input.name,
          provider: input.provider,
          apiBaseUrl: input.apiBaseUrl,
          model: input.model,
          apiTokenEncrypted: input.token
            ? encryptAiToken(input.token)
            : undefined,
          temperature: input.temperature,
          maxCompletionTokens: input.maxCompletionTokens,
          topP: input.topP,
          extraPayloadJson: input.extraPayloadJson ?? null,
          isActive: input.isActive,
          isDefault: input.isDefault,
        });
        return { success: true as const };
      }),
    /** Define qual provedor é o ativo/padrão para explicar alertas. */
    setDefault: localAdminProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        await setDefaultAiProvider(input.id);
        return { success: true as const };
      }),
    /** Ativa/desativa individualmente um provedor. */
    setActive: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({ id: z.number().int().positive(), isActive: z.boolean() })
      )
      .mutation(async ({ input }) => {
        await setAiProviderActive(input.id, input.isActive);
        return { success: true as const };
      }),
    /** Remove a credencial (token) de um provedor sem excluí-lo. */
    removeToken: localAdminProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        await removeAiProviderToken(input.id);
        return { success: true as const };
      }),
    /** Exclui um provedor cadastrado. */
    remove: localAdminProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        await deleteAiProvider(input.id);
        return { success: true as const };
      }),
    /** Testa a conexão de um provedor específico. */
    test: localAdminProcedure
      .input(
        z.object({
          providerId: z.number().int().positive().optional(),
          apiBaseUrl: z.string().trim().url().max(300).optional(),
          model: z.string().trim().min(1).max(160).optional(),
          token: z.string().trim().max(1000).optional(),
          temperature: z.number().min(0).max(2).optional(),
          maxCompletionTokens: z.number().int().min(128).max(8192).optional(),
          topP: z.number().min(0).max(1).optional(),
          extraPayloadJson: z.string().max(4000).nullable().optional(),
        })
      )
      .mutation(async ({ input }) => {
        try {
          return await testAiConnection(input);
        } catch (error) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              error instanceof Error ? error.message : "Falha no teste de conexão",
          });
        }
      }),
  }),

  weather: router({
    config: localProcedure.query(async () => {
      const settings = await getWeatherSettings();
      return {
        ...(settings ?? DEFAULT_WEATHER_SETTINGS),
        enabled: settings ? settings.enabled === 1 : true,
        displayName: settings?.displayName ?? "",
      };
    }),
    save: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          enabled: z.boolean(),
          latitude: z.number().min(-90).max(90),
          longitude: z.number().min(-180).max(180),
          locationName: z.string().trim().min(1).max(200),
          displayName: z.string().trim().max(200).optional(),
          timezone: z.string().trim().min(1).max(80),
          refreshIntervalMinutes: z.union([
            z.literal(15),
            z.literal(30),
            z.literal(60),
          ]),
        })
      )
      .mutation(async ({ input }) => {
        await saveWeatherSettings(input);
        return { success: true } as const;
      }),
    geocode: localProcedure
      .input(z.object({ query: z.string().trim().min(2).max(100) }))
      .query(async ({ input }) => {
        const params = new URLSearchParams({
          name: input.query,
          count: "8",
          language: "pt",
          format: "json",
        });
        const response = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?${params}`,
          { signal: AbortSignal.timeout(8000) }
        );
        if (!response.ok)
          throw new Error(`Geocoding respondeu HTTP ${response.status}`);
        const data = (await response.json()) as {
          results?: Array<{
            id: number;
            name: string;
            latitude: number;
            longitude: number;
            timezone: string;
            admin1?: string;
            country?: string;
          }>;
        };
        return (data.results ?? []).map(item => ({
          id: item.id,
          name: item.name,
          region: item.admin1 ?? "",
          country: item.country ?? "",
          latitude: item.latitude,
          longitude: item.longitude,
          timezone: item.timezone,
        }));
      }),
    forecast: localProcedure.query(async () => {
      const settings = await getWeatherSettings();
      return getLocalWeatherForecast({
        ...(settings ?? DEFAULT_WEATHER_SETTINGS),
        enabled: settings ? settings.enabled === 1 : true,
        displayName: settings?.displayName ?? "",
      });
    }),
  }),

  glpi: router({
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
  }),

  facial: router({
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
  }),

  devices: router({
    profiles: localProcedure.query(() =>
      BUILTIN_SNMP_PROFILES.map(profile => ({
        key: profile.key,
        name: profile.name,
        manufacturer: profile.manufacturer,
        model: profile.model,
        deviceType: profile.deviceType,
        builtIn: profile.builtIn,
      }))
    ),
    list: localProcedure.query(async () => {
      const result = await listDevices();
      return result ?? [];
    }),
    windowsOverview: localProcedure.query(() => getWindowsComputerOverview()),
    metrics: localProcedure
      .input(z.object({ deviceId: z.number().int().positive() }))
      .query(({ input }) => listDeviceMetrics(input.deviceId)),
    temperatureHistory: localProcedure
      .input(
        z.object({
          deviceId: z.number().int().positive(),
          hours: z.number().min(1).max(168).default(12),
        })
      )
      .query(async ({ input }) => {
        const device = await getDeviceById(input.deviceId);
        if (!device)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Dispositivo não encontrado",
          });
        const since = new Date(Date.now() - input.hours * 3_600_000);
        const rows = await listEnvironmentMetricHistory(input.deviceId, since);
        const points = buildTemperaturePoints(
          rows.map(row => ({
            metricKey: row.metricKey,
            valueNumeric: row.valueNumeric,
            observedAt: row.observedAt,
          }))
        );
        return {
          device: {
            id: device.id,
            name: device.name,
            ipAddress: device.ipAddress,
          },
          hours: input.hours,
          points,
        };
      }),
    investigateInterface: localProcedure
      .input(
        z.object({
          deviceId: z.number().int().positive(),
          ifIndex: z.number().int().positive(),
          windowMinutes: z
            .enum(["15", "60", "360", "1440", "10080"])
            .default("60"),
        })
      )
      .mutation(async ({ input }) => {
        const device = await getDeviceById(input.deviceId);
        if (!device)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Dispositivo não encontrado",
          });
        if (!["network", "router", "access_point"].includes(device.deviceType))
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "O dispositivo não possui coleta de interfaces SNMP",
          });
        if (device.snmpVersion === "v3")
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "SNMPv3 ainda não é suportado pelo coletor",
          });
        const prefix = `port_${input.ifIndex}_`;
        const since = new Date(
          Date.now() - Number(input.windowMinutes) * 60_000
        );
        const history = await listInterfaceMetricHistory(input.deviceId, since);
        try {
          const result = await pollDevice(device);
          const live = (result.networkMetrics ?? []).filter(metric =>
            metric.metricKey.startsWith(prefix)
          );
          const points = history
            .filter(row => row.metricKey.startsWith(prefix))
            .map(row => ({
              metricKey: row.metricKey,
              label: row.label,
              valueNumeric: row.valueNumeric,
              valueText: row.valueText,
              unit: row.unit,
              observedAt: row.observedAt,
            }));
          const current = live.map(metric => ({
            metricKey: metric.metricKey,
            label: metric.label,
            valueNumeric: metric.valueNumeric,
            valueText: metric.valueText,
            unit: metric.unit,
            state:
              metric.valueNumeric === null && !metric.valueText
                ? "unsupported"
                : "available",
          }));
          const currentByKey = new Map(
            current.map(metric => [metric.metricKey, metric])
          );
          const numericCurrent = (key: string) =>
            currentByKey.get(key)?.valueNumeric ?? null;
          const selectedName =
            currentByKey.get(`${prefix}status`)?.label.split(" · ")[0] ??
            `Interface ${input.ifIndex}`;
          const selectedHistory = points.filter(point =>
            /_(in_errors|out_discards)$/.test(point.metricKey)
          );
          const samplesByTime = new Map<
            number,
            Map<string, (typeof selectedHistory)[number]>
          >();
          for (const point of selectedHistory) {
            const time = new Date(point.observedAt).getTime();
            const sample =
              samplesByTime.get(time) ?? new Map<string, typeof point>();
            sample.set(point.metricKey, point);
            samplesByTime.set(time, sample);
          }
          const orderedSamples = [...samplesByTime.entries()].sort(
            ([left], [right]) => left - right
          );
          const previousCounters = new Map<string, number>();
          const counterTotals = new Map<
            string,
            {
              label: string;
              first: number | null;
              latest: number | null;
              increase: number;
              peakRate: number;
            }
          >();
          const trend = orderedSamples.map(([time, sample], sampleIndex) => {
            const elapsedMinutes =
              sampleIndex > 0
                ? Math.max(
                    (time - orderedSamples[sampleIndex - 1][0]) / 60_000,
                    1 / 60
                  )
                : null;
            let errorDelta = 0;
            let discardDelta = 0;
            let errorRate = 0;
            let discardRate = 0;
            for (const [metricKey, point] of sample) {
              if (point.valueNumeric === null) continue;
              const total = counterTotals.get(metricKey) ?? {
                label: point.label,
                first: point.valueNumeric,
                latest: point.valueNumeric,
                increase: 0,
                peakRate: 0,
              };
              total.latest = point.valueNumeric;
              const previous = previousCounters.get(metricKey);
              const delta =
                previous === undefined || point.valueNumeric < previous
                  ? 0
                  : point.valueNumeric - previous;
              const rate = elapsedMinutes ? delta / elapsedMinutes : 0;
              total.increase += delta;
              total.peakRate = Math.max(total.peakRate, rate);
              counterTotals.set(metricKey, total);
              previousCounters.set(metricKey, point.valueNumeric);
              if (metricKey.endsWith("_in_errors")) {
                errorDelta += delta;
                errorRate += rate;
              } else if (metricKey.endsWith("_out_discards")) {
                discardDelta += delta;
                discardRate += rate;
              }
            }
            return {
              observedAt: new Date(time),
              errorDelta,
              discardDelta,
              errorRatePerMinute: errorRate,
              discardRatePerMinute: discardRate,
            };
          });
          const resets: Array<{ metricKey: string; observedAt: Date }> = [];
          const counters = new Map<string, number>();
          for (const point of selectedHistory) {
            if (point.valueNumeric === null) continue;
            const previous = counters.get(point.metricKey);
            if (previous !== undefined && point.valueNumeric < previous)
              resets.push({
                metricKey: point.metricKey,
                observedAt: point.observedAt,
              });
            counters.set(point.metricKey, point.valueNumeric);
          }
          const groups = new Map<number, typeof current>();
          for (const metric of current) {
            const match = metric.metricKey.match(/^port_(\d+)_/);
            if (!match) continue;
            const index = Number(match[1]);
            groups.set(index, [...(groups.get(index) ?? []), metric]);
          }
          const neighbors = [...groups.entries()]
            .filter(
              ([index, metrics]) =>
                index !== input.ifIndex &&
                Math.abs(index - input.ifIndex) <= 2 &&
                metrics.some(metric => metric.metricKey.endsWith("_status"))
            )
            .sort(
              ([left], [right]) =>
                Math.abs(left - input.ifIndex) - Math.abs(right - input.ifIndex)
            )
            .slice(0, 4)
            .map(([index, metrics]) => ({
              ifIndex: index,
              name:
                metrics
                  .find(metric => metric.metricKey.endsWith("_status"))
                  ?.label.split(" · ")[0] ?? `Interface ${index}`,
              status:
                metrics.find(metric => metric.metricKey.endsWith("_status"))
                  ?.valueText ?? null,
              speed:
                metrics.find(metric => metric.metricKey.endsWith("_speed"))
                  ?.valueNumeric ?? null,
              utilization:
                metrics.find(metric =>
                  metric.metricKey.endsWith("_utilization")
                )?.valueNumeric ?? null,
              errorRatePerMinute:
                metrics.find(metric =>
                  metric.metricKey.endsWith("_in_errors_rate")
                )?.valueNumeric ?? null,
              discardRatePerMinute:
                metrics.find(metric =>
                  metric.metricKey.endsWith("_out_discards_rate")
                )?.valueNumeric ?? null,
            }));
          const selectedErrorRate =
            numericCurrent(`${prefix}in_errors_rate`) ??
            trend.at(-1)?.errorRatePerMinute ??
            0;
          const selectedDiscardRate =
            numericCurrent(`${prefix}out_discards_rate`) ??
            trend.at(-1)?.discardRatePerMinute ??
            0;
          const neighborRates = neighbors
            .flatMap(neighbor => [
              neighbor.errorRatePerMinute,
              neighbor.discardRatePerMinute,
            ])
            .filter((value): value is number => value !== null);
          const neighborMaxRate = neighborRates.length
            ? Math.max(...neighborRates)
            : 0;
          const hasErrors =
            selectedErrorRate > 0 ||
            selectedDiscardRate > 0 ||
            trend.some(
              sample => sample.errorDelta > 0 || sample.discardDelta > 0
            );
          const concentrated =
            hasErrors &&
            (neighborMaxRate === 0 ||
              selectedErrorRate + selectedDiscardRate > neighborMaxRate * 2);
          const utilization = numericCurrent(`${prefix}utilization`);
          const diagnosis = hasErrors
            ? {
                problem: concentrated
                  ? `Crescimento de erros concentrado na ${selectedName}`
                  : `A ${selectedName} apresenta crescimento de erros ou descartes`,
                evidence: [
                  `Taxa atual: ${selectedErrorRate.toFixed(2)} erros/min e ${selectedDiscardRate.toFixed(2)} descartes/min`,
                  `No intervalo: ${trend.reduce((sum, sample) => sum + sample.errorDelta, 0)} novos erros e ${trend.reduce((sum, sample) => sum + sample.discardDelta, 0)} novos descartes`,
                  neighbors.length
                    ? `Comparação local: maior taxa nas vizinhas ${neighborMaxRate.toFixed(2)} /min`
                    : "Não há leitura comparável de porta vizinha",
                  ...(utilization !== null
                    ? [`Utilização atual: ${utilization.toFixed(1)}%`]
                    : []),
                ],
                hypotheses:
                  utilization !== null && utilization >= 80
                    ? [
                        "congestionamento ou fila de saída",
                        "incompatibilidade de negociação duplex",
                        "problema físico no enlace",
                      ]
                    : [
                        "incompatibilidade ou falha física no enlace",
                        "problema no equipamento conectado",
                        "negociação duplex ou transceptor instável",
                      ],
                confidence:
                  concentrated && trend.length >= 2
                    ? "alta"
                    : trend.length >= 2
                      ? "moderada"
                      : "baixa",
                recommendations: [
                  "Validar cabos, transceptores e negociação duplex",
                  neighbors.length
                    ? "Comparar a taxa e o estado com as interfaces vizinhas exibidas"
                    : "Consultar LLDP e validar a porta no equipamento conectado",
                  "Acompanhar a evolução antes de substituir o equipamento",
                ],
              }
            : {
                problem:
                  "Nenhuma evidência atual de crescimento de erros ou descartes",
                evidence: [
                  "A leitura atual não apresentou taxa positiva",
                  `Foram analisadas ${trend.length} amostras no intervalo`,
                ],
                hypotheses: [],
                confidence: trend.length >= 2 ? "moderada" : "baixa",
                recommendations: [
                  "Manter o acompanhamento histórico",
                  "Não concluir causalidade somente por contador acumulado",
                ],
              };
          return {
            device: {
              id: device.id,
              name: device.name,
              ipAddress: device.ipAddress,
            },
            ifIndex: input.ifIndex,
            collectedAt: new Date(),
            collectionState: live.length ? "available" : "unsupported",
            current,
            history: points,
            resets,
            trend: trend.slice(-24),
            counters: [...counterTotals.values()],
            neighbors,
            topology:
              "topology" in result
                ? (result.topology?.lldp?.filter(
                    (link: { localPort?: number | null }) =>
                      link.localPort === input.ifIndex
                  ) ?? [])
                : [],
            diagnosis,
          };
        } catch (error) {
          throw new TRPCError({
            code: "TIMEOUT",
            message: `Falha na consulta SNMP da interface: ${error instanceof Error ? error.message : "erro desconhecido"}`,
          });
        }
      }),
    history: localProcedure
      .input(
        z.object({
          deviceId: z.number().int().positive(),
          limit: z.number().int().min(1).max(1000).default(200),
        })
      )
      .query(({ input }) =>
        listDeviceMetricSnapshots(input.deviceId, input.limit)
      ),
    audit: localProcedure
      .input(
        z.object({
          deviceId: z.number().int().positive(),
          limit: z.number().int().min(1).max(500).default(100),
        })
      )
      .query(({ input }) =>
        listDeviceAuditSnapshots(input.deviceId, input.limit)
      ),
    analysis: localProcedure
      .input(
        z.object({
          deviceId: z.number().int().positive(),
          limit: z.number().int().min(2).max(1000).default(1000),
        })
      )
      .query(({ input }) => getComputerAnalytics(input.deviceId, input.limit)),
    diagnostic: localProcedure
      .input(
        z.object({
          deviceId: z.number().int().positive(),
          kind: z.enum(["ping", "traceroute", "mtr"]),
        })
      )
      .mutation(async ({ input }) => {
        const device = await getDeviceById(input.deviceId);
        if (!device)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Dispositivo não encontrado",
          });
        return runDiagnostic(input.kind, device.ipAddress);
      }),
    locate: localProcedure
      .input(z.object({ query: z.string().trim().min(2).max(64) }))
      .query(async ({ input }) => {
        const needle = input.query.toLowerCase().replace(/[^0-9a-f:.]/g, "");
        const devices = ((await listDevices()) ?? []).filter(
          item =>
            ["network", "router", "access_point"].includes(item.deviceType) &&
            item.snmpVersion !== "v3"
        );
        const results = [] as Array<{
          device: string;
          ip: string;
          mac: string;
          port: number | null;
          source: string;
        }>;
        for (const device of devices) {
          try {
            const data = await collectNetworkLocator({
              ...device,
              snmpVersion: device.snmpVersion as "v1" | "v2c",
            });
            const arp = data.arp.filter(
              row =>
                row.ip === input.query ||
                row.mac.replace(/:/g, "") === needle.replace(/:/g, "")
            );
            const wanted = new Set(arp.map(row => row.mac));
            for (const row of data.fdb)
              if (
                wanted.has(row.mac) ||
                row.mac.replace(/:/g, "") === needle.replace(/:/g, "")
              )
                results.push({
                  device: device.name,
                  ip: arp.find(a => a.mac === row.mac)?.ip ?? input.query,
                  mac: row.mac,
                  port: row.port,
                  source: wanted.has(row.mac)
                    ? "ARP + tabela MAC"
                    : "somente tabela MAC",
                });
          } catch {
            /* um switch sem MIB ARP/FDB não interrompe os demais */
          }
        }
        return results;
      }),
    networkTraffic: localProcedure
      .input(
        z.object({ deviceIds: z.array(z.number().int().positive()).max(500) })
      )
      .query(({ input }) => listNetworkTrafficSummaries(input.deviceIds)),
    topology: localProcedure.query(() => listTopologyGraph()),
    refresh: localProcedure
      .input(z.object({ deviceId: z.number().int().positive() }))
      .mutation(async ({ input }) => {
        const device = await getDeviceById(input.deviceId);
        if (!device) throw new Error("Dispositivo não encontrado");
        if (device.snmpVersion === "v3")
          throw new Error("SNMPv3 ainda não é suportado pelo coletor");
        const result = await pollDevice(device);
        if (!device.manufacturer || !device.model)
          await updateDevice(device.id, {
            manufacturer:
              device.manufacturer ??
              inferManufacturer(
                `${result.sysDescr ?? ""} ${result.sysName ?? ""}`
              ),
            model: device.model ?? result.sysDescr?.slice(0, 160) ?? null,
          });
        if (device.deviceType === "printer") {
          const collectionStatus =
            "printerCollectionStatus" in result
              ? (result.printerCollectionStatus ?? "not_reported")
              : "not_reported";
          const printerMetrics =
            "printerMetrics" in result ? (result.printerMetrics ?? []) : [];
          if (collectionStatus === "ok")
            await replaceDeviceMetrics(device.id, printerMetrics);
          await upsertPrinterCollectionState({
            deviceId: device.id,
            status: collectionStatus,
            lastAttemptAt: new Date(),
            lastSuccessAt: collectionStatus === "ok" ? new Date() : undefined,
            errorCode:
              collectionStatus === "communication_error"
                ? "communication_error"
                : null,
            errorMessage:
              "printerCollectionError" in result
                ? (result.printerCollectionError ?? null)
                : null,
            durationMs: null,
          });
        } else if (device.deviceType === "ups") {
          if ((result.upsMetrics ?? []).length > 0)
            await replaceDeviceMetrics(device.id, result.upsMetrics ?? []);
        } else if (device.deviceType === "thermostat") {
          if ((result.environmentMetrics ?? []).length > 0)
            await replaceDeviceMetrics(
              device.id,
              result.environmentMetrics ?? []
            );
        } else if (
          "networkMetrics" in result &&
          (result.networkMetrics ?? []).length > 0
        ) {
          await replaceDeviceMetrics(device.id, result.networkMetrics ?? []);
        }
        if ("topology" in result && result.topology) {
          await replaceTopology(device.id, result.topology);
        }
        await recordDeviceCheck(device.id, { online: true });
        // Mesma lógica do ciclo de polling automático (server/polling.ts):
        // sem isso, um teste manual bem-sucedido vira o status do dispositivo
        // para "online" mas deixa os alertas de indisponibilidade órfãos,
        // porque o polling só os resolve na transição offline → online.
        if (device.status === "offline") {
          await resolveOperationalAlert(device.id, "device_offline");
          await resolveOperationalAlert(device.id, "device_flapping");
          await resolveOperationalAlert(device.id, "device_snmp_unreachable");
        }
        return { success: true, checkedAt: new Date() };
      }),
    config: localProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .query(async ({ input }) => {
        const device = await getDeviceById(input.id);
        if (!device) throw new Error("Dispositivo não encontrado");
        return {
          id: device.id,
          snmpVersion: device.snmpVersion,
          snmpCommunity: device.snmpCommunity,
          snmpProfileMode: device.snmpProfileMode,
          manualSnmpProfileKey: device.manualSnmpProfileKey,
          communityConfigured: Boolean(device.snmpCommunity),
          collectionState:
            device.deviceType === "printer"
              ? await getPrinterCollectionState(device.id)
              : null,
        };
      }),
    create: localProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          name: z.string().trim().min(2).max(160),
          ipAddress: z.string().trim().min(1).max(45),
          port: z.number().int().min(1).max(65535).default(161),
          deviceType: deviceTypeSchema,
          snmpVersion: snmpVersionSchema,
          snmpCommunity: z.string().trim().min(1).max(160),
          snmpProfileMode: snmpProfileModeSchema.default("automatic"),
          manualSnmpProfileKey: z
            .string()
            .trim()
            .max(160)
            .nullable()
            .optional(),
          ignoreAlerts: z.boolean().default(false),
          manufacturer: z.string().trim().max(120).optional(),
          model: z.string().trim().max(160).optional(),
          location: z.string().trim().max(200).optional(),
          department: z.string().trim().max(120).optional(),
          groupName: z.string().trim().max(120).optional(),
          topologyRole: z
            .enum(["automatic", "core", "access_point", "wireless_client"])
            .default("automatic"),
          monitoringIntervalSec: z
            .number()
            .int()
            .min(30)
            .max(86400)
            .default(300),
        })
      )
      .mutation(async ({ input }) => {
        const device = await createDevice({
          ...input,
          manufacturer: input.manufacturer || null,
          model: input.model || null,
          location: input.location || null,
          department: input.department || null,
          groupName: input.groupName || null,
        });
        if (!device) throw new Error("Dispositivo não foi criado");
        return {
          id: device.id,
          name: device.name,
          ipAddress: device.ipAddress,
          port: device.port,
          deviceType: device.deviceType,
          snmpVersion: device.snmpVersion,
          communityConfigured: Boolean(device.snmpCommunity),
        };
      }),
    update: localProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          id: z.number().int().positive(),
          name: z.string().trim().min(2).max(160),
          ipAddress: z.string().trim().min(1).max(45),
          port: z.number().int().min(1).max(65535),
          deviceType: deviceTypeSchema,
          snmpVersion: z.enum(["v1", "v2c"]),
          snmpCommunity: z.string().trim().min(1).max(160).optional(),
          snmpProfileMode: snmpProfileModeSchema,
          manualSnmpProfileKey: z
            .string()
            .trim()
            .max(160)
            .nullable()
            .optional(),
          ignoreAlerts: z.boolean().default(false),
          manufacturer: z.string().trim().max(120).optional(),
          model: z.string().trim().max(160).optional(),
          location: z.string().trim().max(200).optional(),
          department: z.string().trim().max(120).optional(),
          topologyRole: z.enum([
            "automatic",
            "core",
            "access_point",
            "wireless_client",
          ]),
          monitoringIntervalSec: z.number().int().min(30).max(86400),
        })
      )
      .mutation(async ({ input }) => {
        const { id, snmpCommunity, ...values } = input;
        await updateDevice(id, {
          ...values,
          ...(snmpCommunity ? { snmpCommunity } : {}),
          manufacturer: values.manufacturer || null,
          model: values.model || null,
          location: values.location || null,
          department: values.department || null,
        });
        return { id };
      }),
    delete: localProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => deleteDevice(input.id)),
    test: localProcedure
      .input(
        z.object({
          ipAddress: z.string().trim().min(1).max(45),
          port: z.number().int().min(1).max(65535),
          snmpVersion: z.enum(["v1", "v2c"]),
          snmpCommunity: z.string().trim().min(1).max(160),
        })
      )
      .mutation(({ input }) =>
        testSnmpConnection({
          ...input,
          community: input.snmpCommunity,
          tolerateMalformed: true,
        })
      ),
  }),

  networkRanges: router({
    list: localProcedure.query(async () => (await listNetworkRanges()) ?? []),
    create: localProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          cidr: ipv4CidrSchema,
          name: z.string().trim().max(120).optional(),
          description: z.string().trim().max(500).optional(),
          scope: z.enum(["local", "remoto"]).default("local"),
        })
      )
      .mutation(async ({ input }) =>
        createNetworkRange({
          cidr: input.cidr,
          name: input.name || null,
          description: input.description || null,
          scope: input.scope,
        })
      ),
    update: localProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          id: z.number().int().positive(),
          cidr: ipv4CidrSchema,
          name: z.string().trim().max(120).optional(),
          description: z.string().trim().max(500).optional(),
          scope: z.enum(["local", "remoto"]).optional(),
        })
      )
      .mutation(async ({ input }) => {
        const { id, ...values } = input;
        return updateNetworkRange(id, {
          cidr: values.cidr,
          name: values.name || null,
          description: values.description || null,
          ...(values.scope ? { scope: values.scope } : {}),
        });
      }),
    delete: localProcedure
      .use(auditMiddleware)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(({ input }) => deleteNetworkRange(input.id)),
  }),

  deviceIdentitySync: router({
    config: localAdminProcedure.query(() => getDeviceIdentitySettings()),
    save: localAdminProcedure
      .use(auditMiddleware)
      .input(z.object({ autoUpdate: z.boolean() }))
      .mutation(({ input }) => saveDeviceIdentitySettings(input)),
  }),

  emailNotifications: router({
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
  }),

  environmentAlerts: router({
    config: localProcedure.query(async () => {
      const settings = await getEnvironmentAlertSettings();
      return {
        enabled: settings?.enabled === 1,
        targetConversationId: settings?.targetConversationId ?? "",
        targetLabel: settings?.targetLabel ?? null,
        temperatureHigh: settings?.temperatureHigh ?? 29,
        humidityHigh: settings?.humidityHigh ?? 70,
        repeatIntervalMinutes: settings?.repeatIntervalMinutes ?? 10,
        alertActive: settings?.alertActive === 1,
        lastAlertAt: settings?.lastAlertAt ?? null,
        lastNormalizedAt: settings?.lastNormalizedAt ?? null,
        whatsappConnected: whatsappService.getStatus().status === "connected",
      };
    }),
    targets: localProcedure.query(async () => {
      try {
        return await listEnvironmentAlertTargets();
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message:
            error instanceof Error
              ? error.message
              : "Não foi possível listar os destinos",
        });
      }
    }),
    save: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          enabled: z.boolean(),
          targetConversationId: z.string().trim().max(64).optional(),
          targetLabel: z.string().trim().max(120).optional(),
          temperatureHigh: z.number().min(-50).max(150),
          humidityHigh: z.number().min(0).max(100),
          repeatIntervalMinutes: z.number().int().min(1).max(720),
        })
      )
      .mutation(async ({ input }) => {
        const current = await getEnvironmentAlertSettings();
        let targetConversationId = current?.targetConversationId ?? "";
        let targetLabel = current?.targetLabel ?? null;
        if (input.enabled) {
          const rawTarget = input.targetConversationId?.trim() ?? "";
          if (!rawTarget)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "Escolha para quem enviar os alertas (contato ou grupo do WhatsApp).",
            });
          try {
            targetConversationId = normalizeEnvironmentAlertTarget(rawTarget);
          } catch {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "Destino inválido: informe um telefone com DDI ou um grupo do WhatsApp.",
            });
          }
          targetLabel = input.targetLabel?.trim() || null;
        }
        await saveEnvironmentAlertSettings({
          enabled: input.enabled,
          targetConversationId,
          targetLabel,
          temperatureHigh: input.temperatureHigh,
          humidityHigh: input.humidityHigh,
          repeatIntervalMinutes: input.repeatIntervalMinutes,
        });
        return { success: true } as const;
      }),
  }),

  whatsapp: router({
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
        const { whatsappMessages, users } = await import("../drizzle/schema");
        const { eq, and, gte, desc } = await import("drizzle-orm");
        const { getDb } = await import("./db");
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
        const { canNotifyConversation } = await import("./db");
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
              messagePreview:
                message.mediaType && message.mediaType !== "text"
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
  }),

  backup: router({
    export: localAdminProcedure.query(() => exportApplicationBackup()),
    restore: localAdminProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          version: z.union([
            z.literal(1),
            z.literal(2),
            z.literal(3),
            z.literal(4),
          ]),
          exportedAt: z.string().optional(),
          tables: z.object({
            devices: z.array(z.record(z.string(), z.any())),
            deviceMetrics: z.array(z.record(z.string(), z.any())),
            printerCollectionStates: z.array(z.record(z.string(), z.any())),
            alerts: z.array(z.record(z.string(), z.any())),
            alertOccurrences: z
              .array(z.record(z.string(), z.any()))
              .optional()
              .default([]),
            emailNotificationSettings: z.array(z.record(z.string(), z.any())),
            emailNotificationRecipients: z.array(z.record(z.string(), z.any())),
            networkRanges: z.array(z.record(z.string(), z.any())),
            weatherSettings: z.array(z.record(z.string(), z.any())),
            deviceIdentitySettings: z
              .array(z.record(z.string(), z.any()))
              .optional()
              .default([]),
            snmpProfiles: z
              .array(z.record(z.string(), z.any()))
              .optional()
              .default([]),
            glpiComputerTypes: z
              .array(z.record(z.string(), z.any()))
              .optional()
              .default([]),
          }),
        })
      )
      .mutation(async ({ input }) => restoreApplicationBackup(input)),
  }),

  discovery: router({
    scan: localProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          networkRangeId: z.number().int().positive(),
          community: z.string().trim().min(1).max(160),
          snmpVersion: z.enum(["v1", "v2c"]),
          port: z.number().int().min(1).max(65535),
          timeoutMs: z.number().int().min(250).max(10000).default(1200),
          retries: z.number().int().min(0).max(3).default(0),
        })
      )
      .mutation(async ({ input }) => {
        const ranges = (await listNetworkRanges()) ?? [];
        const range = ranges.find(
          item => item.id === input.networkRangeId && item.enabled === 1
        );
        if (!range)
          throw new Error(
            "A rede selecionada não está cadastrada ou está desativada"
          );
        const existingIps = new Set(
          ((await listDevices()) ?? []).map(device => device.ipAddress)
        );
        const ips = expandIpv4Cidr(range.cidr);
        const results: Awaited<ReturnType<typeof discoverHost>>[] = [];
        const concurrency = 16;
        for (let index = 0; index < ips.length; index += concurrency) {
          const batch = await Promise.all(
            ips.slice(index, index + concurrency).map(ip =>
              discoverHost({
                ipAddress: ip,
                port: input.port,
                snmpVersion: input.snmpVersion,
                community: input.community,
                timeoutMs: input.timeoutMs,
                retries: input.retries,
              })
            )
          );
          results.push(...batch);
        }
        await updateNetworkRangeDiscovery(range.id);
        const uniqueResults = Array.from(
          new Map(
            results
              .filter((item): item is NonNullable<typeof item> => Boolean(item))
              .filter(item => !existingIps.has(item.ipAddress))
              .map(item => [item.ipAddress, item])
          ).values()
        );
        return {
          cidr: range.cidr,
          scanned: ips.length,
          skippedExisting: results.filter(
            (item): item is NonNullable<typeof item> =>
              item !== null && existingIps.has(item.ipAddress)
          ).length,
          results: uniqueResults,
        };
      }),
    register: localProcedure
      .use(auditMiddleware)
      .input(
        z.object({
          devices: z
            .array(
              z.object({
                ipAddress: z
                  .string()
                  .regex(/^(?:\d{1,3}\.){3}\d{1,3}$/, "IP IPv4 inválido"),
                name: z.string().trim().min(1).max(160),
                deviceType: deviceTypeSchema,
                manufacturer: z.string().max(120).nullable(),
                model: z.string().max(160).nullable(),
                port: z.number().int().min(1).max(65535),
                snmpVersion: z.enum(["v1", "v2c"]),
                snmpCommunity: z.string().min(1).max(160),
                location: z.string().max(200).nullable().optional(),
              })
            )
            .min(1)
            .max(4096),
        })
      )
      .mutation(async ({ input }) => {
        const existingIps = new Set(
          ((await listDevices()) ?? []).map(device => device.ipAddress)
        );
        const submittedIps = new Set<string>();
        let count = 0;
        let skipped = 0;
        for (const item of input.devices) {
          if (
            existingIps.has(item.ipAddress) ||
            submittedIps.has(item.ipAddress)
          ) {
            skipped += 1;
            continue;
          }
          submittedIps.add(item.ipAddress);
          await createDevice({
            name: item.name,
            ipAddress: item.ipAddress,
            port: item.port,
            deviceType: item.deviceType,
            manufacturer: item.manufacturer,
            model: item.model,
            location: item.location ?? null,
            department: null,
            groupName: null,
            snmpVersion: item.snmpVersion,
            snmpCommunity: item.snmpCommunity,
            monitoringIntervalSec: 300,
            status: "online",
          });
          count += 1;
        }
        return { count, skipped };
      }),
  }),

  deviceBackup: router({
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
        const { setDeviceSSHCredentials } = await import("./backup");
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
        const { setBackupSchedule } = await import("./backup");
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
        const { setBackupSchedule } = await import("./backup");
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
        const { backupDevice } = await import("./backup");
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
        const { backupAllSwitches } = await import("./backup");
        return await backupAllSwitches();
      }),

    /**
     * Lista todos os switches com suas configurações de backup
     */
    list: localProcedure.query(async () => {
      const { listBackupDevices } = await import("./backup");
      return await listBackupDevices();
    }),

    /**
     * Retorna a configuração de backup de um dispositivo
     */
    getConfig: localProcedure
      .input(z.object({ deviceId: z.number().int().positive() }))
      .query(async ({ input }) => {
        const { getBackupConfig } = await import("./backup");
        return await getBackupConfig(input.deviceId);
      }),

    /**
     * Lista os arquivos de backup disponíveis de um dispositivo
     */
    listFiles: localProcedure
      .input(z.object({ deviceId: z.number().int().positive() }))
      .query(async ({ input }) => {
        const { getDeviceById } = await import("./db");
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
        const { getDeviceById } = await import("./db");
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
  }),
});

export type AppRouter = typeof appRouter;
