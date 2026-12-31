import { and, asc, eq, sql } from "drizzle-orm";
import { aiProviders } from "../../../drizzle/schema";
import { getDb } from "./core";

export async function migrateGroqAiSettingsToProviders() {
  const db = await getDb();
  if (!db) return;
  const existing = await db
    .select({ id: aiProviders.id })
    .from(aiProviders)
    .where(eq(aiProviders.provider, "groq"))
    .limit(1);
  if (existing.length > 0) return;
  // A tabela legada `groqAiSettings` não faz parte do schema atual (foi
  // substituída por `aiProviders`); acessamos via SQL cru para não acoplar o
  // modelo de domínio a uma tabela que só existe para migração de dados.
  const legacy = await db.all<{
    apiBaseUrl: string;
    model: string;
    apiTokenEncrypted: string | null;
    temperature: number;
    maxCompletionTokens: number;
    enabled: boolean;
    requestCount: number | null;
    lastRequestAt: Date | null;
    lastError: string | null;
  }>(sql`SELECT * FROM groqAiSettings LIMIT 1`);
  const row = legacy[0];
  if (!row) return;
  await db.insert(aiProviders).values({
    name: "Groq",
    provider: "groq",
    apiBaseUrl: row.apiBaseUrl,
    model: row.model,
    apiTokenEncrypted: row.apiTokenEncrypted ?? null,
    temperature: row.temperature,
    maxCompletionTokens: row.maxCompletionTokens,
    topP: 1,
    isActive: row.enabled === true,
    isDefault: row.enabled === true,
    requestCount: row.requestCount ?? 0,
    lastRequestAt: row.lastRequestAt ?? null,
    lastError: row.lastError ?? null,
  });
  console.log("[Database] Configuração Groq migrada para aiProviders");
}

export type AiProviderRecord = typeof aiProviders.$inferSelect;

export async function listAiProviders() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(aiProviders)
    .orderBy(asc(aiProviders.id))
    .all();
}

export async function getAiProvider(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.id, id))
    .limit(1);
  return rows[0];
}

/**
 * Provedor padrão ativo usado para explicar alertas/diagnósticos. Retorna o
 * primeiro registro ativo marcado como padrão, ou o primeiro ativo qualquer,
 * ou undefined se não houver nenhum disponível.
 */
export async function getDefaultActiveAiProvider() {
  const db = await getDb();
  if (!db) return undefined;
  const defaults = await db
    .select()
    .from(aiProviders)
    .where(
      and(eq(aiProviders.isDefault, true), eq(aiProviders.isActive, true))
    )
    .orderBy(asc(aiProviders.id))
    .limit(1);
  if (defaults[0]) return defaults[0];
  const anyActive = await db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.isActive, true))
    .orderBy(asc(aiProviders.id))
    .limit(1);
  return anyActive[0];
}

export async function getDefaultAiProvider() {
  return getDefaultActiveAiProvider();
}

export async function saveAiProvider(input: {
  id?: number;
  name: string;
  provider: string;
  apiBaseUrl: string;
  model: string;
  apiTokenEncrypted?: string;
  temperature: number;
  maxCompletionTokens: number;
  topP?: number;
  extraPayloadJson?: string | null;
  isActive: boolean;
  isDefault?: boolean;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const values = {
    name: input.name,
    provider: input.provider,
    apiBaseUrl: input.apiBaseUrl,
    model: input.model,
    temperature: input.temperature,
    maxCompletionTokens: input.maxCompletionTokens,
    topP: input.topP ?? 1,
    extraPayloadJson: input.extraPayloadJson ?? null,
    isActive: input.isActive,
  } as const;
  if (input.id) {
    const current = await getAiProvider(input.id);
    if (!current) throw new Error("Provedor de IA não encontrado");
    await db
      .update(aiProviders)
      .set({
        ...values,
        ...(input.apiTokenEncrypted
          ? { apiTokenEncrypted: input.apiTokenEncrypted }
          : {}),
        ...(input.isDefault !== undefined
          ? { isDefault: input.isDefault }
          : {}),
        ...(input.isActive ? {} : { lastError: null }),
      })
      .where(eq(aiProviders.id, input.id));
    if (input.isDefault) await clearOtherDefaultProviders(input.id);
    return { id: input.id };
  }
  const existing = await db
    .select({ id: aiProviders.id })
    .from(aiProviders)
    .where(eq(aiProviders.name, input.name))
    .limit(1);
  if (existing[0]) throw new Error("Já existe um provedor com esse nome");
  if (input.isActive && !input.apiTokenEncrypted)
    throw new Error("Informe um token antes de ativar o provedor");
  const result = await db.insert(aiProviders).values({
    ...values,
    apiTokenEncrypted: input.apiTokenEncrypted ?? null,
    isDefault: input.isDefault ?? false,
  });
  const id = Number(result.lastInsertRowid);
  if (input.isDefault) await clearOtherDefaultProviders(id);
  return { id };
}

async function clearOtherDefaultProviders(keepId: number) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(aiProviders)
    .set({ isDefault: false })
    .where(sql`${aiProviders.id} != ${keepId}`);
}

export async function setDefaultAiProvider(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await getAiProvider(id);
  if (!current) throw new Error("Provedor de IA não encontrado");
  await clearOtherDefaultProviders(id);
  await db
    .update(aiProviders)
    .set({ isDefault: true, isActive: true })
    .where(eq(aiProviders.id, id));
}

export async function setAiProviderActive(id: number, isActive: boolean) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await getAiProvider(id);
  if (!current) throw new Error("Provedor de IA não encontrado");
  await db
    .update(aiProviders)
    .set({ isActive, ...(isActive ? {} : { lastError: null }) })
    .where(eq(aiProviders.id, id));
  if (!isActive && current.isDefault)
    await db
      .update(aiProviders)
      .set({ isDefault: false })
      .where(eq(aiProviders.id, id));
}

export async function removeAiProviderToken(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await getAiProvider(id);
  if (!current) throw new Error("Provedor de IA não encontrado");
  await db
    .update(aiProviders)
    .set({ apiTokenEncrypted: null, isActive: false, isDefault: false })
    .where(eq(aiProviders.id, id));
}

export async function deleteAiProvider(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(aiProviders).where(eq(aiProviders.id, id));
}

export async function recordAiProviderRequest(input: {
  id: number;
  error?: string | null;
}) {
  const db = await getDb();
  if (!db) return;
  const current = await db
    .select({
      id: aiProviders.id,
      requestCount: aiProviders.requestCount,
    })
    .from(aiProviders)
    .where(eq(aiProviders.id, input.id))
    .limit(1);
  if (!current[0]) return;
  await db
    .update(aiProviders)
    .set({
      requestCount: current[0].requestCount + 1,
      lastRequestAt: new Date(),
      lastError: input.error ?? null,
    })
    .where(eq(aiProviders.id, input.id));
}
