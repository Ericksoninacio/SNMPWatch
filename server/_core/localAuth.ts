import { createHash, randomUUID } from "node:crypto";
import { and, eq, isNull, gt } from "drizzle-orm";
import { jwtVerify, SignJWT } from "jose";
import { getUserByUsername } from "../infrastructure/repositories/users";
import { getDb } from "../infrastructure/repositories/core";

import { authSessions } from "../../drizzle/schema";
import { verifyPassword } from "../services/passwords";
import { getTwoFactor, decryptSecret, verifyTotp, consumeTotp, consumeRecoveryCode } from "../services/security";

export const LOCAL_COOKIE_NAME = "snmpwatch_local_session";
const SESSION_MS = 8 * 60 * 60 * 1000;
const activeLocalUsers = new Set<string>();
function secret() {
  return new TextEncoder().encode(process.env.SNMPWATCH_AUTH_SECRET || "snmpwatch-local-development-secret");
}
function tokenHash(token: string) { return createHash("sha256").update(token).digest("hex"); }

export async function authenticateLocalUser(username: string, password: string) {
  const user = await getUserByUsername(username);
  if (!user || user.isActive !== 1 || !(await verifyPassword(password, user.passwordHash))) return null;
  return user;
}

export async function createLocalSession(username: string, metadata?: { ipAddress?: string; userAgent?: string }) {
  const db = await getDb();
  const user = await getUserByUsername(username);
  if (!db || !user) throw new Error("Usuário local não encontrado");
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_MS);
  const token = await new SignJWT({ username, sid: sessionId, kind: "local" }).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setExpirationTime(Math.floor(expiresAt.getTime() / 1000)).sign(secret());
  await db.insert(authSessions).values({ id: sessionId, userId: user.id, tokenHash: tokenHash(token), ipAddress: metadata?.ipAddress ?? null, userAgent: metadata?.userAgent ?? null, expiresAt });
  return token;
}

export async function verifyLocalSession(token?: string | null) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    if (typeof payload.username !== "string" || typeof payload.sid !== "string") return null;
    const db = await getDb(); if (!db) return null;
    const rows = await db.select().from(authSessions).where(and(eq(authSessions.id, payload.sid), eq(authSessions.tokenHash, tokenHash(token)), isNull(authSessions.revokedAt), gt(authSessions.expiresAt, new Date()))).limit(1);
    if (!rows[0]) return null;
    await db.update(authSessions).set({ lastSeenAt: new Date() }).where(eq(authSessions.id, payload.sid));
    activeLocalUsers.add(payload.username);
    return payload.username;
  } catch { return null; }
}

export async function revokeLocalSession(token: string | null | undefined) {
  if (!token) return;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    if (typeof payload.sid !== "string") return;
    const db = await getDb();
    if (db) await db.update(authSessions).set({ revokedAt: new Date() }).where(eq(authSessions.id, payload.sid));
  } catch { /* token inválido já não representa uma sessão revogável */ }
}

export async function revokeAllUserSessions(userId: number) {
  const db = await getDb();
  if (db) await db.update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt)));
}

export function isLocalUserLoggedIn(username: string | null | undefined) {
  return Boolean(username && activeLocalUsers.has(username));
}

export async function createTwoFactorChallenge(userId: number) {
  return new SignJWT({ userId, kind: "2fa-challenge" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(secret());
}

export async function verifyTwoFactorChallenge(token: string, code: string) {
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    if (payload.kind !== "2fa-challenge" || typeof payload.userId !== "number") return null;
    const factor = await getTwoFactor(payload.userId);
    if (!factor?.enabled || !factor.confirmedAt || !factor.secretEncrypted) return null;
    const secretValue = decryptSecret(factor.secretEncrypted);
    const step = verifyTotp(secretValue, code);
    if (step !== null && await consumeTotp(payload.userId, step)) return payload.userId;
    if (await consumeRecoveryCode(payload.userId, code)) return payload.userId;
    return null;
  } catch { return null; }
}
