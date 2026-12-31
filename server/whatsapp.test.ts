import Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { proto, useSqliteAuthState } from "@whiskeysockets/baileys";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  extractWhatsAppContact,
  extractWhatsAppMedia,
  extractWhatsAppReaction,
  extractWhatsAppReactionEvent,
  extractWhatsAppText,
  formatSignedWhatsAppMessage,
  mergeWhatsAppReaction,
  normalizeWhatsAppConversationId,
  normalizeWhatsAppNumber,
  parseWhatsAppReactions,
  shouldDelegateWhatsAppReconnectToBaileys,
  toWhatsAppJid,
  toWhatsAppMessageKey,
  toPersistedWhatsAppMessage,
} from "./infrastructure/integrations/whatsapp/service";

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

describe("WhatsApp contact extraction", () => {
  it("extracts phone contacts and resolves LID entries through the phone number", () => {
    expect(
      extractWhatsAppContact({
        id: "5566999999999@s.whatsapp.net",
        name: "  Carlos  ",
        notify: "Carlinhos",
      })
    ).toEqual({
      phone: "5566999999999",
      name: "Carlos",
      notify: "Carlinhos",
    });

    expect(
      extractWhatsAppContact({
        id: "123456789012345@lid",
        lid: "123456789012345@lid",
        phoneNumber: "5566888888888@s.whatsapp.net",
        username: "carlos",
      })
    ).toEqual({
      phone: "5566888888888",
      lid: "123456789012345@lid",
      username: "carlos",
    });

    expect(
      extractWhatsAppContact({
        id: "5566999999999:12@s.whatsapp.net",
        name: "Carlos",
      })
    ).toEqual({ phone: "5566999999999", name: "Carlos" });
  });

  it("ignores groups and LID-only entries without a reachable phone number", () => {
    expect(
      extractWhatsAppContact({
        id: "123456789012345@lid",
        lid: "123456789012345@lid",
        name: "Contato oculto",
      })
    ).toBeNull();
    expect(
      extractWhatsAppContact({ id: "120363123456789012@g.us", name: "Grupo" })
    ).toBeNull();
    expect(extractWhatsAppContact({ id: "123@g.us" })).toBeNull();
    expect(extractWhatsAppContact(null)).toBeNull();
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
      "[Áudio]"
    );
  });

  it("extracts image and sticker descriptors including wrapped messages and sanitizes mime types", () => {
    expect(
      extractWhatsAppMedia({
        imageMessage: { mimetype: "image/png" },
      } as never)
    ).toEqual({
      mediaType: "image",
      mimeType: "image/png",
      ext: "png",
      originalName: null,
      sizeBytes: null,
    });

    expect(
      extractWhatsAppMedia({
        ephemeralMessage: {
          message: {
            stickerMessage: { mimetype: "image/webp; codecs=vp8" },
          },
        },
      } as never)
    ).toEqual({
      mediaType: "sticker",
      mimeType: "image/webp",
      ext: "webp",
      originalName: null,
      sizeBytes: null,
    });

    expect(
      extractWhatsAppMedia({
        imageMessage: { mimetype: "image/svg+xml" },
      } as never)
    ).toEqual({
      mediaType: "image",
      mimeType: "image/jpeg",
      ext: "jpg",
      originalName: null,
      sizeBytes: null,
    });
  });

  it("extracts link preview thumbnails from extended text messages", () => {
    const thumbnail = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    expect(
      extractWhatsAppMedia({
        extendedTextMessage: {
          text: "Notícia https://example.com/materia",
          jpegThumbnail: thumbnail,
        },
      } as never)
    ).toEqual({
      mediaType: "link_preview",
      mimeType: "image/jpeg",
      ext: "jpg",
      originalName: null,
      sizeBytes: thumbnail.length,
    });

    expect(
      extractWhatsAppMedia({
        ephemeralMessage: {
          message: {
            extendedTextMessage: {
              text: "https://example.com",
              thumbnailDirectPath: "/mms/image/abc",
              mediaKey: Buffer.alloc(32, 1),
            },
          },
        },
      } as never)
    ).toEqual({
      mediaType: "link_preview",
      mimeType: "image/jpeg",
      ext: "jpg",
      originalName: null,
      sizeBytes: null,
    });

    expect(
      extractWhatsAppMedia({
        extendedTextMessage: {
          text: "https://example.com sem miniatura",
        },
      } as never)
    ).toBeNull();

    const persisted = toPersistedWhatsAppMessage({
      key: {
        remoteJid: "5511999990000@s.whatsapp.net",
        fromMe: false,
        id: "link-preview-1",
      },
      messageTimestamp: 1_765_800_000,
      pushName: "Carlos",
      message: {
        extendedTextMessage: {
          text: "Notícia https://example.com/materia",
          jpegThumbnail: thumbnail,
        },
      },
    } as never);
    expect(persisted).toMatchObject({
      mediaType: "link_preview",
      mediaMimeType: "image/jpeg",
      mediaSizeBytes: thumbnail.length,
      content: "Notícia https://example.com/materia",
    });
  });

  it("does not mistake protobuf null fields for images and handles reactions separately", () => {
    const reactionContent = proto.Message.decode(
      proto.Message.encode({
        reactionMessage: {
          key: {
            remoteJid: "120363123456789012-1700000000@g.us",
            fromMe: false,
            id: "target-message-1",
            participant: "5511999990000@s.whatsapp.net",
          },
          text: "👍",
        },
      }).finish()
    );

    expect(extractWhatsAppText(reactionContent as never)).toBe(
      "[Mensagem sem texto]"
    );
    expect(extractWhatsAppMedia(reactionContent as never)).toBeNull();
    expect(
      toPersistedWhatsAppMessage({
        key: {
          remoteJid: "120363123456789012-1700000000@g.us",
          participant: "5511999990000:2@s.whatsapp.net",
          fromMe: false,
          id: "reaction-message-1",
        },
        messageTimestamp: 1_765_800_000,
        message: reactionContent,
      } as never)
    ).toBeNull();

    expect(
      extractWhatsAppReaction({
        key: {
          remoteJid: "120363123456789012-1700000000@g.us",
          participant: "5511999990000:2@s.whatsapp.net",
          fromMe: false,
          id: "reaction-message-1",
        },
        message: reactionContent,
      } as never)
    ).toEqual({
      targetMessageId: "target-message-1",
      senderId: "5511999990000@s.whatsapp.net",
      emoji: "👍",
    });

    expect(
      extractWhatsAppReactionEvent({
        key: { id: "target-message-1", remoteJid: "grupo@g.us" },
        reaction: {
          key: {
            remoteJid: "grupo@g.us",
            participant: "5511888880000:3@s.whatsapp.net",
            fromMe: false,
            id: "reaction-message-2",
          },
          text: "❤️",
        },
      })
    ).toEqual({
      targetMessageId: "target-message-1",
      senderId: "5511888880000@s.whatsapp.net",
      emoji: "❤️",
    });

    expect(mergeWhatsAppReaction([], "a", "👍")).toEqual([
      { senderId: "a", emoji: "👍" },
    ]);
    expect(
      mergeWhatsAppReaction([{ senderId: "a", emoji: "👍" }], "a", "❤️")
    ).toEqual([{ senderId: "a", emoji: "❤️" }]);
    expect(
      mergeWhatsAppReaction([{ senderId: "a", emoji: "👍" }], "a", "")
    ).toEqual([]);
    expect(
      parseWhatsAppReactions(
        JSON.stringify([{ senderId: "a", emoji: "👍" }, { bad: true }])
      )
    ).toEqual([{ senderId: "a", emoji: "👍" }]);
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

  it("extracts quoted reply previews from message context", () => {
    const stored = toPersistedWhatsAppMessage({
      key: {
        remoteJid: "5511999990000@s.whatsapp.net",
        fromMe: false,
        id: "reply-message-1",
      },
      messageTimestamp: 1_765_800_000,
      pushName: "Carlos",
      message: {
        extendedTextMessage: {
          text: "Resposta com citação",
          contextInfo: {
            stanzaId: "quoted-message-1",
            participant: "5511888880000@s.whatsapp.net",
            quotedMessage: { conversation: "Mensagem original" },
          },
        },
      },
    } as never);

    expect(stored).toMatchObject({
      content: "Resposta com citação",
      replyToWaMessageId: "quoted-message-1",
      replyToContent: "Mensagem original",
      replyToSenderName: "5511888880000",
      deletedAt: null,
    });
  });

  it("builds WhatsApp message keys for direct chats and group participants", () => {
    expect(
      toWhatsAppMessageKey({
        conversationId: "5511999990000",
        direction: "outbound",
        remotePhone: "5511999990000",
        waMessageId: "wa-outbound-1",
      })
    ).toEqual({
      remoteJid: "5511999990000@s.whatsapp.net",
      fromMe: true,
      id: "wa-outbound-1",
    });

    expect(
      toWhatsAppMessageKey({
        conversationId: "120363123456789012-1700000000@g.us",
        direction: "inbound",
        remotePhone: "5511888880000",
        waMessageId: "wa-group-1",
      })
    ).toEqual({
      remoteJid: "120363123456789012-1700000000@g.us",
      fromMe: false,
      id: "wa-group-1",
      participant: "5511888880000@s.whatsapp.net",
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
  let resolveSafeWhatsAppMediaFile: typeof import("./infrastructure/integrations/whatsapp/service").resolveSafeWhatsAppMediaFile;
  let createWhatsAppMessage: typeof import("./infrastructure/repositories/whatsapp").createWhatsAppMessage;
  let findWhatsAppMessageByWaId: typeof import("./infrastructure/repositories/whatsapp").findWhatsAppMessageByWaId;
  let markWhatsAppMessageDeletedByWaId: typeof import("./infrastructure/repositories/whatsapp").markWhatsAppMessageDeletedByWaId;
  let updateWhatsAppMessageReactionsByWaId: typeof import("./infrastructure/repositories/whatsapp").updateWhatsAppMessageReactionsByWaId;
  let listWhatsAppContacts: typeof import("./infrastructure/repositories/whatsapp").listWhatsAppContacts;
  let upsertWhatsAppContacts: typeof import("./infrastructure/repositories/whatsapp").upsertWhatsAppContacts;
  let getWhatsAppContactSyncState: typeof import("./infrastructure/repositories/whatsapp").getWhatsAppContactSyncState;
  let recordWhatsAppContactSync: typeof import("./infrastructure/repositories/whatsapp").recordWhatsAppContactSync;
  let closeDb: typeof import("./infrastructure/repositories/core").closeDb;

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
        mediaOriginalName TEXT,
        mediaSizeBytes INTEGER,
        reactions TEXT,
        replyToWaMessageId TEXT,
        replyToContent TEXT,
        replyToSenderName TEXT,
        deletedAt INTEGER,
        status TEXT NOT NULL,
        failureReason TEXT,
        createdAt INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE whatsappContacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
        phone TEXT NOT NULL,
        lid TEXT,
        name TEXT,
        notify TEXT,
        username TEXT,
        createdAt INTEGER NOT NULL DEFAULT 0,
        updatedAt INTEGER NOT NULL DEFAULT 0
      );
      CREATE UNIQUE INDEX whatsappContacts_phone_unique ON whatsappContacts (phone);
      CREATE TABLE whatsappContactSyncState (
        id INTEGER PRIMARY KEY NOT NULL,
        initialSnapshotCompletedAt INTEGER,
        lastSyncAt INTEGER,
        lastError TEXT
      );
    `);
    fixture.close();

    vi.resetModules();
    ({
      createWhatsAppMessage,
      findWhatsAppMessageByWaId,
      markWhatsAppMessageDeletedByWaId,
      updateWhatsAppMessageReactionsByWaId,
      listWhatsAppContacts,
      upsertWhatsAppContacts,
      getWhatsAppContactSyncState,
      recordWhatsAppContactSync,
    } = await import("./infrastructure/repositories/whatsapp"));
    ({ closeDb } = await import("./infrastructure/repositories/core"));
    ({ resolveSafeWhatsAppMediaFile } = await import("./infrastructure/integrations/whatsapp/service"));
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
      mediaType: "sticker",
      disposition: "inline",
      downloadName: stickerFile,
    });

    const previewFile = "preview-1.jpg";
    writeFileSync(join(mediaDirectory, previewFile), Buffer.from("JPEGDATA"));
    const previewId = await createWhatsAppMessage({
      waMessageId: "wa-link-preview-1",
      direction: "inbound",
      remotePhone: "5511999990000",
      conversationId: "5511999990000",
      snmpUserId: null,
      snmpUserName: null,
      contactName: "Carlos",
      senderName: null,
      content: "Notícia https://example.com/materia",
      mediaType: "link_preview",
      mediaMimeType: "image/jpeg",
      mediaFileName: previewFile,
      status: "received",
      failureReason: null,
      createdAt: new Date(),
    });
    expect(await resolveSafeWhatsAppMediaFile(previewId)).toEqual({
      filePath: join(mediaDirectory, previewFile),
      mimeType: "image/jpeg",
      mediaType: "link_preview",
      disposition: "inline",
      downloadName: previewFile,
    });
    expect(await resolveSafeWhatsAppMediaFile(traversalId)).toBeNull();
    expect(await resolveSafeWhatsAppMediaFile(99999)).toBeNull();
  });

  it("stores reactions attached to the target message", async () => {
    const messageId = await createWhatsAppMessage({
      waMessageId: "wa-reaction-target-1",
      direction: "inbound",
      remotePhone: "5511999990000",
      conversationId: "5511999990000",
      snmpUserId: null,
      snmpUserName: null,
      contactName: "Carlos",
      senderName: null,
      content: "Mensagem reagida",
      status: "received",
      failureReason: null,
      createdAt: new Date(),
    });
    expect(messageId).toBeGreaterThan(0);

    await updateWhatsAppMessageReactionsByWaId(
      "wa-reaction-target-1",
      JSON.stringify([{ senderId: "5511888880000@s.whatsapp.net", emoji: "👍" }])
    );
    expect(
      (await findWhatsAppMessageByWaId("wa-reaction-target-1"))?.reactions
    ).toBe(
      JSON.stringify([
        { senderId: "5511888880000@s.whatsapp.net", emoji: "👍" },
      ])
    );

    await updateWhatsAppMessageReactionsByWaId("wa-reaction-target-1", null);
    expect(
      (await findWhatsAppMessageByWaId("wa-reaction-target-1"))?.reactions
    ).toBeNull();
  });

  it("marks a message as deleted and clears media and reactions", async () => {
    const messageId = await createWhatsAppMessage({
      waMessageId: "wa-delete-target-1",
      direction: "outbound",
      remotePhone: "5511999990000",
      conversationId: "5511999990000",
      snmpUserId: 1,
      snmpUserName: "Admin",
      contactName: null,
      senderName: null,
      content: "*Admin*:\nMensagem para apagar",
      mediaType: "image",
      mediaMimeType: "image/jpeg",
      mediaFileName: "arquivo.jpg",
      mediaOriginalName: "foto.jpg",
      mediaSizeBytes: 123,
      reactions: JSON.stringify([{ senderId: "me", emoji: "👍" }]),
      replyToWaMessageId: "wa-original-1",
      replyToContent: "Mensagem original",
      replyToSenderName: "Carlos",
      status: "sent",
      failureReason: null,
      createdAt: new Date(),
      deletedAt: null,
    });
    expect(messageId).toBeGreaterThan(0);

    await markWhatsAppMessageDeletedByWaId("wa-delete-target-1");
    const deleted = await findWhatsAppMessageByWaId("wa-delete-target-1");
    expect(deleted).toMatchObject({
      content: "Mensagem apagada",
      mediaType: null,
      mediaMimeType: null,
      mediaFileName: null,
      mediaOriginalName: null,
      mediaSizeBytes: null,
      reactions: null,
    });
    expect(deleted?.deletedAt).toBeInstanceOf(Date);
  });

  it("persists and merges WhatsApp contact updates", async () => {
    await upsertWhatsAppContacts([
      {
        phone: "5511999990001",
        name: "Carlos",
        notify: "Carlinhos",
        lid: "123456789012345@lid",
      },
      { phone: "5511999990002", name: "Ana" },
    ]);
    await upsertWhatsAppContacts([
      { phone: "5511999990001", username: "carlos" },
    ]);

    const contacts = await listWhatsAppContacts();
    expect(contacts).toHaveLength(2);
    expect(contacts.find(item => item.phone === "5511999990001")).toMatchObject(
      {
        name: "Carlos",
        notify: "Carlinhos",
        username: "carlos",
        lid: "123456789012345@lid",
      }
    );
    expect(contacts.find(item => item.phone === "5511999990002")).toMatchObject(
      { name: "Ana", username: null, notify: null }
    );
  });

  it("records contact sync state and snapshot completion", async () => {
    expect(await getWhatsAppContactSyncState()).toBeUndefined();

    await recordWhatsAppContactSync({ success: false, error: "falhou" });
    expect(await getWhatsAppContactSyncState()).toMatchObject({
      initialSnapshotCompletedAt: null,
      lastSyncAt: null,
      lastError: "falhou",
    });

    await recordWhatsAppContactSync({
      success: true,
      snapshotCompleted: true,
    });
    const state = await getWhatsAppContactSyncState();
    expect(state?.initialSnapshotCompletedAt).toBeInstanceOf(Date);
    expect(state?.lastSyncAt).toBeInstanceOf(Date);
    expect(state?.lastError).toBeNull();
  });
});
