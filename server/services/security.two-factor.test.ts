import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { appRouter } from "../routers";
import { closeDb, getDb } from "../infrastructure/repositories/core";

import { hashPassword } from "./passwords";
import type { TrpcContext } from "../_core/context";
import {
  decryptSecret,
  enableTwoFactor,
  encryptSecret,
  generateTotpSecret,
  getTwoFactor,
  resetTwoFactor,
  saveTwoFactorSecret,
  totpCode,
  verifyTotp,
} from "./security";
import { users } from "../../drizzle/schema";

const testDatabasePath = `/tmp/snmpwatch-2fa-test-${process.pid}.sqlite`;
const previousDatabasePath = process.env.SQLITE_DATABASE_PATH;
const testUsername = `two-factor-test-${process.pid}`;
const testPassword = "two-factor-password";
let testUserId: number;

function createCaller(user: TrpcContext["user"] = null) {
  const cookies: Array<{ name: string; value: string }> = [];
  const ctx = {
    user,
    req: {
      protocol: "https",
      secure: true,
      ip: "127.0.0.1",
      headers: {},
      get: () => "vitest-agent",
    },
    res: {
      cookie: (name: string, value: string) => cookies.push({ name, value }),
    },
  } as unknown as TrpcContext;
  return { caller: appRouter.createCaller(ctx), cookies };
}

beforeAll(async () => {
  process.env.SQLITE_DATABASE_PATH = testDatabasePath;
  const db = await getDb();
  if (!db) throw new Error("Test database did not initialize");
  migrate(db, { migrationsFolder: resolve(process.cwd(), "drizzle-sqlite") });
  const [user] = await db.insert(users).values({
    openId: `local:${testUsername}`,
    username: testUsername,
    passwordHash: await hashPassword(testPassword),
  }).returning({ id: users.id });
  testUserId = user.id;
});

afterAll(() => {
  closeDb();
  if (previousDatabasePath === undefined) delete process.env.SQLITE_DATABASE_PATH;
  else process.env.SQLITE_DATABASE_PATH = previousDatabasePath;
  for (const suffix of ["", "-shm", "-wal"]) rmSync(`${testDatabasePath}${suffix}`, { force: true });
});

describe("two-factor TOTP", () => {
  it("generates a valid secret and confirms a code from the same time step", () => {
    const secret = generateTotpSecret();
    const step = 60_000;
    const code = totpCode(secret, step);

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotp(secret, code, step)).toBe(step);
    expect(verifyTotp(secret, "not-a-code", step)).toBeNull();
  });

  it("encrypts secrets at rest and decrypts only with the application key", () => {
    const secret = generateTotpSecret();
    const encrypted = encryptSecret(secret);

    expect(encrypted).not.toContain(secret);
    expect(encrypted.split(".")).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(secret);
  });

  it("keeps setup pending until confirmed, preserves active 2FA during re-setup, and resets completely", async () => {
    const firstSecret = generateTotpSecret();
    await saveTwoFactorSecret(testUserId, firstSecret);
    let factor = await getTwoFactor(testUserId);

    expect(factor?.enabled).toBe(false);
    expect(factor?.confirmedAt).toBeNull();
    expect(factor?.secretEncrypted).toBeNull();
    expect(factor?.pendingSecretEncrypted).not.toBe(firstSecret);

    const firstEncryptedPending = factor!.pendingSecretEncrypted!;
    const firstPlainPending = decryptSecret(firstEncryptedPending);
    const step = Math.floor(Date.now() / 30_000);
    expect(verifyTotp(firstPlainPending, totpCode(firstPlainPending, step), step)).toBe(step);
    await enableTwoFactor(testUserId, firstEncryptedPending);

    factor = await getTwoFactor(testUserId);
    expect(factor?.enabled).toBe(true);
    expect(factor?.confirmedAt).toBeInstanceOf(Date);
    expect(factor?.secretEncrypted).toBe(firstEncryptedPending);
    expect(factor?.pendingSecretEncrypted).toBeNull();

    const activeConfirmedAt = factor!.confirmedAt;
    const secondSecret = generateTotpSecret();
    await saveTwoFactorSecret(testUserId, secondSecret);
    factor = await getTwoFactor(testUserId);
    expect(factor?.enabled).toBe(true);
    expect(factor?.confirmedAt).toEqual(activeConfirmedAt);
    expect(factor?.secretEncrypted).toBe(firstEncryptedPending);
    expect(factor?.pendingSecretEncrypted).not.toBe(secondSecret);

    await resetTwoFactor(testUserId);
    factor = await getTwoFactor(testUserId);
    expect(factor?.enabled).toBe(false);
    expect(factor?.secretEncrypted).toBeNull();
    expect(factor?.pendingSecretEncrypted).toBeNull();
    expect(factor?.confirmedAt).toBeNull();
  });

  it("does not block login for a pending setup, requires a code after confirmation, and preserves the admin/admin bypass", async () => {
    await resetTwoFactor(testUserId);
    await saveTwoFactorSecret(testUserId, generateTotpSecret());
    const { caller, cookies } = createCaller();

    const pendingLogin = await caller.auth.localLogin({ username: testUsername, password: testPassword });
    expect(pendingLogin.requiresTwoFactor).toBe(false);
    expect(cookies).toHaveLength(1);

    const factor = await getTwoFactor(testUserId);
    const pendingEncrypted = factor!.pendingSecretEncrypted!;
    const pendingPlain = decryptSecret(pendingEncrypted);
    await enableTwoFactor(testUserId, pendingEncrypted);

    const confirmedLogin = await caller.auth.localLogin({ username: testUsername, password: testPassword });
    expect(confirmedLogin.requiresTwoFactor).toBe(true);
    expect("challengeToken" in confirmedLogin).toBe(true);
    expect(cookies).toHaveLength(1);

    if (!("challengeToken" in confirmedLogin)) throw new Error("Expected a 2FA challenge");
    const verified = await caller.auth.verifyTwoFactor({
      challengeToken: confirmedLogin.challengeToken,
      code: totpCode(pendingPlain),
    });
    expect(verified.success).toBe(true);
    expect(cookies).toHaveLength(2);
    await resetTwoFactor(testUserId);

    const db = await getDb();
    if (!db) throw new Error("Test database is unavailable");
    const adminUsername = `admin-bypass-test-${process.pid}`;
    const [admin] = await db.insert(users).values({
      openId: `local:${adminUsername}`,
      username: "admin",
      passwordHash: await hashPassword("admin"),
      role: "admin",
    }).returning();
    const { caller: adminCaller } = createCaller(admin);
    const adminSetup = await adminCaller.users.twoFactorSetup({ userId: admin.id });
    const adminSecret = adminSetup.secret;
    const confirmed = await adminCaller.users.twoFactorConfirm({
      userId: admin.id,
      code: totpCode(adminSecret),
    });
    expect(confirmed.codes).toHaveLength(10);
    const adminFactor = await getTwoFactor(admin.id);
    expect(adminFactor?.enabled).toBe(true);
    expect(adminFactor?.confirmedAt).toBeInstanceOf(Date);

    const oldBypassUsername = process.env.SNMPWATCH_2FA_BYPASS_USERNAME;
    const oldBypassPassword = process.env.SNMPWATCH_2FA_BYPASS_PASSWORD;
    process.env.SNMPWATCH_2FA_BYPASS_USERNAME = "admin";
    process.env.SNMPWATCH_2FA_BYPASS_PASSWORD = "admin";
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const protectedAdminLogin = await caller.auth.localLogin({ username: "admin", password: "admin" });
      expect(protectedAdminLogin.requiresTwoFactor).toBe(true);
      expect(warning).not.toHaveBeenCalled();
      if (!("challengeToken" in protectedAdminLogin)) throw new Error("Expected an admin 2FA challenge");
      await caller.auth.verifyTwoFactor({
        challengeToken: protectedAdminLogin.challengeToken,
        code: totpCode(adminSecret),
      });

      await resetTwoFactor(admin.id);
      const initialAdminLogin = await caller.auth.localLogin({ username: "admin", password: "admin" });
      expect(initialAdminLogin.requiresTwoFactor).toBe(false);
      expect(warning).toHaveBeenCalledWith(expect.stringContaining("RISCO"));
    } finally {
      warning.mockRestore();
      if (oldBypassUsername === undefined) delete process.env.SNMPWATCH_2FA_BYPASS_USERNAME;
      else process.env.SNMPWATCH_2FA_BYPASS_USERNAME = oldBypassUsername;
      if (oldBypassPassword === undefined) delete process.env.SNMPWATCH_2FA_BYPASS_PASSWORD;
      else process.env.SNMPWATCH_2FA_BYPASS_PASSWORD = oldBypassPassword;
    }
  });
});
