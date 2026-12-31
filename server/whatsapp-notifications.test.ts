import { describe, it, expect, beforeEach } from "vitest";
import { canNotifyConversation, upsertConversationParticipant, getConversationParticipant } from "./infrastructure/repositories/whatsapp";


describe("Notificações WhatsApp - Filtro muted/archived", () => {
  const testConversationId = "5511999999999";
  const testUserId = 1;

  it("deve permitir notificação quando não há configuração (padrão)", async () => {
    // Usar um ID único que não deve existir no banco
    const uniqueConvId = `test_${Date.now()}_${Math.random()}`;
    const canNotify = await canNotifyConversation(uniqueConvId, testUserId);
    expect(canNotify).toBe(true);
  });

  it("deve bloquear notificação quando muted=1", async () => {
    await upsertConversationParticipant({
      conversationId: testConversationId,
      userId: testUserId,
      muted: true,
      archived: false,
    });

    const canNotify = await canNotifyConversation(testConversationId, testUserId);
    expect(canNotify).toBe(false);
  });

  it("deve bloquear notificação quando archived=1", async () => {
    await upsertConversationParticipant({
      conversationId: testConversationId,
      userId: testUserId,
      muted: false,
      archived: true,
    });

    const canNotify = await canNotifyConversation(testConversationId, testUserId);
    expect(canNotify).toBe(false);
  });

  it("deve bloquear notificação quando muted=1 E archived=1", async () => {
    await upsertConversationParticipant({
      conversationId: testConversationId,
      userId: testUserId,
      muted: true,
      archived: true,
    });

    const canNotify = await canNotifyConversation(testConversationId, testUserId);
    expect(canNotify).toBe(false);
  });

  it("deve permitir notificação quando muted=0 E archived=0", async () => {
    await upsertConversationParticipant({
      conversationId: testConversationId,
      userId: testUserId,
      muted: false,
      archived: false,
    });

    const canNotify = await canNotifyConversation(testConversationId, testUserId);
    expect(canNotify).toBe(true);
  });

  it("deve atualizar configuração existente (upsert)", async () => {
    // Criar configuração inicial
    await upsertConversationParticipant({
      conversationId: testConversationId,
      userId: testUserId,
      muted: false,
      archived: false,
    });

    let config = await getConversationParticipant(testConversationId, testUserId);
    expect(config?.muted).toBe(false);
    expect(config?.archived).toBe(false);

    // Atualizar para muted
    await upsertConversationParticipant({
      conversationId: testConversationId,
      userId: testUserId,
      muted: true,
      archived: false,
    });

    config = await getConversationParticipant(testConversationId, testUserId);
    expect(config?.muted).toBe(true);
    expect(config?.archived).toBe(false);

    // Verificar que a notificação foi bloqueada
    const canNotify = await canNotifyConversation(testConversationId, testUserId);
    expect(canNotify).toBe(false);
  });

  it("deve tratar conversas diferentes independentemente", async () => {
    const conv1 = "5511111111111";
    const conv2 = "5522222222222";

    // Configurar conv1 como muted
    await upsertConversationParticipant({
      conversationId: conv1,
      userId: testUserId,
      muted: true,
      archived: false,
    });

    // conv2 não tem configuração
    const canNotify1 = await canNotifyConversation(conv1, testUserId);
    const canNotify2 = await canNotifyConversation(conv2, testUserId);

    expect(canNotify1).toBe(false);
    expect(canNotify2).toBe(true);
  });

  it("deve tratar usuários diferentes independentemente", async () => {
    const user1 = 1;
    const user2 = 2;

    // Configurar user1 como muted
    await upsertConversationParticipant({
      conversationId: testConversationId,
      userId: user1,
      muted: true,
      archived: false,
    });

    // user2 não tem configuração
    const canNotify1 = await canNotifyConversation(testConversationId, user1);
    const canNotify2 = await canNotifyConversation(testConversationId, user2);

    expect(canNotify1).toBe(false);
    expect(canNotify2).toBe(true);
  });
});