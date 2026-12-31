import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { X } from "lucide-react";

export type WhatsAppNotificationPayload = {
  conversationId: string;
  senderName: string;
  messagePreview: string;
  senderAvatarUrl?: string | null;
  timestamp: string;
};

type WhatsAppNotificationToastProps = {
  notification: WhatsAppNotificationPayload;
  onClose: () => void;
};

export function WhatsAppNotificationToast({
  notification,
  onClose,
}: WhatsAppNotificationToastProps) {
  const [, setLocation] = useLocation();
  const [isPaused, setIsPaused] = useState(false);
  const [timeLeft, setTimeLeft] = useState(6);

  // Timer de auto-fechamento (6 segundos)
  useEffect(() => {
    if (isPaused) return;
    
    const timer = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          onClose();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isPaused, onClose]);

  const handleClick = () => {
    setLocation(`/whatsapp?conversationId=${notification.conversationId}`);
    onClose();
  };

  const formatTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  };

  return (
    <div
      role="alert"
      aria-live="polite"
      className="pointer-events-auto w-80 overflow-hidden rounded-lg border border-[#e9edef] bg-white shadow-2xl transition-all dark:border-[#2a3942] dark:bg-[#233138]"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      <button
        type="button"
        onClick={handleClick}
        className="flex w-full items-start gap-3 p-4 text-left transition hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942]"
        aria-label={`Nova mensagem de ${notification.senderName}`}
      >
        {/* Avatar */}
        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#d9fdd3] text-sm font-semibold text-[#176b56] dark:bg-[#005c4b] dark:text-[#d9fdd3]">
          {notification.senderAvatarUrl ? (
            <img
              src={notification.senderAvatarUrl}
              alt={notification.senderName}
              className="h-full w-full object-cover"
            />
          ) : (
            notification.senderName.charAt(0).toUpperCase()
          )}
        </div>

        {/* Conteúdo */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-semibold text-[#111b21] dark:text-[#e9edef]">
              {notification.senderName}
            </p>
            <span className="shrink-0 text-[11px] text-[#667781] dark:text-[#8696a0]">
              {formatTime(notification.timestamp)}
            </span>
          </div>
          <p className="mt-1 line-clamp-2 text-xs text-[#54656f] dark:text-[#aebac1]">
            {notification.messagePreview}
          </p>
        </div>

        {/* Botão de fechar */}
        <button
          type="button"
          onClick={event => {
            event.stopPropagation();
            onClose();
          }}
          className="shrink-0 rounded-full p-1 text-[#667781] transition hover:bg-black/5 hover:text-[#111b21] dark:text-[#8696a0] dark:hover:bg-white/10 dark:hover:text-[#e9edef]"
          aria-label="Fechar notificação"
        >
          <X className="h-4 w-4" />
        </button>
      </button>

      {/* Barra de progresso */}
      <div className="h-1 w-full bg-[#e9edef] dark:bg-[#2a3942]">
        <div
          className="h-full bg-[#00a884] transition-all duration-1000 ease-linear"
          style={{ width: `${(timeLeft / 6) * 100}%` }}
        />
      </div>
    </div>
  );
}