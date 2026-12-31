import makeWASocket, {
  DisconnectReason,
  MEDIA_PATH_MAP,
  downloadMediaMessage,
  makeCacheableSignalKeyStore,
  proto,
  useSqliteAuthState,
  type ConnectionState,
  type WAMediaUploadFunction,
  type WAMessage,
} from "@whiskeysockets/baileys";
import pino from "pino";
import crypto from "node:crypto";
import { chmodSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { convertWebmOpusToOgg } from "@shared/webmToOgg";
import { maskPhone } from "../domain/phone";
import { createIncomingWhatsAppMessage, createWhatsAppMessage, findWhatsAppMessageByWaId, getWhatsAppContactByPhone, getWhatsAppContactSyncState, getWhatsAppMessageById, listWhatsAppContacts, listWhatsAppMessages, markWhatsAppMessageDeletedByWaId, recordWhatsAppContactSync, updateWhatsAppMessage, updateWhatsAppMessageMediaByWaId, updateWhatsAppMessageReactionsByWaId, updateWhatsAppMessageStatusById, upsertWhatsAppContacts } from "../infrastructure/repositories/whatsapp";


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
// O Baileys 7.x envia notas de voz (PTT) para /mms/audio, pois o
// prepareWAMessageMedia repassa mediaType "audio" ao upload. O WhatsApp em
// alguns clientes (como iOS) não baixa o áudio enviado por essa rota; o
// caminho correto para PTT é /mms/ptt. Garantimos o alias e usamos um upload
// específico para PTT em sendAttachment.
MEDIA_PATH_MAP.ptt ??= "/mms/ptt";
const MAX_TEXT_LENGTH = 4000;
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const SAFE_IMAGE_MIME_TYPES = new Map<
  string,
  { mimeType: string; ext: string }
>([
  ["image/jpeg", { mimeType: "image/jpeg", ext: "jpg" }],
  ["image/jpg", { mimeType: "image/jpeg", ext: "jpg" }],
  ["image/png", { mimeType: "image/png", ext: "png" }],
  ["image/webp", { mimeType: "image/webp", ext: "webp" }],
  ["image/gif", { mimeType: "image/gif", ext: "gif" }],
]);
const SAFE_AUDIO_MIME_TYPES = new Map<
  string,
  { mimeType: string; ext: string }
>([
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
const SAFE_VIDEO_MIME_TYPES = new Map<
  string,
  { mimeType: string; ext: string }
>([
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
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"],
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
  | "video"
  | "link_preview";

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

function normalizeEmbeddedThumbnail(value: unknown): Buffer | null {
  if (Buffer.isBuffer(value)) return value.length ? value : null;
  if (value instanceof Uint8Array) {
    return value.byteLength ? Buffer.from(value) : null;
  }
  if (typeof value === "string") {
    const raw = value.includes(",") ? (value.split(",").pop() ?? "") : value;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const buffer = Buffer.from(trimmed, "base64");
    return buffer.length ? buffer : null;
  }
  return null;
}

function hasMediaKey(value: unknown): boolean {
  if (Buffer.isBuffer(value)) return value.length > 0;
  if (value instanceof Uint8Array) return value.byteLength > 0;
  return typeof value === "string" && value.trim().length > 0;
}

function getLinkPreviewThumbnail(content: Record<string, unknown> | null): {
  embedded: Buffer | null;
  remote: boolean;
} {
  const extendedText = asRecord(content?.extendedTextMessage);
  if (!extendedText) return { embedded: null, remote: false };
  const contextInfo = asRecord(extendedText.contextInfo);
  const externalAdReply = asRecord(contextInfo?.externalAdReply);
  const embedded =
    normalizeEmbeddedThumbnail(extendedText.jpegThumbnail) ??
    normalizeEmbeddedThumbnail(externalAdReply?.thumbnail);
  const remote = Boolean(
    typeof extendedText.thumbnailDirectPath === "string" &&
      extendedText.thumbnailDirectPath.length > 0 &&
      hasMediaKey(extendedText.mediaKey)
  );
  return { embedded, remote };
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
  const linkPreview = getLinkPreviewThumbnail(content);
  if (linkPreview.embedded || linkPreview.remote) {
    return {
      mediaType: "link_preview",
      mimeType: "image/jpeg",
      ext: "jpg",
      originalName: null,
      sizeBytes: linkPreview.embedded?.length ?? null,
    };
  }
  return null;
}

export type WhatsAppStoredReaction = {
  senderId: string;
  emoji: string;
};

export type WhatsAppReactionUpdate = {
  targetMessageId: string;
  senderId: string;
  emoji: string;
};

function normalizeActorJid(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const atIndex = trimmed.indexOf("@");
  if (atIndex < 0) return trimmed;
  const user = trimmed.slice(0, atIndex).split(":")[0];
  return `${user}${trimmed.slice(atIndex)}`;
}

function getMessageActorId(
  key: Record<string, unknown> | null | undefined
): string {
  if (!key) return "";
  if (key.fromMe === true) return "me";
  const participant =
    typeof key.participant === "string"
      ? key.participant
      : typeof key.participantAlt === "string"
        ? key.participantAlt
        : "";
  const remoteJid = typeof key.remoteJid === "string" ? key.remoteJid : "";
  return normalizeActorJid(participant || remoteJid) || "unknown";
}

export function extractWhatsAppReaction(
  message: WAMessage
): WhatsAppReactionUpdate | null {
  const content = unwrapWhatsAppMessageContent(message.message);
  const reaction = asRecord(content?.reactionMessage);
  if (!reaction) return null;
  const targetKey = asRecord(reaction.key);
  const targetMessageId =
    typeof targetKey?.id === "string" ? targetKey.id.trim() : "";
  if (!targetMessageId) return null;
  const emoji = typeof reaction.text === "string" ? reaction.text.trim() : "";
  return {
    targetMessageId,
    senderId: getMessageActorId(asRecord(message.key)),
    emoji,
  };
}

export function extractWhatsAppReactionEvent(item: {
  key?: unknown;
  reaction?: unknown;
}): WhatsAppReactionUpdate | null {
  const targetKey = asRecord(item.key);
  const targetMessageId =
    typeof targetKey?.id === "string" ? targetKey.id.trim() : "";
  const reaction = asRecord(item.reaction);
  const senderKey = asRecord(reaction?.key);
  const senderId = getMessageActorId(senderKey);
  if (!targetMessageId || !senderId) return null;
  const emoji = typeof reaction?.text === "string" ? reaction.text.trim() : "";
  return { targetMessageId, senderId, emoji };
}

export type WhatsAppReplyPreview = {
  quotedMessageId: string;
  content: string;
  senderName: string | null;
};

function getMessageContextInfo(
  content: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!content) return null;
  const direct = asRecord(content.contextInfo);
  if (direct) return direct;
  for (const value of Object.values(content)) {
    const nested = asRecord(asRecord(value)?.contextInfo);
    if (nested) return nested;
  }
  return null;
}

function normalizeReplyPreviewText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 240);
}

export function extractWhatsAppReply(
  message: WAMessage["message"]
): WhatsAppReplyPreview | null {
  const content = unwrapWhatsAppMessageContent(message);
  const contextInfo = getMessageContextInfo(content);
  if (!contextInfo) return null;
  const quotedMessageId =
    typeof contextInfo.stanzaId === "string" ? contextInfo.stanzaId.trim() : "";
  if (!quotedMessageId) return null;
  const quotedMessage = asRecord(contextInfo.quotedMessage);
  let quotedText = "";
  if (quotedMessage) {
    try {
      quotedText = extractWhatsAppText(quotedMessage as WAMessage["message"]);
    } catch {
      quotedText = "";
    }
  }
  const participant =
    typeof contextInfo.participant === "string" ? contextInfo.participant : "";
  const participantPhone = participant ? getPhoneFromJid(participant) : null;
  return {
    quotedMessageId,
    content: normalizeReplyPreviewText(quotedText) || "[Mensagem citada]",
    senderName: participantPhone,
  };
}

export function parseWhatsAppReactions(raw: unknown): WhatsAppStoredReaction[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap(item => {
      const record = asRecord(item);
      const senderId =
        typeof record?.senderId === "string" ? record.senderId : "";
      const emoji = typeof record?.emoji === "string" ? record.emoji : "";
      return senderId && emoji ? [{ senderId, emoji }] : [];
    });
  } catch {
    return [];
  }
}

export function mergeWhatsAppReaction(
  current: WhatsAppStoredReaction[],
  senderId: string,
  emoji: string
): WhatsAppStoredReaction[] {
  const next = current.filter(item => item.senderId !== senderId);
  if (emoji) next.push({ senderId, emoji });
  return next;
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

  if (asRecord(content.imageMessage)) return "[Imagem]";
  if (asRecord(content.stickerMessage)) return "[Figurinha]";
  if (asRecord(content.audioMessage)) return "[Áudio]";
  if (asRecord(content.videoMessage)) return "[Vídeo]";
  const doc = asRecord(content.documentMessage);
  if (doc) {
    const docName = sanitizeDocumentFileName(doc.fileName ?? doc.title, "bin");
    return doc.fileName || doc.title ? docName : "[Documento]";
  }
  return "[Mensagem sem texto]";
}

function getPhoneFromJid(jid: string | null | undefined): string | null {
  if (!jid || (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@c.us"))) {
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

export type WhatsAppContactRecord = {
  phone: string;
  lid?: string | null;
  name?: string | null;
  notify?: string | null;
  username?: string | null;
};

function getPhoneFromContactValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@")) return getPhoneFromJid(trimmed);
  return /^\d{8,15}$/.test(trimmed) ? trimmed : null;
}

function readContactText(
  record: Record<string, unknown>,
  key: string
): string | null | undefined {
  if (!(key in record)) return undefined;
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const cleaned = value
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned || null;
}

export function extractWhatsAppContact(
  raw: unknown
): WhatsAppContactRecord | null {
  const record = asRecord(raw);
  if (!record) return null;
  const phone =
    getPhoneFromContactValue(record.phoneNumber) ??
    getPhoneFromContactValue(record.pnJid) ??
    getPhoneFromContactValue(record.id);
  if (!phone) return null;

  const rawLid = typeof record.lid === "string" ? record.lid.trim() : "";
  const rawId = typeof record.id === "string" ? record.id.trim() : "";
  const lid = rawLid
    ? normalizeActorJid(rawLid)
    : rawId.endsWith("@lid")
      ? normalizeActorJid(rawId)
      : undefined;

  const contact: WhatsAppContactRecord = { phone };
  if (lid !== undefined) contact.lid = lid;
  const name = readContactText(record, "name");
  if (name !== undefined) contact.name = name;
  const notify = readContactText(record, "notify");
  if (notify !== undefined) contact.notify = notify;
  const username = readContactText(record, "username");
  if (username !== undefined) contact.username = username;
  return contact;
}

function mergeWhatsAppContactRecords(
  current: WhatsAppContactRecord | undefined,
  next: WhatsAppContactRecord
): WhatsAppContactRecord {
  const merged: WhatsAppContactRecord = { phone: next.phone };
  for (const key of ["lid", "name", "notify", "username"] as const) {
    const value = next[key] !== undefined ? next[key] : current?.[key];
    if (value !== undefined) merged[key] = value;
  }
  return merged;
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

export type WhatsAppMessageTarget = {
  conversationId: string;
  direction: string;
  remotePhone: string;
  waMessageId: string | null;
};

export function toWhatsAppMessageKey(
  row: WhatsAppMessageTarget
): proto.IMessageKey | null {
  if (!row.waMessageId) return null;
  const remoteJid = toWhatsAppJid(row.conversationId);
  const isGroup = remoteJid.endsWith("@g.us");
  const key: proto.IMessageKey = {
    remoteJid,
    fromMe: row.direction === "outbound",
    id: row.waMessageId,
  };
  if (
    isGroup &&
    row.direction === "inbound" &&
    /^\d{8,15}$/.test(row.remotePhone)
  ) {
    key.participant = `${row.remotePhone}@s.whatsapp.net`;
  }
  return key;
}

function buildReplyPreviewFromRow(row: {
  content: string;
  mediaType?: string | null;
  mediaOriginalName?: string | null;
}): string {
  const raw = row.content ?? "";
  const signedMatch = raw.match(/^\*[^*\n]{1,120}\*:\n([\s\S]+)$/);
  const body = signedMatch ? signedMatch[1] : raw;
  return normalizeReplyPreviewText(body) || "[Mensagem]";
}

function buildQuotedWhatsAppMessage(
  row: WhatsAppMessageTarget & { content: string; createdAt: Date },
  preview: string
): WAMessage | null {
  const key = toWhatsAppMessageKey(row);
  if (!key) return null;
  const timestamp = new Date(row.createdAt).getTime();
  return {
    key,
    message: { conversation: preview },
    messageTimestamp: Number.isFinite(timestamp)
      ? Math.floor(timestamp / 1000)
      : undefined,
  } as WAMessage;
}

export type WhatsAppProfilePhoto = {
  conversationId: string;
  photoUrl: string | null;
  isGroup: boolean;
  isCommunity: boolean;
  pending: boolean;
};

export type WhatsAppProfilePhotosResult = {
  photos: WhatsAppProfilePhoto[];
  pending: boolean;
};

export type WhatsAppGroupParticipant = {
  jid: string;
  phone: string | null;
  name: string | null;
  notify: string | null;
  username: string | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
};

export type WhatsAppContactProfile = {
  conversationId: string;
  isGroup: boolean;
  jid: string;
  name: string | null;
  notify: string | null;
  username: string | null;
  phone: string | null;
  statusMessage: string | null;
  photoUrl: string | null;
  connected: boolean;
  group: {
    subject: string | null;
    description: string | null;
    participantsCount: number | null;
    participants: WhatsAppGroupParticipant[] | null;
    owner: string | null;
    createdAt: Date | null;
    announce: boolean;
    restrict: boolean;
    isCommunity: boolean;
  } | null;
};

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

  const unwrappedContent = unwrapWhatsAppMessageContent(message.message);
  if (
    !unwrappedContent ||
    asRecord(unwrappedContent.reactionMessage) ||
    asRecord(unwrappedContent.encReactionMessage) ||
    asRecord(unwrappedContent.pollUpdateMessage) ||
    asRecord(unwrappedContent.protocolMessage)
  ) {
    return null;
  }

  const isFromMe = Boolean(message.key.fromMe);
  const unixSeconds = Number(message.messageTimestamp);
  const createdAt =
    Number.isFinite(unixSeconds) && unixSeconds > 0
      ? new Date(unixSeconds * 1000)
      : new Date();
  const media = extractWhatsAppMedia(message.message);
  const reply = extractWhatsAppReply(message.message);
  return {
    waMessageId: message.key.id ?? null,
    direction: isFromMe ? "outbound" : "inbound",
    remotePhone: isGroup ? (participantPhone ?? "") : conversationId,
    conversationId,
    snmpUserId: null,
    snmpUserName: null,
    contactName: isGroup
      ? groupName?.trim().slice(0, 120) || `Grupo ${remoteJid.split("@")[0]}`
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
    replyToWaMessageId: reply?.quotedMessageId ?? null,
    replyToContent: reply?.content ?? null,
    replyToSenderName: reply?.senderName ?? null,
    deletedAt: null,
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

export function removeWhatsAppSessionFiles(): void {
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
}

export function removeWhatsAppMediaFiles(): void {
  try {
    rmSync(whatsappMediaDir(), {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  } catch {
    throw new Error(
      "Não foi possível remover as mídias do WhatsApp. Feche processos que estejam usando os arquivos e tente novamente"
    );
  }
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
      mediaType === "link_preview" ||
      mediaType === "audio" ||
      mediaType === "video");

  let safeMime = "application/octet-stream";
  if (
    mediaType === "image" ||
    mediaType === "sticker" ||
    mediaType === "link_preview"
  ) {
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

const PROFILE_PHOTO_CACHE_TTL_MS = 10 * 60_000;
const PROFILE_PHOTO_MISS_CACHE_TTL_MS = 2 * 60_000;
const PROFILE_PHOTO_TIMEOUT_MS = 6_000;
const PROFILE_PHOTO_CONCURRENCY = 4;
const PROFILE_PHOTO_RESPONSE_BUDGET_MS = 2_500;

function resolveWithin<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T | null> {
  return new Promise(resolve => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, timeoutMs);
    promise.then(
      value => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    );
  });
}

function waitForLookups(
  promises: Promise<unknown>[],
  timeoutMs: number
): Promise<void> {
  if (!promises.length) return Promise.resolve();
  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    Promise.allSettled(promises).then(finish);
  });
}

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
  private readonly groupCommunityCache = new Map<string, boolean>();
  private readonly pendingGroupSubjectLookups = new Map<
    string,
    Promise<string | null>
  >();
  private readonly profilePhotoCache = new Map<
    string,
    { photoUrl: string | null; isCommunity: boolean; expiresAt: number }
  >();
  private readonly pendingProfilePhotoLookups = new Map<
    string,
    Promise<void>
  >();
  private activeProfilePhotoLookups = 0;
  private readonly profilePhotoWaiters: Array<() => void> = [];
  private profilePhotoGeneration = 0;
  private readonly pendingReactionUpdates = new Map<string, Promise<void>>();
  private readonly pendingContactUpdates = new Map<
    string,
    WhatsAppContactRecord
  >();
  private contactPersistQueue: Promise<void> = Promise.resolve();
  private contactFlushScheduled = false;
  private contactSnapshotPending = false;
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
    await this.releaseSocket({
      logout: false,
      reason: "SNMPWatch está encerrando",
    });
    this.qr = null;
    this.status = "disabled";
    this.accountPhone = null;
    this.updatedAt = new Date();
  }

  private async releaseSocket(options: {
    logout: boolean;
    reason: string;
  }): Promise<void> {
    this.stopping = true;
    this.generation += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      if (options.logout) {
        try {
          await socket.logout(options.reason);
        } catch {
          // Se o aparelho já foi removido ou não há conexão, a limpeza local continua.
        }
      }
      try {
        await socket.end(new Error(options.reason));
      } catch {
        // O socket pode já ter sido encerrado pelo próprio Baileys.
      }
    }
    await this.closeAuthStore();
  }

  async disconnectSession(): Promise<void> {
    if (this.status === "logged_out" || this.status === "disabled") {
      throw new Error("O WhatsApp já está desconectado");
    }
    await this.releaseSocket({
      logout: true,
      reason: "Sessão do WhatsApp desconectada pelo administrador do SNMPWatch",
    });
    removeWhatsAppSessionFiles();
    this.qr = null;
    this.accountPhone = null;
    this.lastError =
      "WhatsApp desconectado pelo administrador. Inicie um novo pareamento para conectar outro número.";
    this.reconnectAttempt = 0;
    this.stopping = false;
    this.setState("logged_out");
  }

  async clearAllLocalDataForReset(): Promise<void> {
    await this.releaseSocket({
      logout: true,
      reason: "Banco de dados do SNMPWatch será zerado",
    });
    removeWhatsAppSessionFiles();
    removeWhatsAppMediaFiles();
    this.groupSubjectCache.clear();
    this.clearProfilePhotoCache();
    this.pendingContactUpdates.clear();
    this.qr = null;
    this.accountPhone = null;
    this.lastError = null;
    this.reconnectAttempt = 0;
    this.stopping = false;
    this.setState("disabled");
  }

  async resetSession(): Promise<void> {
    if (this.status !== "logged_out" && this.status !== "attention_required") {
      throw new Error(
        "O pareamento só pode ser reiniciado quando a sessão está desconectada ou requer atenção"
      );
    }
    await this.releaseSocket({
      logout: false,
      reason: "Sessão local será pareada novamente",
    });
    removeWhatsAppSessionFiles();
    this.clearProfilePhotoCache();
    this.qr = null;
    this.accountPhone = null;
    this.lastError = null;
    this.reconnectAttempt = 0;
    this.stopping = false;
    void this.connectOnce().catch(() => {
      // O estado da conexão e as novas tentativas são tratados internamente.
    });
  }

  async sendMessage(input: {
    phoneNumber: string;
    message: string;
    userId: number;
    userName: string | null;
    signed?: boolean;
    replyToMessageId?: number;
  }): Promise<{ id: number; status: "sent" }> {
    const socket = this.socket;
    if (this.status !== "connected" || !socket) {
      throw new Error(
        "O WhatsApp não está conectado. Aguarde ou peça ao administrador para parear a sessão"
      );
    }
    const conversationId = normalizeWhatsAppConversationId(input.phoneNumber);
    const isGroup = conversationId.endsWith("@g.us");
    const signedText =
      input.signed === false
        ? input.message.trim()
        : formatSignedWhatsAppMessage(input.userName, input.message);
    if (!signedText) throw new Error("Digite uma mensagem antes de enviar");
    const replyContext = await this.resolveReplyContext({
      conversationId,
      isGroup,
      replyToMessageId: input.replyToMessageId,
    });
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
      ...(replyContext?.fields ?? {}),
      status: "pending",
      failureReason: null,
      createdAt: new Date(),
    });

    try {
      const result = await socket.sendMessage(
        toWhatsAppJid(conversationId),
        {
          text: signedText,
        },
        replyContext ? { quoted: replyContext.quoted } : {}
      );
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

  async sendAlertMessage(input: {
    phoneNumber: string;
    message: string;
    userId: number;
    userName: string | null;
  }) {
    try {
      const result = await this.sendMessage({ ...input, signed: false });
      console.info(
        `[WhatsAppAlert] enviado para ${maskPhone(input.phoneNumber)} (usuário ${input.userId})`
      );
      return result;
    } catch (error) {
      console.warn(
        `[WhatsAppAlert] falha para ${maskPhone(input.phoneNumber)} (usuário ${input.userId}):`,
        error instanceof Error ? error.message : error
      );
      throw error;
    }
  }

  async sendAlertAudio(input: {
    phoneNumber: string;
    audioPath: string;
    userId: number;
    userName: string | null;
  }) {
    const audioPath = resolve(input.audioPath);
    if (!existsSync(audioPath)) {
      throw new Error("O arquivo de áudio configurado para alertas não existe");
    }
    const audio = await readFile(audioPath);
    if (!audio.length) {
      throw new Error("O arquivo de áudio configurado para alertas está vazio");
    }

    try {
      const lowerPath = audioPath.toLowerCase();
      const mimeType = lowerPath.endsWith(".mp3")
        ? "audio/mpeg"
        : lowerPath.endsWith(".m4a")
          ? "audio/mp4"
          : lowerPath.endsWith(".wav")
            ? "audio/wav"
            : "audio/ogg";
      const result = await this.sendAttachment({
        phoneNumber: input.phoneNumber,
        kind: "audio",
        fileName: audioPath.split(/[\\/]/).pop() || "alerta.ogg",
        mimeType,
        dataBase64: audio.toString("base64"),
        ptt: true,
        userId: input.userId,
        userName: input.userName,
      });
      console.info(
        `[WhatsAppAlert] áudio enviado para ${maskPhone(input.phoneNumber)} (usuário ${input.userId})`
      );
      return result;
    } catch (error) {
      console.warn(
        `[WhatsAppAlert] falha no áudio para ${maskPhone(input.phoneNumber)} (usuário ${input.userId}):`,
        error instanceof Error ? error.message : error
      );
      throw error;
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
    replyToMessageId?: number;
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
      ? (input.dataBase64.split(",").pop() ?? "")
      : input.dataBase64;
    let buffer = Buffer.from(rawBase64.trim(), "base64");
    if (!buffer.length) {
      throw new Error("O arquivo anexado está vazio");
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new Error(
        `O anexo deve ter no máximo ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB`
      );
    }

    let effectiveMimeType = input.mimeType;
    if (input.kind === "audio") {
      const isWebm =
        buffer.length >= 4 &&
        buffer[0] === 0x1a &&
        buffer[1] === 0x45 &&
        buffer[2] === 0xdf &&
        buffer[3] === 0xa3;
      const declaredWebm =
        (input.mimeType ?? "").toLowerCase().includes("webm") ||
        input.fileName.toLowerCase().endsWith(".webm");
      if (isWebm) {
        const converted = convertWebmOpusToOgg(
          new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
        );
        if (converted) {
          buffer = Buffer.from(converted);
          effectiveMimeType = "audio/ogg";
        } else if (declaredWebm) {
          throw new Error("Não foi possível converter o áudio WebM para OGG");
        }
      } else if (declaredWebm) {
        throw new Error("Não foi possível converter o áudio WebM para OGG");
      }
      if (buffer.length > MAX_UPLOAD_BYTES) {
        throw new Error(
          `O anexo deve ter no máximo ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB`
        );
      }
    }

    const media = sanitizeMediaDescriptor(
      effectiveMimeType,
      input.kind,
      input.fileName,
      buffer.length
    );
    const replyContext = await this.resolveReplyContext({
      conversationId,
      isGroup,
      replyToMessageId: input.replyToMessageId,
    });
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
      ...(replyContext?.fields ?? {}),
      status: "pending",
      failureReason: null,
      createdAt: new Date(),
    });

    try {
      const jid = toWhatsAppJid(conversationId);
      const isPtt = input.kind === "audio" && Boolean(input.ptt);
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
                mimetype:
                  isPtt && media.mimeType === "audio/ogg"
                    ? "audio/ogg; codecs=opus"
                    : media.mimeType,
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

      const pttOptions: NonNullable<Parameters<Socket["sendMessage"]>[2]> & {
        upload: WAMediaUploadFunction;
      } = {
        upload: (filePath, uploadOptions) =>
          socket.waUploadToServer(filePath, {
            ...uploadOptions,
            mediaType: "ptt",
          }),
      };
      const messageOptions: NonNullable<Parameters<Socket["sendMessage"]>[2]> =
        replyContext ? { quoted: replyContext.quoted } : {};
      const result = isPtt
        ? await socket.sendMessage(jid, payload, {
            ...pttOptions,
            ...messageOptions,
          })
        : await socket.sendMessage(jid, payload, messageOptions);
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

  listContacts() {
    return listWhatsAppContacts();
  }

  private clearProfilePhotoCache() {
    this.profilePhotoGeneration += 1;
    this.profilePhotoCache.clear();
    this.groupCommunityCache.clear();
  }

  private async acquireProfilePhotoSlot(): Promise<void> {
    if (this.activeProfilePhotoLookups < PROFILE_PHOTO_CONCURRENCY) {
      this.activeProfilePhotoLookups += 1;
      return;
    }
    await new Promise<void>(resolve => {
      this.profilePhotoWaiters.push(resolve);
    });
  }

  private releaseProfilePhotoSlot(): void {
    const next = this.profilePhotoWaiters.shift();
    if (next) {
      next();
      return;
    }
    this.activeProfilePhotoLookups = Math.max(
      0,
      this.activeProfilePhotoLookups - 1
    );
  }

  private startProfilePhotoLookup(
    socket: Socket,
    conversationId: string,
    jid: string,
    candidateJids: string[]
  ): Promise<void> {
    const existing = this.pendingProfilePhotoLookups.get(conversationId);
    if (existing) return existing;
    const generation = this.profilePhotoGeneration;
    const isGroup = conversationId.endsWith("@g.us");
    const lookup = (async () => {
      await this.acquireProfilePhotoSlot();
      try {
        if (
          this.profilePhotoGeneration !== generation ||
          this.status !== "connected" ||
          this.socket !== socket
        ) {
          return;
        }
        const photoPromise = (async () => {
          for (const candidate of candidateJids) {
            const url = await this.fetchProfilePhotoUrl(
              socket,
              candidate,
              "preview",
              PROFILE_PHOTO_TIMEOUT_MS
            );
            if (url) return url;
          }
          return null;
        })();
        const communityPromise = isGroup
          ? (async () => {
              const metadata = await resolveWithin(
                socket.groupMetadata(jid),
                PROFILE_PHOTO_TIMEOUT_MS
              );
              if (!metadata) return null;
              const subject = metadata.subject?.trim();
              if (subject) this.groupSubjectCache.set(jid, subject);
              return Boolean(metadata.isCommunity);
            })()
          : Promise.resolve(false);
        const [photoUrl, isCommunityRaw] = await Promise.all([
          photoPromise,
          communityPromise,
        ]);
        if (this.profilePhotoGeneration !== generation) return;
        const isCommunity =
          isCommunityRaw ?? this.groupCommunityCache.get(jid) ?? false;
        if (isCommunityRaw !== null) {
          this.groupCommunityCache.set(jid, isCommunityRaw);
        }
        const ttl = photoUrl
          ? PROFILE_PHOTO_CACHE_TTL_MS
          : PROFILE_PHOTO_MISS_CACHE_TTL_MS;
        this.profilePhotoCache.set(conversationId, {
          photoUrl,
          isCommunity,
          expiresAt: Date.now() + ttl,
        });
      } finally {
        this.releaseProfilePhotoSlot();
      }
    })()
      .catch(() => undefined)
      .finally(() => {
        if (this.pendingProfilePhotoLookups.get(conversationId) === lookup) {
          this.pendingProfilePhotoLookups.delete(conversationId);
        }
      });
    this.pendingProfilePhotoLookups.set(conversationId, lookup);
    return lookup;
  }

  async getProfilePhotos(input: {
    conversationIds: string[];
    refresh?: boolean;
  }): Promise<WhatsAppProfilePhotosResult> {
    const socket = this.status === "connected" ? this.socket : null;
    const normalizedIds: string[] = [];
    const seen = new Set<string>();
    for (const rawId of input.conversationIds) {
      try {
        const conversationId = normalizeWhatsAppConversationId(rawId);
        if (conversationId && !seen.has(conversationId)) {
          seen.add(conversationId);
          normalizedIds.push(conversationId);
        }
      } catch {
        // Identificadores inválidos são ignorados sem interromper o lote.
      }
    }
    let contactLids: Map<string, string | null> | null = null;
    if (socket && normalizedIds.some(id => !id.endsWith("@g.us"))) {
      const contacts = await listWhatsAppContacts().catch(() => []);
      contactLids = new Map(
        contacts.map(contact => [contact.phone, contact.lid ?? null])
      );
    }
    const now = Date.now();
    const lookups: Promise<void>[] = [];
    for (const conversationId of normalizedIds) {
      const cached = this.profilePhotoCache.get(conversationId);
      const cacheValid = Boolean(
        !input.refresh && cached && cached.expiresAt > now
      );
      if (
        socket &&
        !cacheValid &&
        !this.pendingProfilePhotoLookups.has(conversationId)
      ) {
        const isGroup = conversationId.endsWith("@g.us");
        const jid = toWhatsAppJid(conversationId);
        const candidateJids = [jid];
        if (!isGroup) {
          const rawLid = contactLids?.get(conversationId);
          if (rawLid) {
            const lid = normalizeActorJid(rawLid);
            if (lid && lid !== jid) candidateJids.push(lid);
          }
        }
        lookups.push(
          this.startProfilePhotoLookup(
            socket,
            conversationId,
            jid,
            candidateJids
          )
        );
      }
    }
    if (lookups.length) {
      await waitForLookups(lookups, PROFILE_PHOTO_RESPONSE_BUDGET_MS);
    }
    const photos = normalizedIds.map(conversationId => {
      const cached = this.profilePhotoCache.get(conversationId);
      const jid = toWhatsAppJid(conversationId);
      return {
        conversationId,
        photoUrl: cached?.photoUrl ?? null,
        isGroup: conversationId.endsWith("@g.us"),
        isCommunity:
          cached?.isCommunity ?? this.groupCommunityCache.get(jid) ?? false,
        pending: this.pendingProfilePhotoLookups.has(conversationId),
      };
    });
    return { photos, pending: photos.some(photo => photo.pending) };
  }

  async getContactProfile(input: {
    conversationId: string;
  }): Promise<WhatsAppContactProfile> {
    const conversationId = normalizeWhatsAppConversationId(
      input.conversationId
    );
    const jid = toWhatsAppJid(conversationId);
    const isGroup = conversationId.endsWith("@g.us");
    const socket = this.status === "connected" ? this.socket : null;
    const connected = Boolean(socket);

    if (isGroup) {
      let subject = this.groupSubjectCache.get(jid) ?? null;
      let description: string | null = null;
      let participantsCount: number | null = null;
      let owner: string | null = null;
      let createdAt: Date | null = null;
      let announce = false;
      let restrict = false;
      let isCommunity = this.groupCommunityCache.get(jid) ?? false;
      let participants: WhatsAppGroupParticipant[] | null = null;
      if (socket) {
        try {
          const metadata = await socket.groupMetadata(jid);
          const metadataSubject = metadata.subject?.trim();
          if (metadataSubject) {
            subject = metadataSubject;
            this.groupSubjectCache.set(jid, metadataSubject);
          }
          description = metadata.desc?.trim() || null;
          participantsCount =
            metadata.participants?.length ?? metadata.size ?? null;
          owner = metadata.owner ?? metadata.ownerPn ?? null;
          createdAt = metadata.creation
            ? new Date(metadata.creation * 1000)
            : null;
          announce = Boolean(metadata.announce);
          restrict = Boolean(metadata.restrict);
          isCommunity = Boolean(metadata.isCommunity);
          this.groupCommunityCache.set(jid, isCommunity);
          participants = (metadata.participants ?? []).map(participant => {
            const id = typeof participant.id === "string" ? participant.id : "";
            const pn =
              typeof participant.phoneNumber === "string"
                ? participant.phoneNumber
                : "";
            let phone: string | null = null;
            if (pn) {
              const digits = pn.replace(/\D/g, "");
              if (digits) phone = digits;
            } else if (id.endsWith("@s.whatsapp.net")) {
              const digits = id.split("@")[0].replace(/\D/g, "");
              if (digits) phone = digits;
            }
            return {
              jid: id,
              phone,
              name: participant.name?.trim() || null,
              notify: participant.notify?.trim() || null,
              username: participant.username?.trim() || null,
              isAdmin: Boolean(
                participant.isAdmin || participant.admin === "admin"
              ),
              isSuperAdmin: Boolean(
                participant.isSuperAdmin || participant.admin === "superadmin"
              ),
            };
          });
        } catch {
          // Mantém as informações locais caso os metadados não estejam disponíveis.
        }
      }
      const photoUrl = socket
        ? await this.fetchProfilePhotoUrl(socket, jid)
        : null;
      return {
        conversationId,
        isGroup: true,
        jid,
        name: subject,
        notify: null,
        username: null,
        phone: null,
        statusMessage: description,
        photoUrl,
        connected,
        group: {
          subject,
          description,
          participantsCount,
          participants,
          owner,
          createdAt,
          announce,
          restrict,
          isCommunity,
        },
      };
    }

    const phone = conversationId;
    const contact = await getWhatsAppContactByPhone(phone).catch(
      () => undefined
    );
    const name =
      contact?.name?.trim() ||
      contact?.notify?.trim() ||
      contact?.username?.replace(/^@/, "").trim() ||
      null;
    let statusMessage: string | null = null;
    let photoUrl: string | null = null;
    if (socket) {
      const candidateJids = [jid];
      if (contact?.lid) {
        const lid = normalizeActorJid(contact.lid);
        if (lid && lid !== jid) candidateJids.push(lid);
      }
      for (const candidate of candidateJids) {
        try {
          const results = await socket.fetchStatus(candidate);
          const status = Array.isArray(results)
            ? results
                .map(entry =>
                  typeof entry?.status === "string" ? entry.status.trim() : ""
                )
                .find(Boolean)
            : "";
          if (status) {
            statusMessage = status.slice(0, 500);
            break;
          }
        } catch {
          // Recado indisponível para este contato (privacidade ou falha temporária).
        }
      }
      for (const candidate of candidateJids) {
        const url = await this.fetchProfilePhotoUrl(socket, candidate);
        if (url) {
          photoUrl = url;
          break;
        }
      }
    }
    return {
      conversationId,
      isGroup: false,
      jid,
      name,
      notify: contact?.notify ?? null,
      username: contact?.username ?? null,
      phone,
      statusMessage,
      photoUrl,
      connected,
      group: null,
    };
  }

  async sendReaction(input: { messageId: number; emoji: string }): Promise<{
    messageId: number;
    emoji: string;
    reactions: WhatsAppStoredReaction[];
  }> {
    const socket = this.socket;
    if (this.status !== "connected" || !socket) {
      throw new Error(
        "O WhatsApp não está conectado. Aguarde ou peça ao administrador para parear a sessão"
      );
    }
    const row = await getWhatsAppMessageById(input.messageId);
    if (!row) throw new Error("Mensagem não encontrada no histórico");
    if (row.deletedAt) {
      throw new Error("Não é possível reagir a uma mensagem apagada");
    }
    const key = toWhatsAppMessageKey(row);
    if (!key || !row.waMessageId) {
      throw new Error("A mensagem ainda não possui identificador do WhatsApp");
    }
    const emoji = [...input.emoji.trim()].slice(0, 8).join("");
    try {
      const result = await socket.sendMessage(
        toWhatsAppJid(row.conversationId),
        {
          react: { text: emoji, key },
        }
      );
      if (!result) throw new Error("Sem confirmação de reação");
    } catch {
      throw new Error(
        "Não foi possível enviar a reação. Verifique a conexão e tente novamente"
      );
    }
    await this.applyReactionUpdate(row.waMessageId, "me", emoji);
    const updated = await findWhatsAppMessageByWaId(row.waMessageId);
    return {
      messageId: row.id,
      emoji,
      reactions: parseWhatsAppReactions(updated?.reactions ?? null),
    };
  }

  async deleteMessage(input: {
    messageId: number;
  }): Promise<{ messageId: number; deleted: true }> {
    const socket = this.socket;
    if (this.status !== "connected" || !socket) {
      throw new Error(
        "O WhatsApp não está conectado. Aguarde ou peça ao administrador para parear a sessão"
      );
    }
    const row = await getWhatsAppMessageById(input.messageId);
    if (!row) throw new Error("Mensagem não encontrada no histórico");
    if (row.deletedAt) throw new Error("Esta mensagem já foi apagada");
    const key = toWhatsAppMessageKey(row);
    if (!key || !row.waMessageId) {
      throw new Error("A mensagem ainda não foi enviada ao WhatsApp");
    }
    try {
      const result = await socket.sendMessage(
        toWhatsAppJid(row.conversationId),
        {
          delete: key,
        }
      );
      if (!result) throw new Error("Sem confirmação de exclusão");
    } catch {
      throw new Error(
        "Não foi possível apagar a mensagem para todos. O prazo de exclusão pode ter expirado ou a mensagem não pode ser revogada"
      );
    }
    await markWhatsAppMessageDeletedByWaId(row.waMessageId);
    return { messageId: row.id, deleted: true as const };
  }

  private async resolveReplyContext(input: {
    conversationId: string;
    isGroup: boolean;
    replyToMessageId?: number;
  }): Promise<{
    fields: {
      replyToWaMessageId: string;
      replyToContent: string;
      replyToSenderName: string | null;
    };
    quoted: WAMessage;
  } | null> {
    if (!input.replyToMessageId) return null;
    const target = await getWhatsAppMessageById(input.replyToMessageId);
    if (!target) {
      throw new Error("Mensagem citada não encontrada no histórico");
    }
    if (target.conversationId !== input.conversationId) {
      throw new Error("A mensagem citada não pertence a esta conversa");
    }
    if (target.deletedAt) {
      throw new Error("Não é possível responder a uma mensagem apagada");
    }
    if (!target.waMessageId) {
      throw new Error("A mensagem citada ainda não foi enviada ao WhatsApp");
    }
    const preview = buildReplyPreviewFromRow(target);
    const quoted = buildQuotedWhatsAppMessage(target, preview);
    if (!quoted) {
      throw new Error("A mensagem citada ainda não foi enviada ao WhatsApp");
    }
    const replyToSenderName =
      target.direction === "outbound"
        ? target.snmpUserName?.trim() || "Você"
        : target.senderName?.trim() || target.contactName?.trim() || null;
    return {
      fields: {
        replyToWaMessageId: target.waMessageId,
        replyToContent: preview,
        replyToSenderName,
      },
      quoted,
    };
  }

  private async fetchProfilePhotoUrl(
    socket: Socket,
    jid: string,
    type: "preview" | "image" = "image",
    timeoutMs = 8000
  ): Promise<string | null> {
    try {
      const url = await socket.profilePictureUrl(jid, type, timeoutMs);
      return typeof url === "string" && url.startsWith("https://") ? url : null;
    } catch {
      return null;
    }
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

      let contactSnapshotRequested = false;
      try {
        const contactSyncState = await getWhatsAppContactSyncState();
        if (!contactSyncState?.initialSnapshotCompletedAt) {
          await openedAuthStore.state.keys.set({
            "app-state-sync-version": { critical_unblock_low: null },
          });
          contactSnapshotRequested = true;
        }
      } catch {
        console.warn(
          "[WhatsApp] Não foi possível preparar a sincronização de contatos"
        );
      }
      this.contactSnapshotPending = contactSnapshotRequested;
      if (this.stopping || generation !== this.generation) {
        await this.closeAuthStore(openedAuthStore);
        return;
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
        if (event.contacts?.length) {
          this.enqueueContactUpdates(event.contacts);
        }
        persistSyncedMessages(event.messages);
      });
      currentSocket.ev.on("contacts.upsert", contacts => {
        this.enqueueContactUpdates(contacts);
      });
      currentSocket.ev.on("contacts.update", contacts => {
        this.enqueueContactUpdates(contacts);
      });
      currentSocket.ev.on("messages.reaction", reactions => {
        for (const item of reactions) {
          const reaction = extractWhatsAppReactionEvent(item);
          if (!reaction) continue;
          void this.applyReactionUpdate(
            reaction.targetMessageId,
            reaction.senderId,
            reaction.emoji
          );
        }
      });
      currentSocket.ev.on("messages.delete", event => {
        if (!("keys" in event) || !Array.isArray(event.keys)) return;
        for (const key of event.keys) {
          const id = typeof key.id === "string" ? key.id.trim() : "";
          if (!id) continue;
          void markWhatsAppMessageDeletedByWaId(id).catch(() => {
            console.warn("[WhatsApp] Falha ao marcar mensagem apagada");
          });
        }
      });
      currentSocket.ev.on("messages.update", updates => {
        for (const item of updates) {
          const id = item.key.id;
          const messageStatus = item.update.status;
          const stubType = item.update.messageStubType;
          if (stubType === proto.WebMessageInfo.StubType.REVOKE) {
            if (id) {
              void markWhatsAppMessageDeletedByWaId(id).catch(() => {
                console.warn("[WhatsApp] Falha ao marcar mensagem revogada");
              });
            }
            continue;
          }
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
      void this.syncContactsAfterConnect(socket, generation);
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
        this.groupCommunityCache.set(groupJid, Boolean(metadata.isCommunity));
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
      let buffer: Buffer | null = null;
      if (media.mediaType === "link_preview") {
        buffer = getLinkPreviewThumbnail(
          unwrapWhatsAppMessageContent(message.message)
        ).embedded;
      }
      if (!buffer) {
        const downloaded = await downloadMediaMessage(
          message,
          "buffer",
          {},
          {
            logger,
            reuploadRequest: socket.updateMediaMessage,
          }
        );
        buffer = Buffer.isBuffer(downloaded) ? downloaded : null;
      }
      if (!buffer || buffer.length === 0) return null;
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

  private applyReactionUpdate(
    targetMessageId: string,
    senderId: string,
    emoji: string
  ): Promise<void> {
    const previous =
      this.pendingReactionUpdates.get(targetMessageId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => this.persistReactionUpdate(targetMessageId, senderId, emoji))
      .catch(() => {
        console.warn("[WhatsApp] Falha ao atualizar reação de mensagem");
      })
      .finally(() => {
        if (this.pendingReactionUpdates.get(targetMessageId) === next) {
          this.pendingReactionUpdates.delete(targetMessageId);
        }
      });
    this.pendingReactionUpdates.set(targetMessageId, next);
    return next;
  }

  private async persistReactionUpdate(
    targetMessageId: string,
    senderId: string,
    emoji: string
  ): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const existing = await findWhatsAppMessageByWaId(targetMessageId);
      if (existing) {
        const current = parseWhatsAppReactions(existing.reactions);
        const next = mergeWhatsAppReaction(current, senderId, emoji);
        await updateWhatsAppMessageReactionsByWaId(
          targetMessageId,
          next.length ? JSON.stringify(next) : null
        );
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }

  private enqueueContactUpdates(contacts: unknown[]) {
    let changed = false;
    for (const raw of contacts) {
      const contact = extractWhatsAppContact(raw);
      if (!contact) continue;
      const current = this.pendingContactUpdates.get(contact.phone);
      this.pendingContactUpdates.set(
        contact.phone,
        mergeWhatsAppContactRecords(current, contact)
      );
      changed = true;
    }
    if (!changed || this.contactFlushScheduled) return;
    this.contactFlushScheduled = true;
    this.contactPersistQueue = this.contactPersistQueue
      .catch(() => undefined)
      .then(async () => {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        this.contactFlushScheduled = false;
        const batch = Array.from(this.pendingContactUpdates.values());
        this.pendingContactUpdates.clear();
        if (!batch.length) return;
        try {
          await upsertWhatsAppContacts(batch);
        } catch {
          console.warn("[WhatsApp] Falha ao salvar contatos do WhatsApp");
        }
      });
  }

  private async syncContactsAfterConnect(
    socket: Socket,
    generation: number
  ): Promise<void> {
    await new Promise<void>(resolve => setTimeout(resolve, 800));
    if (generation !== this.generation || socket !== this.socket) return;
    const authStore = this.authStore;
    const snapshotPending = this.contactSnapshotPending;
    try {
      await socket.resyncAppState(["critical_unblock_low"], false);
      if (generation !== this.generation || socket !== this.socket) return;
      const stored = authStore
        ? await authStore.state.keys.get("app-state-sync-version", [
            "critical_unblock_low",
          ])
        : {};
      const version = stored.critical_unblock_low?.version ?? 0;
      if (version > 0) {
        await recordWhatsAppContactSync({
          success: true,
          snapshotCompleted: snapshotPending,
        });
        if (snapshotPending) this.contactSnapshotPending = false;
      } else {
        await recordWhatsAppContactSync({
          success: false,
          error: "Não foi possível obter a lista de contatos do WhatsApp",
        });
      }
    } catch (error) {
      console.warn(
        "[WhatsApp] Falha ao sincronizar contatos:",
        error instanceof Error ? error.message : error
      );
      try {
        await recordWhatsAppContactSync({
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Falha ao sincronizar contatos do WhatsApp",
        });
      } catch {
        // A falha ao registrar o erro não deve interromper a sessão.
      }
    }
  }

  private async persistSyncedMessage(
    message: WAMessage,
    socket: Socket
  ): Promise<void> {
    const reaction = extractWhatsAppReaction(message);
    if (reaction) {
      await this.applyReactionUpdate(
        reaction.targetMessageId,
        reaction.senderId,
        reaction.emoji
      );
      return;
    }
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
