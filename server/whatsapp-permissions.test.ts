import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { appRouter } from "./routers";
import { closeDb, getDb } from "./infrastructure/repositories/core";

import { users } from "../drizzle/schema";
import type { TrpcContext } from "./_core/context";

// Mutações auditadas (ex.: whatsapp.resetEverything) gravam eventos na central
// de auditoria; os testes rodam contra um banco isolado para não escrever no
// banco real.
const testDatabasePath = `/tmp/snmpwatch-whatsapp-permissions-${process.pid}.sqlite`;
const previousDatabasePath = process.env.SQLITE_DATABASE_PATH;

beforeAll(async () => {
  process.env.SQLITE_DATABASE_PATH = testDatabasePath;
  const db = await getDb();
  if (!db) throw new Error("Test database did not initialize");
  migrate(db, { migrationsFolder: resolve(process.cwd(), "drizzle-sqlite") });
  // Usuário referenciado pelos testes, para os eventos de auditoria
  // (FK userId) gravarem corretamente no banco isolado.
  await db.insert(users).values({
    id: 1,
    openId: "whatsapp-permissions-user",
    role: "admin",
  });
});

afterAll(() => {
  closeDb();
  if (previousDatabasePath === undefined)
    delete process.env.SQLITE_DATABASE_PATH;
  else process.env.SQLITE_DATABASE_PATH = previousDatabasePath;
  for (const suffix of ["", "-shm", "-wal"])
    rmSync(`${testDatabasePath}${suffix}`, { force: true });
});

function createContext(role: "user" | "admin"): TrpcContext {
  const user: NonNullable<TrpcContext["user"]> = {
    id: 1,
    openId: "whatsapp-permissions-user",
    email: "whatsapp@example.com",
    name: "Operador",
    loginMethod: "local",
    role,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: () => undefined,
    } as TrpcContext["res"],
  };
}

describe("WhatsApp admin permissions", () => {
  it("forbids non-admin users from deleting messages for everyone", async () => {
    const caller = appRouter.createCaller(createContext("user"));
    await expect(
      caller.whatsapp.deleteMessage({ messageId: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets admins pass the permission check for deleting messages", async () => {
    const caller = appRouter.createCaller(createContext("admin"));
    await expect(
      caller.whatsapp.deleteMessage({ messageId: 1 })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("forbids non-admin users from disconnecting the WhatsApp session", async () => {
    const caller = appRouter.createCaller(createContext("user"));
    await expect(caller.whatsapp.disconnect()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("forbids non-admin users from wiping the database", async () => {
    const caller = appRouter.createCaller(createContext("user"));
    await expect(
      caller.whatsapp.resetEverything({ confirm: "APAGAR TUDO" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("requires the explicit confirmation phrase before wiping the database", async () => {
    const caller = appRouter.createCaller(createContext("admin"));
    await expect(
      caller.whatsapp.resetEverything({ confirm: "APAGAR" as never })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
