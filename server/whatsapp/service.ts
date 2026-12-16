import makeWASocket, {
  DisconnectReason,
  makeCacheableSignalKeyStore,
  useSqliteAuthState,
  type ConnectionState,
  type WAMessage,
} from "@whiskeysockets/baileys";
import pino from "pino";
import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  createIncomingWhatsAppMessage,
  createWhatsAppMessage,
  listWhatsAppMessages,
  updateWhatsAppMessage,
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

export function extractWhatsAppText(message: WAMessage["message"]): string {
  let content = asRecord(message);
  for (let depth = 0; content && depth < 6; depth += 1) {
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

    const wrappers = [
      "ephemeralMessage",
      "viewOnceMessage",
      "viewOnceMessageV2",
      "viewOnceMessageV2Extension",
      "documentWithCaptionMessage",
      "editedMessage",
    ];
    const nested = wrappers
      .map(key => asRecord(content?.[key])?.message)
      .find(value => value !== undefined);
    if (nested === undefined) {
      const containsMedia = [
        "imageMessage",
        "videoMessage",
        "audioMessage",
        "documentMessage",
        "stickerMessage",
      ].some(key => content?.[key] !== undefined);
      return containsMedia ? "[Mídia recebida]" : "[Mensagem sem texto]";
    }
    content = asRecord(nested);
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
        void Promise.all(
          messages.map(message =>
            this.persistSyncedMessage(message, currentSocket)
          )
        ).catch(() => {
          console.warn("[WhatsApp] Falha ao persistir uma mensagem recebida");
        });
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
    await createIncomingWhatsAppMessage(record);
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
