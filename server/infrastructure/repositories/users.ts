import { and, asc, eq, sql } from "drizzle-orm";
import { users, InsertUser } from "../../../drizzle/schema";
import { hashPassword } from "../../services/passwords";
import { getDb } from "./core";

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }

  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  type TextField = (typeof textFields)[number];

  const assignNullable = (field: TextField) => {
    const value = user[field];
    if (value === undefined) return;
    const normalized = value ?? null;
    values[field] = normalized;
    updateSet[field] = normalized;
  };

  textFields.forEach(assignNullable);

  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  }

  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();

  await db.insert(users).values(values).onConflictDoUpdate({
    target: users.openId,
    set: updateSet,
  });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;

  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function getUserByUsername(username: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db
    .select()
    .from(users)
    .where(eq(users.username, username))
    .limit(1);
  return result[0];
}

export async function ensureLocalAdmin() {
  const db = await getDb();
  if (!db) return;
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, "admin"))
    .limit(1);
  if (existing.length > 0) return;
  await db.insert(users).values({
    openId: "local:admin",
    username: "admin",
    passwordHash: await hashPassword("admin"),
    name: "Administrador",
    email: null,
    loginMethod: "local",
    role: "admin",
  });
  console.warn("[Auth] Usuário local inicial criado: admin/admin");
}

export async function createLocalUser(input: {
  username: string;
  passwordHash: string;
  name?: string | null;
  email?: string | null;
  role: "user" | "admin";
  phone?: string | null;
  whatsappAlerts?: boolean;
  glpiUserId?: number | null;
  glpiUserTokenEncrypted?: string | null;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(users).values({
    openId: `local:${input.username}`,
    username: input.username,
    passwordHash: input.passwordHash,
    name: input.name ?? input.username,
    email: input.email ?? null,
    loginMethod: "local",
    role: input.role,
    phone: input.phone ?? null,
    whatsappAlerts: input.whatsappAlerts ? 1 : 0,
    glpiUserId: input.glpiUserId ?? null,
    glpiUserTokenEncrypted: input.glpiUserTokenEncrypted ?? null,
  });
  return { success: true as const };
}

export async function getUserById(userId: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0];
}

export async function listUsers(onlyUserId?: number) {
  const db = await getDb();
  if (!db) return [];
  const query = db
    .select({
      id: users.id,
      openId: users.openId,
      username: users.username,
      name: users.name,
      email: users.email,
      loginMethod: users.loginMethod,
      role: users.role,
      isActive: users.isActive,
      twoFactorStatus: sql<"enabled" | "pending" | "disabled">`CASE
        WHEN ${users.twoFactorEnabled} = 1 AND ${users.twoFactorConfirmedAt} IS NOT NULL THEN 'enabled'
        WHEN ${users.twoFactorPendingSecret} IS NOT NULL THEN 'pending'
        ELSE 'disabled'
      END`,
      phone: users.phone,
      whatsappAlerts: users.whatsappAlerts,
      glpiUserId: users.glpiUserId,
      // Nunca retornamos o token cifrado; apenas se ele existe.
      hasGlpiUserToken: sql<number>`CASE WHEN ${users.glpiUserTokenEncrypted} IS NOT NULL AND ${users.glpiUserTokenEncrypted} <> '' THEN 1 ELSE 0 END`,
      createdAt: users.createdAt,
      lastSignedIn: users.lastSignedIn,
    })
    .from(users);
  if (onlyUserId !== undefined) {
    return query.where(eq(users.id, onlyUserId)).orderBy(asc(users.id));
  }
  return query.orderBy(asc(users.id));
}

export async function updateUserRole(userId: number, role: "user" | "admin") {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const target = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!target[0]) throw new Error("Usuário não encontrado");
  if (target[0].role === "admin" && role === "user") {
    const adminCount = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "admin"));
    if (adminCount.length <= 1)
      throw new Error("Não é possível remover o último administrador");
  }
  await db.update(users).set({ role }).where(eq(users.id, userId));
  return { success: true as const };
}

export async function updateLocalUser(input: {
  userId: number;
  username: string;
  name?: string | null;
  email?: string | null;
  role: "user" | "admin";
  isActive: boolean;
  phone?: string | null;
  whatsappAlerts?: boolean;
  glpiUserId?: number | null;
  glpiUserTokenEncrypted?: string | null;
  passwordHash?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");

  const target = await db
    .select()
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  if (!target[0]) throw new Error("Usuário não encontrado");

  if (
    target[0].role === "admin" &&
    (!input.isActive || input.role !== "admin")
  ) {
    const activeAdminCount = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, "admin"), eq(users.isActive, 1)));
    if (activeAdminCount.length <= 1)
      throw new Error(
        "Não é possível remover ou inativar o último administrador ativo"
      );
  }

  const duplicate = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, input.username))
    .limit(1);
  if (duplicate[0] && duplicate[0].id !== input.userId)
    throw new Error("Este nome de usuário já está cadastrado");

  await db
    .update(users)
    .set({
      username: input.username,
      name: input.name ?? input.username,
      email: input.email ?? null,
      role: input.role,
      isActive: input.isActive ? 1 : 0,
      phone: input.phone ?? null,
      whatsappAlerts: input.whatsappAlerts ? 1 : 0,
      // undefined = mantém o valor atual; null limpa; valor = define.
      ...(input.glpiUserId !== undefined
        ? { glpiUserId: input.glpiUserId }
        : {}),
      ...(input.glpiUserTokenEncrypted !== undefined
        ? { glpiUserTokenEncrypted: input.glpiUserTokenEncrypted }
        : {}),
      ...(input.passwordHash ? { passwordHash: input.passwordHash } : {}),
    })
    .where(eq(users.id, input.userId));
  return { success: true as const };
}
