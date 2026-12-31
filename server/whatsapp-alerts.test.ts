import { normalizeBrazilianAlertPhone, normalizeBrazilianPhone } from "./domain/phone";
import { toWhatsAppJid } from "./infrastructure/integrations/whatsapp/service";
import { describe, expect, it } from "vitest";
import {
  isEligibleForWhatsAppAlert,
  type WhatsAppAlertRecipient,
} from "./infrastructure/integrations/whatsapp/alerts";

const baseUser: WhatsAppAlertRecipient = {
  id: 1,
  username: "maria",
  name: "Maria",
  phone: "5565999999999",
  whatsappAlerts: 1,
  isActive: 1,
};

describe("elegibilidade de alertas WhatsApp", () => {
  it("exige preferência habilitada, telefone válido e sessão ativa", () => {
    expect(isEligibleForWhatsAppAlert(baseUser, true)).toBe(true);
    expect(isEligibleForWhatsAppAlert(baseUser, false)).toBe(false);
    expect(
      isEligibleForWhatsAppAlert({ ...baseUser, whatsappAlerts: 0 }, true)
    ).toBe(false);
    expect(
      isEligibleForWhatsAppAlert({ ...baseUser, phone: null }, true)
    ).toBe(false);
  });

  it("não envia para usuário inativo ou telefone inválido", () => {
    expect(
      isEligibleForWhatsAppAlert({ ...baseUser, isActive: 0 }, true)
    ).toBe(false);
    expect(
      isEligibleForWhatsAppAlert({ ...baseUser, phone: "5511000000000" }, true)
    ).toBe(false);
  });
});

describe("telefones brasileiros", () => {
  it("normaliza DDD + número em E.164 e rejeita formatos inválidos", () => {
    expect(normalizeBrazilianPhone("(65) 99999-9999")).toBe("5565999999999");
    expect(normalizeBrazilianPhone("+55 (11) 98888-7777")).toBe("5511988887777");
    expect(normalizeBrazilianPhone("(55) 99999-9999")).toBe("5555999999999");
    expect(normalizeBrazilianPhone("+55 (66) 9235-6909")).toBe("556692356909");
    expect(toWhatsAppJid("+556692356909")).toBe("556692356909@s.whatsapp.net");
    expect(normalizeBrazilianAlertPhone("+55 (66) 3235-6909")).toBe("5566932356909");
    expect(normalizeBrazilianAlertPhone("+55 (66) 9235-6909")).toBe("556692356909");
    expect(() => normalizeBrazilianPhone("(65) 1234-5678")).toThrow("válido");
  });
});
