import crypto from "node:crypto";
import nodemailer from "nodemailer";
import {
  getEmailNotificationConfig,
  saveEmailNotificationSettings,
} from "./db";
import { ENV } from "./_core/env";

const CIPHER_ALGORITHM = "aes-256-gcm";
const ENCRYPTED_PREFIX = "v1";

function encryptionKey() {
  if (!ENV.smtpEncryptionKey) {
    throw new Error(
      "SNMPWATCH_SMTP_ENCRYPTION_KEY ou MANUS_JWT_SECRET precisa estar configurado"
    );
  }
  return crypto.createHash("sha256").update(ENV.smtpEncryptionKey).digest();
}

export function encryptSmtpPassword(value: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(CIPHER_ALGORITHM, encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    ENCRYPTED_PREFIX,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

function decryptSmtpPassword(value: string) {
  const [prefix, ivText, tagText, encryptedText] = value.split(":");
  if (prefix !== ENCRYPTED_PREFIX || !ivText || !tagText || !encryptedText)
    throw new Error("Credencial SMTP armazenada em formato inválido");
  const decipher = crypto.createDecipheriv(
    CIPHER_ALGORITHM,
    encryptionKey(),
    Buffer.from(ivText, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

type EmailSettings = {
  smtpHost: string;
  smtpPort: number;
  security: "ssl" | "starttls";
  senderEmail: string;
  appPasswordEncrypted: string;
};

function createTransport(settings: EmailSettings) {
  return nodemailer.createTransport({
    host: settings.smtpHost,
    port: settings.smtpPort,
    secure: settings.security === "ssl",
    requireTLS: settings.security === "starttls",
    auth: {
      user: settings.senderEmail,
      pass: decryptSmtpPassword(settings.appPasswordEncrypted),
    },
  });
}

export async function saveConfiguredEmail(input: {
  smtpHost: string;
  smtpPort: number;
  security: "ssl" | "starttls";
  senderEmail: string;
  appPassword?: string;
  enabled: boolean;
}) {
  return saveEmailNotificationSettings({
    smtpHost: input.smtpHost,
    smtpPort: input.smtpPort,
    security: input.security,
    senderEmail: input.senderEmail,
    appPasswordEncrypted: input.appPassword
      ? encryptSmtpPassword(input.appPassword)
      : undefined,
    enabled: input.enabled,
  });
}

export async function testConfiguredEmail(recipient?: string) {
  const { settings, recipients } = await getEmailNotificationConfig();
  if (!settings) throw new Error("Configure o Gmail antes de testar o envio");
  const transport = createTransport(settings);
  await transport.verify();
  const destination =
    recipient ||
    recipients.find(item => item.enabled === 1)?.email ||
    settings.senderEmail;
  await transport.sendMail({
    from: settings.senderEmail,
    to: destination,
    subject: "SNMPWatch — teste de configuração SMTP",
    text: "Este é um e-mail de teste do SNMPWatch. A configuração Gmail SMTP está funcionando.",
  });
  return { recipient: destination };
}

export async function sendConfiguredEmail(payload: {
  title: string;
  content: string;
}) {
  try {
    const { settings, recipients } = await getEmailNotificationConfig();
    if (!settings || settings.enabled !== 1 || recipients.length === 0)
      return { sent: false, skipped: true } as const;
    const activeRecipients = recipients
      .filter(item => item.enabled === 1)
      .map(item => item.email);
    if (activeRecipients.length === 0)
      return { sent: false, skipped: true } as const;
    const transport = createTransport(settings);
    await transport.sendMail({
      from: settings.senderEmail,
      bcc: activeRecipients,
      subject: payload.title,
      text: payload.content,
    });
    return { sent: true, skipped: false } as const;
  } catch (error) {
    console.warn(
      "[EmailNotification] SMTP delivery failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return { sent: false, skipped: false } as const;
  }
}
