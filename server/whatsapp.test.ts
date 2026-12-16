import { describe, expect, it } from "vitest";
import { useSqliteAuthState } from "@whiskeysockets/baileys";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  extractWhatsAppText,
  formatSignedWhatsAppMessage,
  normalizeWhatsAppNumber,
  shouldDelegateWhatsAppReconnectToBaileys,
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

  it("signs the text with the authenticated user's registered name", () => {
    expect(formatSignedWhatsAppMessage("Maria\nSilva", "Olá, tudo bem?")).toBe(
      "Olá! Aqui é Maria Silva: Olá, tudo bem?"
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
