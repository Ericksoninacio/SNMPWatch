import { useNowTick } from "@/hooks/useNowTick";
import {
  getShiftActivityState,
  type ShiftActivityState,
} from "@/lib/shiftActivity";
import { trpc } from "@/lib/trpc";
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  BatteryWarning,
  Bus,
  CalendarDays,
  CheckCircle2,
  CircleDashed,
  Droplets,
  Globe2,
  Home as HomeIcon,
  MapPin,
  Maximize2,
  Minimize2,
  MoonStar,
  Palmtree,
  RefreshCw,
  ServerCog,
  ShieldAlert,
  Thermometer,
  UsersRound,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

type TvSeverity = "critical" | "warning" | "info";
type ShiftStatus = "work" | "home" | "off";
type ShiftTodayStatus = ShiftStatus | "vacation";

type TvAlert = {
  id: number;
  deviceName: string | null;
  deviceType: string | null;
  severity: TvSeverity;
  description: string;
  status: string;
  occurrenceCount: number;
  firstSeenAt: Date | string | null;
  lastSeenAt: Date | string | null;
  location: string | null;
  interfaces?: Array<{ label: string; value: number | null }>;
  department: string | null;
};

type TvMetrics = {
  total: number;
  online: number;
  offline: number;
  unknown: number;
  availability: number | null;
  openAlerts: number;
  computersOnline: number;
  computersTotal: number;
};

type TvUps = {
  deviceId: number;
  name: string;
  deviceStatus: string;
  reachable: boolean;
  onBattery: boolean;
  source: string | null;
  batteryStatus: string | null;
  loadPercent: number | null;
  chargePercent: number | null;
  runtimeMinutes: number | null;
  secondsOnBattery: number | null;
};

type TvEnvironment = {
  temperature: number | null;
  humidity: number | null;
  dewPoint: number | null;
  temperatureHigh: number;
  humidityHigh: number;
  sensorCount: number;
  alert: boolean;
};

const ALERT_SOUND = "/sounds/mgs-alert-sound.mp3";
const MUTE_STORAGE_KEY = "snmpwatch-tv-muted";

function severityMeta(severity: TvSeverity) {
  if (severity === "critical")
    return {
      label: "Crítico",
      bar: "bg-red-500",
      text: "text-red-300",
      chip: "border-red-500/40 bg-red-500/15 text-red-200",
      icon: ShieldAlert,
    };
  if (severity === "warning")
    return {
      label: "Aviso",
      bar: "bg-amber-500",
      text: "text-amber-300",
      chip: "border-amber-500/40 bg-amber-500/15 text-amber-200",
      icon: AlertTriangle,
    };
  return {
    label: "Info",
    bar: "bg-sky-500",
    text: "text-sky-300",
    chip: "border-sky-500/40 bg-sky-500/15 text-sky-200",
    icon: CircleDashed,
  };
}

function shiftStatusMeta(status: ShiftTodayStatus) {
  if (status === "vacation")
    return {
      label: "Férias",
      className: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
      icon: Palmtree,
    };
  if (status === "home")
    return {
      label: "Home Office",
      className: "border-violet-500/40 bg-violet-500/15 text-violet-200",
      icon: HomeIcon,
    };
  if (status === "off")
    return {
      label: "Folga",
      className: "border-slate-600 bg-slate-700/40 text-slate-300",
      icon: MoonStar,
    };
  return {
    label: "Presencial",
    className: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
    icon: MapPin,
  };
}

function activityPill(state: ShiftActivityState) {
  if (state === "coming")
    return {
      label: "Van vindo",
      title: "A caminho do trabalho",
      className: "border-sky-500/40 bg-sky-500/15 text-sky-200",
      icon: Bus,
    };
  if (state === "going-home")
    return {
      label: "Indo pra casa",
      title: "Deslocamento de saída",
      className: "border-amber-500/40 bg-amber-500/15 text-amber-200",
      icon: Bus,
    };
  if (state === "home")
    return {
      label: "",
      title: "Home office",
      className: "border-violet-500/40 bg-violet-500/15 text-violet-200",
      icon: HomeIcon,
    };
  return null;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || "")
    .join("");
}

function formatAlertTime(value: Date | string | null) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatAlertDate(value: Date | string | null) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
  });
}

function formatTimeSince(value: Date | string | null, now: number): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const ms = now - date.getTime();
  if (ms < 60_000) return null;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const mins = minutes % 60;
    return mins > 0 ? `${hours}h ${mins}min` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remainHours = hours % 24;
  return remainHours > 0 ? `${days}d ${remainHours}h` : `${days}d`;
}

function MetricTile({
  label,
  value,
  hint,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: typeof Activity;
  tone: "emerald" | "red" | "amber" | "cyan" | "blue" | "violet" | "slate";
}) {
  const tones = {
    emerald: "from-emerald-500/15 text-emerald-300 border-emerald-500/25",
    red: "from-red-500/15 text-red-300 border-red-500/25",
    amber: "from-amber-500/15 text-amber-300 border-amber-500/25",
    cyan: "from-cyan-500/15 text-cyan-300 border-cyan-500/25",
    blue: "from-blue-500/15 text-blue-300 border-blue-500/25",
    violet: "from-violet-500/15 text-violet-300 border-violet-500/25",
    slate: "from-slate-500/15 text-slate-300 border-slate-500/25",
  }[tone];
  return (
    <div
      className={`flex items-center gap-3 rounded-2xl border bg-gradient-to-br to-transparent p-3 sm:gap-4 sm:p-4 ${tones}`}
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5 sm:h-12 sm:w-12">
        <Icon className="h-5 w-5 sm:h-6 sm:w-6" />
      </div>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 sm:text-[11px]">
          {label}
        </p>
        <p className="text-2xl font-bold leading-tight tracking-tight text-white tabular-nums sm:text-4xl">
          {value}
        </p>
        <p className="truncate text-xs text-slate-400">{hint}</p>
      </div>
    </div>
  );
}

function formatRuntime(minutes: number | null | undefined) {
  if (minutes === null || minutes === undefined || minutes < 0) return null;
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`;
}

function UpsCard({ ups }: { ups: TvUps }) {
  const state = !ups.reachable
    ? "offline"
    : ups.onBattery
      ? "battery"
      : "normal";
  const runtime = formatRuntime(ups.runtimeMinutes);
  const lowCharge = ups.chargePercent !== null && ups.chargePercent <= 20;
  const config = {
    offline: {
      border: "border-slate-600/50 bg-slate-800/40",
      badge: "border-slate-500/40 bg-slate-600/30 text-slate-300",
      badgeLabel: "Offline",
      icon: WifiOff,
      iconClass: "text-slate-400",
    },
    battery: {
      border: "border-red-500/50 bg-red-500/10 ring-1 ring-red-500/25",
      badge: "border-red-500/50 bg-red-500/20 text-red-200",
      badgeLabel: "Em bateria",
      icon: BatteryWarning,
      iconClass: "text-red-300",
    },
    normal: {
      border: "border-emerald-500/30 bg-emerald-500/[0.07]",
      badge: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
      badgeLabel: "Rede elétrica",
      icon: Zap,
      iconClass: "text-emerald-300",
    },
  }[state];
  const Icon = config.icon;
  return (
    <div className={`rounded-xl border p-3.5 ${config.border}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon
            className={`h-5 w-5 shrink-0 ${config.iconClass} ${state === "battery" ? "pulse-dot" : ""}`}
          />
          <span className="truncate text-sm font-semibold text-white">
            {ups.name}
          </span>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${config.badge}`}
        >
          {config.badgeLabel}
        </span>
      </div>

      {state === "battery" && (
        <div className="mt-2.5">
          {runtime ? (
            <>
              <p className="text-3xl font-bold leading-none text-red-200 tabular-nums">
                {runtime}
              </p>
              <p className="mt-1 text-[11px] text-red-300/80">
                restantes para esgotar a bateria
              </p>
            </>
          ) : (
            <p className="text-sm font-medium text-red-200">
              Queda de energia — autonomia não informada pelo equipamento
            </p>
          )}
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="text-slate-300">
          Carga{" "}
          <span className="font-mono font-bold text-white">
            {ups.loadPercent === null ? "—" : `${ups.loadPercent}%`}
          </span>
        </span>
        <span className="text-slate-300">
          Bateria{" "}
          <span
            className={`font-mono font-bold ${lowCharge ? "text-red-300" : "text-white"}`}
          >
            {ups.chargePercent === null ? "—" : `${ups.chargePercent}%`}
          </span>
        </span>
        {state === "normal" && runtime && (
          <span className="text-slate-400">Autonomia ~{runtime}</span>
        )}
      </div>
    </div>
  );
}

function UpsStrip({ ups }: { ups: TvUps[] }) {
  const onBattery = ups.filter(item => item.reachable && item.onBattery);
  const offline = ups.filter(item => !item.reachable);
  const critical = onBattery.length > 0;
  return (
    <div
      className={`shrink-0 rounded-2xl border p-4 ${
        critical
          ? "border-red-500/40 bg-red-500/[0.08]"
          : "border-white/10 bg-white/[0.03]"
      }`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <BatteryCharging
            className={`h-5 w-5 ${critical ? "text-red-300" : "text-emerald-300"}`}
          />
          <h2 className="text-lg font-semibold text-white">Nobreaks</h2>
          <span className="text-xs text-slate-400">
            {ups.length} equipamento{ups.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {onBattery.length > 0 && (
            <span className="rounded-full bg-red-500/20 px-3 py-1 text-xs font-bold uppercase tracking-wide text-red-200">
              {onBattery.length} em bateria
            </span>
          )}
          {offline.length > 0 && (
            <span className="rounded-full bg-slate-600/30 px-3 py-1 text-xs font-bold uppercase tracking-wide text-slate-300">
              {offline.length} offline
            </span>
          )}
          {!critical && offline.length === 0 && (
            <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-200">
              Energia normal
            </span>
          )}
        </div>
      </div>
      <div className="grid gap-3 grid-cols-2 xl:grid-cols-4">
        {ups.map(item => (
          <UpsCard key={item.deviceId} ups={item} />
        ))}
      </div>
    </div>
  );
}

/**
 * Painel público para TV (wallboard). Não exige login, oculta a navegação
 * lateral e reproduz os alertas (som + feed). Atualiza sozinho a cada 15 s.
 */
export default function TvScreen() {
  const query = trpc.tv.summary.useQuery(undefined, {
    refetchInterval: 15_000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const now = useNowTick(1000);
  const [muted, setMuted] = useState(() => {
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const seenAlertIds = useRef<Set<number>>(new Set());
  const initialized = useRef(false);

  const data = query.data;
  const summary = data?.summary ?? null;
  const alerts = data?.alerts ?? [];
  const shift = data?.shift;
  const ups = data?.ups ?? [];
  const computersSummary = data?.computers ?? { localNetwork: 0, vpn: 0 };
  const environment = data?.environment ?? null;
  const temperatureAlert =
    environment !== null &&
    environment.temperature !== null &&
    environment.temperature >= environment.temperatureHigh;
  const humidityAlert =
    environment !== null &&
    environment.humidity !== null &&
    environment.humidity >= environment.humidityHigh;

  const nowDate = new Date(now);
  const timeLabel = nowDate.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const dateLabel = nowDate
    .toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "2-digit",
      month: "long",
      year: "numeric",
    })
    .replace(/ de /g, " ")
    .replace(".", "");

  const playSound = (volume = 0.85) => {
    if (muted) return;
    try {
      const audio = new Audio(ALERT_SOUND);
      audio.volume = volume;
      void audio.play().catch(() => setAudioBlocked(true));
    } catch {
      setAudioBlocked(true);
    }
  };

  // Toca o som quando surge um novo alerta crítico.
  useEffect(() => {
    if (!data) return;
    const current = data.alerts;
    if (!initialized.current) {
      current.forEach(alert => seenAlertIds.current.add(alert.id));
      initialized.current = true;
      return;
    }
    const hasNewCritical = current.some(
      alert =>
        alert.severity === "critical" && !seenAlertIds.current.has(alert.id)
    );
    if (hasNewCritical) playSound();
    current.forEach(alert => seenAlertIds.current.add(alert.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const enableAudio = () => {
    setMuted(false);
    setAudioBlocked(false);
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, "false");
    } catch {
      /* sem localStorage */
    }
    // Dispara o som dentro do gesto do usuário para liberar a reprodução.
    const audio = new Audio(ALERT_SOUND);
    audio.volume = 0.85;
    audio
      .play()
      .then(() => setAudioBlocked(false))
      .catch(() => setAudioBlocked(true));
  };

  const toggleMute = () => {
    setMuted(prev => {
      const next = !prev;
      try {
        localStorage.setItem(MUTE_STORAGE_KEY, String(next));
      } catch {
        /* sem localStorage */
      }
      if (!next) {
        const audio = new Audio(ALERT_SOUND);
        audio.volume = 0.85;
        void audio.play().catch(() => setAudioBlocked(true));
      }
      return next;
    });
  };

  const toggleFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.();
      } else {
        void document.exitFullscreen?.();
      }
    } catch {
      /* fullscreen indisponível */
    }
  };

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const shiftTimes = new Map(
    (shift?.shifts ?? []).map(item => [item.id, item])
  );
  const currentShiftNames =
    shift?.shifts
      .filter(item => (shift?.currentShiftIds ?? []).includes(item.id))
      .map(item => item.name) ?? [];
  // Quem está de férias não aparece na lista individual — fica resumido no
  // rodapé, no mesmo formato usado no card "Quem trabalha hoje" do dashboard.
  const workingEntries = (shift?.entries ?? []).filter(
    entry => entry.status === "work" || entry.status === "home"
  );
  const offEntries = (shift?.entries ?? []).filter(
    entry => entry.status === "off"
  );
  const onVacationToday = (shift?.entries ?? []).filter(
    entry => entry.status === "vacation"
  );
  const criticalCount = alerts.filter(a => a.severity === "critical").length;

  return (
    // Em telas xl+ mantém o wallboard fixo (sem rolagem, como numa TV);
    // em celulares e tablets a página rola normalmente (min-h-dvh respeita a
    // barra do navegador móvel) e os painéis empilham com altura natural.
    <div className="flex min-h-dvh w-full flex-col bg-[radial-gradient(ellipse_at_top,_#0b1a2b_0%,_#020617_55%)] text-slate-100 xl:h-screen xl:overflow-hidden">
      {/* Cabeçalho */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-white/10 px-4 py-3 sm:px-8 sm:py-4">
        <div className="flex min-w-0 flex-wrap items-center gap-3 sm:gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30 sm:h-12 sm:w-12">
            <Activity className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div>
            <p className="font-mono text-xs font-bold uppercase tracking-[0.3em] text-emerald-300">
              SNMPWatch
            </p>
            <p className="text-sm text-slate-400">
              Monitoramento de infraestrutura · ao vivo
            </p>
          </div>
          <span
            className={`ml-2 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${
              query.isError
                ? "border-red-500/40 bg-red-500/10 text-red-300"
                : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                query.isError ? "bg-red-400" : "pulse-dot bg-emerald-400"
              }`}
            />
            {query.isError ? "Sem conexão" : "Conectado"}
          </span>
        </div>

        {/* Ambiente do datacenter (temperatura + umidade + ponto de orvalho) */}
        {environment && environment.sensorCount > 0 && (
          <div className="flex items-center gap-2 sm:gap-2.5">
            <div
              className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-1.5 sm:px-3.5 sm:py-2 ${
                temperatureAlert
                  ? "border-red-500/40 bg-red-500/10"
                  : "border-white/10 bg-white/5"
              }`}
              title={`Limite configurado: ${environment.temperatureHigh}°C`}
            >
              <Thermometer
                className={`h-5 w-5 shrink-0 sm:h-6 sm:w-6 ${temperatureAlert ? "pulse-dot text-red-300" : "text-sky-300"}`}
              />
              <div className="leading-tight">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Temperatura
                </p>
                <p
                  className={`font-mono text-base font-bold tabular-nums sm:text-xl ${temperatureAlert ? "text-red-200" : "text-white"}`}
                >
                  {environment.temperature === null
                    ? "—"
                    : `${environment.temperature.toFixed(1)}°C`}
                </p>
              </div>
            </div>
            <div
              className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-1.5 sm:px-3.5 sm:py-2 ${
                humidityAlert
                  ? "border-red-500/40 bg-red-500/10"
                  : "border-white/10 bg-white/5"
              }`}
              title={`Limite configurado: ${environment.humidityHigh}%`}
            >
              <Droplets
                className={`h-5 w-5 shrink-0 sm:h-6 sm:w-6 ${humidityAlert ? "pulse-dot text-red-300" : "text-cyan-300"}`}
              />
              <div className="leading-tight">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Umidade
                </p>
                <p
                  className={`font-mono text-base font-bold tabular-nums sm:text-xl ${humidityAlert ? "text-red-200" : "text-white"}`}
                >
                  {environment.humidity === null
                    ? "—"
                    : `${Math.round(environment.humidity)}%`}
                </p>
              </div>
            </div>
            <div
              className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1.5 sm:px-3.5 sm:py-2"
              title="Ponto de orvalho"
            >
              <Droplets className="h-5 w-5 shrink-0 text-blue-300 sm:h-6 sm:w-6" />
              <div className="leading-tight">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Ponto de orvalho
                </p>
                <p className="font-mono text-base font-bold tabular-nums text-white sm:text-xl">
                  {environment.dewPoint === null
                    ? "—"
                    : `${environment.dewPoint.toFixed(1)}°C`}
                </p>
              </div>
            </div>
            {environment.sensorCount > 1 && (
              <span className="hidden text-[11px] text-slate-500 xl:inline">
                {environment.sensorCount} sensores
              </span>
            )}
          </div>
        )}

        <div className="flex items-center gap-2.5 sm:gap-4">
          <div className="text-right">
            <p className="font-mono text-2xl font-bold leading-none tracking-tight text-white tabular-nums sm:text-3xl xl:text-4xl">
              {timeLabel}
            </p>
            <p className="mt-1 text-xs capitalize text-slate-400 sm:text-sm">
              {dateLabel}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`hidden whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium sm:inline ${
                muted
                  ? "bg-slate-700/50 text-slate-400"
                  : "bg-emerald-500/10 text-emerald-300"
              }`}
            >
              {muted ? "Som off" : "Som on"}
            </span>
            <button
              type="button"
              onClick={toggleMute}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/10 hover:text-white"
              aria-label={
                muted ? "Ativar som dos alertas" : "Silenciar alertas"
              }
              title={muted ? "Ativar som" : "Silenciar"}
            >
              {muted ? (
                <VolumeX className="h-5 w-5" />
              ) : (
                <Volume2 className="h-5 w-5" />
              )}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition hover:bg-white/10 hover:text-white"
              aria-label={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
              title={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
            >
              {isFullscreen ? (
                <Minimize2 className="h-5 w-5" />
              ) : (
                <Maximize2 className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Aviso de som bloqueado */}
      {audioBlocked && !muted && (
        <button
          type="button"
          onClick={enableAudio}
          className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/15 px-4 py-2 text-center text-sm font-semibold text-amber-200 transition hover:bg-amber-500/25 sm:px-8"
        >
          <VolumeX className="h-4 w-4" />
          Som bloqueado pelo navegador — clique aqui para ativar os alertas
          sonoros
        </button>
      )}

      {/* Corpo */}
      {query.isLoading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <RefreshCw className="h-10 w-10 animate-spin text-emerald-300" />
          <p className="text-lg text-slate-400">Carregando painel…</p>
        </div>
      ) : query.isError || !data ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
          <WifiOff className="h-12 w-12 text-red-300" />
          <p className="text-xl font-semibold text-white">
            Não foi possível conectar ao servidor
          </p>
          <p className="max-w-md text-slate-400">
            O painel tentará reconectar automaticamente. Verifique a conexão de
            rede.
          </p>
          <button
            type="button"
            onClick={() => query.refetch()}
            className="mt-2 rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
          >
            Tentar novamente
          </button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 sm:gap-5 sm:p-6">
          {/* Métricas */}
          {summary ? (
            <section className="grid shrink-0 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-7">
              <MetricTile
                label="Equipamentos online"
                value={summary.online}
                hint={`${summary.online}/${summary.total} monitorados`}
                icon={CheckCircle2}
                tone="emerald"
              />
              <MetricTile
                label="Offline"
                value={summary.offline}
                hint={
                  summary.offline ? "requer atenção" : "sem indisponibilidades"
                }
                icon={WifiOff}
                tone={summary.offline ? "red" : "slate"}
              />
              <MetricTile
                label="Sem coleta"
                value={summary.unknown}
                hint="status ainda não confirmado"
                icon={CircleDashed}
                tone={summary.unknown ? "amber" : "slate"}
              />
              <MetricTile
                label="Disponibilidade"
                value={
                  summary.availability === null
                    ? "—"
                    : `${summary.availability}%`
                }
                hint="hosts online / total"
                icon={Activity}
                tone="cyan"
              />
              <MetricTile
                label="Alertas abertos"
                value={alerts.length}
                hint={`${criticalCount} crítico${criticalCount === 1 ? "" : "s"}`}
                icon={AlertTriangle}
                tone={alerts.length ? "red" : "emerald"}
              />
              <MetricTile
                label="Rede local"
                value={computersSummary.localNetwork}
                hint="Computadores GLPI"
                icon={Wifi}
                tone="blue"
              />
              <MetricTile
                label="VPN"
                value={computersSummary.vpn}
                hint="Computadores GLPI"
                icon={Globe2}
                tone="violet"
              />
            </section>
          ) : (
            <div className="flex shrink-0 items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-5 py-4 text-amber-200">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <p className="text-sm">
                Banco de dados indisponível — os indicadores não foram
                carregados.
              </p>
            </div>
          )}

          {/* Nobreaks */}
          {ups.length > 0 && <UpsStrip ups={ups} />}

          {/* Alertas + Escala */}
          <section className="grid gap-4 sm:gap-5 xl:min-h-0 xl:flex-1 xl:grid-cols-[1.6fr_1fr]">
            {/* Feed de alertas */}
            <div className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] xl:min-h-0">
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
                <div className="flex items-center gap-3">
                  <ShieldAlert
                    className={`h-5 w-5 ${criticalCount ? "text-red-300" : "text-slate-400"}`}
                  />
                  <h2 className="text-lg font-semibold text-white">
                    Alertas ativos
                  </h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-sm font-bold tabular-nums ${
                      alerts.length
                        ? "bg-red-500/20 text-red-200"
                        : "bg-emerald-500/20 text-emerald-200"
                    }`}
                  >
                    {alerts.length}
                  </span>
                </div>
                {criticalCount > 0 && (
                  <span className="rounded-full bg-red-500/20 px-3 py-1 text-xs font-bold uppercase tracking-wide text-red-200">
                    {criticalCount} crítico{criticalCount === 1 ? "" : "s"}
                  </span>
                )}
              </div>
              <div className="min-h-[240px] p-4 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
                {alerts.length === 0 ? (
                  <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 text-center xl:h-full">
                    <CheckCircle2 className="h-12 w-12 text-emerald-300" />
                    <p className="text-lg font-semibold text-emerald-200">
                      Nenhum alerta ativo
                    </p>
                    <p className="text-sm text-slate-400">
                      Todos os equipamentos dentro da normalidade.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {alerts.map(alert => {
                      const meta = severityMeta(alert.severity);
                      const Icon = meta.icon;
                      const openSince = formatTimeSince(
                        alert.firstSeenAt,
                        now
                      );
                      return (
                        <li
                          key={alert.id}
                          className="flex items-stretch gap-3 overflow-hidden rounded-xl border border-white/10 bg-white/[0.04]"
                        >
                          <span className={`w-1.5 shrink-0 ${meta.bar}`} />
                          <div className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-3 sm:gap-4 sm:pr-4">
                            <div
                              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${meta.chip}`}
                            >
                              <Icon className="h-5 w-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-base font-semibold text-white">
                                  {alert.deviceName ||
                                    `Equipamento #${alert.id}`}
                                </span>
                                <span
                                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${meta.chip}`}
                                >
                                  {meta.label}
                                </span>
                                {alert.occurrenceCount > 1 && (
                                  <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-300">
                                    ×{alert.occurrenceCount}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-sm text-slate-300">
                                {alert.description}
                              </p>
                              {alert.interfaces &&
                                alert.interfaces.length > 0 && (
                                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {alert.interfaces
                                      .slice(0, 3)
                                      .map((iface, index) => (
                                        <span
                                          key={`${alert.id}-${index}`}
                                          className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-slate-200"
                                        >
                                          {iface.label}
                                          {iface.value !== null &&
                                            iface.value > 0 && (
                                              <span className="rounded-full bg-white/15 px-1.5 font-bold text-white">
                                                {iface.value}
                                              </span>
                                            )}
                                        </span>
                                      ))}
                                    {alert.interfaces.length > 3 && (
                                      <span className="self-center text-[11px] text-slate-500">
                                        +{alert.interfaces.length - 3}
                                      </span>
                                    )}
                                  </div>
                                )}
                              <p className="mt-0.5 truncate text-xs text-slate-500">
                                {[alert.location, alert.department]
                                  .filter(Boolean)
                                  .join(" · ") || "Local não informado"}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="font-mono text-sm font-semibold text-white tabular-nums">
                                {formatAlertDate(alert.firstSeenAt)}{" "}
                                {formatAlertTime(alert.firstSeenAt)}
                              </p>
                              <p className="text-[10px] uppercase tracking-wide text-slate-500">
                                aberto desde
                              </p>
                              {openSince && (
                                <p className="mt-0.5 font-mono text-xs font-bold text-amber-300 tabular-nums">
                                  {openSince}
                                </p>
                              )}
                              <p className="mt-0.5 text-[10px] uppercase tracking-wide text-slate-600">
                                {alert.status === "acknowledged"
                                  ? "reconhecido"
                                  : "aberto"}
                              </p>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {/* Escala do dia */}
            <div className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] xl:min-h-0">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-300">
                    <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-emerald-300" />
                    Escala da equipe
                  </span>
                  <h2 className="text-base font-semibold text-white">
                    Quem trabalha hoje
                  </h2>
                  <span className="inline-flex min-w-0 items-center gap-1 text-xs capitalize text-slate-400">
                    <CalendarDays className="h-3.5 w-3.5 shrink-0 text-emerald-300/80" />
                    <span className="truncate">{shift?.dateLabel ?? ""}</span>
                  </span>
                </div>
                {currentShiftNames.length > 0 && (
                  <span
                    className="shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-300"
                    title="Turno em horário de trabalho neste momento"
                  >
                    Agora: {currentShiftNames.join(" · ")}
                  </span>
                )}
              </div>
              <div className="min-h-[240px] p-4 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
                {workingEntries.length === 0 ? (
                  <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 text-center xl:h-full">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-800 text-slate-500">
                      <UsersRound className="h-5 w-5" />
                    </div>
                    <p className="text-sm font-semibold text-slate-300">
                      Ninguém escalado hoje
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/10">
                    {workingEntries.map(entry => {
                      const meta = shiftStatusMeta(entry.status);
                      const StatusIcon = meta.icon;
                      const times =
                        entry.shiftId !== null
                          ? shiftTimes.get(entry.shiftId)
                          : undefined;
                      const isCurrentShift =
                        entry.shiftId !== null &&
                        (shift?.currentShiftIds ?? []).includes(entry.shiftId);
                      // workingEntries já contém apenas status "work" | "home".
                      const activity = getShiftActivityState({
                        status: entry.status as "work" | "home",
                        startTime: times?.startTime ?? null,
                        endTime: times?.endTime ?? null,
                        now: nowDate,
                      });
                      const hasFixedHours = Boolean(
                        times?.startTime && times?.endTime
                      );
                      const outsideHours =
                        hasFixedHours &&
                        !isCurrentShift &&
                        activity !== "coming" &&
                        activity !== "going-home";
                      const activityInfo =
                        activity === "coming" || activity === "going-home"
                          ? activityPill(activity)
                          : null;
                      const ActivityIcon = activityInfo?.icon;
                      const coverageNote =
                        entry.covering.length > 0
                          ? `Cobrindo ${entry.covering.join(" e ")}`
                          : entry.coveredBy.length > 0
                            ? `Coberto por ${entry.coveredBy.join(" e ")}`
                            : null;
                      return (
                        <div
                          key={entry.userId}
                          className={`flex items-center justify-between gap-3 py-2.5 ${
                            outsideHours ? "opacity-60" : ""
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-xs font-semibold text-emerald-300">
                              {initials(entry.name)}
                            </div>
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-white">
                                {outsideHours && (
                                  <span
                                    className="inline-flex shrink-0 text-slate-500"
                                    title="Fora do horário de trabalho — já em casa"
                                  >
                                    <HomeIcon className="h-3.5 w-3.5" />
                                  </span>
                                )}
                                {entry.name}
                                {isCurrentShift && (
                                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-px font-mono text-[9px] font-bold uppercase tracking-wide text-emerald-300">
                                    Agora
                                  </span>
                                )}
                                {activityInfo && ActivityIcon && (
                                  <span
                                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-px font-mono text-[9px] font-bold uppercase tracking-wide ${activityInfo.className}`}
                                    title={activityInfo.title}
                                  >
                                    <ActivityIcon className="h-3 w-3" />
                                    {activityInfo.label}
                                  </span>
                                )}
                              </p>
                              <p className="truncate font-mono text-[10px] text-slate-400">
                                {entry.shiftName} · {entry.shiftHours}
                              </p>
                              {coverageNote && (
                                <p className="truncate text-[11px] text-violet-300">
                                  {coverageNote}
                                </p>
                              )}
                            </div>
                          </div>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
                          >
                            <StatusIcon className="h-3 w-3" />
                            {meta.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                {onVacationToday.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-3 text-[11px] text-cyan-300">
                    <Palmtree className="h-3.5 w-3.5 shrink-0" />
                    <span className="font-medium">Férias hoje:</span>
                    <span className="truncate">
                      {onVacationToday.map(entry =>
                        entry.vacationReturn
                          ? `${entry.name} (retorno ${entry.vacationReturn})`
                          : entry.name
                      )}
                    </span>
                  </div>
                )}
                {offEntries.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-3 text-[11px] text-slate-500">
                    <MoonStar className="h-3.5 w-3.5 shrink-0" />
                    <span className="font-medium text-slate-400">
                      Folga hoje:
                    </span>
                    <span className="truncate">
                      {offEntries.map(entry => entry.name).join(" · ")}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Rodapé */}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/10 px-4 py-2.5 text-xs text-slate-500 sm:px-8">
        <span className="inline-flex items-center gap-2">
          <ServerCog className="h-3.5 w-3.5" />
          SNMPWatch · painel público para TV
        </span>
        <span className="font-mono tabular-nums">
          {data ? `Atualizado ${formatAlertTime(data.serverTime)}` : "—"}
        </span>
      </footer>
    </div>
  );
}
