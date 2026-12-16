import Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useSqliteAuthState } from "@whiskeysockets/baileys";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  extractWhatsAppMedia,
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

  it("uses media captions and labels images/stickers for unsupported or missing media", () => {
    expect(
      extractWhatsAppText({
        imageMessage: { caption: "foto do equipamento" },
      } as never)
    ).toBe("foto do equipamento");
    expect(extractWhatsAppText({ imageMessage: {} } as never)).toBe("[Imagem]");
    expect(extractWhatsAppText({ stickerMessage: {} } as never)).toBe(
      "[Figurinha]"
    );
    expect(extractWhatsAppText({ audioMessage: {} } as never)).toBe(
      "[Mídia recebida]"
    );
  });

  it("extracts image and sticker descriptors including wrapped messages and sanitizes mime types", () => {
    expect(
      extractWhatsAppMedia({
        imageMessage: { mimetype: "image/png" },
      } as never)
    ).toEqual({ mediaType: "image", mimeType: "image/png", ext: "png" });

    expect(
      extractWhatsAppMedia({
        ephemeralMessage: {
          message: {
            stickerMessage: { mimetype: "image/webp; codecs=vp8" },
          },
        },
      } as never)
    ).toEqual({ mediaType: "sticker", mimeType: "image/webp", ext: "webp" });

    expect(
      extractWhatsAppMedia({
        imageMessage: { mimetype: "image/svg+xml" },
      } as never)
    ).toEqual({ mediaType: "image", mimeType: "image/jpeg", ext: "jpg" });
  });

  it("persists image and sticker metadata for both direct user chats and groups", () => {
    const userImage = toPersistedWhatsAppMessage({
      key: {
        remoteJid: "5511999990000@s.whatsapp.net",
        fromMe: false,
        id: "user-img-1",
      },
      messageTimestamp: 1_765_800_000,
      pushName: "Carlos",
      message: {
        imageMessage: {
          mimetype: "image/jpeg",
          caption: "Painel do nobreak",
        },
      },
    } as never);
    expect(userImage).toMatchObject({
      conversationId: "5511999990000",
      mediaType: "image",
      mediaMimeType: "image/jpeg",
      content: "Painel do nobreak",
    });

    const groupSticker = toPersistedWhatsAppMessage(
      {
        key: {
          remoteJid: "120363123456789012-1700000000@g.us",
          participant: "5511999990000@s.whatsapp.net",
          fromMe: false,
          id: "group-sticker-1",
        },
        messageTimestamp: 1_765_800_000,
        pushName: "Ana",
        message: {
          stickerMessage: { mimetype: "image/webp" },
        },
      } as never,
      "Equipe TI"
    );
    expect(groupSticker).toMatchObject({
      conversationId: "120363123456789012-1700000000@g.us",
      contactName: "Equipe TI",
      senderName: "Ana",
      mediaType: "sticker",
      mediaMimeType: "image/webp",
      content: "[Figurinha]",
    });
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

describe("WhatsApp safe media file resolution", () => {
  let temporaryDirectory: string;
  let mediaDirectory: string;
  let resolveSafeWhatsAppMediaFile: typeof import("./whatsapp/service").resolveSafeWhatsAppMediaFile;
  let createWhatsAppMessage: typeof import("./db").createWhatsAppMessage;
  let closeDb: typeof import("./db").closeDb;

  beforeAll(async () => {
    temporaryDirectory = mkdtempSync(join(tmpdir(), "snmpwatch-wa-media-test-"));
    mediaDirectory = join(temporaryDirectory, "media");
    mkdirSync(mediaDirectory, { recursive: true });
    const dbPath = join(temporaryDirectory, "whatsapp.sqlite");
    process.env.SQLITE_DATABASE_PATH = dbPath;
    process.env.WHATSAPP_MEDIA_DIR = mediaDirectory;

    const fixture = new Database(dbPath);
    fixture.exec(`
      CREATE TABLE whatsappMessages (
        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
        waMessageId TEXT,
        direction TEXT NOT NULL,
        remotePhone TEXT NOT NULL,
        conversationId TEXT NOT NULL DEFAULT '',
        snmpUserId INTEGER,
        snmpUserName TEXT,
        contactName TEXT,
        senderName TEXT,
        content TEXT NOT NULL,
        mediaType TEXT,
        mediaMimeType TEXT,
        mediaFileName TEXT,
        status TEXT NOT NULL,
        failureReason TEXT,
        createdAt INTEGER NOT NULL DEFAULT 0
      );
    `);
    fixture.close();

    vi.resetModules();
    ({ createWhatsAppMessage, closeDb } = await import("./db"));
    ({ resolveSafeWhatsAppMediaFile } = await import("./whatsapp/service"));
  });

  afterAll(() => {
    closeDb();
    delete process.env.SQLITE_DATABASE_PATH;
    delete process.env.WHATSAPP_MEDIA_DIR;
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  it("serves valid image and sticker files and rejects unsafe paths", async () => {
    const stickerFile = "sticker-1.webp";
    writeFileSync(join(mediaDirectory, stickerFile), Buffer.from("RIFFWEBP"));

    const validId = await createWhatsAppMessage({
      waMessageId: "wa-sticker-1",
      direction: "inbound",
      remotePhone: "5511999990000",
      conversationId: "120363123456789012-1700000000@g.us",
      snmpUserId: null,
      snmpUserName: null,
      contactName: "Equipe TI",
      senderName: "Ana",
      content: "[Figurinha]",
      mediaType: "sticker",
      mediaMimeType: "image/webp",
      mediaFileName: stickerFile,
      status: "received",
      failureReason: null,
      createdAt: new Date(),
    });

    const traversalId = await createWhatsAppMessage({
      waMessageId: "wa-traversal-1",
      direction: "inbound",
      remotePhone: "5511999990000",
      conversationId: "5511999990000",
      snmpUserId: null,
      snmpUserName: null,
      contactName: null,
      senderName: null,
      content: "[Imagem]",
      mediaType: "image",
      mediaMimeType: "image/jpeg",
      mediaFileName: "../secret.jpg",
      status: "received",
      failureReason: null,
      createdAt: new Date(),
    });

    expect(await resolveSafeWhatsAppMediaFile(validId)).toEqual({
      filePath: join(mediaDirectory, stickerFile),
      mimeType: "image/webp",
    });
    expect(await resolveSafeWhatsAppMediaFile(traversalId)).toBeNull();
    expect(await resolveSafeWhatsAppMediaFile(99999)).toBeNull();
  });
});
