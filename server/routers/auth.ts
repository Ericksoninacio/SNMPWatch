import { getSessionCookieOptions } from "../_core/cookies";
import { LOCAL_COOKIE_NAME, authenticateLocalUser, createLocalSession, createTwoFactorChallenge, revokeLocalSession, verifyTwoFactorChallenge } from "../_core/localAuth";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { getUserById } from "../db";
import { checkLoginAllowed, clearLoginFailures, createRecoveryCodes, decryptSecret, enableTwoFactor, generateTotpSecret, getTwoFactor, recordAudit, recordLoginFailure, resetTwoFactor, saveTwoFactorSecret, verifyTotp } from "../security";
import { COOKIE_NAME } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { requestIp } from "./shared";

export const authRouter = router({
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
});
