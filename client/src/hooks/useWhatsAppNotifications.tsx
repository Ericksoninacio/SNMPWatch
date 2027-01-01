import {
  createContext,
  useContext,
  useState,
  useEffect,
  ReactNode,
  useCallback,
  useRef,
} from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useLocation } from "wouter";
import {
  WhatsAppNotificationPayload,
  WhatsAppNotificationToast,
} from "@/components/WhatsAppNotificationToast";

type WhatsAppNotificationsContextValue = {
  notifications: WhatsAppNotificationPayload[];
  addNotification: (notification: WhatsAppNotificationPayload) => void;
  removeNotification: (id: string) => void;
};

const WhatsAppNotificationsContext =
  createContext<WhatsAppNotificationsContextValue | null>(null);

export function useWhatsAppNotifications() {
  const context = useContext(WhatsAppNotificationsContext);
  if (!context) {
    throw new Error(
      "useWhatsAppNotifications must be used within WhatsAppNotificationsProvider"
    );
  }
  return context;
}

type WhatsAppNotificationsProviderProps = {
  children: ReactNode;
};

/**
 * Provê os toasts de "nova mensagem do WhatsApp" em toda a aplicação.
 *
 * A verificação usa a consulta tRPC `whatsapp.checkNotifications` (a versão
 * anterior chamava o endpoint REST `/api/whatsapp/notifications/check`, que
 * não existe no servidor — o fetch respondia 404 e as notificações nunca
 * apareciam).
 */
export function WhatsAppNotificationsProvider({
  children,
}: WhatsAppNotificationsProviderProps) {
  const [notifications, setNotifications] = useState<
    WhatsAppNotificationPayload[]
  >([]);
  const { user } = useAuth();
  const [location] = useLocation();
  // O painel público da TV não deve exibir nenhum aviso ou consulta do WhatsApp.
  const isTvRoute =
    location === "/tv" ||
    location === "/tv/" ||
    location.startsWith("/tv?") ||
    location.startsWith("/tv/");

  // Chaves "conversationId:timestamp" das notificações já descartadas (pelo
  // botão de fechar ou pelo auto-fechamento). O servidor devolve as mensagens
  // recebidas nas últimas 24h a cada consulta; sem este controle, um toast
  // fechado reemergiria a cada polling.
  const dismissedStorageKey = user
    ? `snmpwatch:whatsapp:dismissed-notifications:${user.id}`
    : null;
  const dismissedRef = useRef<Set<string>>(new Set());

  // Carrega os descartes persistidos da aba (mesmo padrão dos sons de
  // alerta do DashboardLayout: sessionStorage por usuário).
  useEffect(() => {
    if (!dismissedStorageKey) return;
    try {
      const raw = sessionStorage.getItem(dismissedStorageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      dismissedRef.current = new Set(
        Array.isArray(parsed) ? parsed.filter(item => typeof item === "string") : []
      );
    } catch {
      // Sem sessionStorage, o controle em memória continua válido.
      dismissedRef.current = new Set();
    }
  }, [dismissedStorageKey]);

  const markDismissed = useCallback(
    (key: string) => {
      dismissedRef.current.add(key);
      if (!dismissedStorageKey) return;
      try {
        sessionStorage.setItem(
          dismissedStorageKey,
          JSON.stringify([...dismissedRef.current])
        );
      } catch {
        // A persistência é apenas conveniência; em memória já basta.
      }
    },
    [dismissedStorageKey]
  );

  const addNotification = useCallback(
    (notification: WhatsAppNotificationPayload) => {
      setNotifications(prev => {
        const exists = prev.some(
          item => item.conversationId === notification.conversationId
        );
        if (exists) return prev;
        return [...prev, notification];
      });
    },
    []
  );

  const removeNotification = useCallback(
    (id: string) => {
      setNotifications(prev => {
        const dismissed = prev.find(
          notification => notification.conversationId === id
        );
        // Registra a mensagem específica como descartada: se uma mensagem
        // NOVA chegar para a mesma conversa (timestamp diferente), o toast
        // aparece normalmente de novo.
        if (dismissed) {
          markDismissed(`${dismissed.conversationId}:${dismissed.timestamp}`);
        }
        return prev.filter(notification => notification.conversationId !== id);
      });
    },
    [markDismissed]
  );

  // Limpa toasts ao entrar na TV para que nada do WhatsApp sobreponha o painel.
  useEffect(() => {
    if (isTvRoute) setNotifications([]);
  }, [isTvRoute]);

  // Escuta novas mensagens via polling (já que não há WebSocket). Só roda com
  // usuário autenticado e fora da tela da TV: a consulta exige sessão, e um
  // erro de autorização aqui dispararia o redirect de login global do main.tsx
  // até na tela de login.
  const checkQuery = trpc.whatsapp.checkNotifications.useQuery(undefined, {
    refetchInterval: 5_000,
    enabled: Boolean(user) && !isTvRoute,
    retry: false,
  });

  // Publica as mensagens devolvidas pelo servidor como toasts.
  useEffect(() => {
    const list = checkQuery.data?.notifications;
    if (!list || list.length === 0) return;

    setNotifications(prev => {
      let next = prev;
      for (const notification of list) {
        const key = `${notification.conversationId}:${notification.timestamp}`;
        if (dismissedRef.current.has(key)) continue;

        const index = next.findIndex(
          item => item.conversationId === notification.conversationId
        );
        if (index >= 0) {
          // A conversa já tem um toast na tela: atualiza apenas se a mensagem
          // retornar for mais recente que a exibida.
          const existing = next[index];
          if (
            new Date(notification.timestamp) > new Date(existing.timestamp)
          ) {
            if (next === prev) next = [...prev];
            next[index] = notification;
          }
          continue;
        }

        if (next === prev) next = [...prev];
        next.push(notification);
      }
      return next;
    });
  }, [checkQuery.data]);

  return (
    <WhatsAppNotificationsContext.Provider
      value={{ notifications, addNotification, removeNotification }}
    >
      {children}
      {/* Container de notificações (oculto no painel da TV) */}
      {!isTvRoute && (
        <div
          className="pointer-events-none fixed right-4 top-4 z-[100] flex flex-col gap-2"
          aria-label="Notificações de novas mensagens"
        >
          {notifications.map(notification => (
            <WhatsAppNotificationToast
              key={`${notification.conversationId}:${notification.timestamp}`}
              notification={notification}
              onClose={() => removeNotification(notification.conversationId)}
            />
          ))}
        </div>
      )}
    </WhatsAppNotificationsContext.Provider>
  );
}