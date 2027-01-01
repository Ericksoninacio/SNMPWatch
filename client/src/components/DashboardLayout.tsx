import { useAuth } from "@/_core/hooks/useAuth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/useMobile";
import { trpc } from "@/lib/trpc";
import { useEnvironmentAlertSettings } from "@/lib/environmentAlertSettings";
import {
  Activity,
  Battery,
  Bell,
  Boxes,
  Cable,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Network,
  PanelLeft,
  Printer,
  Router,
  SearchCheck,
  ScanFace,
  Server,
  MonitorSmartphone,
  Thermometer,
  Droplets,
  Eye,
  EyeOff,
  LoaderCircle,
  Settings2,
  Users,
  Sun,
  Moon,
  Volume2,
  VolumeX,
  Mail,
  MessageCircle,
  Linkedin,
  ShieldCheck,
} from "lucide-react";
import { CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useTheme } from "@/contexts/ThemeContext";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";
import { countActiveCriticalAlerts } from "@/lib/alerts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { motion, AnimatePresence, LayoutGroup } from "framer-motion";
import { AnimatedLogo } from "./AnimatedLogo";

const LOGIN_LOGO_LAYOUT_ID = "snmpwatch-logo";
const LOGIN_TRANSITION_KEY = "snmpwatch-login-transition";

// Sidebar agrupada por domínio para evitar lista infinita
const menuSections = [
  {
    title: "Operacional",
    items: [
      { icon: LayoutDashboard, label: "Dashboard", path: "/" },
      { icon: Bell, label: "Alertas", path: "/alertas" },
      { icon: MessageCircle, label: "WhatsApp", path: "/whatsapp" },
      { icon: LifeBuoy, label: "Assistência", path: "/assistencia" },
    ],
  },
  {
    title: "Inventário",
    items: [
      { icon: Boxes, label: "Dispositivos", path: "/dispositivos" },
      { icon: Printer, label: "Impressoras", path: "/impressoras" },
      { icon: Network, label: "Equipamentos de rede", path: "/rede" },
      { icon: Battery, label: "Nobreaks", path: "/nobreaks" },
      { icon: MonitorSmartphone, label: "Computadores", path: "/computadores" },
      { icon: ScanFace, label: "Facial", path: "/facial" },
      { icon: Thermometer, label: "Termostatos", path: "/termostatos" },
      { icon: Boxes, label: "Outros dispositivos", path: "/outros" },
    ],
  },
  {
    title: "Rede",
    items: [
      { icon: Cable, label: "Topologia STP", path: "/topologia" },
      { icon: SearchCheck, label: "Descoberta", path: "/descoberta" },
      { icon: Cable, label: "Redes monitoradas", path: "/redes" },
    ],
  },
  {
    title: "Administração",
    items: [
      { icon: Router, label: "Grupos e setores", path: "/grupos" },
      { icon: Settings2, label: "Configurações", path: "/configuracoes" },
      { icon: Users, label: "Usuários", path: "/usuarios" },
      {
        icon: ShieldCheck,
        label: "Segurança e auditoria",
        path: "/seguranca-auditoria",
      },
    ],
  },
];

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 264;
const MIN_WIDTH = 220;
const MAX_WIDTH = 420;
const OPERATIONAL_ALERT_EVENTS_STORAGE_KEY =
  "snmpwatch-operational-alert-events";
const WHATSAPP_SEEN_EVENT_NAME = "snmpwatch:whatsapp-seen-updated";

function readWhatsAppSeenMessageIds(userId?: number): Set<number> {
  if (!userId) return new Set();
  try {
    const raw = localStorage.getItem(`snmpwatch:whatsapp:seen:${userId}`);
    const value: unknown = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(value)
        ? value.filter((id): id is number => Number.isInteger(id) && id > 0)
        : []
    );
  } catch {
    return new Set();
  }
}

function parseOperationalEvents(signature: string) {
  try {
    const parsed: unknown = JSON.parse(signature);
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((event): event is string => typeof event === "string")
        : []
    );
  } catch {
    return new Set<string>();
  }
}

type ConversationFlags = {
  pinned: boolean;
  muted: boolean;
  archived: boolean;
};

function readConversationFlags(
  userId: number
): Record<string, ConversationFlags> {
  try {
    const raw = localStorage.getItem(
      `snmpwatch:whatsapp:conversation-flags:${userId}`
    );
    const value: unknown = raw ? JSON.parse(raw) : {};
    return typeof value === "object" && value !== null
      ? (value as Record<string, ConversationFlags>)
      : {};
  } catch {
    return {};
  }
}

function LocalLoginForm() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [usernameError, setUsernameError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const utils = trpc.useUtils();
  const login = trpc.auth.localLogin.useMutation({
    onSuccess: result => {
      if (result.requiresTwoFactor) setChallengeToken(result.challengeToken);
      else {
        sessionStorage.setItem(LOGIN_TRANSITION_KEY, "1");
        utils.auth.me.invalidate();
      }
    },
  });
  const verifyTwoFactor = trpc.auth.verifyTwoFactor.useMutation({
    onSuccess: () => {
      sessionStorage.setItem(LOGIN_TRANSITION_KEY, "1");
      utils.auth.me.invalidate();
    },
  });

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextUsernameError = username.trim() ? "" : "Informe o usuário.";
    const nextPasswordError = password ? "" : "Informe a senha.";
    setUsernameError(nextUsernameError);
    setPasswordError(nextPasswordError);
    if (nextUsernameError || nextPasswordError) return;
    login.mutate({ username, password });
  };

  if (challengeToken) {
    return (
      <form
        className="mt-8 space-y-5"
        onSubmit={event => {
          event.preventDefault();
          verifyTwoFactor.mutate({ challengeToken, code: twoFactorCode });
        }}
        noValidate
      >
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm text-muted-foreground">
          A autenticação em dois fatores está ativada. Informe o código de 6
          dígitos do aplicativo autenticador ou um código de recuperação.
        </div>
        <div className="space-y-2">
          <label
            htmlFor="login-2fa-code"
            className="text-sm font-medium text-foreground"
          >
            Código de verificação
          </label>
          <Input
            id="login-2fa-code"
            value={twoFactorCode}
            onChange={event =>
              setTwoFactorCode(event.target.value.slice(0, 20))
            }
            inputMode="text"
            autoComplete="one-time-code"
            autoFocus
            placeholder="000000 ou código de recuperação"
            className="h-11 rounded-xl font-mono"
          />
          <p className="min-h-5 text-xs text-destructive" role="alert">
            {verifyTwoFactor.error?.message || ""}
          </p>
        </div>
        <Button
          type="submit"
          disabled={
            verifyTwoFactor.isPending || twoFactorCode.trim().length < 6
          }
          className="h-11 w-full rounded-xl bg-primary text-primary-foreground"
        >
          {verifyTwoFactor.isPending ? "Validando…" : "Confirmar código"}
        </Button>
        <button
          type="button"
          className="w-full text-sm text-muted-foreground hover:text-foreground"
          onClick={() => setChallengeToken(null)}
        >
          Voltar
        </button>
      </form>
    );
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={handleSubmit} noValidate>
      <div className="space-y-2">
        <label
          htmlFor="login-username"
          className="text-sm font-medium text-foreground"
        >
          Usuário
        </label>
        <Input
          id="login-username"
          value={username}
          onChange={event => {
            setUsername(event.target.value);
            if (event.target.value.trim()) setUsernameError("");
          }}
          placeholder="Digite seu usuário"
          autoComplete="username"
          aria-invalid={Boolean(usernameError)}
          className={
            usernameError
              ? "border-destructive focus-visible:border-destructive"
              : "h-11 rounded-xl"
          }
        />
        <p className="min-h-5 text-xs text-destructive" role="alert">
          {usernameError}
        </p>
      </div>
      <div className="space-y-2">
        <label
          htmlFor="login-password"
          className="text-sm font-medium text-foreground"
        >
          Senha
        </label>
        <div className="relative">
          <Input
            id="login-password"
            value={password}
            onChange={event => {
              setPassword(event.target.value);
              if (event.target.value) setPasswordError("");
            }}
            placeholder="Digite sua senha"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            aria-invalid={Boolean(passwordError || login.error)}
            className={`h-11 rounded-xl pr-11 ${passwordError || login.error ? "border-destructive focus-visible:border-destructive" : ""}`}
          />
          <button
            type="button"
            onClick={() => setShowPassword(value => !value)}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
            title={showPassword ? "Ocultar senha" : "Mostrar senha"}
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>
        </div>
        <p className="min-h-5 text-xs text-destructive" role="alert">
          {passwordError || login.error?.message || ""}
        </p>
      </div>
      <Button
        type="submit"
        disabled={login.isPending}
        className="h-11 w-full rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/20 transition-all hover:bg-primary/90"
      >
        {login.isPending ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" />
            Entrando…
          </>
        ) : (
          "Entrar no SNMPWatch"
        )}
      </Button>
    </form>
  );
}

function LoginScreen({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      key="login"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      transition={{ duration: 0.3 }}
      className="flex min-h-screen items-center justify-center bg-background p-4 sm:p-6 lg:p-10"
    >
      <div className="grid w-full max-w-6xl overflow-hidden rounded-3xl border border-border bg-card shadow-2xl lg:grid-cols-[1.05fr_.95fr]">
        <aside className="relative hidden min-h-[640px] overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:flex-col lg:justify-between dark:bg-[#0b1220]">
          <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/25 blur-3xl" />
          <div className="absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-cyan-400/10 blur-3xl" />
          <div className="relative">
            <div className="mb-10 flex items-center gap-3">
              <AnimatedLogo size={48} layoutId={LOGIN_LOGO_LAYOUT_ID} />
              <div>
                <p className="font-mono text-xs font-bold uppercase tracking-[0.28em] text-primary-foreground">
                  SNMPWatch
                </p>
                <p className="mt-1 text-sm text-slate-400">
                  Monitoramento de infraestrutura
                </p>
              </div>
            </div>
            <p className="max-w-md text-sm font-medium uppercase tracking-[0.22em] text-primary/90">
              Console operacional
            </p>
            <h2 className="mt-5 max-w-lg text-4xl font-semibold leading-tight tracking-tight">
              Visibilidade para manter sua operação sempre disponível.
            </h2>
            <p className="mt-6 max-w-md text-base leading-7 text-slate-400">
              Acompanhe dispositivos, alertas e conectividade em um único
              ambiente de monitoramento.
            </p>
          </div>
          <div className="relative flex items-center gap-3 text-sm text-slate-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,.8)]" />
            Ambiente protegido e monitorado
          </div>
        </aside>
        <main className="flex min-h-[640px] items-center justify-center bg-card p-6 sm:p-10 lg:p-14">
          <div className="w-full max-w-md">
            <div className="mb-8 flex items-center gap-3 lg:hidden">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                <Activity className="h-5 w-5" />
              </div>
              <div>
                <p className="font-mono text-[11px] font-bold uppercase tracking-[0.25em] text-primary">
                  SNMPWatch
                </p>
                <p className="text-sm text-muted-foreground">
                  Monitoramento de infraestrutura
                </p>
              </div>
            </div>
            <p className="text-sm font-medium uppercase tracking-[0.2em] text-primary">
              Acesso operacional
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground">
              Bem-vindo de volta
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Entre para acompanhar os equipamentos autorizados da sua rede.
            </p>
            {children}
          </div>
        </main>
      </div>
    </motion.div>
  );
}

export default function DashboardLayout({
  children,
  pageLayout = "default",
}: {
  children: React.ReactNode;
  pageLayout?: "default" | "flush";
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const { loading, user } = useAuth();
  const [, setLocation] = useLocation();
  // Controla se a transição de login já foi concluída.
  // Quando true, o LayoutGroup é desmontado e o logo vira elemento estático.
  // Inicia como true se o usuário já está logado (não é uma nova sessão de login).
  // Inicia como false apenas se o usuário acabou de fazer login (transição necessária).
  const [transitionDone, setTransitionDone] = useState(() => {
    // Se o usuário já está logado, a transição já foi concluída
    if (user) return true;
    // Se não há usuário, verificar se houve uma transição recente
    try {
      const transitionKey = sessionStorage.getItem(LOGIN_TRANSITION_KEY);
      return transitionKey === "completed";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  useEffect(() => {
    if (!loading && !user && window.location.pathname !== "/login") {
      setLocation("/login");
    }
  }, [loading, setLocation, user]);

  if (loading) return <DashboardLayoutSkeleton />;

  // Transição de login → dashboard: LayoutGroup ativo para shared layout animation
  if (!transitionDone) {
    return (
      <LayoutGroup id="login-transition">
        <AnimatePresence mode="popLayout" onExitComplete={() => {
          setTransitionDone(true);
          try { sessionStorage.setItem(LOGIN_TRANSITION_KEY, "completed"); } catch {}
        }}>
          {!user ? (
            <LoginScreen key="login">
              <LocalLoginForm />
            </LoginScreen>
          ) : null}
        </AnimatePresence>
        {user && (
          <SidebarProvider
            style={
              { "--sidebar-width": `${sidebarWidth}px` } as CSSProperties
            }
          >
            <DashboardLayoutContent
              setSidebarWidth={setSidebarWidth}
              pageLayout={pageLayout}
              useAnimatedLogo
            >
              {children}
            </DashboardLayoutContent>
          </SidebarProvider>
        )}
      </LayoutGroup>
    );
  }

  // Navegação normal: sem LayoutGroup, logo estático, sem piscar
  return (
    <SidebarProvider
      style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
    >
      <DashboardLayoutContent
        setSidebarWidth={setSidebarWidth}
        pageLayout={pageLayout}
      >
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
  pageLayout: "default" | "flush";
  useAnimatedLogo?: boolean;
};

function DashboardLayoutContent({
  children,
  setSidebarWidth,
  pageLayout,
  useAnimatedLogo = false,
}: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const { state, toggleSidebar } = useSidebar();
  const isCollapsed = state === "collapsed";
  const [isResizing, setIsResizing] = useState(false);
  const [alertsMuted, setAlertsMuted] = useState(() => {
    try {
      return localStorage.getItem("snmpwatch-alert-sound-muted") === "true";
    } catch {
      return false;
    }
  });
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [whatsappSeenRevision, setWhatsAppSeenRevision] = useState(0);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const previousOperationalEvents = useRef<string | null>(null);
  const previousWhatsAppNotification = useRef<string | null>(null);
  const activeMenuItem = menuSections
    .flatMap(section => section.items)
    .find(item => item.path === location);
  const isWhatsAppRoute =
    location === "/whatsapp" || location.startsWith("/whatsapp?");
  const isMobile = useIsMobile();
  const alertsQuery = trpc.alerts.list.useQuery(undefined, {
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const criticalAlertsCount = countActiveCriticalAlerts(alertsQuery.data ?? []);
  const whatsappMessagesQuery = trpc.whatsapp.listMessages.useQuery(
    { limit: 200 },
    {
      refetchInterval: 5_000,
      refetchIntervalInBackground: false,
      refetchOnReconnect: "always",
      refetchOnWindowFocus: "always",
      retry: 2,
      enabled: Boolean(user?.id),
    }
  );
  const seenWhatsAppMessageIds = useMemo(
    () => readWhatsAppSeenMessageIds(user?.id),
    [user?.id, whatsappSeenRevision]
  );
  const conversationFlags = useMemo(
    () => readConversationFlags(user?.id ?? 0),
    [user?.id, whatsappSeenRevision]
  );
  const unreadWhatsAppMessages = (whatsappMessagesQuery.data ?? []).filter(
    item => {
      if (item.direction !== "inbound") return false;
      if (seenWhatsAppMessageIds.has(item.id)) return false;
      // Não emite notificação para conversas silenciadas
      const flags = conversationFlags[item.conversationId];
      if (flags?.muted) return false;
      return true;
    }
  );
  const unreadWhatsAppCount = unreadWhatsAppMessages.length;
  const whatsappMessageEventSignature = JSON.stringify(
    unreadWhatsAppMessages.map(item => `whatsapp-message:${item.id}`).sort()
  );
  const environmentDevicesQuery = trpc.devices.list.useQuery(undefined, {
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const environmentDevices = (environmentDevicesQuery.data ?? []).filter(
    device => device.deviceType === "thermostat"
  );
  const allDevices = environmentDevicesQuery.data ?? [];
  const upsDevices = allDevices.filter(device => device.deviceType === "ups");
  const environmentQueries = trpc.useQueries(t =>
    environmentDevices.map(device =>
      t.devices.metrics(
        { deviceId: device.id },
        {
          refetchInterval: 30_000,
          refetchIntervalInBackground: false,
          refetchOnWindowFocus: true,
        }
      )
    )
  );
  const upsQueries = trpc.useQueries(t =>
    upsDevices.map(device =>
      t.devices.metrics(
        { deviceId: device.id },
        {
          refetchInterval: 30_000,
          refetchIntervalInBackground: false,
          refetchOnWindowFocus: true,
        }
      )
    )
  );
  const environmentMetrics = environmentQueries.flatMap(query =>
    (query.data ?? []).filter(
      metric =>
        metric.category === "environment" &&
        (metric.valueNumeric !== null || Boolean(metric.valueText))
    )
  );
  const temperatureMetric = environmentMetrics.find(metric =>
    /temperature|temperatura/i.test(`${metric.metricKey} ${metric.label}`)
  );
  const humidityMetric = environmentMetrics.find(metric =>
    /humidity|umidade/i.test(`${metric.metricKey} ${metric.label}`)
  );
  const dewPointMetric = environmentMetrics.find(metric =>
    /dew.*point|orvalho/i.test(`${metric.metricKey} ${metric.label}`)
  );
  const environmentLoading =
    environmentDevicesQuery.isLoading ||
    environmentQueries.some(query => query.isLoading);

  useEffect(() => {
    const refreshSeenMessages = () =>
      setWhatsAppSeenRevision(revision => revision + 1);
    window.addEventListener(WHATSAPP_SEEN_EVENT_NAME, refreshSeenMessages);
    window.addEventListener("storage", refreshSeenMessages);
    return () => {
      window.removeEventListener(WHATSAPP_SEEN_EVENT_NAME, refreshSeenMessages);
      window.removeEventListener("storage", refreshSeenMessages);
    };
  }, []);
  const operationalEventSignature = JSON.stringify(
    [
      ...allDevices
        .filter(device => device.status === "offline" && !device.ignoreAlerts)
        .map(device => `device-offline:${device.id}`),
      ...upsDevices.flatMap((device, index) => {
        if (device.ignoreAlerts) return [];
        const metrics = upsQueries[index]?.data ?? [];
        const source = metrics.find(
          item => item.metricKey === "ups_output_source"
        );
        const battery = metrics.find(
          item => item.metricKey === "ups_battery_status"
        );
        return isUpsOnBattery(source?.valueText, battery?.valueText)
          ? [`ups-battery:${device.id}`]
          : [];
      }),
    ].sort()
  );
  const operationalEventsReady =
    environmentDevicesQuery.isFetched &&
    upsQueries.every(query => query.isFetched);

  const playAlertSound = (soundUrl: string) => {
    if (alertsMuted) return;
    const audio = new Audio(soundUrl);
    audio.volume = 0.72;
    void audio.play().catch(() => {
      try {
        const AudioContextClass =
          window.AudioContext ||
          (
            window as typeof window & {
              webkitAudioContext?: typeof AudioContext;
            }
          ).webkitAudioContext;
        if (!AudioContextClass) throw new Error("AudioContext indisponível");
        const context = new AudioContextClass();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 740;
        gain.gain.setValueAtTime(0.0001, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(
          0.14,
          context.currentTime + 0.02
        );
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          context.currentTime + 0.28
        );
        oscillator.connect(gain).connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.3);
        setAudioBlocked(false);
      } catch {
        setAudioBlocked(true);
      }
    });
  };
  const playOperationalAlert = () =>
    playAlertSound("/sounds/mgs-alert-sound.mp3");
  const playWhatsAppNotification = () =>
    playAlertSound("/sounds/dragon-studio-new-notification-3-398649.mp3");

  useEffect(() => {
    if (!operationalEventsReady) return;

    let previousSignature = previousOperationalEvents.current;
    if (previousSignature === null) {
      try {
        previousSignature = sessionStorage.getItem(
          OPERATIONAL_ALERT_EVENTS_STORAGE_KEY
        );
      } catch {
        // A memória da sessão continua válida sem sessionStorage.
      }
    }

    if (previousSignature !== null) {
      const previousEvents = parseOperationalEvents(previousSignature);
      const currentEvents = parseOperationalEvents(operationalEventSignature);
      const hasNewEvent = [...currentEvents].some(
        event => !previousEvents.has(event)
      );
      if (hasNewEvent) playOperationalAlert();
    }

    previousOperationalEvents.current = operationalEventSignature;
    try {
      sessionStorage.setItem(
        OPERATIONAL_ALERT_EVENTS_STORAGE_KEY,
        operationalEventSignature
      );
    } catch {
      // A memória da sessão continua válida sem sessionStorage.
    }
  }, [operationalEventSignature, operationalEventsReady, alertsMuted]);

  useEffect(() => {
    if (!user?.id || !whatsappMessagesQuery.isFetched) return;

    const storageKey = `snmpwatch:whatsapp:notification-events:${user.id}`;
    let previousSignature = previousWhatsAppNotification.current;
    if (previousSignature === null) {
      try {
        previousSignature = sessionStorage.getItem(storageKey);
      } catch {
        // A assinatura em memória continua válida sem sessionStorage.
      }
    }

    if (previousSignature !== null) {
      const previousEvents = parseOperationalEvents(previousSignature);
      const currentEvents = parseOperationalEvents(
        whatsappMessageEventSignature
      );
      if ([...currentEvents].some(event => !previousEvents.has(event)))
        playWhatsAppNotification();
    }

    previousWhatsAppNotification.current = whatsappMessageEventSignature;
    try {
      sessionStorage.setItem(storageKey, whatsappMessageEventSignature);
    } catch {
      // A assinatura em memória continua válida sem sessionStorage.
    }
  }, [
    alertsMuted,
    user?.id,
    whatsappMessageEventSignature,
    whatsappMessagesQuery.isFetched,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem("snmpwatch-alert-sound-muted", String(alertsMuted));
    } catch {
      // A preferência de áudio em memória continua válida sem localStorage.
    }
  }, [alertsMuted]);

  useEffect(() => {
    if (isCollapsed) setIsResizing(false);
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      if (!isResizing) return;
      const sidebarLeft = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = event.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH)
        setSidebarWidth(newWidth);
    };
    const handleMouseUp = () => setIsResizing(false);
    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar
          collapsible="icon"
          className="border-r border-sidebar-border bg-sidebar"
          disableTransition={isResizing}
        >
          <SidebarHeader className="h-14 min-h-14 justify-center border-b border-sidebar-border group-data-[collapsible=icon]:p-1.5">
            <div className="flex w-full items-center gap-3 px-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
              <button
                onClick={toggleSidebar}
                className="flex shrink-0 items-center justify-center transition"
                aria-label="Alternar navegação"
              >
                {useAnimatedLogo ? (
                  <AnimatedLogo
                    size={36}
                    layoutId={LOGIN_LOGO_LAYOUT_ID}
                    className="rounded-xl bg-sidebar-primary text-sidebar-primary-foreground"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground">
                    <Activity className="h-4 w-4" />
                  </div>
                )}
              </button>
              {!isCollapsed && (
                <div className="min-w-0">
                  <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-sidebar-primary">
                    SNMPWatch
                  </p>
                  <p className="truncate text-xs text-[#7b8581]">
                    Operational console
                  </p>
                </div>
              )}
            </div>
          </SidebarHeader>
          <SidebarContent className="gap-0 py-3">
            {menuSections.map(section => {
              const filteredItems =
                section.title === "Administração" && user?.role !== "admin"
                  ? section.items.filter(item => item.path === "/usuarios")
                  : section.items;
              
              if (filteredItems.length === 0) return null;
              
              return (
                <div key={section.title} className="mb-4">
                  {!isCollapsed && (
                    <p className="mb-1 px-4 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
                      {section.title}
                    </p>
                  )}
                  <SidebarMenu className="px-2">
                    {filteredItems.map(item => {
                      const isActive =
                        location === item.path ||
                        location.startsWith(`${item.path}?`) ||
                        (item.path !== "/" &&
                          location.startsWith(`${item.path}/`));
                      const badgeCount =
                        item.path === "/alertas"
                          ? criticalAlertsCount
                          : item.path === "/whatsapp"
                            ? unreadWhatsAppCount
                            : 0;
                      const badgeLabel =
                        item.path === "/alertas"
                          ? `${badgeCount} alertas críticos ativos`
                          : `${badgeCount} mensagens novas`;
                      return (
                        <SidebarMenuItem key={item.path}>
                          <SidebarMenuButton
                            isActive={isActive}
                            onClick={() => setLocation(item.path)}
                            tooltip={item.label}
                            className={`mb-0.5 h-9 rounded-md font-normal transition ${isActive ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"}`}
                          >
                            <item.icon
                              className={`h-[17px] w-[17px] ${badgeCount > 0 ? "text-amber-500" : isActive ? "text-sidebar-primary" : ""}`}
                            />
                            <span>{item.label}</span>
                          </SidebarMenuButton>
                          {badgeCount > 0 && (
                            <SidebarMenuBadge
                              className="bg-amber-500 text-white dark:bg-amber-400 dark:text-amber-950"
                              aria-label={badgeLabel}
                            >
                              {item.path === "/whatsapp" && badgeCount > 99
                                ? "99+"
                                : badgeCount}
                            </SidebarMenuBadge>
                          )}
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </div>
              );
            })}
          </SidebarContent>
          <SidebarFooter className="border-t border-sidebar-border p-3">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex w-full items-center gap-3 rounded-xl px-1 py-2 text-left transition hover:bg-sidebar-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:justify-center">
                  <Avatar className="h-9 w-9 shrink-0 border border-sidebar-border bg-sidebar">
                    <AvatarFallback className="bg-sidebar-accent text-xs font-semibold text-sidebar-accent-foreground">
                      {user?.name?.charAt(0).toUpperCase() || "U"}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
                    <p className="truncate text-sm font-medium text-sidebar-foreground">
                      {user?.name || "Usuário"}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-sidebar-foreground/70">
                      {user?.role === "admin" ? "Administrador" : "Assistente"}
                    </p>
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer text-red-700 focus:text-red-700"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Sair da sessão
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
        </Sidebar>
        <div
          className={`absolute right-0 top-0 z-50 h-full w-1 cursor-col-resize hover:bg-sidebar-primary/20 ${isCollapsed ? "hidden" : ""}`}
          onMouseDown={() => !isCollapsed && setIsResizing(true)}
        />
      </div>
      <SidebarInset
        className={`bg-background ${
          isWhatsAppRoute
            ? "max-md:h-dvh max-md:min-h-0 max-md:overflow-hidden"
            : ""
        }`}
      >
        <EnvironmentTopbar
          isMobile={isMobile}
          activeLabel={activeMenuItem?.label ?? "Menu"}
          loading={environmentLoading}
          temperature={temperatureMetric}
          humidity={humidityMetric}
          dewPoint={dewPointMetric}
          alertsMuted={alertsMuted}
          audioBlocked={audioBlocked}
          hiddenOnMobile={isWhatsAppRoute}
          onToggleAlerts={() => {
            if (audioBlocked && !alertsMuted) {
              playOperationalAlert();
              return;
            }
            setAlertsMuted(value => !value);
            setAudioBlocked(false);
          }}
        />
        <main
          className={`flex min-h-0 flex-1 flex-col pb-16 ${
            isWhatsAppRoute
              ? "max-md:h-full max-md:overflow-hidden max-md:pb-0"
              : ""
          }`}
        >
          <div
            className={
              pageLayout === "flush"
                ? "app-page-content app-page-content--flush"
                : "app-page-content"
            }
          >
            {children}
          </div>
        </main>
        <footer
          className={`fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-card/95 px-[var(--page-padding-x)] py-2 backdrop-blur ${isCollapsed ? "lg:left-[var(--sidebar-width-icon)]" : "lg:left-[var(--sidebar-width)]"} ${
            isWhatsAppRoute ? "max-md:hidden" : ""
          }`}
        >
          <div className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground sm:justify-between">
            <span className="font-medium text-foreground">
              Criado por Erickson Inacio
            </span>
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              <a
                href="mailto:analista.erickson@gmail.com"
                className="inline-flex items-center gap-1.5 transition-colors hover:text-primary"
              >
                <Mail className="h-3 w-3" />
                <span className="hidden sm:inline">analista.erickson@gmail.com</span>
                <span className="sm:hidden">E-mail</span>
              </a>
              <a
                href="https://wa.me/5566992356909"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 transition-colors hover:text-primary"
              >
                <MessageCircle className="h-3 w-3" />
                <span className="hidden sm:inline">(66) 99235-6909</span>
                <span className="sm:hidden">WhatsApp</span>
              </a>
              <a
                href="https://www.linkedin.com/in/erickson-inacio-dos-santos/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 transition-colors hover:text-primary"
              >
                <Linkedin className="h-3 w-3" />
                LinkedIn
              </a>
            </div>
          </div>
        </footer>
      </SidebarInset>
    </>
  );
}

function EnvironmentTopbar({
  isMobile,
  activeLabel,
  loading,
  temperature,
  humidity,
  dewPoint,
  alertsMuted,
  audioBlocked,
  onToggleAlerts,
  hiddenOnMobile = false,
}: {
  isMobile: boolean;
  activeLabel: string;
  loading: boolean;
  temperature?: { valueNumeric: number | null; valueText: string | null };
  humidity?: { valueNumeric: number | null; valueText: string | null };
  dewPoint?: { valueNumeric: number | null; valueText: string | null };
  alertsMuted: boolean;
  audioBlocked: boolean;
  onToggleAlerts: () => void;
  hiddenOnMobile?: boolean;
}) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const { settings: environmentAlertSettings } = useEnvironmentAlertSettings();
  const [currentDate, setCurrentDate] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setCurrentDate(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const dateLabel = currentDate
    .toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    })
    .replaceAll(" de ", " ")
    .replaceAll(".", "");
  const timeLabel = currentDate.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const shortTimeLabel = currentDate.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const temperatureAlert =
    temperature?.valueNumeric !== null &&
    temperature?.valueNumeric !== undefined &&
    (temperature.valueNumeric < 0 ||
      temperature.valueNumeric >= environmentAlertSettings.temperatureHigh);
  const humidityAlert =
    humidity?.valueNumeric !== null &&
    humidity?.valueNumeric !== undefined &&
    (humidity.valueNumeric < 20 ||
      humidity.valueNumeric >= environmentAlertSettings.humidityHigh);
  const hasAlert = temperatureAlert || humidityAlert;
  const environmentAlertMessage = [
    temperatureAlert
      ? temperature?.valueNumeric !== null &&
        temperature?.valueNumeric !== undefined &&
        temperature.valueNumeric >= environmentAlertSettings.temperatureHigh
        ? "Temperatura alta"
        : "Temperatura baixa"
      : null,
    humidityAlert
      ? humidity?.valueNumeric !== null &&
        humidity?.valueNumeric !== undefined &&
        humidity.valueNumeric >= environmentAlertSettings.humidityHigh
        ? "Umidade alta"
        : "Umidade baixa"
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const formatValue = (metric?: {
    valueNumeric: number | null;
    valueText: string | null;
  }) => {
    if (!metric) return "Sem leitura";
    if (metric.valueNumeric !== null)
      return `${Number(metric.valueNumeric.toFixed(2))}${metric.valueText?.includes("%") ? " %" : " °C"}`;
    return metric.valueText || "Sem leitura";
  };
  const temperatureValue = loading ? "…" : formatValue(temperature);
  const humidityValue = loading ? "…" : formatValue(humidity);
  const dewPointValue = loading ? "…" : formatValue(dewPoint);
  return (
    <div
      className={`sticky top-0 z-40 shrink-0 ${
        hiddenOnMobile ? "max-md:hidden" : ""
      }`}
    >
      <div className="flex h-14 w-full items-center justify-end px-[var(--page-padding-x)] max-md:h-auto max-md:min-h-12 max-md:px-0 max-md:pt-0">
        <div
          className={`flex h-10 w-full max-w-[900px] min-w-0 items-center gap-3 rounded-md border border-border bg-card/95 px-3 shadow-sm backdrop-blur max-md:h-auto max-md:min-h-12 max-md:max-w-none max-md:flex-wrap max-md:gap-x-2 max-md:gap-y-1 max-md:rounded-none max-md:border-x-0 max-md:border-t-0 max-md:py-1 max-md:shadow-none sm:px-4 ${hasAlert ? "environment-alert-glow" : ""}`}
        >
          {isMobile && (
            <>
              <SidebarTrigger className="h-8 w-8 shrink-0 rounded-md" />
              <span className="hidden text-sm font-medium text-foreground sm:inline">
                {activeLabel}
              </span>
            </>
          )}
          <div className="flex min-w-0 flex-1 items-center justify-between gap-3 max-md:flex-wrap max-md:gap-x-2 max-md:gap-y-1">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${hasAlert ? "bg-destructive" : loading ? "bg-warning" : temperature || humidity ? "bg-success" : "bg-muted-foreground"}`}
              />
              <span className="truncate font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Ambiente
              </span>
              {hasAlert && (
                <span
                  role="status"
                  aria-live="polite"
                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive"
                  title={`Leituras fora do limite configurado: ${environmentAlertMessage}`}
                >
                  <span className="truncate">{environmentAlertMessage}</span>
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-3 text-xs max-md:ml-auto max-md:flex-wrap max-md:justify-end max-md:gap-1 sm:gap-4">
              <span
                className="hidden whitespace-nowrap font-mono text-muted-foreground sm:inline"
                aria-label={`Data e hora atuais: ${dateLabel}, ${timeLabel}`}
              >
                {dateLabel} · {timeLabel}
              </span>
              <span
                className="whitespace-nowrap font-mono text-muted-foreground sm:hidden"
                aria-label={`Hora atual: ${shortTimeLabel}`}
              >
                {shortTimeLabel}
              </span>
              <button
                type="button"
                onClick={toggleTheme}
                aria-pressed={resolvedTheme === "dark"}
                aria-label={
                  resolvedTheme === "dark"
                    ? "Ativar tema claro"
                    : "Ativar tema escuro"
                }
                title={
                  resolvedTheme === "dark"
                    ? "Ativar tema claro"
                    : "Ativar tema escuro"
                }
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {resolvedTheme === "dark" ? (
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={onToggleAlerts}
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${audioBlocked ? "text-warning" : "text-muted-foreground"}`}
                aria-label={
                  alertsMuted
                    ? "Ativar som dos eventos"
                    : "Silenciar som dos eventos"
                }
                title={
                  audioBlocked
                    ? "O navegador bloqueou o áudio; clique para ativar"
                    : alertsMuted
                      ? "Som dos eventos silenciado"
                      : "Som dos eventos ativo"
                }
              >
                {alertsMuted ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline text-[11px]">
                  {audioBlocked
                    ? "Áudio bloqueado"
                    : alertsMuted
                      ? "Som off"
                      : "Som on"}
                </span>
              </button>
              <span
                className={
                  temperatureAlert
                    ? "font-semibold text-destructive"
                    : "text-foreground"
                }
                role="img"
                aria-label={`Temperatura: ${temperatureValue}`}
                title={`Temperatura: ${temperatureValue}`}
              >
                <Thermometer className="mr-1 inline h-3 w-3 text-muted-foreground" />
                <span
                  className={
                    temperatureValue === "Sem leitura" ? "max-sm:hidden" : ""
                  }
                >
                  {temperatureValue}
                </span>
              </span>
              <span
                className={
                  humidityAlert
                    ? "font-semibold text-destructive"
                    : "text-foreground"
                }
                role="img"
                aria-label={`Umidade: ${humidityValue}`}
                title={`Umidade: ${humidityValue}`}
              >
                <Droplets className="mr-1 inline h-3 w-3 text-muted-foreground" />
                <span
                  className={
                    humidityValue === "Sem leitura" ? "max-sm:hidden" : ""
                  }
                >
                  {humidityValue}
                </span>
              </span>
              <span
                className="text-foreground"
                role="img"
                aria-label={`Ponto de orvalho: ${dewPointValue}`}
                title={`Ponto de orvalho: ${dewPointValue}`}
              >
                <Droplets className="mr-1 inline h-3 w-3 text-muted-foreground" />
                <span
                  className={dewPointValue === "Sem leitura" ? "max-sm:hidden" : ""}
                >
                  {dewPointValue}
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function isUpsOnBattery(source?: string | null, batteryStatus?: string | null) {
  const normalizedSource = source?.trim().toLocaleLowerCase("pt-BR") ?? "";
  const hasUsableSource =
    normalizedSource.length > 0 &&
    !["não informado", "nao informado", "sem leitura"].includes(
      normalizedSource
    );
  if (hasUsableSource) return normalizedSource.includes("bateria");
  return batteryStatus?.trim().toLocaleLowerCase("pt-BR") === "em bateria";
}
