import { and, asc, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import {
  conversationParticipants,
  whatsappContactSyncState,
  whatsappContacts,
  whatsappMessages,
  InsertWhatsAppMessage,
  InsertWhatsAppContact,
} from "../../../drizzle/schema";
import { getDb } from "./core";

export async function resetWhatsAppData() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  db.transaction(tx => {
    tx.delete(whatsappMessages).run();
    tx.delete(whatsappContacts).run();
    tx.delete(whatsappContactSyncState).run();
  });
  return { success: true as const };
}

export async function listWhatsAppGroupConversationIds(
  limit = 40
): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ conversationId: whatsappMessages.conversationId })
    .from(whatsappMessages)
    .where(sql`${whatsappMessages.conversationId} LIKE '%@g.us'`)
    .groupBy(whatsappMessages.conversationId)
    .orderBy(desc(sql`max(${whatsappMessages.createdAt})`))
    .limit(limit);
  return rows.map(row => row.conversationId);
}

export async function createWhatsAppMessage(input: InsertWhatsAppMessage) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db.insert(whatsappMessages).values(input);
  return Number(result.lastInsertRowid);
}

export async function createIncomingWhatsAppMessage(
  input: InsertWhatsAppMessage
) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(whatsappMessages).values(input).onConflictDoNothing();
}

export async function getWhatsAppMessageById(id: number) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.id, id))
    .limit(1);
  return rows[0];
}

export async function findWhatsAppMessageByWaId(waMessageId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.waMessageId, waMessageId))
    .limit(1);
  return rows[0];
}

export async function updateWhatsAppMessageMediaByWaId(
  waMessageId: string,
  media: {
    mediaType:
      | "image"
      | "sticker"
      | "audio"
      | "document"
      | "video"
      | "link_preview";
    mediaMimeType: string;
    mediaFileName: string;
    mediaOriginalName?: string | null;
    mediaSizeBytes?: number | null;
  }
) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(whatsappMessages)
    .set(media)
    .where(eq(whatsappMessages.waMessageId, waMessageId));
}

export async function updateWhatsAppMessageReactionsByWaId(
  waMessageId: string,
  reactions: string | null
) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(whatsappMessages)
    .set({ reactions })
    .where(eq(whatsappMessages.waMessageId, waMessageId));
}

export async function markWhatsAppMessageDeletedByWaId(waMessageId: string) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(whatsappMessages)
    .set({
      deletedAt: new Date(),
      content: "Mensagem apagada",
      mediaType: null,
      mediaMimeType: null,
      mediaFileName: null,
      mediaOriginalName: null,
      mediaSizeBytes: null,
      reactions: null,
    })
    .where(
      and(
        eq(whatsappMessages.waMessageId, waMessageId),
        isNull(whatsappMessages.deletedAt)
      )
    );
}

export async function updateWhatsAppMessage(
  id: number,
  update: Partial<
    Pick<InsertWhatsAppMessage, "waMessageId" | "status" | "failureReason">
  >
) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .update(whatsappMessages)
    .set(update)
    .where(eq(whatsappMessages.id, id));
}

export async function updateWhatsAppMessageStatusById(
  waMessageId: string,
  status: "delivered" | "read"
) {
  const db = await getDb();
  if (!db) return;
  await db
    .update(whatsappMessages)
    .set({ status })
    .where(
      and(
        eq(whatsappMessages.waMessageId, waMessageId),
        eq(whatsappMessages.direction, "outbound")
      )
    );
}

export async function listWhatsAppMessages(input: {
  conversationId?: string;
  phoneNumber?: string;
  limit?: number;
  beforeId?: number;
  beforeCreatedAt?: Date;
}) {
  const db = await getDb();
  if (!db) return [];
  const limit = Math.max(1, Math.min(input.limit ?? 100, 200));
  const beforeCursor =
    input.beforeId && input.beforeCreatedAt
      ? or(
          lt(whatsappMessages.createdAt, input.beforeCreatedAt),
          and(
            eq(whatsappMessages.createdAt, input.beforeCreatedAt),
            lt(whatsappMessages.id, input.beforeId)
          )
        )
      : input.beforeId
        ? lt(whatsappMessages.id, input.beforeId)
        : undefined;
  const conversationId = input.conversationId ?? input.phoneNumber;
  return db
    .select()
    .from(whatsappMessages)
    .where(
      and(
        conversationId
          ? eq(whatsappMessages.conversationId, conversationId)
          : undefined,
        beforeCursor
      )
    )
    .orderBy(desc(whatsappMessages.createdAt), desc(whatsappMessages.id))
    .limit(limit);
}

export type WhatsAppContactUpsert = {
  phone: string;
  lid?: string | null;
  name?: string | null;
  notify?: string | null;
  username?: string | null;
};

export async function listWhatsAppContacts() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(whatsappContacts)
    .orderBy(asc(whatsappContacts.phone));
}

export async function getWhatsAppContactByPhone(phone: string) {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(whatsappContacts)
    .where(eq(whatsappContacts.phone, phone))
    .limit(1);
  return rows[0];
}

export async function upsertWhatsAppContacts(inputs: WhatsAppContactUpsert[]) {
  const db = await getDb();
  if (!db || inputs.length === 0) return;
  const existingRows = await db.select().from(whatsappContacts);
  const existingByPhone = new Map(existingRows.map(row => [row.phone, row]));
  const mergedByPhone = new Map<string, InsertWhatsAppContact>();

  for (const input of inputs) {
    if (!input.phone) continue;
    const current =
      mergedByPhone.get(input.phone) ?? existingByPhone.get(input.phone);
    mergedByPhone.set(input.phone, {
      phone: input.phone,
      lid: input.lid !== undefined ? input.lid : (current?.lid ?? null),
      name: input.name !== undefined ? input.name : (current?.name ?? null),
      notify:
        input.notify !== undefined ? input.notify : (current?.notify ?? null),
      username:
        input.username !== undefined
          ? input.username
          : (current?.username ?? null),
      createdAt: current?.createdAt ?? new Date(),
      updatedAt: new Date(),
    });
  }

  const values = Array.from(mergedByPhone.values());
  for (let index = 0; index < values.length; index += 100) {
    const chunk = values.slice(index, index + 100);
    await db
      .insert(whatsappContacts)
      .values(chunk)
      .onConflictDoUpdate({
        target: whatsappContacts.phone,
        set: {
          lid: sql`excluded.lid`,
          name: sql`excluded.name`,
          notify: sql`excluded.notify`,
          username: sql`excluded.username`,
          updatedAt: sql`excluded.updatedAt`,
        },
      });
  }
}

export async function getWhatsAppContactSyncState() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(whatsappContactSyncState)
    .where(eq(whatsappContactSyncState.id, 1))
    .limit(1);
  return rows[0];
}

export async function recordWhatsAppContactSync(input: {
  success: boolean;
  snapshotCompleted?: boolean;
  error?: string | null;
}) {
  const db = await getDb();
  if (!db) return;
  const existing = await getWhatsAppContactSyncState();
  const now = new Date();
  const next = {
    id: 1,
    initialSnapshotCompletedAt: input.snapshotCompleted
      ? now
      : (existing?.initialSnapshotCompletedAt ?? null),
    lastSyncAt: input.success ? now : (existing?.lastSyncAt ?? null),
    lastError: input.success
      ? null
      : (input.error ?? "Falha ao sincronizar contatos do WhatsApp"),
  };
  await db
    .insert(whatsappContactSyncState)
    .values(next)
    .onConflictDoUpdate({
      target: whatsappContactSyncState.id,
      set: {
        initialSnapshotCompletedAt: next.initialSnapshotCompletedAt,
        lastSyncAt: next.lastSyncAt,
        lastError: next.lastError,
      },
    });
}

/**
 * Verifica se o usuário pode receber notificações de uma conversa.
 * Retorna false se a conversa estiver muted ou archived para o usuário.
 */
export async function canNotifyConversation(
  conversationId: string,
  userId: number
): Promise<boolean> {
  const db = await getDb();
  if (!db) return true; // Se não há banco, assume que pode notificar
  const row = await db
    .select({
      muted: conversationParticipants.muted,
      archived: conversationParticipants.archived,
    })
    .from(conversationParticipants)
    .where(
      and(
        eq(conversationParticipants.conversationId, conversationId),
        eq(conversationParticipants.userId, userId)
      )
    )
    .limit(1);
  if (!row[0]) return true; // Sem configuração, assume que pode notificar
  return !row[0].muted && !row[0].archived;
}

/**
 * Atualiza as configurações de uma conversa para um usuário (muted/archived).
 */
export async function upsertConversationParticipant(input: {
  conversationId: string;
  userId: number;
  muted?: boolean;
  archived?: boolean;
}): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const now = new Date();
  await db
    .insert(conversationParticipants)
    .values({
      conversationId: input.conversationId,
      userId: input.userId,
      muted: input.muted ?? false,
      archived: input.archived ?? false,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        conversationParticipants.conversationId,
        conversationParticipants.userId,
      ],
      set: {
        muted: input.muted,
        archived: input.archived,
        updatedAt: now,
      },
    });
}

/**
 * Busca as configurações de uma conversa para um usuário específico.
 */
export async function getConversationParticipant(
  conversationId: string,
  userId: number
): Promise<{ muted: boolean; archived: boolean } | null> {
  const db = await getDb();
  if (!db) return null;
  const row = await db
    .select({
      muted: conversationParticipants.muted,
      archived: conversationParticipants.archived,
    })
    .from(conversationParticipants)
    .where(
      and(
        eq(conversationParticipants.conversationId, conversationId),
        eq(conversationParticipants.userId, userId)
      )
    )
    .limit(1);
  return row[0] ?? null;
}
