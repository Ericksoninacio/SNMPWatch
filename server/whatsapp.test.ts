import { describe, expect, it } from "vitest";
import { useSqliteAuthState } from "@whiskeysockets/baileys";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  extractWhatsAppText,
  formatSignedWhatsAppMessage,
  normalizeWhatsAppConversationId,
  normalizeWhatsAppNumber,
  shouldDelegateWhatsAppReconnectToBaileys,
  toWhatsAppJid,
  toPersistedWhatsAppMessage,
} from "./whatsapp/service";

describe("WhatsApp formatting and validation", () => {
  it("normalizes a Brazilian phone number to digits with country code", () => {
    expect(normalizeWhatsAppNumber("+55 (11) 98888-7777")).toBe(
      "5511988887777"
    );
  });

  it("rejects numbers without a valid international prefix or invalid characters", () => {
    expect(() => normalizeWhatsAppNumber("011988887777")).toThrow(
      "incluindo o DDI"
    );
    expect(() => normalizeWhatsAppNumber("+55 abc 11988887777")).toThrow(
      "número de telefone válido"
    );
  });

  it("accepts group JIDs as conversation identifiers without treating them as phone numbers", () => {
    const groupJid = "120363123456789012-1700000000@g.us";
    expect(normalizeWhatsAppConversationId(groupJid)).toBe(groupJid);
    expect(normalizeWhatsAppConversationId("120363123456789012-1700000000@G.US")).toBe(
      groupJid
    );
    expect(toWhatsAppJid(groupJid)).toBe(groupJid);
    expect(toWhatsAppJid("+55 (11) 98888-7777")).toBe(
      "5511988887777@s.whatsapp.net"
    );
    expect(() => normalizeWhatsAppConversationId("abc@g.us")).toThrow(
      "número de telefone válido"
    );
  });

  it("signs the text with the authenticated user's registered name", () => {
    expect(formatSignedWhatsAppMessage("Maria\nSilva", "Olá, tudo bem?")).toBe(
      "*Maria Silva*:\nOlá, tudo bem?"
    );
  });

  it("requires a registered name and a non-empty body", () => {
    expect(() => formatSignedWhatsAppMessage(null, "mensagem")).toThrow(
      "nome cadastrado"
    );
    expect(() => formatSignedWhatsAppMessage("Operador", "  ")).toThrow(
      "Digite uma mensagem"
    );
  });
});

describe("WhatsApp incoming message text extraction", () => {
  it("reads text and nested ephemeral messages", () => {
    expect(extractWhatsAppText({ conversation: "texto" } as never)).toBe(
      "texto"
    );
    expect(
      extractWhatsAppText({
        ephemeralMessage: {
          message: { extendedTextMessage: { text: "resposta" } },
        },
      } as never)
    ).toBe("resposta");
  });

  it("uses media captions and records unsupported media without downloading it", () => {
    expect(
      extractWhatsAppText({
        imageMessage: { caption: "foto do equipamento" },
      } as never)
    ).toBe("foto do equipamento");
    expect(extractWhatsAppText({ audioMessage: {} } as never)).toBe(
      "[Mídia recebida]"
    );
  });

  it("persists messages sent from the linked phone as outbound messages", () => {
    const stored = toPersistedWhatsAppMessage({
      key: {
        remoteJid: "5511999990000@s.whatsapp.net",
        fromMe: true,
        id: "phone-message-1",
      },
      messageTimestamp: 1_765_800_000,
      message: { conversation: "Enviada pelo celular" },
    } as never);

    expect(stored).toMatchObject({
      waMessageId: "phone-message-1",
      direction: "outbound",
      remotePhone: "5511999990000",
      content: "Enviada pelo celular",
      status: "sent",
      contactName: null,
    });
  });

  it("persists inbound group messages by group JID and keeps the sender distinct", () => {
    const stored = toPersistedWhatsAppMessage(
      {
        key: {
          remoteJid: "120363123456789012-1700000000@g.us",
          participant: "5511999990000@s.whatsapp.net",
          participantAlt: "5511888880000@c.us",
          fromMe: false,
          id: "group-message-1",
        },
        messageTimestamp: 1_765_800_000,
        pushName: "Operadora Maria",
        message: { conversation: "Porta da sala está aberta" },
      } as never,
      "Suporte de infraestrutura"
    );

    expect(stored).toMatchObject({
      waMessageId: "group-message-1",
      direction: "inbound",
      remotePhone: "5511888880000",
      conversationId: "120363123456789012-1700000000@g.us",
      contactName: "Suporte de infraestrutura",
      senderName: "Operadora Maria",
      content: "Porta da sala está aberta",
    });
  });

  it("does not persist WhatsApp status broadcasts or group status posts", () => {
    expect(
      toPersistedWhatsAppMessage({
        key: { remoteJid: "status@broadcast", fromMe: false },
        message: { conversation: "status" },
      } as never)
    ).toBeNull();
    expect(
      toPersistedWhatsAppMessage({
        key: {
          remoteJid: "120363123456789012-1700000000@g.us",
          fromMe: false,
        },
        isGroupStatus: true,
        message: { conversation: "status" },
      } as never)
    ).toBeNull();
  });
});

describe("WhatsApp reconnection policy", () => {
  it("keeps the auth store open for restart-required and logged-in transient failures", () => {
    expect(shouldDelegateWhatsAppReconnectToBaileys(515, false)).toBe(true);
    expect(shouldDelegateWhatsAppReconnectToBaileys(408, true)).toBe(true);
    expect(shouldDelegateWhatsAppReconnectToBaileys(503, true)).toBe(true);
  });

  it("leaves QR expiry retries to the service and never retries fatal sessions", () => {
    expect(shouldDelegateWhatsAppReconnectToBaileys(408, false)).toBe(false);
    expect(shouldDelegateWhatsAppReconnectToBaileys(401, true)).toBe(false);
    expect(shouldDelegateWhatsAppReconnectToBaileys(440, true)).toBe(false);
  });
});

describe("Baileys SQLite auth state", () => {
  it("persists credentials and signal keys across a clean reopen", async () => {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), "snmpwatch-wa-test-")
    );
    const dbPath = join(temporaryDirectory, "session.sqlite");
    try {
      const first = await useSqliteAuthState({ dbPath });
      first.state.creds.registered = true;
      await first.saveCreds();
      await first.state.keys.set({
        session: { "test-session": Buffer.from([1, 2, 3]) },
      });
      first.close();

      const reopened = await useSqliteAuthState({ dbPath });
      try {
        expect(reopened.state.creds.registered).toBe(true);
        expect(
          await reopened.state.keys.get("session", ["test-session"])
        ).toEqual({
          "test-session": Buffer.from([1, 2, 3]),
        });
      } finally {
        reopened.close();
      }
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });
});
