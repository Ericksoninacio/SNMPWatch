import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { trpc } from "@/lib/trpc";
import {
  AlertCircle,
  ArrowLeft,
  Archive,
  Check,
  CheckCheck,
  Clock3,
  Download,
  FileText,
  Image as ImageIcon,
  LayoutDashboard,
  LoaderCircle,
  Mic,
  MessageCircle,
  MoreVertical,
  Music,
  Paperclip,
  Phone,
  Pin,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings2,
  Smile,
  Square,
  Sticker,
  Trash2,
  User,
  Users,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  ClipboardEvent,
  CSSProperties,
  DragEvent,
  Fragment,
  FormEvent,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { convertWebmOpusToOgg } from "@shared/webmToOgg";

type ConnectionStatus =
  | "disabled"
  | "connecting"
  | "awaiting_qr"
  | "connected"
  | "logged_out"
  | "attention_required"
  | "reconnecting";

const INBOX_PAGE_SIZE = 200;
const HISTORY_PAGE_SIZE = 100;
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
type AttachmentKind = "image" | "audio" | "document" | "video";

function formatFileSize(bytes?: number | null) {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extractFirstHttpUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  try {
    const url = new URL(match[0].replace(/[).,;!?]+$/, ""));
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

type StoredReaction = { senderId: string; emoji: string };

type ReplyTarget = {
  messageId: number;
  content: string;
  senderName: string;
};

type MessageMenuPosition = {
  messageId: number;
  left: number;
  top: number | null;
  bottom: number | null;
};

function parseReactions(raw: string | null | undefined): StoredReaction[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredReaction =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as StoredReaction).senderId === "string" &&
        typeof (item as StoredReaction).emoji === "string" &&
        (item as StoredReaction).emoji.trim().length > 0
    );
  } catch {
    return [];
  }
}

function groupReactions(reactions: StoredReaction[]) {
  const groups = new Map<string, { emoji: string; senders: string[] }>();
  for (const reaction of reactions) {
    const existing = groups.get(reaction.emoji);
    if (existing) {
      existing.senders.push(reaction.senderId);
    } else {
      groups.set(reaction.emoji, {
        emoji: reaction.emoji,
        senders: [reaction.senderId],
      });
    }
  }
  return Array.from(groups.values());
}

function formatReactionSender(senderId: string) {
  if (senderId === "me") return "Você";
  return senderId.split("@")[0].split(":")[0] || senderId;
}

function classifyAttachmentFile(
  file: File,
  requested: "image" | "audio" | "document" | "auto"
): AttachmentKind {
  if (requested === "document") return "document";
  const mime = (file.type || "").toLowerCase();
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (
    requested === "image" ||
    (mime.startsWith("image/") && mime !== "image/svg+xml") ||
    ["jpg", "jpeg", "png", "webp", "gif"].includes(ext)
  ) {
    return mime === "image/svg+xml" || ext === "svg" ? "document" : "image";
  }
  if (
    requested === "audio" ||
    mime.startsWith("audio/") ||
    ["mp3", "ogg", "opus", "wav", "m4a", "aac", "amr"].includes(ext)
  ) {
    return "audio";
  }
  if (mime.startsWith("video/") || ["mp4", "webm", "3gp"].includes(ext)) {
    return "video";
  }
  return "document";
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const base64 = result.includes(",")
        ? (result.split(",").pop() ?? "")
        : result;
      if (!base64) {
        reject(new Error("Não foi possível ler o arquivo selecionado"));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () =>
      reject(new Error("Não foi possível ler o arquivo selecionado"));
    reader.readAsDataURL(file);
  });
}
const resilientPollingOptions = {
  refetchInterval: 5_000,
  refetchIntervalInBackground: false,
  refetchOnReconnect: "always" as const,
  refetchOnWindowFocus: "always" as const,
  retry: 2,
  retryDelay: (attempt: number) => Math.min(1_000 * 2 ** attempt, 5_000),
};

const seenMessagesStorageKey = (userId: number) =>
  `snmpwatch:whatsapp:seen:${userId}`;

function readSeenMessages(userId: number): Set<number> {
  try {
    const raw = localStorage.getItem(seenMessagesStorageKey(userId));
    const value: unknown = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(value)
        ? value.filter((id): id is number => Number.isInteger(id))
        : []
    );
  } catch {
    return new Set();
  }
}

function formatPhone(phone: string) {
  return phone.startsWith("+") ? phone : `+${phone}`;
}

function isGroupConversationId(conversationId: string) {
  return conversationId.endsWith("@g.us");
}

function formatConversationName(conversationId: string) {
  if (isGroupConversationId(conversationId)) {
    const groupId = conversationId.slice(0, -"@g.us".length);
    return `Grupo ${groupId.slice(-8)}`;
  }
  return formatPhone(conversationId);
}

function formatConversationAddress(
  conversationId: string,
  isCommunity = false
) {
  if (!isGroupConversationId(conversationId)) {
    return formatPhone(conversationId);
  }
  return isCommunity ? "Comunidade do WhatsApp" : "Grupo do WhatsApp";
}

const conversationFlagsStorageKey = (userId: number) =>
  `snmpwatch:whatsapp:conversation-flags:${userId}`;

type ConversationFlags = {
  pinned: boolean;
  muted: boolean;
  archived: boolean;
};

function readConversationFlags(
  userId: number
): Record<string, ConversationFlags> {
  try {
    const raw = localStorage.getItem(conversationFlagsStorageKey(userId));
    const value: unknown = raw ? JSON.parse(raw) : {};
    return typeof value === "object" && value !== null
      ? (value as Record<string, ConversationFlags>)
      : {};
  } catch {
    return {};
  }
}

function writeConversationFlags(
  userId: number,
  flags: Record<string, ConversationFlags>
) {
  try {
    localStorage.setItem(
      conversationFlagsStorageKey(userId),
      JSON.stringify(flags)
    );
  } catch {
    // O armazenamento local é opcional; a sessão continua funcionando sem ele.
  }
}

function getContactDisplayName(contact: {
  phone: string;
  name?: string | null;
  notify?: string | null;
  username?: string | null;
}) {
  // Prioriza nome do contato, depois notify (nome do WhatsApp), depois username, e só então o telefone
  const name = contact.name?.trim();
  if (name) return name;
  
  const notify = contact.notify?.trim();
  if (notify) return notify;
  
  const username = contact.username?.replace(/^@/, "").trim();
  if (username) return username;
  
  // Fallback para telefone apenas se não houver nome
  return formatPhone(contact.phone);
}

function conversationIdFromAddress(value: string) {
  const trimmed = value.trim();
  return isGroupConversationId(trimmed) ? trimmed : trimmed.replace(/\D/g, "");
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "WA";
  return parts.length === 1
    ? parts[0].slice(0, 2).toUpperCase()
    : `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const avatarTones = [
  "bg-[#d9fdd3] text-[#176b56] dark:bg-[#315c51] dark:text-[#d9fdd3]",
  "bg-[#dce7f7] text-[#42618c] dark:bg-[#34475f] dark:text-[#dce7f7]",
  "bg-[#f7e3c6] text-[#8c5b22] dark:bg-[#5b4831] dark:text-[#f7e3c6]",
  "bg-[#f2dce8] text-[#915174] dark:bg-[#56364d] dark:text-[#f2dce8]",
  "bg-[#dcefe9] text-[#397b68] dark:bg-[#31594e] dark:text-[#dcefe9]",
];

function avatarTone(value: string) {
  const hash = [...value].reduce(
    (total, char) => total + char.charCodeAt(0),
    0
  );
  return avatarTones[hash % avatarTones.length];
}

function WhatsAppAvatar({
  name,
  photoUrl,
  toneKey,
  className = "h-10 w-10 text-sm",
  textClassName = "",
  icon,
}: {
  name: string;
  photoUrl?: string | null;
  toneKey?: string;
  className?: string;
  textClassName?: string;
  icon?: ReactNode;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [photoUrl]);

  const showPhoto = Boolean(photoUrl) && !failed;

  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ${
        showPhoto
          ? "bg-[#e9edef] dark:bg-[#2a3942]"
          : avatarTone(toneKey ?? name)
      } ${className}`}
    >
      {showPhoto ? (
        <img
          src={photoUrl ?? undefined}
          alt={`Foto de ${name}`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : icon ? (
        icon
      ) : (
        <span className={textClassName}>{getInitials(name)}</span>
      )}
    </span>
  );
}

function formatClock(value: Date | string) {
  const date = new Date(value);
  return date.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatConversationTime(value: Date | string) {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return formatClock(date);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Ontem";
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function formatDayLabel(value: Date | string) {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "HOJE";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "ONTEM";
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

function connectionLabel(status: ConnectionStatus) {
  const labels: Record<ConnectionStatus, string> = {
    disabled: "Desativado",
    connecting: "Conectando",
    awaiting_qr: "Aguardando pareamento",
    connected: "Conectado",
    logged_out: "Desconectado",
    attention_required: "Atenção necessária",
    reconnecting: "Reconectando",
  };
  return labels[status];
}

export default function WhatsApp() {
  const { loading, user } = useAuth();

  return (
    <DashboardLayout pageLayout="flush">
      {!loading && user ? (
        <WhatsAppInbox
          userId={user.id}
          userName={user.name || "Operador"}
          isAdmin={user.role === "admin"}
        />
      ) : null}
    </DashboardLayout>
  );
}

function WhatsAppInbox({
  userId,
  userName,
  isAdmin,
}: {
  userId: number;
  userName: string;
  isAdmin: boolean;
}) {
  const [, setLocation] = useLocation();
  const statusQuery = trpc.whatsapp.getStatus.useQuery(undefined, {
    ...resilientPollingOptions,
  });
  const messagesQuery = trpc.whatsapp.listMessages.useQuery(
    { limit: INBOX_PAGE_SIZE },
    { ...resilientPollingOptions }
  );
  const utils = trpc.useUtils();
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<"list" | "chat">("list");
  const [listSearch, setListSearch] = useState("");
  const [messageSearch, setMessageSearch] = useState("");
  const [messageSearchOpen, setMessageSearchOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [archivedView, setArchivedView] = useState(false);
  const [groupsOnly, setGroupsOnly] = useState(false);
  const [openMenuPhone, setOpenMenuPhone] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatSearch, setNewChatSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  // Carrega contatos sempre para exibir nomes nas conversas, não apenas no modal de nova conversa
  const contactsQuery = trpc.whatsapp.listContacts.useQuery(undefined, {
    refetchInterval: 30_000, // Atualiza a cada 30 segundos
    refetchOnWindowFocus: true,
    retry: 2,
    staleTime: 0,
  });
  const [seenMessageIds, setSeenMessageIds] = useState(() =>
    readSeenMessages(userId)
  );
  const [conversationFlags, setConversationFlags] = useState<
    Record<string, ConversationFlags>
  >(() => readConversationFlags(userId));
  const [conversationNameOverrides, setConversationNameOverrides] = useState<
    Record<string, string>
  >({});
  const [failedMediaIds, setFailedMediaIds] = useState<Set<number>>(
    () => new Set()
  );
  const [lightboxImage, setLightboxImage] = useState<{
    id: number | string;
    src: string;
    caption?: string | null;
    sender?: string | null;
  } | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profilePhotoFailed, setProfilePhotoFailed] = useState(false);
  const [messageMenu, setMessageMenu] = useState<MessageMenuPosition | null>(
    null
  );
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{
    kind: AttachmentKind;
    file: File;
    previewUrl: string | null;
    ptt: boolean;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachContainerRef = useRef<HTMLDivElement>(null);
  const pendingAttachModeRef = useRef<"image" | "audio" | "document" | "auto">(
    "auto"
  );
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const discardRecordingRef = useRef(false);
  const recordingTimerRef = useRef<number | null>(null);
  const messageDraftsRef = useRef(new Map<string, string>());
  const selectedMessagesQuery = trpc.whatsapp.listMessages.useQuery(
    {
      conversationId: selectedPhone ?? undefined,
      limit: HISTORY_PAGE_SIZE,
    },
    {
      ...resilientPollingOptions,
      enabled: Boolean(selectedPhone),
    }
  );
  const profileQuery = trpc.whatsapp.getContactProfile.useQuery(
    { conversationId: selectedPhone ?? "" },
    {
      enabled: profileOpen && Boolean(selectedPhone),
      retry: 1,
      staleTime: 0,
      refetchOnWindowFocus: false,
    }
  );
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const messages = messagesQuery.data ?? [];
  const [olderHistory, setOlderHistory] = useState<{
    phone: string | null;
    messages: typeof messages;
  }>({ phone: null, messages: [] });
  const olderMessages =
    olderHistory.phone === selectedPhone ? olderHistory.messages : [];
  const [olderPagesAvailable, setOlderPagesAvailable] = useState(true);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [newMessagesAvailable, setNewMessagesAvailable] = useState(false);
  const loadingOlderRef = useRef(false);
  const shouldStickToBottomRef = useRef(true);
  const previousNewestMessageIdRef = useRef<number | null>(null);
  const pendingScrollRestoreRef = useRef<{
    scrollTop: number;
    scrollHeight: number;
  } | null>(null);
  const status = (statusQuery.data?.status ??
    (statusQuery.isError
      ? "reconnecting"
      : statusQuery.isLoading
        ? "connecting"
        : "disabled")) as ConnectionStatus;
  const isConnected = status === "connected";
  const contacts = contactsQuery.data ?? [];
  const contactsByPhone = useMemo(
    () => new Map(contacts.map(contact => [contact.phone, contact])),
    [contacts]
  );
  const normalizedContactSearch = newChatSearch
    .trim()
    .toLocaleLowerCase("pt-BR");
  const filteredContacts = useMemo(() => {
    const digitsSearch = newChatSearch.replace(/\D/g, "");
    return contacts
      .filter(contact => {
        if (!normalizedContactSearch) return true;
        const displayName = getContactDisplayName(contact);
        const username = (contact.username ?? "").replace(/^@/, "");
        return (
          displayName
            .toLocaleLowerCase("pt-BR")
            .includes(normalizedContactSearch) ||
          username
            .toLocaleLowerCase("pt-BR")
            .includes(normalizedContactSearch) ||
          (digitsSearch.length > 0 && contact.phone.includes(digitsSearch))
        );
      })
      .sort(
        (left, right) =>
          getContactDisplayName(left).localeCompare(
            getContactDisplayName(right),
            "pt-BR"
          ) || left.phone.localeCompare(right.phone)
      );
  }, [contacts, newChatSearch, normalizedContactSearch]);
  const manualPhoneDigits = useMemo(() => {
    const trimmed = newChatSearch.trim();
    if (!trimmed || !/^[+\d\s().-]+$/.test(trimmed)) return null;
    const digits = trimmed.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15 || digits.startsWith("0"))
      return null;
    return digits;
  }, [newChatSearch]);

  const conversations = useMemo(() => {
    const grouped = new Map<string, typeof messages>();
    for (const item of messages) {
      const current = grouped.get(item.conversationId) ?? [];
      current.push(item);
      grouped.set(item.conversationId, current);
    }

    return Array.from(grouped.entries())
      .map(([phone, items]) => {
        const sorted = [...items].sort(
          (left, right) =>
            new Date(left.createdAt).getTime() -
              new Date(right.createdAt).getTime() || left.id - right.id
        );
        const lastMessage = sorted[sorted.length - 1] ?? null;
        const contactName = [...sorted]
          .reverse()
          .find(item => item.contactName)?.contactName;
        const contact = contactsByPhone.get(phone);
        const unreadCount = sorted.filter(
          item => item.direction === "inbound" && !seenMessageIds.has(item.id)
        ).length;
        const flags = conversationFlags[phone] ?? {
          pinned: false,
          muted: false,
          archived: false,
        };
        // Prioridade: nome das mensagens (mais recente) > nome do catálogo > telefone formatado
        // O nome das mensagens é mais confiável porque vem do WhatsApp diretamente
        return {
          phone,
          name: contactName || (contact ? getContactDisplayName(contact) : undefined) || formatConversationName(phone),
          messages: sorted,
          lastMessage,
          unreadCount,
          isPinned: flags.pinned,
          isMuted: flags.muted,
          isArchived: flags.archived,
        };
      })
      .sort(
        (left, right) =>
          new Date(right.lastMessage?.createdAt ?? 0).getTime() -
            new Date(left.lastMessage?.createdAt ?? 0).getTime() ||
          (right.lastMessage?.id ?? 0) - (left.lastMessage?.id ?? 0) ||
          left.phone.localeCompare(right.phone)
      );
  }, [messages, seenMessageIds, contactsByPhone, conversationFlags]);

  const mainConversations = useMemo(() => {
    return [...conversations]
      .filter(conversation => !conversation.isArchived)
      .sort((left, right) => {
        if (left.isPinned !== right.isPinned) return left.isPinned ? -1 : 1;
        const leftTime = new Date(left.lastMessage?.createdAt ?? 0).getTime();
        const rightTime = new Date(right.lastMessage?.createdAt ?? 0).getTime();
        if (rightTime !== leftTime) return rightTime - leftTime;
        return (
          (right.lastMessage?.id ?? 0) - (left.lastMessage?.id ?? 0) ||
          left.phone.localeCompare(right.phone)
        );
      });
  }, [conversations]);

  const archivedConversations = useMemo(() => {
    return [...conversations]
      .filter(conversation => conversation.isArchived)
      .sort((left, right) => {
        const leftTime = new Date(left.lastMessage?.createdAt ?? 0).getTime();
        const rightTime = new Date(right.lastMessage?.createdAt ?? 0).getTime();
        if (rightTime !== leftTime) return rightTime - leftTime;
        return (
          (right.lastMessage?.id ?? 0) - (left.lastMessage?.id ?? 0) ||
          left.phone.localeCompare(right.phone)
        );
      });
  }, [conversations]);

  const archivedCount = archivedConversations.length;

  const selectedThreadMessages = useMemo(() => {
    if (!selectedPhone) return [];
    const latestMessages = [
      ...messages.filter(item => item.conversationId === selectedPhone),
      ...(selectedMessagesQuery.data ?? []),
    ];
    const byId = new Map<number, (typeof messages)[number]>();
    [...olderMessages, ...latestMessages].forEach(item =>
      byId.set(item.id, item)
    );
    return Array.from(byId.values()).sort(
      (left, right) =>
        new Date(left.createdAt).getTime() -
          new Date(right.createdAt).getTime() || left.id - right.id
    );
  }, [selectedPhone, selectedMessagesQuery.data, messages, olderMessages]);

  const selectedConversation = selectedPhone
    ? (() => {
        const summary = conversations.find(
          item => item.phone === selectedPhone
        );
        const contact = contactsByPhone.get(selectedPhone);
        // Prioridade: override manual > nome do resumo (que já prioriza mensagens) > nome do catálogo > telefone
        return {
          phone: selectedPhone,
          name:
            conversationNameOverrides[selectedPhone] ??
            summary?.name ??
            (contact ? getContactDisplayName(contact) : undefined) ??
            formatConversationName(selectedPhone),
          messages: selectedThreadMessages,
          lastMessage:
            selectedThreadMessages[selectedThreadMessages.length - 1] ??
            summary?.lastMessage ??
            null,
          unreadCount: selectedThreadMessages.filter(
            item => item.direction === "inbound" && !seenMessageIds.has(item.id)
          ).length,
        };
      })()
    : null;

  const contactPhotoIds = useMemo(() => {
    if (!newChatOpen) return [] as string[];
    return filteredContacts.slice(0, 60).map(contact => contact.phone);
  }, [filteredContacts, newChatOpen]);

  const participantPhotoIds = useMemo(() => {
    const profile = profileQuery.data;
    if (!profileOpen || !profile?.isGroup || !profile.group?.participants) {
      return [] as string[];
    }
    return profile.group.participants
      .map(participant => participant.phone)
      .filter((phone): phone is string => Boolean(phone))
      .slice(0, 500);
  }, [profileOpen, profileQuery.data]);

  const requestedPhotoIds = useMemo(() => {
    const ids = new Set<string>();
    for (const conversation of conversations) ids.add(conversation.phone);
    if (selectedPhone) ids.add(selectedPhone);
    for (const id of contactPhotoIds) ids.add(id);
    for (const id of participantPhotoIds) ids.add(id);
    return Array.from(ids).sort();
  }, [contactPhotoIds, conversations, selectedPhone, participantPhotoIds]);

  const [photosPending, setPhotosPending] = useState(false);
  const profilePhotosQuery = trpc.whatsapp.getProfilePhotos.useQuery(
    { conversationIds: requestedPhotoIds },
    {
      enabled: requestedPhotoIds.length > 0,
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: "always",
      retry: 1,
      refetchInterval: photosPending ? 2_500 : false,
      placeholderData: previousData => previousData,
    }
  );
  useEffect(() => {
    setPhotosPending(Boolean(profilePhotosQuery.data?.pending));
  }, [profilePhotosQuery.data?.pending]);

  const profilePhotosById = useMemo(
    () =>
      new Map(
        (profilePhotosQuery.data?.photos ?? []).map(photo => [
          photo.conversationId,
          photo,
        ])
      ),
    [profilePhotosQuery.data?.photos]
  );

  const markMessagesSeen = (ids: number[]) => {
    if (!ids.length) return;
    if (ids.every(id => seenMessageIds.has(id))) return;
    const next = new Set(seenMessageIds);
    ids.forEach(id => next.add(id));
    const compacted = Array.from(next).slice(-1500);
    setSeenMessageIds(new Set(compacted));
    try {
      localStorage.setItem(
        seenMessagesStorageKey(userId),
        JSON.stringify(compacted)
      );
    } catch {
      // A leitura local continua funcionando nesta sessão sem armazenamento persistente.
    }
    window.dispatchEvent(new Event("snmpwatch:whatsapp-seen-updated"));
  };

  useEffect(() => {
    if (!selectedPhone) return;
    const unreadIds = selectedThreadMessages
      .filter(item => item.direction === "inbound")
      .map(item => item.id);
    markMessagesSeen(unreadIds);
  }, [selectedPhone, selectedThreadMessages]);

  useEffect(() => {
    setOlderHistory({ phone: selectedPhone, messages: [] });
    setOlderPagesAvailable(true);
    setNewMessagesAvailable(false);
    shouldStickToBottomRef.current = true;
    previousNewestMessageIdRef.current = null;
    pendingScrollRestoreRef.current = null;
    loadingOlderRef.current = false;
  }, [selectedPhone]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setLightboxImage(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxImage]);

  useEffect(() => {
    if (!profileOpen && !messageMenu) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (messageMenu) setMessageMenu(null);
      else if (profileOpen) setProfileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [messageMenu, profileOpen]);

  useEffect(() => {
    if (!selectedPhone) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closeConversation();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedPhone]);

  useEffect(() => {
    if (!messageMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          "[data-wa-message-menu], [data-wa-message-menu-trigger]"
        )
      ) {
        return;
      }
      setMessageMenu(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [messageMenu]);

  useEffect(() => {
    if (!openMenuPhone) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-wa-conversation-menu]")) {
        return;
      }
      setOpenMenuPhone(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [openMenuPhone]);

  useEffect(() => {
    if (!attachMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        attachContainerRef.current &&
        !attachContainerRef.current.contains(event.target as Node)
      ) {
        setAttachMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [attachMenuOpen]);

  useEffect(() => {
    return () => {
      if (pendingAttachment?.previewUrl) {
        URL.revokeObjectURL(pendingAttachment.previewUrl);
      }
    };
  }, [pendingAttachment]);

  useEffect(() => {
    return () => {
      if (recordingTimerRef.current !== null) {
        window.clearInterval(recordingTimerRef.current);
      }
      audioStreamRef.current?.getTracks().forEach(track => track.stop());
      audioRecorderRef.current = null;
    };
  }, []);

  const newestMessageId =
    selectedThreadMessages[selectedThreadMessages.length - 1]?.id ?? null;

  useEffect(() => {
    if (
      previousNewestMessageIdRef.current !== null &&
      newestMessageId !== null &&
      newestMessageId !== previousNewestMessageIdRef.current &&
      !shouldStickToBottomRef.current
    ) {
      setNewMessagesAvailable(true);
    }
    previousNewestMessageIdRef.current = newestMessageId;
  }, [newestMessageId]);

  useEffect(() => {
    const scroller = messagesScrollRef.current;
    if (!scroller) return;
    const previousScroll = pendingScrollRestoreRef.current;
    if (previousScroll) {
      scroller.scrollTop =
        previousScroll.scrollTop +
        scroller.scrollHeight -
        previousScroll.scrollHeight;
      pendingScrollRestoreRef.current = null;
      return;
    }
    if (shouldStickToBottomRef.current) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }, [selectedPhone, selectedThreadMessages.length, newestMessageId]);

  const sendMessage = trpc.whatsapp.send.useMutation({
    onSuccess: (_result, variables) => {
      const sentConversationId = conversationIdFromAddress(
        variables.phoneNumber
      );
      messageDraftsRef.current.delete(sentConversationId);
      if (selectedPhone === sentConversationId) setMessage("");
      setReplyTarget(current =>
        current && variables.replyToMessageId === current.messageId
          ? null
          : variables.replyToMessageId
            ? current
            : null
      );
      shouldStickToBottomRef.current = true;
      setNewMessagesAvailable(false);
      void utils.whatsapp.listMessages.invalidate();
      void messagesQuery.refetch();
      toast.success("Mensagem enviada");
    },
    onError: error => toast.error(error.message || "Não foi possível enviar"),
  });

  const sendAttachment = trpc.whatsapp.sendAttachment.useMutation({
    onSuccess: (_result, variables) => {
      const sentConversationId = conversationIdFromAddress(
        variables.phoneNumber
      );
      messageDraftsRef.current.delete(sentConversationId);
      if (selectedPhone === sentConversationId) setMessage("");
      setPendingAttachment(null);
      setReplyTarget(current =>
        current && variables.replyToMessageId === current.messageId
          ? null
          : variables.replyToMessageId
            ? current
            : null
      );
      shouldStickToBottomRef.current = true;
      setNewMessagesAvailable(false);
      void utils.whatsapp.listMessages.invalidate();
      void messagesQuery.refetch();
      toast.success("Anexo enviado");
    },
    onError: error =>
      toast.error(error.message || "Não foi possível enviar o anexo"),
  });

  const sendReaction = trpc.whatsapp.sendReaction.useMutation({
    onSuccess: (_result, variables) => {
      setMessageMenu(null);
      void utils.whatsapp.listMessages.invalidate();
      void messagesQuery.refetch();
      if (selectedPhone) void selectedMessagesQuery.refetch();
      toast.success(
        variables.emoji.trim() ? "Reação enviada" : "Reação removida"
      );
    },
    onError: error =>
      toast.error(error.message || "Não foi possível enviar a reação"),
  });

  const deleteMessage = trpc.whatsapp.deleteMessage.useMutation({
    onSuccess: (_result, variables) => {
      setMessageMenu(null);
      setReplyTarget(current =>
        current?.messageId === variables.messageId ? null : current
      );
      void utils.whatsapp.listMessages.invalidate();
      void messagesQuery.refetch();
      if (selectedPhone) void selectedMessagesQuery.refetch();
      toast.success("Mensagem apagada para todos");
    },
    onError: error =>
      toast.error(error.message || "Não foi possível apagar a mensagem"),
  });

  const isSending = sendMessage.isPending || sendAttachment.isPending;

  useEffect(() => {
    if (
      sendMessage.isPending ||
      (!sendMessage.isSuccess && !sendMessage.isError)
    ) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const input = messageInputRef.current;
      if (!input || input.disabled) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [sendMessage.isError, sendMessage.isPending, sendMessage.isSuccess]);

  const baseConversations = archivedView
    ? archivedConversations
    : mainConversations;
  const filteredConversations = baseConversations.filter(conversation => {
    const matchesSearch = `${conversation.name} ${conversation.phone}`
      .toLocaleLowerCase("pt-BR")
      .includes(listSearch.trim().toLocaleLowerCase("pt-BR"));
    const matchesUnread = !unreadOnly || conversation.unreadCount > 0;
    const matchesGroupsOnly =
      !groupsOnly || isGroupConversationId(conversation.phone);
    return matchesSearch && matchesUnread && matchesGroupsOnly;
  });

  const visibleMessages = selectedConversation
    ? selectedConversation.messages.filter(item =>
        item.content
          .toLocaleLowerCase("pt-BR")
          .includes(messageSearch.trim().toLocaleLowerCase("pt-BR"))
      )
    : [];

  const openConversation = (phone: string) => {
    if (selectedPhone) messageDraftsRef.current.set(selectedPhone, message);
    setMessage(messageDraftsRef.current.get(phone) ?? "");
    shouldStickToBottomRef.current = true;
    setNewMessagesAvailable(false);
    setSelectedPhone(phone);
    setMobileView("chat");
    setMessageSearch("");
    setMessageSearchOpen(false);
    setMenuOpen(false);
    setReplyTarget(null);
    setMessageMenu(null);
    setProfileOpen(false);
    setProfilePhotoFailed(false);
  };

  const toggleConversationFlag = (
    phone: string,
    key: "pinned" | "muted" | "archived"
  ) => {
    setConversationFlags(current => {
      const existing = current[phone] ?? {
        pinned: false,
        muted: false,
        archived: false,
      };
      const next = {
        ...current,
        [phone]: { ...existing, [key]: !existing[key] },
      };
      writeConversationFlags(userId, next);
      return next;
    });
    setOpenMenuPhone(null);
  };

  const closeConversation = () => {
    if (selectedPhone) messageDraftsRef.current.set(selectedPhone, message);
    setSelectedPhone(null);
    setMessage("");
    setMessageSearch("");
    setMessageSearchOpen(false);
    setMenuOpen(false);
    setNewMessagesAvailable(false);
    setMobileView("list");
    setReplyTarget(null);
    setMessageMenu(null);
    setProfileOpen(false);
    setProfilePhotoFailed(false);
  };

  const closeNewChat = () => {
    setNewChatOpen(false);
    setNewChatSearch("");
  };

  const openNewConversation = (digits: string) => {
    if (selectedPhone) messageDraftsRef.current.set(selectedPhone, message);
    setMessage(messageDraftsRef.current.get(digits) ?? "");
    shouldStickToBottomRef.current = true;
    setNewMessagesAvailable(false);
    setSelectedPhone(digits);
    setMobileView("chat");
    setMessageSearch("");
    setMessageSearchOpen(false);
    setMenuOpen(false);
    setNewChatSearch("");
    setNewChatOpen(false);
    setReplyTarget(null);
    setMessageMenu(null);
    setProfileOpen(false);
    setProfilePhotoFailed(false);
    setTimeout(() => messageInputRef.current?.focus(), 50);
  };

  const startConversation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (manualPhoneDigits) {
      openNewConversation(manualPhoneDigits);
      return;
    }
    const query = newChatSearch.trim().toLocaleLowerCase("pt-BR");
    const digitsQuery = newChatSearch.replace(/\D/g, "");
    const exactContact = query
      ? contacts.find(contact => {
          const displayName =
            getContactDisplayName(contact).toLocaleLowerCase("pt-BR");
          const username = (contact.username ?? "")
            .replace(/^@/, "")
            .toLocaleLowerCase("pt-BR");
          return (
            displayName === query ||
            (username.length > 0 && username === query) ||
            (digitsQuery.length >= 8 && contact.phone === digitsQuery)
          );
        })
      : undefined;
    if (exactContact) {
      openNewConversation(exactContact.phone);
      return;
    }
    if (query && filteredContacts.length === 1) {
      openNewConversation(filteredContacts[0].phone);
      return;
    }
    toast.error(
      "Selecione um contato ou informe o telefone com +, DDI e número do destinatário"
    );
  };

  const clearPendingAttachment = () => {
    setPendingAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const selectAttachmentFile = (
    file: File,
    requested: "image" | "audio" | "document" | "auto"
  ) => {
    if (file.size <= 0) {
      toast.error("O arquivo selecionado está vazio");
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      toast.error("O anexo deve ter no máximo 15 MB");
      return;
    }
    const kind = classifyAttachmentFile(file, requested);
    const previewUrl =
      kind === "image" || kind === "audio" || kind === "video"
        ? URL.createObjectURL(file)
        : null;
    setPendingAttachment({
      kind,
      file,
      previewUrl,
      ptt:
        kind === "audio" &&
        (file.type.includes("ogg") || file.name.startsWith("gravacao-")),
    });
    setAttachMenuOpen(false);
    setTimeout(() => messageInputRef.current?.focus(), 30);
  };

  const openFilePicker = (mode: "image" | "audio" | "document") => {
    pendingAttachModeRef.current = mode;
    const input = fileInputRef.current;
    if (!input) return;
    input.accept =
      mode === "image"
        ? "image/jpeg,image/png,image/webp,image/gif"
        : mode === "audio"
          ? "audio/*,.mp3,.ogg,.opus,.wav,.m4a,.aac,.amr,.webm"
          : "*/*";
    input.value = "";
    input.click();
  };

  const stopAudioStream = () => {
    audioStreamRef.current?.getTracks().forEach(track => track.stop());
    audioStreamRef.current = null;
    audioRecorderRef.current = null;
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  };

  const startAudioRecording = async () => {
    if (
      !selectedConversation ||
      !isConnected ||
      isSending ||
      pendingAttachment
    ) {
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      toast.error("Este navegador não suporta gravação de áudio");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = [
        "audio/ogg;codecs=opus",
        "audio/webm;codecs=opus",
        "audio/webm",
      ].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined
      );
      audioStreamRef.current = stream;
      audioRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;
      setRecordingSeconds(0);
      setIsRecordingAudio(true);
      recordingTimerRef.current = window.setInterval(
        () => setRecordingSeconds(seconds => seconds + 1),
        1000
      );
      recorder.ondataavailable = event => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        discardRecordingRef.current = true;
        stopAudioStream();
        setIsRecordingAudio(false);
        setRecordingSeconds(0);
        toast.error("Não foi possível gravar o áudio");
      };
      recorder.onstop = () => {
        const shouldDiscard = discardRecordingRef.current;
        const chunks = audioChunksRef.current;
        const type = recorder.mimeType || mimeType || "audio/webm";
        stopAudioStream();
        setIsRecordingAudio(false);
        setRecordingSeconds(0);
        audioChunksRef.current = [];
        if (shouldDiscard || !chunks.length) return;
        void (async () => {
          let file: File;
          if (type.includes("ogg")) {
            file = new File(
              [new Blob(chunks, { type: "audio/ogg" })],
              `gravacao-${Date.now()}.ogg`,
              { type: "audio/ogg" }
            );
          } else {
            try {
              const source = new Blob(chunks, { type: type || "audio/webm" });
              const converted = convertWebmOpusToOgg(
                new Uint8Array(await source.arrayBuffer())
              );
              if (!converted) throw new Error("Conversão indisponível");
              const bytes = converted.buffer.slice(
                converted.byteOffset,
                converted.byteOffset + converted.byteLength
              ) as ArrayBuffer;
              file = new File(
                [new Blob([bytes], { type: "audio/ogg" })],
                `gravacao-${Date.now()}.ogg`,
                { type: "audio/ogg" }
              );
            } catch {
              toast.error("Não foi possível converter o áudio para OGG");
              return;
            }
          }
          selectAttachmentFile(file, "audio");
        })();
      };
      recorder.start();
    } catch (error) {
      stopAudioStream();
      setIsRecordingAudio(false);
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        toast.error("Permita o acesso ao microfone para gravar um áudio");
      } else {
        toast.error("Não foi possível acessar o microfone");
      }
    }
  };

  const stopAudioRecording = (discard = false) => {
    const recorder = audioRecorderRef.current;
    if (!recorder) return;
    discardRecordingRef.current = discard;
    if (recorder.state !== "inactive") recorder.stop();
  };

  const formatRecordingTime = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  const focusComposer = (delay = 60) => {
    window.setTimeout(() => {
      const input = messageInputRef.current;
      if (!input || input.disabled) return;
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "nearest" });
    }, delay);
  };

  const openContactProfile = () => {
    if (!selectedConversation) return;
    setProfilePhotoFailed(false);
    setMenuOpen(false);
    setMessageMenu(null);
    setProfileOpen(true);
  };

  const replyToContact = () => {
    setProfileOpen(false);
    focusComposer(90);
  };

  const startReply = (item: {
    id: number;
    content: string;
    senderName: string | null;
    direction: string;
    waMessageId: string | null;
  }) => {
    if (!item.waMessageId) {
      toast.error("Aguarde a confirmação do envio antes de responder");
      return;
    }
    const senderName =
      item.direction === "outbound"
        ? "Você"
        : item.senderName?.trim() || "Contato";
    setReplyTarget({
      messageId: item.id,
      content: item.content.replace(/\s+/g, " ").trim().slice(0, 240),
      senderName,
    });
    setMessageMenu(null);
    focusComposer(40);
  };

  const toggleMessageMenu = (
    event: ReactMouseEvent<HTMLButtonElement>,
    messageId: number
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 256;
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - menuWidth - 8)
    );
    const openUp = window.innerHeight - rect.bottom < 320;
    setMessageMenu(current =>
      current?.messageId === messageId
        ? null
        : {
            messageId,
            left,
            top: openUp ? null : rect.bottom + 6,
            bottom: openUp ? window.innerHeight - rect.top + 6 : null,
          }
    );
  };

  const submitMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedConversation) {
      toast.error("Escolha ou inicie uma conversa primeiro");
      return;
    }
    const targetPhone = isGroupConversationId(selectedConversation.phone)
      ? selectedConversation.phone
      : formatPhone(selectedConversation.phone);

    if (pendingAttachment) {
      try {
        const dataBase64 = await readFileAsBase64(pendingAttachment.file);
        await sendAttachment.mutateAsync({
          phoneNumber: targetPhone,
          kind: pendingAttachment.kind,
          fileName: pendingAttachment.file.name || "anexo",
          mimeType: pendingAttachment.file.type || undefined,
          dataBase64,
          caption:
            pendingAttachment.kind !== "audio" && message.trim()
              ? message.trim()
              : undefined,
          ptt:
            pendingAttachment.kind === "audio"
              ? pendingAttachment.ptt
              : undefined,
          replyToMessageId: replyTarget?.messageId,
        });
      } catch (error) {
        if (error instanceof Error && !sendAttachment.isError) {
          toast.error(error.message);
        }
      }
      return;
    }

    if (!message.trim()) return;
    sendMessage.mutate({
      phoneNumber: targetPhone,
      message: message.trim(),
      replyToMessageId: replyTarget?.messageId,
    });
  };

  const handleComposerPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (!files.length) return;
    const imageFile = files.find(file => file.type.startsWith("image/"));
    const targetFile = imageFile ?? files[0];
    if (targetFile) {
      event.preventDefault();
      selectAttachmentFile(targetFile, "auto");
    }
  };

  const handleConversationDrop = (event: DragEvent<HTMLElement>) => {
    if (!selectedConversation || !isConnected) return;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    event.preventDefault();
    selectAttachmentFile(file, "auto");
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  const hasOlderMessages =
    selectedMessagesQuery.data?.length === HISTORY_PAGE_SIZE &&
    olderPagesAvailable;

  const loadOlderMessages = async () => {
    if (
      !selectedPhone ||
      !selectedMessagesQuery.data ||
      !hasOlderMessages ||
      loadingOlderRef.current
    ) {
      return;
    }
    const oldestMessage = selectedThreadMessages[0];
    if (!oldestMessage) return;

    loadingOlderRef.current = true;
    setIsLoadingOlder(true);
    try {
      const page = await utils.whatsapp.listMessages.fetch({
        conversationId: selectedPhone,
        beforeId: oldestMessage.id,
        beforeCreatedAt: new Date(oldestMessage.createdAt),
        limit: HISTORY_PAGE_SIZE,
      });
      const scroller = messagesScrollRef.current;
      if (scroller && page.length) {
        pendingScrollRestoreRef.current = {
          scrollTop: scroller.scrollTop,
          scrollHeight: scroller.scrollHeight,
        };
      }
      setOlderHistory(current => {
        const existing =
          current.phone === selectedPhone ? current.messages : [];
        const byId = new Map<number, (typeof messages)[number]>();
        [...page, ...existing].forEach(item => byId.set(item.id, item));
        return { phone: selectedPhone, messages: Array.from(byId.values()) };
      });
      if (page.length < HISTORY_PAGE_SIZE) setOlderPagesAvailable(false);
    } catch {
      toast.error(
        "Não foi possível carregar mensagens anteriores. Tentando novamente em instantes."
      );
    } finally {
      loadingOlderRef.current = false;
      setIsLoadingOlder(false);
    }
  };

  const handleMessagesScroll = () => {
    const scroller = messagesScrollRef.current;
    if (!scroller) return;
    if (messageMenu) setMessageMenu(null);
    const distanceFromBottom =
      scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
    shouldStickToBottomRef.current = distanceFromBottom < 100;
    if (shouldStickToBottomRef.current) setNewMessagesAvailable(false);
    if (scroller.scrollTop < 60) void loadOlderMessages();
  };

  const apiUnavailable =
    statusQuery.isError ||
    messagesQuery.isError ||
    (Boolean(selectedPhone) && selectedMessagesQuery.isError);
  const initialHistoryLoading =
    (messagesQuery.isLoading && !messagesQuery.data) ||
    (Boolean(selectedPhone) &&
      selectedMessagesQuery.isLoading &&
      !selectedMessagesQuery.data);
  const historyIsFetching =
    messagesQuery.isFetching || selectedMessagesQuery.isFetching;

  const refreshHistory = async () => {
    await Promise.all([
      statusQuery.refetch(),
      messagesQuery.refetch(),
      selectedPhone ? selectedMessagesQuery.refetch() : Promise.resolve(),
    ]);
  };

  return (
    <div className="flex w-full flex-col gap-[var(--section-gap)] max-md:h-full max-md:min-h-0 max-md:gap-0 max-md:overflow-hidden">
      <PageHeader
        className="max-md:hidden"
        kicker="Atendimento operacional"
        title="WhatsApp"
        description="Histórico persistido e conversas da equipe em um só lugar."
        actions={
          <>
            <span
              role="status"
              aria-label={`WhatsApp · ${connectionLabel(status)}`}
              title={`WhatsApp · ${connectionLabel(status)}`}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border ${isConnected ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300" : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"}`}
            >
              {isConnected ? (
                <Wifi className="h-4 w-4" />
              ) : (
                <WifiOff className="h-4 w-4" />
              )}
            </span>
            <span
              role="status"
              aria-label={
                apiUnavailable
                  ? "API indisponível · reconectando"
                  : initialHistoryLoading
                    ? "Carregando histórico"
                    : historyIsFetching
                      ? "Sincronizando histórico"
                      : "Histórico sincronizado"
              }
              title={
                apiUnavailable
                  ? "API indisponível · reconectando"
                  : initialHistoryLoading
                    ? "Carregando histórico"
                    : historyIsFetching
                      ? "Sincronizando histórico"
                      : "Histórico sincronizado"
              }
              className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-muted-foreground shadow-xs transition-all ${apiUnavailable ? "bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" : "bg-transparent hover:bg-accent dark:border-input dark:bg-transparent dark:hover:bg-input/50"}`}
            >
              {apiUnavailable ? (
                <WifiOff className="h-3.5 w-3.5" />
              ) : (
                <RefreshCw
                  className={`h-4 w-4 ${historyIsFetching ? "animate-spin" : ""}`}
                />
              )}
            </span>
          </>
        }
      />

      {apiUnavailable && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200 max-md:shrink-0 max-md:rounded-none max-md:border-x-0 max-md:border-t-0"
        >
          <span>
            A API está temporariamente indisponível. O histórico carregado e o
            rascunho foram mantidos; novas tentativas e sincronização automática
            continuam em andamento.
          </span>
          <button
            type="button"
            onClick={() => void refreshHistory()}
            className="font-semibold underline underline-offset-2"
          >
            Tentar agora
          </button>
        </div>
      )}

      <div className="flex h-[calc(100dvh-19rem)] min-h-[520px] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_8px_24px_rgba(28,46,49,0.05)] lg:h-[calc(100dvh-15rem)] lg:flex-row max-md:h-auto max-md:min-h-0 max-md:flex-1 max-md:rounded-none max-md:border-0 max-md:shadow-none">
        <aside
          className={`min-h-0 w-full flex-1 flex-col border-r border-[#e9edef] bg-white dark:border-[#2a3942] dark:bg-[#202c33] lg:flex lg:w-[390px] lg:flex-none xl:w-[430px] ${mobileView === "list" ? "flex" : "hidden"}`}
        >
          <header className="flex h-[60px] shrink-0 items-center justify-between bg-[#f0f2f5] px-4 dark:bg-[#202c33]">
            <div className="flex min-w-0 items-center gap-3">
              {archivedView ? (
                <button
                  type="button"
                  onClick={() => setArchivedView(false)}
                  className="flex items-center gap-2 rounded-full p-2 transition hover:bg-black/5 dark:hover:bg-white/10"
                  aria-label="Voltar às conversas"
                  title="Voltar às conversas"
                >
                  <ArrowLeft className="h-5 w-5" />
                  <span className="text-[15px] font-semibold text-[#111b21] dark:text-[#e9edef]">
                    Conversas
                  </span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setLocation("/")}
                    className="flex items-center gap-2 rounded-full p-2 transition hover:bg-black/5 dark:hover:bg-white/10"
                    aria-label="Voltar ao Dashboard"
                    title="Voltar ao Dashboard"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white">
                    <MessageCircle className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold text-[#111b21] dark:text-[#e9edef]">
                      WhatsApp
                    </p>
                    <p className="truncate text-[11px] text-[#667781] dark:text-[#8696a0]">
                      SNMPWatch · {userName}
                    </p>
                  </div>
                </>
              )}
            </div>
            <div className="flex items-center gap-1 text-[#54656f] dark:text-[#aebac1]">
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="rounded-full p-2.5 transition hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="Nova conversa"
                title="Nova conversa"
              >
                <Plus className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setLocation("/configuracoes?tab=whatsapp")}
                className="rounded-full p-2.5 transition hover:bg-black/5 dark:hover:bg-white/10"
                aria-label="Configurações do WhatsApp"
                title="Configurações do WhatsApp"
              >
                <Settings2 className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setLocation("/")}
                className="hidden rounded-full p-2.5 transition hover:bg-black/5 dark:hover:bg-white/10 sm:inline-flex"
                aria-label="Voltar ao Dashboard"
                title="Voltar ao Dashboard"
              >
                <LayoutDashboard className="h-5 w-5" />
              </button>
            </div>
          </header>

          <div className="shrink-0 border-b border-[#e9edef] px-3 pb-3 pt-2 dark:border-[#2a3942]">
            <div className="flex h-10 items-center gap-3 rounded-lg bg-[#f0f2f5] px-3 dark:bg-[#2a3942]">
              <Search className="h-[18px] w-[18px] shrink-0 text-[#54656f] dark:text-[#aebac1]" />
              <input
                value={listSearch}
                onChange={event => setListSearch(event.target.value)}
                placeholder="Pesquisar ou começar uma conversa"
                aria-label="Pesquisar conversas"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-[#111b21] outline-none placeholder:text-[#667781] dark:text-[#e9edef] dark:placeholder:text-[#8696a0]"
              />
              {listSearch && (
                <button
                  type="button"
                  onClick={() => setListSearch("")}
                  aria-label="Limpar pesquisa"
                >
                  <X className="h-4 w-4 text-[#667781]" />
                </button>
              )}
            </div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setUnreadOnly(false)}
                className={`rounded-full px-3 py-1.5 text-xs transition ${!unreadOnly ? "bg-[#d9fdd3] text-[#176b56] dark:bg-[#005c4b] dark:text-[#d9fdd3]" : "bg-[#f0f2f5] text-[#54656f] hover:bg-[#e9edef] dark:bg-[#2a3942] dark:text-[#aebac1] dark:hover:bg-[#35464f]"}`}
              >
                Todas
              </button>
              <button
                type="button"
                onClick={() => setUnreadOnly(true)}
                className={`rounded-full px-3 py-1.5 text-xs transition ${unreadOnly ? "bg-[#d9fdd3] text-[#176b56] dark:bg-[#005c4b] dark:text-[#d9fdd3]" : "bg-[#f0f2f5] text-[#54656f] hover:bg-[#e9edef] dark:bg-[#2a3942] dark:text-[#aebac1] dark:hover:bg-[#35464f]"}`}
              >
                Não lidas
              </button>
              <button
                type="button"
                onClick={() => setGroupsOnly(value => !value)}
                className={`rounded-full px-3 py-1.5 text-xs transition ${groupsOnly ? "bg-[#d9fdd3] text-[#176b56] dark:bg-[#005c4b] dark:text-[#d9fdd3]" : "bg-[#f0f2f5] text-[#54656f] hover:bg-[#e9edef] dark:bg-[#2a3942] dark:text-[#aebac1] dark:hover:bg-[#35464f]"}`}
              >
                Grupos
              </button>
              <div className="ml-auto flex items-center gap-1.5 text-[11px] text-[#667781] dark:text-[#8696a0]">
                {isConnected ? (
                  <Wifi className="h-3.5 w-3.5 text-[#00a884]" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5 text-[#d97706]" />
                )}
                {connectionLabel(status)}
              </div>
            </div>
          </div>

          {!archivedView && (
            <button
              type="button"
              onClick={() => {
                setArchivedView(true);
                setGroupsOnly(false);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition border border-transparent hover:border-[#e9edef] dark:hover:border-[#2a3942] hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
            >
              <div className="flex items-center gap-2">
                <Archive className="h-4 w-4 shrink-0 text-[#54656f] dark:text-[#aebac1]" />
                <span className="font-medium text-[#111b21] dark:text-[#e9edef]">
                  Arquivadas
                </span>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${archivedCount === 0 ? "text-[#667781] dark:text-[#8696a0]" : "bg-[#d9fdd3] text-[#176b56] dark:bg-[#005c4b] dark:text-[#d9fdd3]"}`}
              >
                {archivedCount}
              </span>
            </button>
          )}

          {!isConnected && (
            <div className="flex shrink-0 items-start gap-2 border-b border-[#e9edef] bg-[#fff7e6] px-4 py-2.5 text-xs text-[#7a5412] dark:border-[#2a3942] dark:bg-[#3b3322] dark:text-[#f3d48a]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  Sessão {connectionLabel(status).toLocaleLowerCase("pt-BR")}
                </p>
                {statusQuery.data?.lastError && (
                  <p className="mt-0.5 line-clamp-2 opacity-80">
                    {statusQuery.data.lastError}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLocation("/configuracoes?tab=whatsapp")}
                className="shrink-0 font-semibold underline underline-offset-2"
              >
                Ver
              </button>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {archivedView && (
              <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2 border-b border-[#e9edef] dark:border-[#2a3942]">
                <button
                  type="button"
                  onClick={() => setArchivedView(false)}
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-[#54656f] dark:text-[#aebac1] hover:bg-[#e9edef] dark:hover:bg-[#2a3942]"
                  aria-label="Voltar às conversas"
                  title="Voltar às conversas"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span className="font-medium">Conversas</span>
                </button>
                <span className="text-[15px] font-semibold text-[#111b21] dark:text-[#e9edef]">
                  Arquivadas
                </span>
              </div>
            )}
            {messagesQuery.isLoading && !messagesQuery.data ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#667781] dark:text-[#8696a0]">
                <LoaderCircle className="h-4 w-4 animate-spin" />
                Carregando conversas…
              </div>
            ) : messagesQuery.isError && !messages.length ? (
              <div className="m-4 rounded-lg bg-[#fff0f0] p-4 text-sm text-[#a33d3d] dark:bg-[#402b2b] dark:text-[#ffb4ab]">
                Não foi possível obter o histórico agora. O sistema continuará
                tentando sincronizar automaticamente.
              </div>
            ) : filteredConversations.length ? (
              filteredConversations.map(conversation => {
                const last = conversation.lastMessage;
                const selected = selectedPhone === conversation.phone;
                const isPinned = conversation.isPinned;
                const isMuted = conversation.isMuted;
                const menuOpen = openMenuPhone === conversation.phone;
                return (
                  <div
                    key={conversation.phone}
                    role="button"
                    tabIndex={0}
                    data-wa-conversation-menu
                    onClick={() => {
                      setOpenMenuPhone(null);
                      openConversation(conversation.phone);
                    }}
                    onKeyDown={event => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setOpenMenuPhone(null);
                        openConversation(conversation.phone);
                      }
                    }}
                    className={`relative flex w-full items-center gap-3 px-3 text-left transition hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942] ${selected ? "bg-[#f0f2f5] dark:bg-[#2a3942]" : "bg-white dark:bg-[#202c33]"}`}
                  >
                    <WhatsAppAvatar
                      name={conversation.name}
                      photoUrl={
                        profilePhotosById.get(conversation.phone)?.photoUrl
                      }
                      className="my-2 h-[49px] w-[49px] text-sm"
                    />
                    <div className="min-w-0 flex-1 border-b border-[#e9edef] py-[13px] dark:border-[#2a3942]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[15px] font-normal text-[#111b21] dark:text-[#e9edef]">
                          {conversation.name}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {last && (
                            <span
                              className={`shrink-0 text-[11px] ${
                                conversation.unreadCount && !isMuted
                                  ? "text-[#00a884]"
                                  : "text-[#667781] dark:text-[#8696a0]"
                              }`}
                            >
                              {formatConversationTime(last.createdAt)}
                            </span>
                          )}
                          {isPinned && (
                            <Pin
                              className="h-3.5 w-3.5 shrink-0 text-[#00a884] dark:text-[#8dd9c5]"
                              aria-label="Conversa fixada"
                            />
                          )}
                          {isMuted && (
                            <VolumeX
                              className="h-3.5 w-3.5 shrink-0 text-[#667781] dark:text-[#8696a0]"
                              aria-label="Conversa silenciada"
                            />
                          )}
                        </div>
                      </div>
                      <div className="mt-1 flex min-w-0 items-center gap-1.5">
                        {last?.direction === "outbound" && (
                          <CheckCheck className="h-4 w-4 shrink-0 text-[#53bdeb]" />
                        )}
                        <span
                          className={`min-w-0 flex-1 truncate text-[13px] ${conversation.unreadCount ? "font-medium text-[#111b21] dark:text-[#e9edef]" : "text-[#667781] dark:text-[#8696a0]"}`}
                        >
                          {last
                            ? `${last.direction === "outbound" ? "Você: " : ""}${
                                last.mediaType === "image"
                                  ? `📷 ${last.content === "[Imagem]" ? "Imagem" : last.content}`
                                  : last.mediaType === "link_preview"
                                    ? `🔗 ${last.content}`
                                    : last.mediaType === "sticker"
                                      ? "Figurinha"
                                      : last.mediaType === "audio"
                                        ? "🎵 Áudio"
                                        : last.mediaType === "video"
                                          ? `🎬 ${last.content === "[Vídeo]" ? "Vídeo" : last.content}`
                                          : last.mediaType === "document"
                                            ? `📄 ${last.mediaOriginalName || last.content}`
                                            : last.content
                              }`
                            : "Nova conversa"}
                        </span>
                        {conversation.unreadCount > 0 && (
                          <span
                            className={`flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${
                              isMuted
                                ? "bg-[#e9edef] text-[#667781] dark:bg-[#2a3942] dark:text-[#8696a0]"
                                : "bg-[#00a884] text-white"
                            }`}
                          >
                            {conversation.unreadCount > 99
                              ? "99+"
                              : conversation.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-wa-conversation-menu
                      onClick={event => {
                        event.stopPropagation();
                        setOpenMenuPhone(
                          openMenuPhone === conversation.phone
                            ? null
                            : conversation.phone
                        );
                      }}
                      className="shrink-0 rounded-full p-1.5 text-[#54656f] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/10 transition"
                      aria-label="Mais opções"
                      aria-expanded={menuOpen}
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                    {menuOpen && (
                      <div className="absolute left-0 top-full mt-1.5 w-56 rounded-lg border border-[#e9edef] bg-white py-1.5 shadow-xl z-[60] dark:border-[#2a3942] dark:bg-[#233138]">
                        {isPinned ? (
                          <button
                            type="button"
                            onClick={() => {
                              toggleConversationFlag(
                                conversation.phone,
                                "pinned"
                              );
                              setOpenMenuPhone(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
                          >
                            <Pin className="h-4 w-4 shrink-0" />
                            Desfixar conversa
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              toggleConversationFlag(
                                conversation.phone,
                                "pinned"
                              );
                              setOpenMenuPhone(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
                          >
                            <Pin className="h-4 w-4 shrink-0" />
                            Fixar conversa
                          </button>
                        )}
                        {isMuted ? (
                          <button
                            type="button"
                            onClick={() => {
                              toggleConversationFlag(
                                conversation.phone,
                                "muted"
                              );
                              setOpenMenuPhone(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
                          >
                            <Volume2 className="h-4 w-4 shrink-0" />
                            Ativar som
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              toggleConversationFlag(
                                conversation.phone,
                                "muted"
                              );
                              setOpenMenuPhone(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
                          >
                            <VolumeX className="h-4 w-4 shrink-0" />
                            Silenciar conversa
                          </button>
                        )}
                        {conversation.isArchived ? (
                          <button
                            type="button"
                            onClick={() => {
                              toggleConversationFlag(
                                conversation.phone,
                                "archived"
                              );
                              setOpenMenuPhone(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
                          >
                            <Archive className="h-4 w-4 shrink-0" />
                            Desarquivar conversa
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              toggleConversationFlag(
                                conversation.phone,
                                "archived"
                              );
                              setOpenMenuPhone(null);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
                          >
                            <Archive className="h-4 w-4 shrink-0" />
                            Arquivar conversa
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="flex flex-col items-center px-8 py-14 text-center text-[#667781] dark:text-[#8696a0]">
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#2a3942]">
                  <MessageCircle className="h-6 w-6" />
                </div>
                <p className="text-sm font-medium text-[#3b4a54] dark:text-[#d1d7db]">
                  {unreadOnly
                    ? "Nenhuma conversa não lida"
                    : "Nenhuma conversa ainda"}
                </p>
                <p className="mt-1 text-xs leading-5">
                  Inicie uma conversa ou aguarde uma mensagem recebida.
                </p>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(true)}
                  className="mt-4 rounded-full bg-[#00a884] px-4 py-2 text-xs font-semibold text-white hover:bg-[#008f72]"
                >
                  Nova conversa
                </button>
              </div>
            )}
          </div>
        </aside>

        <section
          className={`min-h-0 min-w-0 flex-1 flex-col bg-[#efeae2] dark:bg-[#0b141a] ${mobileView === "chat" ? "flex" : "hidden lg:flex"}`}
          onDragOver={event => {
            if (event.dataTransfer?.types?.includes("Files")) {
              event.preventDefault();
            }
          }}
          onDrop={handleConversationDrop}
        >
          {selectedConversation ? (
            <>
              <header className="z-10 flex h-[60px] shrink-0 items-center gap-3 border-b border-[#e9edef] bg-[#f0f2f5] px-3 dark:border-[#2a3942] dark:bg-[#202c33] sm:px-5">
                <button
                  type="button"
                  onClick={closeConversation}
                  className="rounded-full p-2 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10 lg:hidden"
                  aria-label="Fechar conversa sem apagar o histórico"
                  title="Fechar conversa"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={openContactProfile}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1.5 py-1 text-left transition hover:bg-black/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00a884] dark:hover:bg-white/10"
                  aria-label="Ver perfil do contato ou grupo"
                  title="Ver perfil do contato"
                >
                  <WhatsAppAvatar
                    name={selectedConversation.name}
                    photoUrl={
                      profilePhotosById.get(selectedConversation.phone)
                        ?.photoUrl
                    }
                    className="h-10 w-10 text-sm"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-[#111b21] dark:text-[#e9edef]">
                      {selectedConversation.name}
                    </span>
                    <span className="block truncate text-xs text-[#667781] dark:text-[#8696a0]">
                      {isConnected
                        ? `WhatsApp · ${formatConversationAddress(
                            selectedConversation.phone,
                            profilePhotosById.get(selectedConversation.phone)
                              ?.isCommunity
                          )}`
                        : `${connectionLabel(status)} · ${formatConversationAddress(
                            selectedConversation.phone,
                            profilePhotosById.get(selectedConversation.phone)
                              ?.isCommunity
                          )}`}
                    </span>
                  </span>
                </button>
                {messageSearchOpen && (
                  <div className="hidden max-w-[250px] flex-1 items-center gap-2 rounded-lg bg-white px-2.5 dark:bg-[#2a3942] md:flex">
                    <Search className="h-4 w-4 shrink-0 text-[#667781] dark:text-[#8696a0]" />
                    <input
                      autoFocus
                      value={messageSearch}
                      onChange={event => setMessageSearch(event.target.value)}
                      placeholder="Pesquisar nesta conversa"
                      className="h-9 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-[#8696a0]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setMessageSearchOpen(false);
                        setMessageSearch("");
                      }}
                      aria-label="Fechar pesquisa"
                    >
                      <X className="h-4 w-4 text-[#667781]" />
                    </button>
                  </div>
                )}
                <div className="relative flex items-center gap-1 text-[#54656f] dark:text-[#aebac1]">
                  <button
                    type="button"
                    onClick={closeConversation}
                    className="rounded-full p-2.5 transition hover:bg-black/5 dark:hover:bg-white/10"
                    aria-label="Fechar conversa sem apagar o histórico"
                    title="Fechar conversa · histórico mantido"
                  >
                    <X className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMessageSearchOpen(value => !value)}
                    className="rounded-full p-2.5 transition hover:bg-black/5 dark:hover:bg-white/10"
                    aria-label="Pesquisar mensagens"
                    title="Pesquisar mensagens"
                  >
                    <Search className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      toast.info(
                        "Chamadas não estão disponíveis nesta integração de mensagens."
                      )
                    }
                    className="hidden rounded-full p-2.5 transition hover:bg-black/5 dark:hover:bg-white/10 sm:inline-flex"
                    aria-label="Chamada de voz"
                    title="Chamada de voz"
                  >
                    <Phone className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuOpen(value => !value)}
                    className="rounded-full p-2.5 transition hover:bg-black/5 dark:hover:bg-white/10"
                    aria-label="Mais opções"
                    title="Mais opções"
                  >
                    <MoreVertical className="h-5 w-5" />
                  </button>
                  {menuOpen && (
                    <div className="absolute right-0 top-12 z-30 w-56 rounded-lg border border-[#e9edef] bg-white py-1 shadow-xl dark:border-[#2a3942] dark:bg-[#233138]">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setLocation("/configuracoes?tab=whatsapp");
                        }}
                        className="w-full px-4 py-2.5 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
                      >
                        Configurações da sessão
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setLocation("/");
                        }}
                        className="w-full px-4 py-2.5 text-left text-sm hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
                      >
                        Voltar ao Dashboard
                      </button>
                    </div>
                  )}
                </div>
              </header>

              {!isConnected && (
                <div className="flex shrink-0 items-center justify-center gap-2 border-b border-[#e9edef] bg-[#fff7e6] px-3 py-2 text-center text-xs text-[#7a5412] dark:border-[#2a3942] dark:bg-[#3b3322] dark:text-[#f3d48a]">
                  <WifiOff className="h-4 w-4 shrink-0" />
                  <span>
                    O envio ficará disponível quando o WhatsApp estiver
                    conectado.
                  </span>
                  <button
                    type="button"
                    onClick={() => setLocation("/configuracoes?tab=whatsapp")}
                    className="font-semibold underline underline-offset-2"
                  >
                    Configurar
                  </button>
                </div>
              )}

              <div className="relative min-h-0 flex-1">
                <div
                  ref={messagesScrollRef}
                  onScroll={handleMessagesScroll}
                  className="h-full overflow-y-auto px-3 py-5 sm:px-8 sm:py-7"
                  style={{
                    backgroundImage:
                      "radial-gradient(circle, rgba(84,101,111,0.12) 0.8px, transparent 0.8px)",
                    backgroundSize: "20px 20px",
                  }}
                >
                  <div className="mx-auto flex min-h-full max-w-[1000px] flex-col justify-end gap-2">
                    {hasOlderMessages && !isLoadingOlder && (
                      <button
                        type="button"
                        onClick={() => void loadOlderMessages()}
                        className="mx-auto mb-2 rounded-full border border-border bg-card/90 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-sm hover:text-foreground"
                      >
                        Carregar mensagens anteriores
                      </button>
                    )}
                    {isLoadingOlder && (
                      <div className="flex items-center justify-center gap-2 py-2 text-xs text-[#667781] dark:text-[#8696a0]">
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                        Carregando mensagens anteriores…
                      </div>
                    )}
                    {selectedMessagesQuery.isLoading &&
                    !selectedThreadMessages.length ? (
                      <div className="my-auto flex items-center justify-center gap-2 py-12 text-sm text-[#667781] dark:text-[#8696a0]">
                        <LoaderCircle className="h-4 w-4 animate-spin" />
                        Carregando histórico da conversa…
                      </div>
                    ) : selectedMessagesQuery.isError &&
                      !selectedThreadMessages.length ? (
                      <div className="my-auto rounded-xl border border-amber-300 bg-amber-50 p-4 text-center text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
                        O histórico está temporariamente indisponível. A tela
                        continuará tentando sincronizar.
                      </div>
                    ) : visibleMessages.length ? (
                      visibleMessages.map((item, index) => {
                        const previous = visibleMessages[index - 1];
                        const day = formatDayLabel(item.createdAt);
                        const showDay =
                          !previous ||
                          formatDayLabel(previous.createdAt) !== day;
                        const outbound = item.direction === "outbound";
                        const isDeleted = Boolean(item.deletedAt);
                        const isSticker = item.mediaType === "sticker";
                        const isImage = item.mediaType === "image";
                        const isAudio = item.mediaType === "audio";
                        const isVideo = item.mediaType === "video";
                        const isDocument = item.mediaType === "document";
                        const isLinkPreview = item.mediaType === "link_preview";
                        const linkPreviewUrl = isLinkPreview
                          ? extractFirstHttpUrl(item.content)
                          : null;
                        const hasRenderableMedia =
                          Boolean(item.mediaFileName) &&
                          !failedMediaIds.has(item.id);
                        const mediaSrc = `/api/whatsapp/media/${item.id}`;
                        const isStickerRendered =
                          isSticker && hasRenderableMedia;
                        const documentDisplayName =
                          item.mediaOriginalName ||
                          (item.content !== "[Documento]"
                            ? item.content
                            : "Documento");
                        const documentSizeLabel = formatFileSize(
                          item.mediaSizeBytes
                        );
                        const showText =
                          !isSticker &&
                          !isAudio &&
                          !(
                            isImage &&
                            hasRenderableMedia &&
                            item.content === "[Imagem]"
                          ) &&
                          !(
                            isVideo &&
                            hasRenderableMedia &&
                            item.content === "[Vídeo]"
                          ) &&
                          !(
                            isDocument &&
                            (item.content === "[Documento]" ||
                              item.content === documentDisplayName)
                          );
                        const markMediaFailed = () => {
                          setFailedMediaIds(current => {
                            if (current.has(item.id)) return current;
                            const next = new Set(current);
                            next.add(item.id);
                            return next;
                          });
                        };
                        const reactionGroups = groupReactions(
                          parseReactions(item.reactions)
                        );
                        return (
                          <Fragment key={item.id}>
                            {showDay && (
                              <div className="my-4 flex justify-center">
                                <span className="rounded-lg bg-white/90 px-3 py-1.5 text-[10px] font-medium tracking-wide text-[#54656f] shadow-sm dark:bg-[#182229]/95 dark:text-[#aebac1]">
                                  {day}
                                </span>
                              </div>
                            )}
                            <div
                              className={`flex items-start gap-1.5 ${outbound ? "justify-end" : "justify-start"}`}
                            >
                              {outbound && !isDeleted && (
                                <button
                                  type="button"
                                  data-wa-message-menu-trigger
                                  onClick={event =>
                                    toggleMessageMenu(event, item.id)
                                  }
                                  className="mt-0.5 shrink-0 rounded-full p-1 text-[#54656f] opacity-60 transition hover:bg-black/5 hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00a884] dark:text-[#aebac1] dark:hover:bg-white/10"
                                  aria-label="Ações da mensagem"
                                  title="Ações da mensagem"
                                  aria-haspopup="menu"
                                  aria-expanded={
                                    messageMenu?.messageId === item.id
                                  }
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </button>
                              )}
                              <div
                                className={`flex max-w-[82%] flex-col sm:max-w-[72%] ${outbound ? "items-end" : "items-start"}`}
                              >
                                <article
                                  className={
                                    isStickerRendered
                                      ? "p-1"
                                      : `w-fit max-w-full rounded-lg px-3 py-2 shadow-[0_1px_1px_rgba(11,20,26,0.12)] ${outbound ? "rounded-tr-sm bg-[#00a884] text-[#062d24] dark:bg-[#005c4b] dark:text-[#e9edef]" : "rounded-tl-sm bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]"}`
                                  }
                                >
                                  {item.senderName && !outbound && (
                                    <p
                                      className={`mb-1 text-[11px] font-semibold text-[#008f72] dark:text-[#8dd9c5] ${
                                        isStickerRendered
                                          ? "inline-block rounded-md bg-white/90 px-2 py-0.5 shadow-sm dark:bg-[#202c33]/95"
                                          : ""
                                      }`}
                                    >
                                      {item.senderName}
                                    </p>
                                  )}
                                  {isDeleted ? (
                                    <div className="flex items-center gap-2 rounded-md border border-black/10 bg-black/5 px-2.5 py-1.5 text-[13px] italic opacity-80 dark:border-white/10 dark:bg-white/5">
                                      <Trash2 className="h-4 w-4 shrink-0" />
                                      <span>Mensagem apagada</span>
                                    </div>
                                  ) : (
                                    <>
                                      {item.replyToContent && (
                                        <div
                                          className={`mb-1.5 rounded-md border-l-[3px] px-2 py-1.5 text-[12px] ${
                                            outbound
                                              ? "border-[#062d24]/30 bg-black/10 dark:border-[#8dd9c5]/60 dark:bg-black/20"
                                              : "border-[#00a884] bg-black/[0.04] dark:bg-white/[0.06]"
                                          }`}
                                        >
                                          <p className="truncate text-[11px] font-semibold opacity-90">
                                            {item.replyToSenderName ||
                                              "Mensagem citada"}
                                          </p>
                                          <p className="line-clamp-2 break-words text-[12px] opacity-80">
                                            {item.replyToContent}
                                          </p>
                                        </div>
                                      )}
                                      {isSticker &&
                                        (hasRenderableMedia ? (
                                          <img
                                            src={mediaSrc}
                                            alt="Figurinha do WhatsApp"
                                            loading="lazy"
                                            onError={markMediaFailed}
                                            className="h-32 w-32 select-none object-contain drop-shadow-sm sm:h-36 sm:w-36"
                                          />
                                        ) : (
                                          <div className="flex items-center gap-2 rounded-md border border-black/10 bg-black/5 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5">
                                            <Sticker className="h-4 w-4 shrink-0" />
                                            <span>Figurinha indisponível</span>
                                          </div>
                                        ))}
                                      {isImage &&
                                        (hasRenderableMedia ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setLightboxImage({
                                                id: item.id,
                                                src: mediaSrc,
                                                caption:
                                                  item.content !== "[Imagem]"
                                                    ? item.content
                                                    : null,
                                                sender:
                                                  item.senderName ||
                                                  (outbound ? "Você" : null),
                                              })
                                            }
                                            className="block overflow-hidden rounded-md focus:outline-none focus:ring-2 focus:ring-[#00a884]"
                                            aria-label="Ampliar imagem"
                                          >
                                            <img
                                              src={mediaSrc}
                                              alt={
                                                item.content !== "[Imagem]"
                                                  ? item.content
                                                  : "Imagem do WhatsApp"
                                              }
                                              loading="lazy"
                                              onError={markMediaFailed}
                                              className="max-h-72 w-full max-w-[320px] rounded-md bg-black/5 object-cover transition hover:opacity-95 dark:bg-white/5"
                                            />
                                          </button>
                                        ) : (
                                          <div className="flex items-center gap-2 rounded-md border border-black/10 bg-black/5 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5">
                                            <ImageIcon className="h-4 w-4 shrink-0" />
                                            <span>Imagem indisponível</span>
                                          </div>
                                        ))}
                                      {isAudio &&
                                        (hasRenderableMedia ? (
                                          <div className="flex flex-col gap-1">
                                            <audio
                                              controls
                                              preload="metadata"
                                              src={mediaSrc}
                                              onError={markMediaFailed}
                                              className="h-10 w-64 max-w-full sm:w-72"
                                            />
                                          </div>
                                        ) : (
                                          <div className="flex items-center gap-2 rounded-md border border-black/10 bg-black/5 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5">
                                            <Music className="h-4 w-4 shrink-0" />
                                            <span>Áudio indisponível</span>
                                          </div>
                                        ))}
                                      {isVideo &&
                                        (hasRenderableMedia ? (
                                          <video
                                            controls
                                            preload="metadata"
                                            src={mediaSrc}
                                            onError={markMediaFailed}
                                            className="max-h-72 w-full max-w-[320px] rounded-md bg-black"
                                          />
                                        ) : (
                                          <div className="flex items-center gap-2 rounded-md border border-black/10 bg-black/5 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5">
                                            <Video className="h-4 w-4 shrink-0" />
                                            <span>Vídeo indisponível</span>
                                          </div>
                                        ))}
                                      {isDocument &&
                                        (hasRenderableMedia ? (
                                          <a
                                            href={`${mediaSrc}?download=1`}
                                            download={documentDisplayName}
                                            className={`flex items-center gap-3 rounded-md border px-3 py-2.5 transition ${
                                              outbound
                                                ? "border-black/10 bg-black/10 hover:bg-black/15 dark:border-white/15 dark:bg-black/20 dark:hover:bg-black/30"
                                                : "border-[#e9edef] bg-[#f7f8fa] hover:bg-[#eef1f4] dark:border-[#2a3942] dark:bg-[#182229] dark:hover:bg-[#1f2c34]"
                                            }`}
                                          >
                                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#00a884]/15 text-[#008f72] dark:text-[#8dd9c5]">
                                              <FileText className="h-5 w-5" />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                              <p className="truncate text-[13px] font-medium">
                                                {documentDisplayName}
                                              </p>
                                              <p className="text-[11px] opacity-75">
                                                {documentSizeLabel ||
                                                  "Documento"}
                                              </p>
                                            </div>
                                            <Download className="h-4 w-4 shrink-0 opacity-75" />
                                          </a>
                                        ) : (
                                          <div className="flex items-center gap-2 rounded-md border border-black/10 bg-black/5 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5">
                                            <FileText className="h-4 w-4 shrink-0" />
                                            <span>
                                              Documento indisponível (
                                              {documentDisplayName})
                                            </span>
                                          </div>
                                        ))}
                                      {isLinkPreview &&
                                        hasRenderableMedia &&
                                        (linkPreviewUrl ? (
                                          <a
                                            href={linkPreviewUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            title="Abrir link"
                                            className="mb-1.5 block w-fit overflow-hidden rounded-md focus:outline-none focus:ring-2 focus:ring-[#00a884]"
                                          >
                                            <img
                                              src={mediaSrc}
                                              alt="Prévia do link"
                                              loading="lazy"
                                              onError={markMediaFailed}
                                              className="max-h-56 w-full max-w-[320px] rounded-md bg-black/5 object-cover transition hover:opacity-95 dark:bg-white/5"
                                            />
                                          </a>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setLightboxImage({
                                                id: item.id,
                                                src: mediaSrc,
                                                caption: item.content,
                                                sender:
                                                  item.senderName ||
                                                  (outbound ? "Você" : null),
                                              })
                                            }
                                            className="mb-1.5 block w-fit overflow-hidden rounded-md focus:outline-none focus:ring-2 focus:ring-[#00a884]"
                                            aria-label="Ampliar prévia do link"
                                          >
                                            <img
                                              src={mediaSrc}
                                              alt="Prévia do link"
                                              loading="lazy"
                                              onError={markMediaFailed}
                                              className="max-h-56 w-full max-w-[320px] rounded-md bg-black/5 object-cover transition hover:opacity-95 dark:bg-white/5"
                                            />
                                          </button>
                                        ))}
                                      {showText && (
                                        <p
                                          className={`whitespace-pre-wrap break-words text-[14px] leading-[1.45] ${isImage || isVideo || isDocument || isLinkPreview ? "mt-1.5" : ""}`}
                                        >
                                          {item.content}
                                        </p>
                                      )}
                                    </>
                                  )}
                                  <div
                                    className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                                      isStickerRendered
                                        ? "ml-auto w-fit rounded-full bg-white/90 px-2 py-0.5 text-[#54656f] shadow-sm dark:bg-[#202c33]/95 dark:text-[#aebac1]"
                                        : outbound
                                          ? "text-[#35675b] dark:text-[#a9dacc]"
                                          : "text-[#667781] dark:text-[#8696a0]"
                                    }`}
                                  >
                                    <time
                                      dateTime={new Date(
                                        item.createdAt
                                      ).toISOString()}
                                    >
                                      {formatClock(item.createdAt)}
                                    </time>
                                    {outbound && (
                                      <MessageDelivery status={item.status} />
                                    )}
                                  </div>
                                  {item.failureReason && (
                                    <p className="mt-1 text-[10px] text-[#a33d3d] dark:text-[#ffb4ab]">
                                      Falha no envio: {item.failureReason}
                                    </p>
                                  )}
                                </article>
                                {!isDeleted && reactionGroups.length > 0 && (
                                  <div
                                    className={`relative z-10 -mt-2 flex flex-wrap items-center gap-1 px-2 ${outbound ? "justify-end" : "justify-start"}`}
                                  >
                                    {reactionGroups.map(group => (
                                      <span
                                        key={group.emoji}
                                        title={group.senders
                                          .map(formatReactionSender)
                                          .join(", ")}
                                        className="inline-flex items-center gap-1 rounded-full border border-black/5 bg-white px-1.5 py-0.5 text-xs leading-none shadow-sm dark:border-white/10 dark:bg-[#233138]"
                                      >
                                        <span>{group.emoji}</span>
                                        {group.senders.length > 1 && (
                                          <span className="text-[10px] font-medium text-[#54656f] dark:text-[#aebac1]">
                                            {group.senders.length}
                                          </span>
                                        )}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              {!outbound && !isDeleted && (
                                <button
                                  type="button"
                                  data-wa-message-menu-trigger
                                  onClick={event =>
                                    toggleMessageMenu(event, item.id)
                                  }
                                  className="mt-0.5 shrink-0 rounded-full p-1 text-[#54656f] opacity-60 transition hover:bg-black/5 hover:opacity-100 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00a884] dark:text-[#aebac1] dark:hover:bg-white/10"
                                  aria-label="Ações da mensagem"
                                  title="Ações da mensagem"
                                  aria-haspopup="menu"
                                  aria-expanded={
                                    messageMenu?.messageId === item.id
                                  }
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </Fragment>
                        );
                      })
                    ) : (
                      <div className="my-auto flex flex-col items-center justify-center py-12 text-center">
                        <div className="rounded-lg bg-[#fff7e6] px-4 py-2 text-[11px] leading-5 text-[#54656f] shadow-sm dark:bg-[#202c33] dark:text-[#aebac1]">
                          As mensagens desta conversa são protegidas. Envie
                          apenas conteúdo esperado pelo destinatário.
                        </div>
                        <div className="mt-8 flex h-16 w-16 items-center justify-center rounded-full bg-white/75 text-[#00a884] shadow-sm dark:bg-[#202c33]">
                          <MessageCircle className="h-8 w-8" />
                        </div>
                        <p className="mt-4 text-sm font-medium text-[#54656f] dark:text-[#aebac1]">
                          {messageSearch
                            ? "Nenhuma mensagem encontrada"
                            : "Esta conversa está pronta"}
                        </p>
                        {!messageSearch && (
                          <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
                            Envie uma mensagem para {selectedConversation.name}.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                {newMessagesAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      shouldStickToBottomRef.current = true;
                      setNewMessagesAvailable(false);
                      messagesScrollRef.current?.scrollTo({
                        top: messagesScrollRef.current.scrollHeight,
                        behavior: "smooth",
                      });
                    }}
                    className="absolute bottom-4 right-5 z-20 rounded-full bg-[#00a884] px-4 py-2 text-xs font-semibold text-white shadow-lg hover:bg-[#008f72]"
                  >
                    Novas mensagens · ir ao fim
                  </button>
                )}
              </div>

              {pendingAttachment && (
                <div className="z-10 flex shrink-0 items-center gap-3 border-t border-[#e9edef] bg-[#f7f8fa] px-3 py-2.5 dark:border-[#2a3942] dark:bg-[#182229] sm:px-5">
                  {pendingAttachment.kind === "image" &&
                  pendingAttachment.previewUrl ? (
                    <img
                      src={pendingAttachment.previewUrl}
                      alt={pendingAttachment.file.name}
                      className="h-14 w-14 shrink-0 rounded-md object-cover shadow-sm"
                    />
                  ) : pendingAttachment.kind === "audio" ? (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#00a884]/15 text-[#008f72] dark:text-[#8dd9c5]">
                      <Music className="h-5 w-5" />
                    </div>
                  ) : pendingAttachment.kind === "video" ? (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#00a884]/15 text-[#008f72] dark:text-[#8dd9c5]">
                      <Video className="h-5 w-5" />
                    </div>
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-[#00a884]/15 text-[#008f72] dark:text-[#8dd9c5]">
                      <FileText className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-[#111b21] dark:text-[#e9edef]">
                      {pendingAttachment.file.name}
                    </p>
                    <p className="text-[11px] text-[#667781] dark:text-[#8696a0]">
                      {pendingAttachment.kind === "image"
                        ? "Imagem"
                        : pendingAttachment.kind === "audio"
                          ? "Áudio"
                          : pendingAttachment.kind === "video"
                            ? "Vídeo"
                            : "Documento"}
                      {formatFileSize(pendingAttachment.file.size)
                        ? ` · ${formatFileSize(pendingAttachment.file.size)}`
                        : ""}
                    </p>
                    {pendingAttachment.kind === "audio" && (
                      <div className="mt-1 flex flex-wrap items-center gap-3">
                        {pendingAttachment.previewUrl && (
                          <audio
                            controls
                            src={pendingAttachment.previewUrl}
                            className="h-8 max-w-[240px]"
                          />
                        )}
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#54656f] dark:text-[#aebac1]">
                          <input
                            type="checkbox"
                            checked={pendingAttachment.ptt}
                            onChange={event =>
                              setPendingAttachment(current =>
                                current
                                  ? { ...current, ptt: event.target.checked }
                                  : null
                              )
                            }
                            className="accent-[#00a884]"
                          />
                          Enviar como mensagem de voz
                        </label>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={clearPendingAttachment}
                    disabled={isSending}
                    className="rounded-full p-1.5 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                    aria-label="Remover anexo"
                    title="Remover anexo"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {replyTarget && (
                <div className="z-10 flex shrink-0 items-start gap-3 border-t border-[#e9edef] bg-[#f0f2f5] px-3 py-2 dark:border-[#2a3942] dark:bg-[#202c33] sm:px-5">
                  <div className="min-w-0 flex-1 rounded-md border-l-[3px] border-[#00a884] bg-black/[0.04] px-2.5 py-1.5 dark:bg-white/[0.06]">
                    <p className="truncate text-[11px] font-semibold text-[#008f72] dark:text-[#8dd9c5]">
                      Respondendo a {replyTarget.senderName}
                    </p>
                    <p className="line-clamp-2 break-words text-xs text-[#54656f] dark:text-[#aebac1]">
                      {replyTarget.content || "[Mensagem]"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    className="rounded-full p-1.5 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                    aria-label="Cancelar resposta"
                    title="Cancelar resposta"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              <form
                onSubmit={submitMessage}
                className="z-10 flex shrink-0 items-end gap-2 border-t border-[#e9edef] bg-[#f0f2f5] px-2 py-2.5 dark:border-[#2a3942] dark:bg-[#202c33] sm:gap-3 sm:px-5 sm:py-3"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={event => {
                    const file = event.target.files?.[0];
                    if (file) {
                      selectAttachmentFile(file, pendingAttachModeRef.current);
                    }
                  }}
                />
                <div ref={attachContainerRef} className="relative mb-1">
                  <button
                    type="button"
                    disabled={!isConnected || isSending}
                    onClick={() => setAttachMenuOpen(value => !value)}
                    className="rounded-full p-2 text-[#54656f] hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#aebac1] dark:hover:bg-white/10"
                    aria-label="Anexar arquivo"
                    title="Anexar imagem, áudio ou documento"
                  >
                    <Paperclip className="h-5 w-5" />
                  </button>
                  {attachMenuOpen && (
                    <div className="absolute bottom-12 left-0 z-30 w-48 rounded-xl border border-[#e9edef] bg-white py-1.5 shadow-xl dark:border-[#2a3942] dark:bg-[#233138]">
                      <button
                        type="button"
                        onClick={() => openFilePicker("image")}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[#111b21] hover:bg-[#f5f6f6] dark:text-[#e9edef] dark:hover:bg-[#2a3942]"
                      >
                        <ImageIcon className="h-4 w-4 text-[#008f72]" />
                        Imagem
                      </button>
                      <button
                        type="button"
                        onClick={() => openFilePicker("audio")}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[#111b21] hover:bg-[#f5f6f6] dark:text-[#e9edef] dark:hover:bg-[#2a3942]"
                      >
                        <Music className="h-4 w-4 text-[#d97706]" />
                        Áudio
                      </button>
                      <button
                        type="button"
                        onClick={() => openFilePicker("document")}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[#111b21] hover:bg-[#f5f6f6] dark:text-[#e9edef] dark:hover:bg-[#2a3942]"
                      >
                        <FileText className="h-4 w-4 text-[#2563eb]" />
                        Documento
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextMessage = `${message}${message ? " " : ""}😊`;
                    setMessage(nextMessage);
                    if (selectedPhone)
                      messageDraftsRef.current.set(selectedPhone, nextMessage);
                  }}
                  className="mb-1 rounded-full p-2 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                  aria-label="Inserir emoji"
                  title="Inserir emoji"
                >
                  <Smile className="h-5 w-5" />
                </button>
                {isRecordingAudio && (
                  <div
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg bg-white px-4 text-sm text-[#54656f] dark:bg-[#2a3942] dark:text-[#aebac1]"
                    aria-live="polite"
                  >
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
                    <span>
                      Gravando {formatRecordingTime(recordingSeconds)}
                    </span>
                    <span className="hidden text-xs text-[#8696a0] sm:inline">
                      Clique no quadrado para finalizar
                    </span>
                  </div>
                )}
                <textarea
                  ref={messageInputRef}
                  value={message}
                  onChange={event => {
                    const nextMessage = event.target.value;
                    setMessage(nextMessage);
                    if (selectedPhone)
                      messageDraftsRef.current.set(selectedPhone, nextMessage);
                  }}
                  onKeyDown={handleComposerKeyDown}
                  onPaste={handleComposerPaste}
                  placeholder={
                    pendingAttachment
                      ? pendingAttachment.kind === "audio"
                        ? "Áudio pronto para envio (sem legenda)"
                        : "Adicione uma legenda (opcional)"
                      : "Digite uma mensagem"
                  }
                  aria-label="Mensagem"
                  rows={2}
                  maxLength={4000}
                  disabled={
                    !isConnected ||
                    isSending ||
                    isRecordingAudio ||
                    pendingAttachment?.kind === "audio"
                  }
                  className={`max-h-64 min-h-20 min-w-0 flex-1 resize-y rounded-lg border border-transparent bg-white px-4 py-3 text-[14px] leading-5 text-[#111b21] outline-none placeholder:text-[#667781] focus:border-[#00a884]/40 disabled:opacity-60 dark:bg-[#2a3942] dark:text-[#e9edef] dark:placeholder:text-[#8696a0] ${isRecordingAudio ? "hidden" : ""}`}
                />
                {isRecordingAudio && (
                  <button
                    type="button"
                    onClick={() => stopAudioRecording(true)}
                    className="mb-1 rounded-full p-2 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                    aria-label="Cancelar gravação"
                    title="Cancelar gravação"
                  >
                    <X className="h-5 w-5" />
                  </button>
                )}
                {!pendingAttachment && (
                  <button
                    type="button"
                    onClick={() =>
                      isRecordingAudio
                        ? stopAudioRecording()
                        : void startAudioRecording()
                    }
                    disabled={!isConnected || isSending}
                    className={`mb-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${isRecordingAudio ? "bg-red-500 text-white hover:bg-red-600" : "text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"}`}
                    aria-label={
                      isRecordingAudio ? "Finalizar gravação" : "Gravar áudio"
                    }
                    title={
                      isRecordingAudio ? "Finalizar gravação" : "Gravar áudio"
                    }
                  >
                    {isRecordingAudio ? (
                      <Square className="h-4 w-4 fill-current" />
                    ) : (
                      <Mic className="h-5 w-5" />
                    )}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={
                    !isConnected ||
                    isSending ||
                    isRecordingAudio ||
                    (!pendingAttachment && !message.trim())
                  }
                  className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white transition hover:bg-[#008f72] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#00a884]"
                  aria-label="Enviar mensagem"
                  title="Enviar mensagem"
                >
                  {isSending ? (
                    <LoaderCircle className="h-5 w-5 animate-spin" />
                  ) : pendingAttachment || message.trim() ? (
                    <Send className="h-[18px] w-[18px]" />
                  ) : (
                    <Clock3 className="h-[18px] w-[18px]" />
                  )}
                </button>
              </form>
            </>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center bg-[#f7f7f7] px-8 text-center dark:bg-[#111b21]">
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-[#e7f8f3] text-[#00a884] dark:bg-[#1d3833]">
                <MessageCircle className="h-12 w-12" strokeWidth={1.4} />
              </div>
              <h1 className="mt-6 text-2xl font-light text-[#41525d] dark:text-[#e9edef]">
                Atendimento pelo WhatsApp
              </h1>
              <p className="mt-2 max-w-md text-sm leading-6 text-[#667781] dark:text-[#8696a0]">
                Selecione uma conversa para ver o histórico ou inicie um novo
                atendimento.
              </p>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#00a884] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#008f72]"
              >
                <Plus className="h-4 w-4" /> Nova conversa
              </button>
            </div>
          )}
        </section>
      </div>

      {newChatOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-4"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) closeNewChat();
          }}
        >
          <form
            onSubmit={startConversation}
            className="flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#202c33]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-chat-title"
          >
            <div className="flex shrink-0 items-start justify-between gap-3">
              <div>
                <h2
                  id="new-chat-title"
                  className="text-lg font-semibold text-[#111b21] dark:text-[#e9edef]"
                >
                  Nova conversa
                </h2>
                <p className="mt-1 text-sm text-[#667781] dark:text-[#8696a0]">
                  Selecione um contato do WhatsApp ou digite um número com DDI.
                </p>
              </div>
              <button
                type="button"
                onClick={closeNewChat}
                className="rounded-full p-2 text-[#667781] hover:bg-[#f0f2f5] dark:hover:bg-[#2a3942]"
                aria-label="Fechar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="relative mt-4 shrink-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667781] dark:text-[#8696a0]" />
              <input
                id="new-chat-search"
                type="text"
                autoFocus
                value={newChatSearch}
                onChange={event => setNewChatSearch(event.target.value)}
                placeholder="Pesquisar contato ou digitar número"
                className="h-11 w-full rounded-lg border border-[#d1d7db] bg-[#f0f2f5] pl-9 pr-9 text-sm text-[#111b21] outline-none focus:border-[#00a884] dark:border-[#3b4a54] dark:bg-[#2a3942] dark:text-[#e9edef]"
              />
              {newChatSearch && (
                <button
                  type="button"
                  onClick={() => setNewChatSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-[#667781] transition hover:bg-black/5 dark:text-[#8696a0] dark:hover:bg-white/10"
                  aria-label="Limpar pesquisa"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {manualPhoneDigits && (
              <button
                type="button"
                onClick={() => openNewConversation(manualPhoneDigits)}
                className="mt-3 flex w-full items-center gap-3 rounded-lg border border-[#00a884]/40 bg-[#e7f8f3] px-3 py-2.5 text-left transition hover:bg-[#d9f4ec] dark:border-[#00a884]/50 dark:bg-[#1d3833] dark:hover:bg-[#22443d]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white">
                  <Plus className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-[#111b21] dark:text-[#e9edef]">
                    Abrir conversa com número
                  </span>
                  <span className="block truncate text-xs text-[#667781] dark:text-[#8696a0]">
                    {formatPhone(manualPhoneDigits)}
                  </span>
                </span>
              </button>
            )}
            <div className="mt-3 min-h-[140px] min-w-0 flex-1 overflow-y-auto rounded-lg border border-[#e9edef] dark:border-[#2a3942]">
              {contactsQuery.isLoading && !contacts.length ? (
                <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-[#667781] dark:text-[#8696a0]">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Carregando contatos do WhatsApp…
                </div>
              ) : contactsQuery.isError && !contacts.length ? (
                <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-sm text-[#667781] dark:text-[#8696a0]">
                  <span>
                    Não foi possível carregar os contatos do WhatsApp.
                  </span>
                  <button
                    type="button"
                    onClick={() => void contactsQuery.refetch()}
                    className="rounded-full border border-[#d1d7db] px-3 py-1.5 text-xs font-medium text-[#111b21] hover:bg-[#f0f2f5] dark:border-[#3b4a54] dark:text-[#e9edef] dark:hover:bg-[#2a3942]"
                  >
                    Tentar novamente
                  </button>
                </div>
              ) : filteredContacts.length ? (
                filteredContacts.map(contact => {
                  const contactName = getContactDisplayName(contact);
                  return (
                    <button
                      key={contact.phone}
                      type="button"
                      onClick={() => openNewConversation(contact.phone)}
                      className="flex w-full items-center gap-3 border-b border-[#f0f2f5] px-3 py-2.5 text-left transition last:border-b-0 hover:bg-[#f5f6f6] dark:border-[#2a3942] dark:hover:bg-[#2a3942]"
                    >
                      <WhatsAppAvatar
                        name={contactName}
                        photoUrl={
                          profilePhotosById.get(contact.phone)?.photoUrl
                        }
                        toneKey={contact.phone}
                        className="h-10 w-10 text-xs"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-[#111b21] dark:text-[#e9edef]">
                          {contactName}
                        </span>
                        <span className="block truncate text-xs text-[#667781] dark:text-[#8696a0]">
                          {contact.username
                            ? `@${contact.username.replace(/^@/, "")} · `
                            : ""}
                          {formatPhone(contact.phone)}
                        </span>
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className="px-4 py-8 text-center text-sm text-[#667781] dark:text-[#8696a0]">
                  {newChatSearch.trim()
                    ? "Nenhum contato encontrado."
                    : "Nenhum contato do WhatsApp disponível."}
                </div>
              )}
            </div>
            <p className="mt-3 shrink-0 text-[11px] text-[#667781] dark:text-[#8696a0]">
              {contactsQuery.isFetching && contacts.length > 0
                ? "Atualizando contatos do WhatsApp…"
                : contacts.length > 0
                  ? `${contacts.length} contatos sincronizados com o WhatsApp.`
                  : "Os contatos são sincronizados automaticamente com o WhatsApp conectado."}
            </p>
          </form>
        </div>
      )}

      {messageMenu &&
        (() => {
          const item = selectedThreadMessages.find(
            message => message.id === messageMenu.messageId
          );
          if (!item) return null;
          const myReaction =
            parseReactions(item.reactions).find(
              reaction => reaction.senderId === "me"
            )?.emoji ?? null;
          return (
            <MessageActionsMenu
              messageId={item.id}
              style={{
                left: messageMenu.left,
                top: messageMenu.top ?? undefined,
                bottom: messageMenu.bottom ?? undefined,
              }}
              isAdmin={isAdmin}
              isConnected={isConnected}
              hasWaId={Boolean(item.waMessageId)}
              myReaction={myReaction}
              isReacting={
                sendReaction.isPending &&
                sendReaction.variables?.messageId === item.id
              }
              isDeleting={
                deleteMessage.isPending &&
                deleteMessage.variables?.messageId === item.id
              }
              isFromMe={item.direction === "outbound"}
              senderPhone={
                item.direction === "inbound"
                  ? item.conversationId
                  : null
              }
              onReply={() => startReply(item)}
              onReaction={emoji =>
                sendReaction.mutate({ messageId: item.id, emoji })
              }
              onDelete={() => deleteMessage.mutate({ messageId: item.id })}
              onGoToContact={() => {
                if (item.direction === "inbound" && item.conversationId) {
                  openConversation(item.conversationId);
                  setMessageMenu(null);
                } else {
                  toast.error(
                    "Não foi possível abrir o contato desta mensagem"
                  );
                }
              }}
            />
          );
        })()}

      {profileOpen && selectedConversation && (
        <div
          className="fixed inset-0 z-[80] flex justify-end bg-black/45"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setProfileOpen(false);
          }}
        >
          <aside
            className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-[#202c33]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wa-profile-title"
          >
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#e9edef] px-5 py-4 dark:border-[#2a3942]">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#008f72] dark:text-[#8dd9c5]">
                  Informações
                </p>
                <h2
                  id="wa-profile-title"
                  className="truncate text-lg font-semibold text-[#111b21] dark:text-[#e9edef]"
                >
                  {profileQuery.data?.group?.isCommunity ||
                  (selectedPhone &&
                    profilePhotosById.get(selectedPhone)?.isCommunity)
                    ? "Perfil da comunidade"
                    : profileQuery.data?.isGroup
                      ? "Perfil do grupo"
                      : "Perfil do contato"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setProfileOpen(false)}
                className="rounded-full p-2 text-[#54656f] transition hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                aria-label="Fechar perfil"
                title="Fechar perfil"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
              {profileQuery.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#667781] dark:text-[#8696a0]">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Carregando perfil…
                </div>
              ) : profileQuery.isError ? (
                <div className="flex flex-col items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-8 text-center text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200">
                  <AlertCircle className="h-6 w-6" />
                  <p>
                    {profileQuery.error?.message ||
                      "Não foi possível consultar o perfil agora."}
                  </p>
                  <button
                    type="button"
                    onClick={() => void profileQuery.refetch()}
                    className="inline-flex items-center gap-2 rounded-full border border-current px-3 py-1.5 text-xs font-semibold transition hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Tentar novamente
                  </button>
                </div>
              ) : profileQuery.data ? (
                (() => {
                  const profile = profileQuery.data;
                  const displayName =
                    profile.name?.trim() || selectedConversation.name;
                  const isCommunity = Boolean(
                    profile.group?.isCommunity ??
                      profilePhotosById.get(profile.conversationId)?.isCommunity
                  );
                  const cachedPhotoUrl =
                    profilePhotosById.get(profile.conversationId)?.photoUrl ??
                    null;
                  const photoUrl =
                    (profile.photoUrl || cachedPhotoUrl) && !profilePhotoFailed
                      ? profile.photoUrl || cachedPhotoUrl
                      : null;
                  const openProfilePhoto = () => {
                    if (!photoUrl) return;
                    setLightboxImage({
                      id: `perfil-${profile.conversationId}`,
                      src: photoUrl,
                      caption: displayName,
                      sender: profile.isGroup
                        ? isCommunity
                          ? "Foto da comunidade"
                          : "Foto do grupo"
                        : "Foto do contato",
                    });
                  };
                  return (
                    <>
                      <div className="flex flex-col items-center text-center">
                        {photoUrl ? (
                          <button
                            type="button"
                            onClick={openProfilePhoto}
                            className="group relative h-28 w-28 overflow-hidden rounded-full shadow-inner focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00a884]"
                            aria-label="Visualizar foto em tela cheia"
                            title="Visualizar foto em tela cheia"
                          >
                            <img
                              src={photoUrl}
                              alt={`Foto de ${displayName}`}
                              onError={() => setProfilePhotoFailed(true)}
                              className="h-full w-full bg-[#e9edef] object-cover dark:bg-[#2a3942]"
                            />
                            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/50 text-[11px] font-medium text-white opacity-0 transition group-hover:opacity-100">
                              <ImageIcon className="h-5 w-5" />
                              Ver foto
                            </span>
                          </button>
                        ) : (
                          <div
                            className={`flex h-28 w-28 flex-col items-center justify-center rounded-full ${avatarTone(displayName)}`}
                          >
                            <span className="text-2xl font-semibold">
                              {getInitials(displayName)}
                            </span>
                            <span className="mt-1 px-2 text-[10px] opacity-80">
                              Sem foto
                            </span>
                          </div>
                        )}
                        {photoUrl && (
                          <button
                            type="button"
                            onClick={openProfilePhoto}
                            className="mt-2 text-xs font-medium text-[#008f72] hover:underline dark:text-[#8dd9c5]"
                          >
                            Visualizar foto em tela cheia
                          </button>
                        )}
                        <h3 className="mt-4 break-words text-lg font-semibold text-[#111b21] dark:text-[#e9edef]">
                          {displayName}
                        </h3>
                        <p className="mt-0.5 break-all text-xs text-[#667781] dark:text-[#8696a0]">
                          {profile.isGroup
                            ? isCommunity
                              ? "Comunidade do WhatsApp"
                              : "Grupo do WhatsApp"
                            : formatPhone(
                                profile.phone ?? selectedConversation.phone
                              )}
                        </p>
                        {!profile.connected && (
                          <p className="mt-3 rounded-lg bg-[#fff7e6] px-3 py-2 text-[11px] leading-5 text-[#7a5412] dark:bg-[#3b3322] dark:text-[#f3d48a]">
                            O WhatsApp está desconectado. Algumas informações do
                            perfil podem não estar disponíveis.
                          </p>
                        )}
                      </div>

                      <div className="mt-6 space-y-3">
                        {profile.isGroup && profile.group ? (
                          <>
                            <ProfileInfoRow
                              label={
                                isCommunity
                                  ? "Nome da comunidade"
                                  : "Nome do grupo"
                              }
                            >
                              {profile.group.subject || displayName}
                            </ProfileInfoRow>
                            <ProfileInfoRow
                              label={
                                isCommunity
                                  ? "Identificador da comunidade"
                                  : "Identificador do grupo"
                              }
                            >
                              <span className="break-all font-mono text-[11px]">
                                {profile.jid}
                              </span>
                            </ProfileInfoRow>
                            <ProfileInfoRow label="Descrição">
                              {profile.group.description ||
                                profile.statusMessage ||
                                "Sem descrição disponível"}
                            </ProfileInfoRow>
                            <ProfileInfoRow label="Participantes">
                              {profile.group.participantsCount != null
                                ? `${profile.group.participantsCount} participante${
                                    profile.group.participantsCount === 1
                                      ? ""
                                      : "s"
                                  }`
                                : "Indisponível"}
                            </ProfileInfoRow>
                            {profile.group.owner && (
                              <ProfileInfoRow label="Criador">
                                <span className="break-all">
                                  {profile.group.owner}
                                </span>
                              </ProfileInfoRow>
                            )}
                            {profile.group.createdAt && (
                              <ProfileInfoRow label="Criado em">
                                {new Date(
                                  profile.group.createdAt
                                ).toLocaleDateString("pt-BR")}
                              </ProfileInfoRow>
                            )}
                            {(profile.group.announce ||
                              profile.group.restrict ||
                              profile.group.isCommunity) && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {profile.group.isCommunity && (
                                  <span className="rounded-full bg-[#e7f8f3] px-2.5 py-1 text-[11px] font-medium text-[#176b56] dark:bg-[#1d3833] dark:text-[#8dd9c5]">
                                    Comunidade
                                  </span>
                                )}
                                {profile.group.announce && (
                                  <span className="rounded-full bg-[#e7f8f3] px-2.5 py-1 text-[11px] font-medium text-[#176b56] dark:bg-[#1d3833] dark:text-[#8dd9c5]">
                                    Somente admins enviam mensagens
                                  </span>
                                )}
                                {profile.group.restrict && (
                                  <span className="rounded-full bg-[#e7f8f3] px-2.5 py-1 text-[11px] font-medium text-[#176b56] dark:bg-[#1d3833] dark:text-[#8dd9c5]">
                                    Somente admins editam o grupo
                                  </span>
                                )}
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            <ProfileInfoRow label="Recado">
                              {profile.statusMessage ||
                                (profile.connected
                                  ? "Sem recado disponível"
                                  : "Indisponível sem conexão")}
                            </ProfileInfoRow>
                            <ProfileInfoRow label="Número">
                              {formatPhone(
                                profile.phone ?? selectedConversation.phone
                              )}
                            </ProfileInfoRow>
                            <ProfileInfoRow label="JID">
                              <span className="break-all font-mono text-[11px]">
                                {profile.jid}
                              </span>
                            </ProfileInfoRow>
                            {profile.username && (
                              <ProfileInfoRow label="Usuário">
                                @{profile.username.replace(/^@/, "")}
                              </ProfileInfoRow>
                            )}
                            {profile.notify &&
                              profile.notify.trim() !== displayName && (
                                <ProfileInfoRow label="Nome no WhatsApp">
                                  {profile.notify}
                                </ProfileInfoRow>
                              )}
                          </>
                        )}
                      </div>
                      {profile.group?.participants &&
                        profile.group.participants.length > 0 && (
                          <div className="mt-4">
                            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#667781] dark:text-[#8696a0]">
                              Participantes ({profile.group.participants.length}
                              )
                            </p>
                            <div className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-[#e9edef] p-1 dark:border-[#2a3942]">
                              {profile.group.participants.map(participant => {
                                const participantName =
                                  participant.name ||
                                  participant.notify ||
                                  (participant.phone
                                    ? formatPhone(participant.phone)
                                    : "Participante");
                                const canOpen = Boolean(participant.phone);
                                return (
                                  <button
                                    key={participant.jid}
                                    type="button"
                                    disabled={!canOpen}
                                    onClick={() => {
                                      const phone = participant.phone;
                                      if (!phone) return;
                                      setConversationNameOverrides(prev => ({
                                        ...prev,
                                        [phone]: participantName,
                                      }));
                                      setProfileOpen(false);
                                      openConversation(phone);
                                    }}
                                    className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition hover:bg-[#f5f6f6] disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-[#2a3942]"
                                    title={
                                      canOpen
                                        ? "Iniciar conversa com este participante"
                                        : "Sem número de telefone disponível"
                                    }
                                  >
                                    <WhatsAppAvatar
                                      name={participantName}
                                      photoUrl={
                                        participant.phone
                                          ? profilePhotosById.get(
                                              participant.phone
                                            )?.photoUrl
                                          : undefined
                                      }
                                      toneKey={participant.jid}
                                      className="h-9 w-9 text-xs"
                                    />
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate text-[13px] font-medium text-[#111b21] dark:text-[#e9edef]">
                                        {participantName}
                                      </span>
                                      {participant.phone && (
                                        <span className="block truncate text-[11px] text-[#667781] dark:text-[#8696a0]">
                                          {formatPhone(participant.phone)}
                                        </span>
                                      )}
                                    </span>
                                    {(participant.isSuperAdmin ||
                                      participant.isAdmin) && (
                                      <span className="shrink-0 rounded-full bg-[#e7f8f3] px-2 py-0.5 text-[10px] font-medium text-[#176b56] dark:bg-[#1d3833] dark:text-[#8dd9c5]">
                                        Admin
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                    </>
                  );
                })()
              ) : null}
            </div>
            <footer className="shrink-0 border-t border-[#e9edef] p-4 dark:border-[#2a3942]">
              <button
                type="button"
                onClick={replyToContact}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#00a884] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#008f72] disabled:cursor-not-allowed disabled:opacity-60"
                disabled={!isConnected}
                title={
                  isConnected
                    ? "Focar o campo de mensagem para responder"
                    : "Conecte o WhatsApp para responder"
                }
              >
                <Reply className="h-4 w-4" />
                Responder contato
              </button>
            </footer>
          </aside>
        </div>
      )}

      {lightboxImage && (
        <div
          className="fixed inset-0 z-[90] flex flex-col items-center justify-between bg-black/85 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Visualização da imagem"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setLightboxImage(null);
          }}
        >
          <div className="flex w-full max-w-5xl items-center justify-between gap-3 text-white">
            <div className="min-w-0">
              {lightboxImage.sender && (
                <p className="truncate text-sm font-medium">
                  {lightboxImage.sender}
                </p>
              )}
              {lightboxImage.caption && (
                <p className="truncate text-xs text-white/75">
                  {lightboxImage.caption}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <a
                href={lightboxImage.src}
                download={
                  typeof lightboxImage.id === "number"
                    ? `whatsapp-imagem-${lightboxImage.id}`
                    : "whatsapp-perfil"
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/25"
              >
                <Download className="h-4 w-4" />
                Baixar
              </a>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="rounded-full bg-white/15 p-2 text-white transition hover:bg-white/25"
                aria-label="Fechar visualização"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div
            className="flex min-h-0 flex-1 items-center justify-center py-4"
            onMouseDown={event => {
              if (event.target === event.currentTarget) setLightboxImage(null);
            }}
          >
            <img
              src={lightboxImage.src}
              alt={lightboxImage.caption || "Imagem do WhatsApp"}
              className="max-h-[82vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function ProfileInfoRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-[#e9edef] bg-[#f7f8fa] px-3 py-2 dark:border-[#2a3942] dark:bg-[#182229]">
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#667781] dark:text-[#8696a0]">
        {label}
      </p>
      <div className="mt-0.5 break-words text-sm text-[#111b21] dark:text-[#e9edef]">
        {children}
      </div>
    </div>
  );
}

function MessageActionsMenu({
  messageId,
  style,
  isAdmin,
  isConnected,
  hasWaId,
  myReaction,
  isReacting,
  isDeleting,
  isFromMe,
  senderPhone,
  onReply,
  onReaction,
  onDelete,
  onGoToContact,
}: {
  messageId: number;
  style: CSSProperties;
  isAdmin: boolean;
  isConnected: boolean;
  hasWaId: boolean;
  myReaction: string | null;
  isReacting: boolean;
  isDeleting: boolean;
  isFromMe: boolean;
  senderPhone: string | null;
  onReply: () => void;
  onReaction: (emoji: string) => void;
  onDelete: () => void;
  onGoToContact: () => void;
}) {
  const [view, setView] = useState<"menu" | "reaction" | "confirm-delete">(
    "menu"
  );
  const [customReaction, setCustomReaction] = useState("");
  const canSend = isConnected && hasWaId;

  const submitCustomReaction = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const emoji = [...customReaction.trim()].slice(0, 8).join("");
    if (!emoji) {
      toast.error("Escolha ou digite um emoji para reagir");
      return;
    }
    onReaction(emoji);
  };

  return (
    <div
      data-wa-message-menu
      role="menu"
      aria-label={`Ações da mensagem ${messageId}`}
      style={style}
      className="fixed z-[95] w-64 overflow-hidden rounded-xl border border-[#e9edef] bg-white p-1.5 text-left shadow-2xl dark:border-[#2a3942] dark:bg-[#233138]"
    >
      {view === "reaction" ? (
        <div className="p-1">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#111b21] dark:text-[#e9edef]">
              Escolher reação
            </p>
            <button
              type="button"
              onClick={() => {
                setView("menu");
                setCustomReaction("");
              }}
              disabled={isReacting}
              className="rounded-full p-1 text-[#54656f] transition hover:bg-black/5 disabled:opacity-50 dark:text-[#aebac1] dark:hover:bg-white/10"
              aria-label="Voltar"
              title="Voltar"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-6 gap-1">
            {QUICK_REACTIONS.map(emoji => (
              <button
                key={emoji}
                type="button"
                onClick={() => onReaction(emoji)}
                disabled={!canSend || isReacting}
                className="flex h-9 items-center justify-center rounded-lg text-lg transition hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/10"
                aria-label={`Reagir com ${emoji}`}
                title={`Reagir com ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
          {myReaction && (
            <button
              type="button"
              onClick={() => onReaction("")}
              disabled={!canSend || isReacting}
              className="mt-2 w-full rounded-lg border border-[#e9edef] px-2.5 py-2 text-left text-xs text-[#54656f] transition hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#2a3942] dark:text-[#aebac1] dark:hover:bg-white/10"
            >
              Remover minha reação ({myReaction})
            </button>
          )}
          <form
            onSubmit={submitCustomReaction}
            className="mt-2 flex items-center gap-1.5"
          >
            <input
              type="text"
              value={customReaction}
              onChange={event => setCustomReaction(event.target.value)}
              placeholder="Outro emoji"
              aria-label="Outro emoji"
              maxLength={16}
              disabled={!canSend || isReacting}
              className="h-8 min-w-0 flex-1 rounded-lg border border-[#d1d7db] bg-white px-2 text-sm text-[#111b21] outline-none placeholder:text-[#8696a0] focus:border-[#00a884] disabled:opacity-50 dark:border-[#3b4a54] dark:bg-[#2a3942] dark:text-[#e9edef]"
            />
            <button
              type="submit"
              disabled={!canSend || isReacting || !customReaction.trim()}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg bg-[#00a884] px-2.5 text-xs font-semibold text-white transition hover:bg-[#008f72] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isReacting ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                "Enviar"
              )}
            </button>
          </form>
          {!canSend && (
            <p className="mt-2 text-[11px] leading-4 text-[#667781] dark:text-[#8696a0]">
              {!hasWaId
                ? "Aguarde a confirmação do envio para reagir."
                : "Conecte o WhatsApp para reagir."}
            </p>
          )}
        </div>
      ) : view === "confirm-delete" ? (
        <div className="p-2">
          <p className="text-sm font-semibold text-[#111b21] dark:text-[#e9edef]">
            Apagar para todos?
          </p>
          <p className="mt-1 text-xs leading-5 text-[#667781] dark:text-[#8696a0]">
            A mensagem será removida para todos no WhatsApp e substituída por
            “Mensagem apagada” neste histórico. O WhatsApp pode recusar se o
            prazo de exclusão tiver expirado.
          </p>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setView("menu")}
              disabled={isDeleting}
              className="rounded-lg border border-[#d1d7db] px-3 py-1.5 text-xs font-medium text-[#111b21] transition hover:bg-black/5 disabled:opacity-50 dark:border-[#3b4a54] dark:text-[#e9edef] dark:hover:bg-white/10"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onDelete}
              disabled={!canSend || isDeleting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isDeleting && (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              )}
              Apagar
            </button>
          </div>
        </div>
      ) : (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={onReply}
            disabled={!hasWaId}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-[#111b21] transition hover:bg-[#f5f6f6] disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#e9edef] dark:hover:bg-[#2a3942]"
          >
            <Reply className="h-4 w-4 text-[#54656f] dark:text-[#aebac1]" />
            Responder
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => setView("reaction")}
            disabled={!canSend}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-[#111b21] transition hover:bg-[#f5f6f6] disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#e9edef] dark:hover:bg-[#2a3942]"
          >
            <Smile className="h-4 w-4 text-[#d97706]" />
            Reagir
          </button>
          {!isFromMe && senderPhone && (
            <button
              type="button"
              role="menuitem"
              onClick={onGoToContact}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-[#111b21] transition hover:bg-[#f5f6f6] dark:text-[#e9edef] dark:hover:bg-[#2a3942]"
            >
              <User className="h-4 w-4 text-[#00a884]" />
              Ir para contato
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              role="menuitem"
              onClick={() => setView("confirm-delete")}
              disabled={!canSend || isDeleting}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/30"
            >
              <Trash2 className="h-4 w-4" />
              Apagar para todos
            </button>
          )}
          {!hasWaId && (
            <p className="px-2.5 pb-1 pt-1 text-[11px] leading-4 text-[#667781] dark:text-[#8696a0]">
              Aguarde a confirmação do envio para usar as ações.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function MessageDelivery({ status }: { status: string }) {
  if (status === "pending") return <Clock3 className="h-3.5 w-3.5" />;
  if (status === "failed")
    return <AlertCircle className="h-3.5 w-3.5 text-[#b42318]" />;
  if (status === "delivered" || status === "read") {
    return <CheckCheck className="h-3.5 w-3.5 text-[#53bdeb]" />;
  }
  return <Check className="h-3.5 w-3.5" />;
}
