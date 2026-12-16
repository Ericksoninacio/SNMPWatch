import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  makeCacheableSignalKeyStore,
  useSqliteAuthState,
  type ConnectionState,
  type WAMessage,
} from "@whiskeysockets/baileys";
import pino from "pino";
import crypto from "node:crypto";
import { chmodSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import {
  createIncomingWhatsAppMessage,
  createWhatsAppMessage,
  findWhatsAppMessageByWaId,
  getWhatsAppMessageById,
  listWhatsAppMessages,
  updateWhatsAppMessage,
  updateWhatsAppMessageMediaByWaId,
  updateWhatsAppMessageStatusById,
} from "../db";

export type WhatsAppConnectionStatus =
  | "disabled"
  | "connecting"
  | "awaiting_qr"
  | "connected"
  | "logged_out"
  | "attention_required"
  | "reconnecting";

export type WhatsAppStatusSnapshot = {
  status: WhatsAppConnectionStatus;
  accountPhone: string | null;
  lastError: string | null;
  reconnectAttempt: number;
  qrAvailable: boolean;
  updatedAt: Date;
};

const logger = pino({ level: "silent" });
const MAX_TEXT_LENGTH = 4000;
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const SAFE_IMAGE_MIME_TYPES = new Map<string, { mimeType: string; ext: string }>([
  ["image/jpeg", { mimeType: "image/jpeg", ext: "jpg" }],
  ["image/jpg", { mimeType: "image/jpeg", ext: "jpg" }],
  ["image/png", { mimeType: "image/png", ext: "png" }],
  ["image/webp", { mimeType: "image/webp", ext: "webp" }],
  ["image/gif", { mimeType: "image/gif", ext: "gif" }],
]);
const SAFE_AUDIO_MIME_TYPES = new Map<string, { mimeType: string; ext: string }>([
  ["audio/ogg", { mimeType: "audio/ogg", ext: "ogg" }],
  ["audio/opus", { mimeType: "audio/ogg", ext: "ogg" }],
  ["audio/mpeg", { mimeType: "audio/mpeg", ext: "mp3" }],
  ["audio/mp3", { mimeType: "audio/mpeg", ext: "mp3" }],
  ["audio/mp4", { mimeType: "audio/mp4", ext: "m4a" }],
  ["audio/x-m4a", { mimeType: "audio/mp4", ext: "m4a" }],
  ["audio/aac", { mimeType: "audio/aac", ext: "aac" }],
  ["audio/wav", { mimeType: "audio/wav", ext: "wav" }],
  ["audio/x-wav", { mimeType: "audio/wav", ext: "wav" }],
  ["audio/webm", { mimeType: "audio/webm", ext: "webm" }],
  ["audio/amr", { mimeType: "audio/amr", ext: "amr" }],
]);
const SAFE_VIDEO_MIME_TYPES = new Map<string, { mimeType: string; ext: string }>([
  ["video/mp4", { mimeType: "video/mp4", ext: "mp4" }],
  ["video/webm", { mimeType: "video/webm", ext: "webm" }],
  ["video/3gpp", { mimeType: "video/3gpp", ext: "3gp" }],
]);
const DOCUMENT_EXTENSION_BY_MIME = new Map<string, string>([
  ["application/pdf", "pdf"],
  ["text/plain", "txt"],
  ["text/csv", "csv"],
  ["application/json", "json"],
  ["application/zip", "zip"],
  ["application/x-zip-compressed", "zip"],
  ["application/vnd.rar", "rar"],
  ["application/x-7z-compressed", "7z"],
  ["application/msword", "doc"],
  [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "docx",
  ],
  ["application/vnd.ms-excel", "xls"],
  [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xlsx",
  ],
  ["application/vnd.ms-powerpoint", "ppt"],
  [
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "pptx",
  ],
]);
const UNSAFE_INLINE_MIME_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "application/javascript",
  "text/javascript",
  "application/xml",
  "text/xml",
]);
const MAX_RECONNECT_DELAY_MS = 60_000;
const RETRYABLE_DISCONNECT_CODES = new Set<number>([
  DisconnectReason.connectionLost,
  DisconnectReason.connectionClosed,
  DisconnectReason.badSession,
  DisconnectReason.unavailableService,
]);
const OPERATOR_REQUIRED_CODES = new Set<number>([
  DisconnectReason.forbidden,
  DisconnectReason.multideviceMismatch,
  DisconnectReason.connectionReplaced,
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

export function normalizeWhatsAppNumber(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || !/^[+\d\s().-]+$/.test(trimmed)) {
    throw new Error("Informe um número de telefone válido com DDI");
  }
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) {
    throw new Error("Informe um número internacional válido, incluindo o DDI");
  }
  return digits;
}

export function formatSignedWhatsAppMessage(
  userName: string | null | undefined,
  message: string
): string {
  const name = (userName ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 120);
  const body = message.trim();
  if (!name)
    throw new Error("O usuário precisa ter um nome cadastrado no SNMPWatch");
  if (!body) throw new Error("Digite uma mensagem antes de enviar");
  if (body.length > MAX_TEXT_LENGTH) {
    throw new Error(
      `A mensagem deve ter no máximo ${MAX_TEXT_LENGTH} caracteres`
    );
  }
  return `*${name}*:\n${body}`;
}

const MESSAGE_WRAPPERS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
  "editedMessage",
] as const;

export function unwrapWhatsAppMessageContent(
  message: WAMessage["message"]
): Record<string, unknown> | null {
  let content = asRecord(message);
  for (let depth = 0; content && depth < 6; depth += 1) {
    const nested = MESSAGE_WRAPPERS.map(
      key => asRecord(content?.[key])?.message
    ).find(value => value !== undefined);
    if (nested === undefined) {
      return content;
    }
    content = asRecord(nested);
  }
  return content;
}

export type WhatsAppMediaType =
  | "image"
  | "sticker"
  | "audio"
  | "document"
  | "video";

export type WhatsAppExtractedMedia = {
  mediaType: WhatsAppMediaType;
  mimeType: string;
  ext: string;
  originalName: string | null;
  sizeBytes: number | null;
};

export function sanitizeDocumentFileName(
  rawName: unknown,
  fallbackExt = "bin"
): string {
  const raw = typeof rawName === "string" ? rawName : "";
  const base = raw
    .replace(/[\r\n\t\0]/g, " ")
    .split(/[\\/]/)
    .pop()
    ?.replace(/^\.+/, "")
    .trim()
    .slice(0, 180);
  if (base && /[a-zA-Z0-9]/.test(base)) return base;
  return `documento.${fallbackExt}`;
}

function parseMediaSizeBytes(value: unknown): number | null {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
}

function normalizeMimeType(rawMimeType: unknown): string {
  return typeof rawMimeType === "string"
    ? rawMimeType.split(";")[0].trim().toLowerCase()
    : "";
}

function sanitizeMediaDescriptor(
  rawMimeType: unknown,
  mediaType: WhatsAppMediaType,
  rawFileName?: unknown,
  rawFileLength?: unknown
): WhatsAppExtractedMedia {
  const normalizedMime = normalizeMimeType(rawMimeType);
  const sizeBytes = parseMediaSizeBytes(rawFileLength);
  if (mediaType === "image" || mediaType === "sticker") {
    const matched = SAFE_IMAGE_MIME_TYPES.get(normalizedMime);
    if (matched) {
      return {
        mediaType,
        ...matched,
        originalName: null,
        sizeBytes,
      };
    }
    return mediaType === "sticker"
      ? {
          mediaType,
          mimeType: "image/webp",
          ext: "webp",
          originalName: null,
          sizeBytes,
        }
      : {
          mediaType,
          mimeType: "image/jpeg",
          ext: "jpg",
          originalName: null,
          sizeBytes,
        };
  }
  if (mediaType === "audio") {
    const matched = SAFE_AUDIO_MIME_TYPES.get(normalizedMime);
    return {
      mediaType,
      mimeType: matched?.mimeType ?? "audio/ogg",
      ext: matched?.ext ?? "ogg",
      originalName: null,
      sizeBytes,
    };
  }
  if (mediaType === "video") {
    const matched = SAFE_VIDEO_MIME_TYPES.get(normalizedMime);
    return {
      mediaType,
      mimeType: matched?.mimeType ?? "video/mp4",
      ext: matched?.ext ?? "mp4",
      originalName: null,
      sizeBytes,
    };
  }
  const safeName = sanitizeDocumentFileName(
    rawFileName,
    DOCUMENT_EXTENSION_BY_MIME.get(normalizedMime) ?? "bin"
  );
  const extMatch = safeName.match(/\.([a-zA-Z0-9]{1,10})$/);
  const extFromName = extMatch ? extMatch[1].toLowerCase() : null;
  const extFromMime =
    DOCUMENT_EXTENSION_BY_MIME.get(normalizedMime) ??
    SAFE_IMAGE_MIME_TYPES.get(normalizedMime)?.ext ??
    SAFE_AUDIO_MIME_TYPES.get(normalizedMime)?.ext ??
    SAFE_VIDEO_MIME_TYPES.get(normalizedMime)?.ext ??
    null;
  const ext = extFromName || extFromMime || "bin";
  const mimeType =
    normalizedMime && !UNSAFE_INLINE_MIME_TYPES.has(normalizedMime)
      ? normalizedMime
      : "application/octet-stream";
  return {
    mediaType: "document",
    mimeType,
    ext,
    originalName: safeName,
    sizeBytes,
  };
}

export function extractWhatsAppMedia(
  message: WAMessage["message"]
): WhatsAppExtractedMedia | null {
  const content = unwrapWhatsAppMessageContent(message);
  if (!content) return null;
  const image = asRecord(content.imageMessage);
  if (image) {
    return sanitizeMediaDescriptor(
      image.mimetype,
      "image",
      null,
      image.fileLength
    );
  }
  const sticker = asRecord(content.stickerMessage);
  if (sticker) {
    return sanitizeMediaDescriptor(
      sticker.mimetype,
      "sticker",
      null,
      sticker.fileLength
    );
  }
  const audio = asRecord(content.audioMessage);
  if (audio) {
    return sanitizeMediaDescriptor(
      audio.mimetype,
      "audio",
      null,
      audio.fileLength
    );
  }
  const video = asRecord(content.videoMessage);
  if (video) {
    return sanitizeMediaDescriptor(
      video.mimetype,
      "video",
      null,
      video.fileLength
    );
  }
  const document = asRecord(content.documentMessage);
  if (document) {
    return sanitizeMediaDescriptor(
      document.mimetype,
      "document",
      document.fileName ?? document.title,
      document.fileLength
    );
  }
  return null;
}

export function extractWhatsAppText(message: WAMessage["message"]): string {
  const content = unwrapWhatsAppMessageContent(message);
  if (!content) return "[Mensagem sem texto]";

  const directText = content.conversation;
  if (typeof directText === "string" && directText.trim()) {
    return directText.trim();
  }
  const extendedText = asRecord(content.extendedTextMessage)?.text;
  if (typeof extendedText === "string" && extendedText.trim()) {
    return extendedText.trim();
  }
  for (const key of ["imageMessage", "videoMessage", "documentMessage"]) {
    const caption = asRecord(content[key])?.caption;
    if (typeof caption === "string" && caption.trim()) return caption.trim();
  }
  const buttonText = asRecord(
    content.buttonsResponseMessage
  )?.selectedDisplayText;
  if (typeof buttonText === "string" && buttonText.trim())
    return buttonText.trim();
  const listTitle = asRecord(content.listResponseMessage)?.title;
  if (typeof listTitle === "string" && listTitle.trim())
    return listTitle.trim();

  if (content.imageMessage !== undefined) return "[Imagem]";
  if (content.stickerMessage !== undefined) return "[Figurinha]";
  if (content.audioMessage !== undefined) return "[Áudio]";
  if (content.videoMessage !== undefined) return "[Vídeo]";
  const doc = asRecord(content.documentMessage);
  if (doc) {
    const docName = sanitizeDocumentFileName(doc.fileName ?? doc.title, "bin");
    return doc.fileName || doc.title ? docName : "[Documento]";
  }
  return "[Mensagem sem texto]";
}

function getPhoneFromJid(jid: string | null | undefined): string | null {
  if (
    !jid ||
    (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@c.us"))
  ) {
    return null;
  }
  const digits = jid.split("@")[0].split(":")[0].replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

function getPhoneFromMessage(message: WAMessage): string | null {
  const isGroup = message.key.remoteJid?.endsWith("@g.us") ?? false;
  const candidates = isGroup
    ? [message.key.participantAlt, message.key.participant]
    : [message.key.remoteJidAlt, message.key.remoteJid];
  for (const candidate of candidates) {
    const phone = getPhoneFromJid(candidate);
    if (phone) return phone;
  }
  return null;
}

export function normalizeWhatsAppConversationId(value: string): string {
  const trimmed = value.trim();
  const groupMatch = trimmed.match(/^(\d+(?:-\d+)*)@g\.us$/i);
  if (groupMatch) return `${groupMatch[1]}@g.us`;
  return normalizeWhatsAppNumber(trimmed);
}

export function toWhatsAppJid(value: string): string {
  const conversationId = normalizeWhatsAppConversationId(value);
  return conversationId.endsWith("@g.us")
    ? conversationId
    : `${conversationId}@s.whatsapp.net`;
}

export function toPersistedWhatsAppMessage(
  message: WAMessage,
  groupName?: string | null
): Parameters<typeof createIncomingWhatsAppMessage>[0] | null {
  const remoteJid = message.key.remoteJid ?? "";
  if (
    !remoteJid ||
    remoteJid === "status@broadcast" ||
    remoteJid.endsWith("@newsletter") ||
    message.isGroupStatus
  ) {
    return null;
  }
  const isGroup = remoteJid.endsWith("@g.us");
  const conversationId = isGroup ? remoteJid : getPhoneFromMessage(message);
  if (!conversationId) return null;
  const participantPhone = isGroup ? getPhoneFromMessage(message) : null;

  const isFromMe = Boolean(message.key.fromMe);
  const unixSeconds = Number(message.messageTimestamp);
  const createdAt =
    Number.isFinite(unixSeconds) && unixSeconds > 0
      ? new Date(unixSeconds * 1000)
      : new Date();
  const media = extractWhatsAppMedia(message.message);
  return {
    waMessageId: message.key.id ?? null,
    direction: isFromMe ? "outbound" : "inbound",
    remotePhone: isGroup ? participantPhone ?? "" : conversationId,
    conversationId,
    snmpUserId: null,
    snmpUserName: null,
    contactName: isGroup
      ? groupName?.trim().slice(0, 120) ||
        `Grupo ${remoteJid.split("@")[0]}`
      : isFromMe
        ? null
        : message.pushName?.trim().slice(0, 120) || null,
    senderName:
      isGroup && !isFromMe
        ? message.pushName?.trim().slice(0, 120) || null
        : null,
    content: extractWhatsAppText(message.message),
    mediaType: media?.mediaType ?? null,
    mediaMimeType: media?.mimeType ?? null,
    mediaFileName: null,
    mediaOriginalName: media?.originalName ?? null,
    mediaSizeBytes: media?.sizeBytes ?? null,
    status: isFromMe ? "sent" : "received",
    failureReason: null,
    createdAt,
  };
}

function getDisconnectCode(error: unknown): number | null {
  const record = asRecord(error);
  const output = asRecord(record?.output);
  const data = asRecord(record?.data);
  const code = output?.statusCode ?? data?.statusCode;
  return typeof code === "number" ? code : null;
}

export function shouldDelegateWhatsAppReconnectToBaileys(
  code: number | null,
  isLoggedIn: boolean
): boolean {
  return (
    code === DisconnectReason.restartRequired ||
    (isLoggedIn && code !== null && RETRYABLE_DISCONNECT_CODES.has(code))
  );
}

function sessionDatabasePath(): string {
  return resolve(
    process.env.WHATSAPP_AUTH_DATABASE_PATH ??
      "./data/whatsapp-auth/session.sqlite"
  );
}

export function whatsappMediaDir(): string {
  return resolve(process.env.WHATSAPP_MEDIA_DIR ?? "./data/whatsapp-media");
}

export async function resolveSafeWhatsAppMediaFile(
  messageId: number,
  forceDownload = false
): Promise<{
  filePath: string;
  mimeType: string;
  mediaType: WhatsAppMediaType | null;
  disposition: "inline" | "attachment";
  downloadName: string;
} | null> {
  if (!Number.isInteger(messageId) || messageId <= 0) return null;
  const row = await getWhatsAppMessageById(messageId);
  if (!row || !row.mediaFileName) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(row.mediaFileName)) return null;
  const baseDir = whatsappMediaDir();
  const filePath = resolve(baseDir, row.mediaFileName);
  if (!filePath.startsWith(`${baseDir}${sep}`)) return null;
  if (!existsSync(filePath)) return null;

  const mediaType = (row.mediaType as WhatsAppMediaType | null) ?? null;
  const normalizedMime = normalizeMimeType(row.mediaMimeType);
  const isInlineKind =
    !forceDownload &&
    (mediaType === "image" ||
      mediaType === "sticker" ||
      mediaType === "audio" ||
      mediaType === "video");

  let safeMime = "application/octet-stream";
  if (mediaType === "image" || mediaType === "sticker") {
    safeMime =
      SAFE_IMAGE_MIME_TYPES.get(normalizedMime)?.mimeType ??
      (mediaType === "sticker" ? "image/webp" : "image/jpeg");
  } else if (mediaType === "audio") {
    safeMime =
      SAFE_AUDIO_MIME_TYPES.get(normalizedMime)?.mimeType ?? "audio/ogg";
  } else if (mediaType === "video") {
    safeMime =
      SAFE_VIDEO_MIME_TYPES.get(normalizedMime)?.mimeType ?? "video/mp4";
  } else if (normalizedMime && !UNSAFE_INLINE_MIME_TYPES.has(normalizedMime)) {
    safeMime = normalizedMime;
  }

  const downloadName = sanitizeDocumentFileName(
    row.mediaOriginalName ?? row.mediaFileName,
    row.mediaFileName.split(".").pop() || "bin"
  );

  return {
    filePath,
    mimeType: safeMime,
    mediaType,
    disposition: isInlineKind ? "inline" : "attachment",
    downloadName,
  };
}

type AuthStore = Awaited<ReturnType<typeof useSqliteAuthState>>;
type Socket = ReturnType<typeof makeWASocket>;

class WhatsAppService {
  private status: WhatsAppConnectionStatus = "disabled";
  private accountPhone: string | null = null;
  private lastError: string | null = null;
  private qr: string | null = null;
  private updatedAt = new Date();
  private reconnectAttempt = 0;
  private retryTimer: NodeJS.Timeout | null = null;
  private socket: Socket | null = null;
  private authStore: AuthStore | null = null;
  private readonly groupSubjectCache = new Map<string, string>();
  private readonly pendingGroupSubjectLookups = new Map<
    string,
    Promise<string | null>
  >();
  private connectTask: Promise<void> | null = null;
  private pendingCredSave: Promise<void> = Promise.resolve();
  private generation = 0;
  private stopping = false;

  getStatus(): WhatsAppStatusSnapshot {
    return {
      status: this.status,
      accountPhone: this.accountPhone,
      lastError: this.lastError,
      reconnectAttempt: this.reconnectAttempt,
      qrAvailable: Boolean(this.qr),
      updatedAt: this.updatedAt,
    };
  }

  getQr(): string | null {
    return this.qr;
  }

  async start(): Promise<void> {
    if (this.socket || this.connectTask) return;
    this.stopping = false;
    await this.connectOnce();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.generation += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        await socket.end(new Error("SNMPWatch está encerrando"));
      } catch {
        // O socket pode já estar fechado durante a finalização do processo.
      }
    }
    await this.closeAuthStore();
    this.qr = null;
    this.status = "disabled";
    this.accountPhone = null;
    this.updatedAt = new Date();
  }

  async resetSession(): Promise<void> {
    if (this.status !== "logged_out" && this.status !== "attention_required") {
      throw new Error(
        "O pareamento só pode ser reiniciado quando a sessão está desconectada ou requer atenção"
      );
    }
    this.stopping = true;
    this.generation += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        await socket.end(new Error("Sessão local será pareada novamente"));
      } catch {
        // Continua limpando a sessão local mesmo se o socket já encerrou.
      }
    }
    await this.closeAuthStore();

    const dbPath = sessionDatabasePath();
    for (const filePath of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
      try {
        rmSync(filePath, { force: true });
      } catch {
        throw new Error(
          "Não foi possível remover a sessão local. Feche processos duplicados e confira as permissões da pasta data/whatsapp-auth"
        );
      }
    }

    this.qr = null;
    this.accountPhone = null;
    this.lastError = null;
    this.reconnectAttempt = 0;
    this.stopping = false;
    await this.connectOnce();
  }

  async sendMessage(input: {
    phoneNumber: string;
    message: string;
    userId: number;
    userName: string | null;
  }): Promise<{ id: number; status: "sent" }> {
    const socket = this.socket;
    if (this.status !== "connected" || !socket) {
      throw new Error(
        "O WhatsApp não está conectado. Aguarde ou peça ao administrador para parear a sessão"
      );
    }
    const conversationId = normalizeWhatsAppConversationId(input.phoneNumber);
    const isGroup = conversationId.endsWith("@g.us");
    const signedText = formatSignedWhatsAppMessage(
      input.userName,
      input.message
    );
    const rowId = await createWhatsAppMessage({
      waMessageId: null,
      direction: "outbound",
      remotePhone: isGroup ? "" : conversationId,
      conversationId,
      snmpUserId: input.userId,
      snmpUserName: input.userName!.trim(),
      contactName: null,
      senderName: null,
      content: signedText,
      status: "pending",
      failureReason: null,
      createdAt: new Date(),
    });

    try {
      const result = await socket.sendMessage(toWhatsAppJid(conversationId), {
        text: signedText,
      });
      if (!result) throw new Error("Sem confirmação de envio");
      await updateWhatsAppMessage(rowId, {
        waMessageId: result.key.id ?? null,
        status: "sent",
        failureReason: null,
      });
      return { id: rowId, status: "sent" };
    } catch {
      await updateWhatsAppMessage(rowId, {
        status: "failed",
        failureReason:
          "Falha ao confirmar envio. Verifique a conexão antes de tentar novamente para evitar duplicidade.",
      });
      throw new Error(
        "Falha ao enviar a mensagem. Verifique a conexão e o histórico antes de tentar novamente"
      );
    }
  }

  async sendAttachment(input: {
    phoneNumber: string;
    kind: "image" | "audio" | "document" | "video";
    fileName: string;
    mimeType?: string;
    dataBase64: string;
    caption?: string;
    ptt?: boolean;
    userId: number;
    userName: string | null;
  }): Promise<{ id: number; status: "sent" }> {
    const socket = this.socket;
    if (this.status !== "connected" || !socket) {
      throw new Error(
        "O WhatsApp não está conectado. Aguarde ou peça ao administrador para parear a sessão"
      );
    }
    const operatorName = (input.userName ?? "")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, 120);
    if (!operatorName) {
      throw new Error("O usuário precisa ter um nome cadastrado no SNMPWatch");
    }

    const conversationId = normalizeWhatsAppConversationId(input.phoneNumber);
    const isGroup = conversationId.endsWith("@g.us");
    const rawBase64 = input.dataBase64.includes(",")
      ? input.dataBase64.split(",").pop() ?? ""
      : input.dataBase64;
    const buffer = Buffer.from(rawBase64.trim(), "base64");
    if (!buffer.length) {
      throw new Error("O arquivo anexado está vazio");
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new Error(
        `O anexo deve ter no máximo ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB`
      );
    }

    const media = sanitizeMediaDescriptor(
      input.mimeType,
      input.kind,
      input.fileName,
      buffer.length
    );
    const mediaDir = whatsappMediaDir();
    mkdirSync(mediaDir, { recursive: true, mode: 0o700 });
    const storedFileName = `${Date.now()}-${crypto.randomUUID()}.${media.ext}`;
    await writeFile(resolve(mediaDir, storedFileName), buffer);

    const trimmedCaption = (input.caption ?? "").trim();
    const signedCaption =
      trimmedCaption && input.kind !== "audio"
        ? formatSignedWhatsAppMessage(operatorName, trimmedCaption)
        : undefined;
    const contentText =
      signedCaption ??
      (input.kind === "image"
        ? "[Imagem]"
        : input.kind === "audio"
          ? "[Áudio]"
          : input.kind === "video"
            ? "[Vídeo]"
            : media.originalName || "[Documento]");

    const rowId = await createWhatsAppMessage({
      waMessageId: null,
      direction: "outbound",
      remotePhone: isGroup ? "" : conversationId,
      conversationId,
      snmpUserId: input.userId,
      snmpUserName: operatorName,
      contactName: null,
      senderName: null,
      content: contentText,
      mediaType: media.mediaType,
      mediaMimeType: media.mimeType,
      mediaFileName: storedFileName,
      mediaOriginalName: media.originalName,
      mediaSizeBytes: buffer.length,
      status: "pending",
      failureReason: null,
      createdAt: new Date(),
    });

    try {
      const jid = toWhatsAppJid(conversationId);
      const payload =
        input.kind === "image"
          ? {
              image: buffer,
              mimetype: media.mimeType,
              ...(signedCaption ? { caption: signedCaption } : {}),
            }
          : input.kind === "audio"
            ? {
                audio: buffer,
                mimetype: media.mimeType,
                ptt: Boolean(input.ptt),
              }
            : input.kind === "video"
              ? {
                  video: buffer,
                  mimetype: media.mimeType,
                  ...(signedCaption ? { caption: signedCaption } : {}),
                }
              : {
                  document: buffer,
                  mimetype: media.mimeType,
                  fileName: media.originalName ?? storedFileName,
                  ...(signedCaption ? { caption: signedCaption } : {}),
                };

      const result = await socket.sendMessage(jid, payload);
      if (!result) throw new Error("Sem confirmação de envio");
      await updateWhatsAppMessage(rowId, {
        waMessageId: result.key.id ?? null,
        status: "sent",
        failureReason: null,
      });
      return { id: rowId, status: "sent" };
    } catch {
      await updateWhatsAppMessage(rowId, {
        status: "failed",
        failureReason:
          "Falha ao confirmar envio do anexo. Verifique a conexão antes de tentar novamente.",
      });
      throw new Error(
        "Falha ao enviar o anexo. Verifique a conexão e o histórico antes de tentar novamente"
      );
    }
  }

  listMessages(input: {
    conversationId?: string;
    phoneNumber?: string;
    limit?: number;
    beforeId?: number;
    beforeCreatedAt?: Date;
  }) {
    const conversationId = input.conversationId ?? input.phoneNumber;
    const normalizedConversationId = conversationId
      ? normalizeWhatsAppConversationId(conversationId)
      : undefined;
    return listWhatsAppMessages({
      conversationId: normalizedConversationId,
      limit: input.limit ?? 100,
      beforeId: input.beforeId,
      beforeCreatedAt: input.beforeCreatedAt,
    });
  }

  private connectOnce(): Promise<void> {
    if (this.connectTask) return this.connectTask;
    this.connectTask = this.openSocket().finally(() => {
      this.connectTask = null;
    });
    return this.connectTask;
  }

  private async openSocket(): Promise<void> {
    if (this.stopping || this.socket) return;
    const generation = ++this.generation;
    this.setState("connecting");
    this.qr = null;
    this.lastError = null;
    let authStore: AuthStore | null = null;
    let socket: Socket | null = null;

    try {
      const dbPath = sessionDatabasePath();
      mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
      if (process.platform !== "win32") {
        try {
          chmodSync(dirname(dbPath), 0o700);
        } catch {
          // Filesystem ACLs may not support POSIX modes.
        }
      }
      const openedAuthStore = await useSqliteAuthState({ dbPath });
      authStore = openedAuthStore;
      if (this.stopping || generation !== this.generation) {
        openedAuthStore.close();
        return;
      }
      this.authStore = openedAuthStore;
      if (process.platform !== "win32") {
        try {
          chmodSync(dbPath, 0o600);
        } catch {
          // Windows uses inherited NTFS ACLs; setup instructions cover icacls.
        }
      }

      const currentSocket = makeWASocket({
        auth: {
          creds: openedAuthStore.state.creds,
          keys: makeCacheableSignalKeyStore(openedAuthStore.state.keys, logger),
        },
        logger,
        autoConnect: false,
        emitOwnEvents: false,
      });
      socket = currentSocket;
      this.socket = currentSocket;
      currentSocket.ev.on("creds.update", () => {
        this.pendingCredSave = this.pendingCredSave
          .catch(() => undefined)
          .then(() => openedAuthStore.saveCreds())
          .catch(() => {
            console.warn(
              "[WhatsApp] Não foi possível persistir a sessão local"
            );
          });
      });
      currentSocket.ev.on("connection.update", update => {
        void this.handleConnectionUpdate(currentSocket, generation, update);
      });
      const persistSyncedMessages = (messages: WAMessage[]) => {
        if (!messages.length) return;
        const limit = Math.min(4, messages.length);
        let nextIndex = 0;
        const workers = Array.from({ length: limit }, async () => {
          while (nextIndex < messages.length) {
            const message = messages[nextIndex++];
            try {
              await this.persistSyncedMessage(message, currentSocket);
            } catch {
              console.warn(
                "[WhatsApp] Falha ao persistir uma mensagem recebida"
              );
            }
          }
        });
        void Promise.all(workers);
      };
      currentSocket.ev.on("messages.upsert", event => {
        persistSyncedMessages(event.messages);
      });
      currentSocket.ev.on("messaging-history.set", event => {
        persistSyncedMessages(event.messages);
      });
      currentSocket.ev.on("messages.update", updates => {
        for (const item of updates) {
          const id = item.key.id;
          const messageStatus = item.update.status;
          if (!item.key.fromMe || !id || typeof messageStatus !== "number")
            continue;
          if (messageStatus === 3) {
            void updateWhatsAppMessageStatusById(id, "delivered");
          } else if (messageStatus === 4 || messageStatus === 5) {
            void updateWhatsAppMessageStatusById(id, "read");
          }
        }
      });
      await currentSocket.connect();
    } catch (error) {
      if (socket && this.socket === socket) this.socket = null;
      if (socket) {
        try {
          await socket.end(
            error instanceof Error
              ? error
              : new Error("Falha ao conectar ao WhatsApp")
          );
        } catch {
          // O socket pode já ter sido encerrado pelo próprio Baileys.
        }
      }
      if (authStore) await this.closeAuthStore(authStore);
      if (this.stopping || generation !== this.generation) return;

      const code = getDisconnectCode(error);
      if (code === DisconnectReason.loggedOut) {
        this.lastError =
          "A sessão foi removida no telefone principal. Um administrador precisa iniciar novo pareamento.";
        this.setState("logged_out");
        return;
      }
      if (code !== null && OPERATOR_REQUIRED_CODES.has(code)) {
        this.lastError =
          code === DisconnectReason.connectionReplaced
            ? "A sessão foi substituída por outra conexão. Verifique se há outro SNMPWatch ativo para este número."
            : `O WhatsApp exige atenção do administrador (código ${code}).`;
        this.setState("attention_required");
        return;
      }

      console.warn(
        "[WhatsApp] Falha ao inicializar ou conectar; nova tentativa com backoff"
      );
      this.lastError = code
        ? `Conexão interrompida (código ${code}); o serviço tentará novamente.`
        : "Não foi possível conectar ao WhatsApp. O serviço tentará novamente.";
      this.setState("reconnecting");
      this.scheduleReconnect(this.nextBackoffDelay());
    }
  }

  private async handleConnectionUpdate(
    socket: Socket,
    generation: number,
    update: Partial<ConnectionState>
  ): Promise<void> {
    if (generation !== this.generation || socket !== this.socket) return;
    if (update.qr) {
      this.qr = update.qr;
      this.setState("awaiting_qr");
      return;
    }
    if (update.connection === "open") {
      this.qr = null;
      this.accountPhone = this.getConnectedPhone(socket.user?.id);
      this.lastError = null;
      this.reconnectAttempt = 0;
      this.setState("connected");
      return;
    }
    if (update.connection === "connecting") {
      if (this.status !== "awaiting_qr") this.setState("connecting");
      return;
    }
    if (update.connection === "close") {
      await this.handleDisconnect(
        socket,
        generation,
        update.lastDisconnect?.error
      );
    }
  }

  private handleDisconnect(
    socket: Socket,
    generation: number,
    error: unknown
  ): void {
    if (generation !== this.generation || socket !== this.socket) return;
    this.qr = null;
    this.accountPhone = null;

    const code = getDisconnectCode(error) ?? DisconnectReason.connectionLost;
    const isLoggedIn = Boolean(
      this.authStore?.state.creds.me?.id || socket.user?.id
    );
    // With autoConnect:false, Baileys owns retries; closing this store interrupts them.
    if (shouldDelegateWhatsAppReconnectToBaileys(code, isLoggedIn)) {
      this.lastError =
        code === DisconnectReason.restartRequired
          ? "O WhatsApp reiniciou a conexão. Reconexão automática em andamento."
          : `Conexão interrompida (código ${code}); reconexão automática em andamento.`;
      this.reconnectAttempt += 1;
      this.setState("reconnecting");
      return;
    }

    if (code === DisconnectReason.loggedOut) {
      this.lastError =
        "A sessão foi removida no telefone principal. Um administrador precisa iniciar novo pareamento.";
      this.setState("logged_out");
      return;
    }
    if (code !== null && OPERATOR_REQUIRED_CODES.has(code)) {
      this.lastError =
        code === DisconnectReason.connectionReplaced
          ? "A sessão foi substituída por outra conexão. Verifique se há outro SNMPWatch ativo para este número."
          : `O WhatsApp exige atenção do administrador (código ${code}).`;
      this.setState("attention_required");
      return;
    }
    if (RETRYABLE_DISCONNECT_CODES.has(code)) {
      this.lastError = `Conexão interrompida (código ${code}); o serviço tentará novamente.`;
      this.setState("reconnecting");
      return;
    }
    this.lastError = code
      ? `O WhatsApp encerrou a conexão (código ${code}); verifique a sessão.`
      : "A conexão foi encerrada; um administrador deve verificar a sessão.";
    this.setState("attention_required");
  }

  private async getGroupSubject(
    socket: Socket,
    groupJid: string
  ): Promise<string | null> {
    const cachedSubject = this.groupSubjectCache.get(groupJid);
    if (cachedSubject) return cachedSubject;
    const pendingLookup = this.pendingGroupSubjectLookups.get(groupJid);
    if (pendingLookup) return pendingLookup;

    const lookup = socket
      .groupMetadata(groupJid)
      .then(metadata => {
        const subject = metadata.subject?.trim();
        if (subject) this.groupSubjectCache.set(groupJid, subject);
        return subject || null;
      })
      .catch(() => null)
      .finally(() => this.pendingGroupSubjectLookups.delete(groupJid));
    this.pendingGroupSubjectLookups.set(groupJid, lookup);
    return lookup;
  }

  private async downloadAndSaveMedia(
    message: WAMessage,
    socket: Socket,
    media: WhatsAppExtractedMedia
  ): Promise<{ fileName: string; sizeBytes: number } | null> {
    try {
      const buffer = await downloadMediaMessage(
        message,
        "buffer",
        {},
        {
          logger,
          reuploadRequest: socket.updateMediaMessage,
        }
      );
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) return null;
      if (buffer.length > MAX_MEDIA_BYTES) {
        console.warn(
          `[WhatsApp] Mídia ignorada por exceder ${MAX_MEDIA_BYTES} bytes`
        );
        return null;
      }
      const mediaDir = whatsappMediaDir();
      mkdirSync(mediaDir, { recursive: true, mode: 0o700 });
      const fileName = `${Date.now()}-${crypto.randomUUID()}.${media.ext}`;
      await writeFile(resolve(mediaDir, fileName), buffer);
      return { fileName, sizeBytes: buffer.length };
    } catch {
      console.warn(
        `[WhatsApp] Não foi possível baixar ${media.mediaType} da mensagem ${message.key.id ?? ""}`
      );
      return null;
    }
  }

  private async persistSyncedMessage(
    message: WAMessage,
    socket: Socket
  ): Promise<void> {
    const remoteJid = message.key.remoteJid ?? "";
    const groupName = remoteJid.endsWith("@g.us")
      ? await this.getGroupSubject(socket, remoteJid)
      : null;
    const record = toPersistedWhatsAppMessage(message, groupName);
    if (!record) return;

    const existing = record.waMessageId
      ? await findWhatsAppMessageByWaId(record.waMessageId)
      : undefined;
    if (existing && (!record.mediaType || existing.mediaFileName)) {
      return;
    }

    const media = extractWhatsAppMedia(message.message);
    let savedMedia: { fileName: string; sizeBytes: number } | null = null;
    if (media) {
      savedMedia = await this.downloadAndSaveMedia(message, socket, media);
    }

    if (existing) {
      if (media && savedMedia) {
        await updateWhatsAppMessageMediaByWaId(existing.waMessageId!, {
          mediaType: media.mediaType,
          mediaMimeType: media.mimeType,
          mediaFileName: savedMedia.fileName,
          mediaOriginalName: media.originalName,
          mediaSizeBytes: savedMedia.sizeBytes,
        });
      }
      return;
    }

    await createIncomingWhatsAppMessage({
      ...record,
      mediaFileName: savedMedia?.fileName ?? null,
      mediaSizeBytes: savedMedia?.sizeBytes ?? record.mediaSizeBytes ?? null,
    });
  }

  private getConnectedPhone(jid: string | undefined): string | null {
    if (!jid) return null;
    const digits = jid.split("@")[0].split(":")[0].replace(/\D/g, "");
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  }

  private nextBackoffDelay(): number {
    const delay = Math.min(
      1000 * 2 ** this.reconnectAttempt,
      MAX_RECONNECT_DELAY_MS
    );
    this.reconnectAttempt += 1;
    return delay;
  }

  private scheduleReconnect(delayMs: number): void {
    if (this.stopping || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connectOnce();
    }, delayMs);
    this.retryTimer.unref?.();
  }

  private async closeAuthStore(expectedStore?: AuthStore): Promise<void> {
    const authStore = this.authStore;
    if (expectedStore && authStore !== expectedStore) return;
    this.authStore = null;
    await this.pendingCredSave.catch(() => undefined);
    if (!authStore) return;
    try {
      authStore.close();
    } catch {
      console.warn(
        "[WhatsApp] Não foi possível fechar o banco da sessão local"
      );
    }
  }

  private setState(status: WhatsAppConnectionStatus): void {
    this.status = status;
    this.updatedAt = new Date();
  }
}

export const whatsappService = new WhatsAppService();
