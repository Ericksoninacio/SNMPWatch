import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { trpc } from "@/lib/trpc";
import { useTheme } from "@/contexts/ThemeContext";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock3,
  LayoutDashboard,
  LoaderCircle,
  MessageCircle,
  MoreVertical,
  Paperclip,
  Phone,
  Plus,
  Search,
  Send,
  Settings2,
  Smile,
  Sun,
  Moon,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  Fragment,
  FormEvent,
  KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

type ConnectionStatus =
  | "disabled"
  | "connecting"
  | "awaiting_qr"
  | "connected"
  | "logged_out"
  | "attention_required"
  | "reconnecting";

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

  if (loading) {
    return (
      <div className="grid h-dvh place-items-center bg-[#f0f2f5] text-[#54656f] dark:bg-[#111b21] dark:text-[#aebac1]">
        <div className="flex items-center gap-3 text-sm">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          Carregando conversas…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <DashboardLayout>
        <div className="min-h-[70vh]" />
      </DashboardLayout>
    );
  }

  return <WhatsAppInbox userId={user.id} userName={user.name || "Operador"} />;
}

function WhatsAppInbox({
  userId,
  userName,
}: {
  userId: number;
  userName: string;
}) {
  const [, setLocation] = useLocation();
  const { resolvedTheme, toggleTheme } = useTheme();
  const statusQuery = trpc.whatsapp.getStatus.useQuery(undefined, {
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });
  const messagesQuery = trpc.whatsapp.listMessages.useQuery(
    {},
    { refetchInterval: 5_000, refetchIntervalInBackground: false }
  );
  const utils = trpc.useUtils();
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<"list" | "chat">("list");
  const [listSearch, setListSearch] = useState("");
  const [messageSearch, setMessageSearch] = useState("");
  const [messageSearchOpen, setMessageSearchOpen] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [message, setMessage] = useState("");
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatPhone, setNewChatPhone] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [seenMessageIds, setSeenMessageIds] = useState(() =>
    readSeenMessages(userId)
  );
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const messages = messagesQuery.data ?? [];
  const status = (statusQuery.data?.status ?? "disabled") as ConnectionStatus;
  const isConnected = status === "connected";

  const conversations = useMemo(() => {
    const grouped = new Map<string, typeof messages>();
    for (const item of messages) {
      const current = grouped.get(item.remotePhone) ?? [];
      current.push(item);
      grouped.set(item.remotePhone, current);
    }

    return Array.from(grouped.entries())
      .map(([phone, items]) => {
        const sorted = [...items].sort(
          (left, right) =>
            new Date(left.createdAt).getTime() -
            new Date(right.createdAt).getTime()
        );
        const lastMessage = sorted[sorted.length - 1] ?? null;
        const contactName = [...sorted]
          .reverse()
          .find(item => item.contactName)?.contactName;
        const unreadCount = sorted.filter(
          item => item.direction === "inbound" && !seenMessageIds.has(item.id)
        ).length;
        return {
          phone,
          name: contactName || formatPhone(phone),
          messages: sorted,
          lastMessage,
          unreadCount,
        };
      })
      .sort(
        (left, right) =>
          new Date(right.lastMessage?.createdAt ?? 0).getTime() -
          new Date(left.lastMessage?.createdAt ?? 0).getTime()
      );
  }, [messages, seenMessageIds]);

  const selectedConversation = selectedPhone
    ? (conversations.find(item => item.phone === selectedPhone) ?? {
        phone: selectedPhone,
        name: formatPhone(selectedPhone),
        messages: [] as typeof messages,
        lastMessage: null,
        unreadCount: 0,
      })
    : null;

  const markMessagesSeen = (ids: number[]) => {
    if (!ids.length) return;
    setSeenMessageIds(previous => {
      if (ids.every(id => previous.has(id))) return previous;
      const next = new Set(previous);
      ids.forEach(id => next.add(id));
      const compacted = Array.from(next).slice(-1500);
      try {
        localStorage.setItem(
          seenMessagesStorageKey(userId),
          JSON.stringify(compacted)
        );
      } catch {
        // A leitura local continua funcionando nesta sessão sem armazenamento persistente.
      }
      return new Set(compacted);
    });
  };

  useEffect(() => {
    if (selectedPhone) {
      const unreadIds =
        conversations
          .find(item => item.phone === selectedPhone)
          ?.messages.filter(item => item.direction === "inbound")
          .map(item => item.id) ?? [];
      markMessagesSeen(unreadIds);
    }
  }, [selectedPhone, conversations]);

  useEffect(() => {
    if (selectedPhone || !conversations.length) return;
    if (window.matchMedia("(min-width: 1024px)").matches) {
      setSelectedPhone(conversations[0].phone);
    }
  }, [selectedPhone, conversations]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [selectedPhone, selectedConversation?.messages.length]);

  const sendMessage = trpc.whatsapp.send.useMutation({
    onSuccess: async () => {
      setMessage("");
      await utils.whatsapp.listMessages.invalidate();
      await messagesQuery.refetch();
      messageInputRef.current?.focus();
      toast.success("Mensagem enviada");
    },
    onError: error => toast.error(error.message || "Não foi possível enviar"),
  });

  const filteredConversations = conversations.filter(conversation => {
    const matchesSearch = `${conversation.name} ${conversation.phone}`
      .toLocaleLowerCase("pt-BR")
      .includes(listSearch.trim().toLocaleLowerCase("pt-BR"));
    return matchesSearch && (!unreadOnly || conversation.unreadCount > 0);
  });

  const visibleMessages = selectedConversation
    ? selectedConversation.messages.filter(item =>
        item.content
          .toLocaleLowerCase("pt-BR")
          .includes(messageSearch.trim().toLocaleLowerCase("pt-BR"))
      )
    : [];

  const openConversation = (phone: string) => {
    setSelectedPhone(phone);
    setMobileView("chat");
    setMessageSearch("");
    setMessageSearchOpen(false);
  };

  const startConversation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newChatPhone.trim();
    const digits = trimmed.replace(/\D/g, "");
    if (
      !trimmed.startsWith("+") ||
      digits.length < 8 ||
      digits.length > 15 ||
      digits.startsWith("0")
    ) {
      toast.error("Informe o telefone com +, DDI e número do destinatário");
      return;
    }
    setSelectedPhone(digits);
    setMobileView("chat");
    setNewChatPhone("");
    setNewChatOpen(false);
    setTimeout(() => messageInputRef.current?.focus(), 50);
  };

  const submitMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedConversation) {
      toast.error("Escolha ou inicie uma conversa primeiro");
      return;
    }
    if (!message.trim()) return;
    sendMessage.mutate({
      phoneNumber: formatPhone(selectedConversation.phone),
      message: message.trim(),
    });
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <main className="fixed inset-0 z-[60] flex min-h-0 flex-col overflow-hidden bg-[#f0f2f5] text-[#111b21] dark:bg-[#111b21] dark:text-[#e9edef]">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-[#00a884] dark:bg-[#00a884]" />
      <div className="relative flex min-h-0 flex-1 overflow-hidden lg:m-5 lg:shadow-[0_8px_40px_rgba(11,20,26,0.24)]">
        <aside
          className={`min-h-0 w-full flex-col border-r border-[#e9edef] bg-white dark:border-[#2a3942] dark:bg-[#202c33] lg:flex lg:w-[390px] lg:shrink-0 xl:w-[430px] ${mobileView === "list" ? "flex" : "hidden"}`}
        >
          <header className="flex h-[60px] shrink-0 items-center justify-between bg-[#f0f2f5] px-4 dark:bg-[#202c33]">
            <div className="flex min-w-0 items-center gap-3">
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
                onClick={toggleTheme}
                className="rounded-full p-2.5 transition hover:bg-black/5 dark:hover:bg-white/10"
                aria-label={
                  resolvedTheme === "dark" ? "Tema claro" : "Tema escuro"
                }
                title={resolvedTheme === "dark" ? "Tema claro" : "Tema escuro"}
              >
                {resolvedTheme === "dark" ? (
                  <Sun className="h-5 w-5" />
                ) : (
                  <Moon className="h-5 w-5" />
                )}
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
            {messagesQuery.isLoading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#667781] dark:text-[#8696a0]">
                <LoaderCircle className="h-4 w-4 animate-spin" />
                Carregando conversas…
              </div>
            ) : messagesQuery.isError ? (
              <div className="m-4 rounded-lg bg-[#fff0f0] p-4 text-sm text-[#a33d3d] dark:bg-[#402b2b] dark:text-[#ffb4ab]">
                Não foi possível carregar o histórico:{" "}
                {messagesQuery.error.message}
              </div>
            ) : filteredConversations.length ? (
              filteredConversations.map(conversation => {
                const last = conversation.lastMessage;
                const selected = selectedPhone === conversation.phone;
                return (
                  <button
                    type="button"
                    key={conversation.phone}
                    onClick={() => openConversation(conversation.phone)}
                    className={`flex w-full items-center gap-3 px-3 text-left transition hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942] ${selected ? "bg-[#f0f2f5] dark:bg-[#2a3942]" : "bg-white dark:bg-[#202c33]"}`}
                  >
                    <div
                      className={`my-2 flex h-[49px] w-[49px] shrink-0 items-center justify-center rounded-full text-sm font-semibold ${avatarTone(conversation.name)}`}
                    >
                      {getInitials(conversation.name)}
                    </div>
                    <div className="min-w-0 flex-1 border-b border-[#e9edef] py-[13px] dark:border-[#2a3942]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[15px] font-normal text-[#111b21] dark:text-[#e9edef]">
                          {conversation.name}
                        </span>
                        {last && (
                          <span
                            className={`shrink-0 text-[11px] ${conversation.unreadCount ? "text-[#00a884]" : "text-[#667781] dark:text-[#8696a0]"}`}
                          >
                            {formatConversationTime(last.createdAt)}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex min-w-0 items-center gap-1.5">
                        {last?.direction === "outbound" && (
                          <CheckCheck className="h-4 w-4 shrink-0 text-[#53bdeb]" />
                        )}
                        <span
                          className={`min-w-0 flex-1 truncate text-[13px] ${conversation.unreadCount ? "font-medium text-[#111b21] dark:text-[#e9edef]" : "text-[#667781] dark:text-[#8696a0]"}`}
                        >
                          {last
                            ? `${last.direction === "outbound" ? "Você: " : ""}${last.content}`
                            : "Nova conversa"}
                        </span>
                        {conversation.unreadCount > 0 && (
                          <span className="flex h-[20px] min-w-[20px] shrink-0 items-center justify-center rounded-full bg-[#00a884] px-1.5 text-[11px] font-semibold text-white">
                            {conversation.unreadCount > 99
                              ? "99+"
                              : conversation.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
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

          <footer className="flex h-[58px] shrink-0 items-center gap-3 border-t border-[#e9edef] bg-[#f0f2f5] px-4 dark:border-[#2a3942] dark:bg-[#202c33]">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold ${avatarTone(userName)}`}
            >
              {getInitials(userName)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-[#3b4a54] dark:text-[#d1d7db]">
                {userName}
              </p>
              <p className="text-[11px] text-[#667781] dark:text-[#8696a0]">
                Atendimento SNMPWatch
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLocation("/")}
              className="rounded-full p-2 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
              title="Voltar ao Dashboard"
              aria-label="Voltar ao Dashboard"
            >
              <LayoutDashboard className="h-5 w-5" />
            </button>
          </footer>
        </aside>

        <section
          className={`min-h-0 min-w-0 flex-1 flex-col bg-[#efeae2] dark:bg-[#0b141a] ${mobileView === "chat" ? "flex" : "hidden lg:flex"}`}
        >
          {selectedConversation ? (
            <>
              <header className="z-10 flex h-[60px] shrink-0 items-center gap-3 border-b border-[#e9edef] bg-[#f0f2f5] px-3 dark:border-[#2a3942] dark:bg-[#202c33] sm:px-5">
                <button
                  type="button"
                  onClick={() => setMobileView("list")}
                  className="rounded-full p-2 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10 lg:hidden"
                  aria-label="Voltar às conversas"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${avatarTone(selectedConversation.name)}`}
                >
                  {getInitials(selectedConversation.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium text-[#111b21] dark:text-[#e9edef]">
                    {selectedConversation.name}
                  </p>
                  <p className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                    {isConnected
                      ? `WhatsApp · ${formatPhone(selectedConversation.phone)}`
                      : `${connectionLabel(status)} · ${formatPhone(selectedConversation.phone)}`}
                  </p>
                </div>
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

              <div
                className="min-h-0 flex-1 overflow-y-auto px-3 py-5 sm:px-8 sm:py-7"
                style={{
                  backgroundImage:
                    "radial-gradient(circle, rgba(84,101,111,0.12) 0.8px, transparent 0.8px)",
                  backgroundSize: "20px 20px",
                }}
              >
                <div className="mx-auto flex min-h-full max-w-[1000px] flex-col justify-end gap-2">
                  {visibleMessages.length ? (
                    visibleMessages.map((item, index) => {
                      const previous = visibleMessages[index - 1];
                      const day = formatDayLabel(item.createdAt);
                      const showDay =
                        !previous || formatDayLabel(previous.createdAt) !== day;
                      const outbound = item.direction === "outbound";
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
                            className={`flex ${outbound ? "justify-end" : "justify-start"}`}
                          >
                            <article
                              className={`max-w-[88%] rounded-lg px-3 py-2 shadow-[0_1px_1px_rgba(11,20,26,0.12)] sm:max-w-[75%] ${outbound ? "rounded-tr-sm bg-[#00a884] text-[#062d24] dark:bg-[#005c4b] dark:text-[#e9edef]" : "rounded-tl-sm bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]"}`}
                            >
                              <p className="whitespace-pre-wrap break-words text-[14px] leading-[1.45]">
                                {item.content}
                              </p>
                              <div
                                className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${outbound ? "text-[#35675b] dark:text-[#a9dacc]" : "text-[#667781] dark:text-[#8696a0]"}`}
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
                          </div>
                        </Fragment>
                      );
                    })
                  ) : (
                    <div className="my-auto flex flex-col items-center justify-center py-12 text-center">
                      <div className="rounded-lg bg-[#fff7e6] px-4 py-2 text-[11px] leading-5 text-[#54656f] shadow-sm dark:bg-[#202c33] dark:text-[#aebac1]">
                        As mensagens desta conversa são protegidas. Envie apenas
                        conteúdo esperado pelo destinatário.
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
                  <div ref={messagesEndRef} />
                </div>
              </div>

              <form
                onSubmit={submitMessage}
                className="z-10 flex shrink-0 items-end gap-2 border-t border-[#e9edef] bg-[#f0f2f5] px-2 py-2.5 dark:border-[#2a3942] dark:bg-[#202c33] sm:gap-3 sm:px-5 sm:py-3"
              >
                <button
                  type="button"
                  onClick={() =>
                    toast.info(
                      "Anexos ainda não estão disponíveis nesta versão."
                    )
                  }
                  className="mb-1 rounded-full p-2 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                  aria-label="Anexar arquivo"
                  title="Anexar arquivo"
                >
                  <Paperclip className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMessage(value => `${value}${value ? " " : ""}😊`)
                  }
                  className="mb-1 rounded-full p-2 text-[#54656f] hover:bg-black/5 dark:text-[#aebac1] dark:hover:bg-white/10"
                  aria-label="Inserir emoji"
                  title="Inserir emoji"
                >
                  <Smile className="h-5 w-5" />
                </button>
                <textarea
                  ref={messageInputRef}
                  value={message}
                  onChange={event => setMessage(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  placeholder="Digite uma mensagem"
                  aria-label="Mensagem"
                  rows={1}
                  maxLength={4000}
                  disabled={!isConnected || sendMessage.isPending}
                  className="max-h-32 min-h-11 min-w-0 flex-1 resize-y rounded-lg border border-transparent bg-white px-4 py-3 text-[14px] leading-5 text-[#111b21] outline-none placeholder:text-[#667781] focus:border-[#00a884]/40 dark:bg-[#2a3942] dark:text-[#e9edef] dark:placeholder:text-[#8696a0]"
                />
                <button
                  type="submit"
                  disabled={
                    !isConnected || sendMessage.isPending || !message.trim()
                  }
                  className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white transition hover:bg-[#008f72] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#00a884]"
                  aria-label="Enviar mensagem"
                  title="Enviar mensagem"
                >
                  {sendMessage.isPending ? (
                    <LoaderCircle className="h-5 w-5 animate-spin" />
                  ) : message.trim() ? (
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
            if (event.target === event.currentTarget) setNewChatOpen(false);
          }}
        >
          <form
            onSubmit={startConversation}
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#202c33]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-chat-title"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="new-chat-title"
                  className="text-lg font-semibold text-[#111b21] dark:text-[#e9edef]"
                >
                  Nova conversa
                </h2>
                <p className="mt-1 text-sm text-[#667781] dark:text-[#8696a0]">
                  Informe o telefone com código do país e DDI.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="rounded-full p-2 text-[#667781] hover:bg-[#f0f2f5] dark:hover:bg-[#2a3942]"
                aria-label="Fechar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <label
              htmlFor="new-chat-phone"
              className="mt-5 block text-xs font-semibold text-[#54656f] dark:text-[#aebac1]"
            >
              Telefone do WhatsApp
            </label>
            <input
              id="new-chat-phone"
              type="tel"
              autoFocus
              value={newChatPhone}
              onChange={event => setNewChatPhone(event.target.value)}
              placeholder="+5511999999999"
              className="mt-2 h-11 w-full rounded-lg border border-[#d1d7db] bg-white px-3 text-sm text-[#111b21] outline-none focus:border-[#00a884] dark:border-[#3b4a54] dark:bg-[#2a3942] dark:text-[#e9edef]"
            />
            <button
              type="submit"
              className="mt-5 w-full rounded-lg bg-[#00a884] py-3 text-sm font-semibold text-white transition hover:bg-[#008f72]"
            >
              Abrir conversa
            </button>
          </form>
        </div>
      )}
    </main>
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
