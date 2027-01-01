import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { getDb } from "../infrastructure/repositories/core";

import {
  authSessions,
  loginAttempts,
  recoveryCodes,
  securityAuditLogs,
  userTwoFactor,
  users,
} from "../../drizzle/schema";

const SECURITY_KEY = createHash("sha256")
  .update(
    process.env.SNMPWATCH_2FA_ENCRYPTION_KEY ||
      process.env.SNMPWATCH_AUTH_SECRET ||
      "snmpwatch-development-secret"
  )
  .digest();

export const AUDIT_EVENTS = [
  "LOGIN_SUCCESS",
  "LOGIN_FAILED",
  "LOGIN_BLOCKED",
  "LOGOUT",
  "2FA_ENABLED",
  "2FA_FAILED",
  "2FA_DISABLED",
  "PASSWORD_CHANGED",
  "PASSWORD_RESET",
  "SESSION_EXPIRED",
  "SESSION_REVOKED",
  "ACCESS_DENIED",
  "ADMIN_ACTION",
  "AUDIT_VIEWED",
  "AUDIT_EXPORTED",
  // Rastreabilidade administrativa das demais páginas (middleware de auditoria)
  "USER_CREATED",
  "USER_UPDATED",
  "USER_ROLE_CHANGED",
  "DEVICE_CREATED",
  "DEVICE_UPDATED",
  "DEVICE_DELETED",
  "DOOR_OPENED",
  "NETWORK_RANGE_CREATED",
  "NETWORK_RANGE_UPDATED",
  "NETWORK_RANGE_DELETED",
  "SHIFT_CREATED",
  "SHIFT_UPDATED",
  "SHIFT_DELETED",
  "SHIFT_EMPLOYEE_ASSIGNED",
  "SHIFT_DAY_STATUS_CHANGED",
  "SHIFT_COVERAGE_ADDED",
  "SHIFT_COVERAGE_REMOVED",
  "VACATION_ADDED",
  "VACATION_REMOVED",
  "ALERT_ACKNOWLEDGED",
  "ALERT_RESOLVED",
  "AI_SETTINGS_SAVED",
  "AI_DEFAULT_PROVIDER_CHANGED",
  "AI_PROVIDER_DELETED",
  "WEATHER_SETTINGS_SAVED",
  "GLPI_SETTINGS_SAVED",
  "GLPI_TICKET_CREATED",
  "DEVICE_IDENTITY_SYNC_SAVED",
  "EMAIL_SETTINGS_SAVED",
  "EMAIL_RECIPIENT_ADDED",
  "EMAIL_RECIPIENT_REMOVED",
  "ENVIRONMENT_ALERT_SETTINGS_SAVED",
  "COMPUTER_ALERT_SETTINGS_SAVED",
  "WHATSAPP_DATA_RESET",
  "BACKUP_RESTORED",
  "DISCOVERY_SCAN",
  "DISCOVERY_REGISTER",
] as const;
export type AuditEvent = (typeof AUDIT_EVENTS)[number];

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function encryptSecret(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", SECURITY_KEY, iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
}
export function decryptSecret(value: string) {
  const [ivText, tagText, encryptedText] = value.split(".");
  if (!ivText || !tagText || !encryptedText)
    throw new Error("Segredo criptografado inválido");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    SECURITY_KEY,
    Buffer.from(ivText, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function generateTotpSecret() {
  const bytes = randomBytes(20);
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  let output = "";
  for (let i = 0; i < bits.length; i += 5)
    output += BASE32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return output;
}
function base32Decode(value: string) {
  let bits = "";
  for (const char of value.replace(/=+$/, "").toUpperCase()) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("Segredo TOTP inválido");
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
export function totpCode(
  secret: string,
  step = Math.floor(Date.now() / 30_000)
) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac("sha1", base32Decode(secret))
    .update(counter)
    .digest();
  const offset = hash[hash.length - 1]! & 0xf;
  const binary =
    ((hash[offset]! & 0x7f) << 24) |
    (hash[offset + 1]! << 16) |
    (hash[offset + 2]! << 8) |
    hash[offset + 3]!;
  return String(binary % 1_000_000).padStart(6, "0");
}
export function verifyTotp(
  secret: string,
  code: string,
  nowStep = Math.floor(Date.now() / 30_000)
) {
  if (!/^\d{6}$/.test(code)) return null;
  for (const delta of [-1, 0, 1]) {
    const step = nowStep + delta;
    const expected = totpCode(secret, step);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return step;
  }
  return null;
}

export async function recordAudit(input: {
  eventType: AuditEvent;
  result: "SUCCESS" | "FAILURE" | "BLOCKED" | "DENIED";
  description: string;
  userId?: number | null;
  username?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  sessionId?: string | null;
}) {
  const db = await getDb();
  if (!db) return;
  const previous = await db
    .select({ integrityHash: securityAuditLogs.integrityHash })
    .from(securityAuditLogs)
    .orderBy(desc(securityAuditLogs.id))
    .limit(1);
  const payload = JSON.stringify({
    ...input,
    previous: previous[0]?.integrityHash ?? null,
  });
  await db
    .insert(securityAuditLogs)
    .values({ ...input, integrityHash: digest(payload) });
}

export async function checkLoginAllowed(username: string, ipAddress: string) {
  const db = await getDb();
  if (!db) return { allowed: true };
  const row = (
    await db
      .select()
      .from(loginAttempts)
      .where(
        and(
          eq(loginAttempts.usernameKey, username.trim().toLowerCase()),
          eq(loginAttempts.ipAddress, ipAddress)
        )
      )
      .limit(1)
  )[0];
  if (row?.blockedUntil && row.blockedUntil.getTime() > Date.now())
    return { allowed: false, blockedUntil: row.blockedUntil };
  return { allowed: true };
}
export async function recordLoginFailure(username: string, ipAddress: string) {
  const db = await getDb();
  if (!db) return { blocked: false };
  const key = username.trim().toLowerCase();
  const current = (
    await db
      .select()
      .from(loginAttempts)
      .where(
        and(
          eq(loginAttempts.usernameKey, key),
          eq(loginAttempts.ipAddress, ipAddress)
        )
      )
      .limit(1)
  )[0];
  const failedCount = (current?.failedCount ?? 0) + 1;
  const blockedUntil =
    failedCount >= 5
      ? new Date(
          Date.now() +
            Math.min(60 * 60_000, 60_000 * 2 ** Math.min(failedCount - 5, 6))
        )
      : null;
  if (current)
    await db
      .update(loginAttempts)
      .set({ failedCount, lastFailedAt: new Date(), blockedUntil })
      .where(eq(loginAttempts.id, current.id));
  else
    await db.insert(loginAttempts).values({
      usernameKey: key,
      ipAddress,
      failedCount,
      firstFailedAt: new Date(),
      lastFailedAt: new Date(),
      blockedUntil,
    });
  return { blocked: Boolean(blockedUntil), blockedUntil };
}
export async function clearLoginFailures(username: string, ipAddress: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .delete(loginAttempts)
    .where(
      and(
        eq(loginAttempts.usernameKey, username.trim().toLowerCase()),
        eq(loginAttempts.ipAddress, ipAddress)
      )
    );
}

export async function getTwoFactor(userId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const user = (
    await db
      .select({
        enabled: users.twoFactorEnabled,
        secretEncrypted: users.twoFactorSecret,
        pendingSecretEncrypted: users.twoFactorPendingSecret,
        confirmedAt: users.twoFactorConfirmedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
  )[0];
  if (!user) return undefined;
  const replayState = (
    await db
      .select({ lastUsedStep: userTwoFactor.lastUsedStep })
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .limit(1)
  )[0];
  return { userId, ...user, lastUsedStep: replayState?.lastUsedStep ?? null };
}
export async function saveTwoFactorSecret(userId: number, secret: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(users)
    .set({ twoFactorPendingSecret: encryptSecret(secret) })
    .where(eq(users.id, userId));
  await db.insert(userTwoFactor).values({ userId }).onConflictDoNothing();
}
export async function enableTwoFactor(
  userId: number,
  expectedPendingSecretEncrypted: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const updated = await db
    .update(users)
    .set({
      twoFactorSecret: expectedPendingSecretEncrypted,
      twoFactorPendingSecret: null,
      twoFactorEnabled: true,
      twoFactorConfirmedAt: new Date(),
    })
    .where(
      and(
        eq(users.id, userId),
        eq(users.twoFactorPendingSecret, expectedPendingSecretEncrypted)
      )
    )
    .returning({ id: users.id });
  if (!updated.length)
    throw new Error(
      "O segredo pendente mudou; inicie a configuração novamente"
    );
  // The setup code confirms device ownership but is not consumed for login.
  await db
    .update(userTwoFactor)
    .set({ lastUsedStep: null, updatedAt: new Date() })
    .where(eq(userTwoFactor.userId, userId));
}
export async function resetTwoFactor(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(users)
    .set({
      twoFactorEnabled: false,
      twoFactorSecret: null,
      twoFactorPendingSecret: null,
      twoFactorConfirmedAt: null,
    })
    .where(eq(users.id, userId));
  await db.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
  await db
    .update(userTwoFactor)
    .set({ lastUsedStep: null, updatedAt: new Date() })
    .where(eq(userTwoFactor.userId, userId));
}
export async function consumeTotp(userId: number, step: number) {
  const db = await getDb();
  if (!db) return false;
  const row = await getTwoFactor(userId);
  if (
    !row ||
    !row.enabled ||
    !row.confirmedAt ||
    !row.secretEncrypted ||
    (row.lastUsedStep !== null && step <= row.lastUsedStep)
  )
    return false;
  await db.insert(userTwoFactor).values({ userId }).onConflictDoNothing();
  const updated = await db
    .update(userTwoFactor)
    .set({ lastUsedStep: step, updatedAt: new Date() })
    .where(
      and(
        eq(userTwoFactor.userId, userId),
        or(
          isNull(userTwoFactor.lastUsedStep),
          lt(userTwoFactor.lastUsedStep, step)
        )
      )
    )
    .returning({ userId: userTwoFactor.userId });
  return updated.length > 0;
}

export async function createRecoveryCodes(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const codes = Array.from({ length: 10 }, () =>
    `${randomBytes(5).toString("hex")}-${randomBytes(5).toString("hex")}`.toLowerCase()
  );
  await db.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
  await db
    .insert(recoveryCodes)
    .values(codes.map(code => ({ userId, codeHash: digest(code) })));
  return codes;
}
export async function consumeRecoveryCode(userId: number, code: string) {
  const db = await getDb();
  if (!db) return false;
  const row = (
    await db
      .select()
      .from(recoveryCodes)
      .where(
        and(
          eq(recoveryCodes.userId, userId),
          eq(recoveryCodes.codeHash, digest(code.trim().toLowerCase())),
          isNull(recoveryCodes.usedAt)
        )
      )
      .limit(1)
  )[0];
  if (!row) return false;
  await db
    .update(recoveryCodes)
    .set({ usedAt: new Date() })
    .where(eq(recoveryCodes.id, row.id));
  return true;
}
