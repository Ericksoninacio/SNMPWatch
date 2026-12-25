import { useAuth } from "@/_core/hooks/useAuth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useNowTick } from "@/hooks/useNowTick";
import {
  getShiftActivityState,
  type ShiftActivityState,
} from "@/lib/shiftActivity";
import { trpc } from "@/lib/trpc";
import {
  ArrowUpRight,
  Bus,
  CalendarDays,
  Home as HomeIcon,
  MapPin,
  MoonStar,
  Palmtree,
  RefreshCw,
  UsersRound,
} from "lucide-react";
import { useLocation } from "wouter";

type ShiftStatus = "work" | "home" | "off";

type ShiftTodayStatus = ShiftStatus | "vacation";

type ShiftTodayEntry = {
  userId: number;
  name: string;
  username: string | null;
  shiftId: number | null;
  shiftName: string;
  shiftHours: string;
  status: ShiftTodayStatus;
  onVacation: boolean;
  vacationReturn: string | null;
  coverageNeeded: boolean;
  covering: string[];
  coveredBy: string[];
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() || "")
    .join("");
}

function statusMeta(status: ShiftStatus) {
  if (status === "home")
    return {
      label: "Home Office",
      className:
        "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
      icon: HomeIcon,
    };
  if (status === "off")
    return {
      label: "Folga",
      className: "border-border bg-muted text-muted-foreground",
      icon: MoonStar,
    };
  return {
    label: "Presencial",
    className:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    icon: MapPin,
  };
}

/**
 * Indicador de deslocamento em tempo real: van vindo (faltando até 40 min
 * para o turno), van indo pra casa (até 40 min após o fim) ou a casa para
 * quem está em home office. Retorna null quando não há deslocamento a
 * destacar (turno ativo, folga ou horário variável).
 */
function activityMeta(state: ShiftActivityState) {
  if (state === "coming")
    return {
      label: "Van vindo",
      title: "A caminho do trabalho (faltando até 40 min para o turno)",
      className:
        "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
      icon: Bus,
    };
  if (state === "going-home")
    return {
      label: "Indo pra casa",
      title: "Deslocamento de saída (até 40 min após o fim do turno)",
      className:
        "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      icon: Bus,
    };
  if (state === "home")
    return {
      label: "",
      title: "Home office — trabalhando de casa",
      className:
        "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
      icon: HomeIcon,
    };
  return null;
}

/**
 * Card do dashboard com o retrato da escala do dia: quem está presencial,
 * quem está home office, quem cobre quem e qual turno está ativo agora.
 */
export function ShiftTodayCard() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const overview = trpc.shifts.overview.useQuery(undefined, {
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const now = useNowTick(30_000);
  const data = overview.data;
  const entries = data?.today.entries ?? [];
  const working = entries.filter(
    (entry): entry is ShiftTodayEntry & { status: "work" | "home" } =>
      entry.status === "work" || entry.status === "home"
  );
  const offDuty = entries.filter(entry => entry.status === "off");
  const onVacationToday = entries.filter(entry => entry.status === "vacation");
  const currentShiftNames =
    data?.shifts
      .filter(shift => data.today.currentShiftIds.includes(shift.id))
      .map(shift => shift.name) ?? [];
  const shiftById = new Map(
    (data?.shifts ?? []).map(shift => [shift.id, shift])
  );

  if (overview.isLoading) {
    return (
      <Card className="overflow-hidden rounded-2xl border-border bg-card shadow-sm">
        <CardHeader className="flex-row items-center justify-between border-b border-border/70 px-[var(--card-padding)] py-3.5">
          <div className="flex items-center gap-3">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-5 w-32" />
          </div>
          <Skeleton className="h-7 w-24 rounded-lg" />
        </CardHeader>
        <CardContent className="space-y-3 p-[var(--card-padding)]">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3">
              <Skeleton className="h-9 w-9 rounded-xl" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-1/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-6 w-24 rounded-full" />
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }

  if (overview.isError || !data) {
    return (
      <Card className="rounded-2xl border-border bg-card shadow-sm">
        <CardContent className="flex flex-col items-start gap-3 p-[var(--card-padding)] sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              Escala da equipe
            </p>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Não foi possível carregar a escala de hoje agora.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="rounded-xl"
            onClick={() => overview.refetch()}
          >
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Tentar novamente
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden rounded-2xl border-border bg-card shadow-sm">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70 px-[var(--card-padding)] py-3.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-primary" />
            Escala da equipe
          </span>
          <CardTitle className="text-base font-semibold text-foreground">
            Quem trabalha hoje
          </CardTitle>
          <span className="inline-flex min-w-0 items-center gap-1 text-xs capitalize text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-primary/80" />
            <span className="truncate">{data.today.dateLabel}</span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {currentShiftNames.length > 0 && (
            <span
              className="rounded-full bg-primary/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-primary"
              title="Turno em horário de trabalho neste momento"
            >
              Agora: {currentShiftNames.join(" · ")}
            </span>
          )}
          {user?.role === "admin" && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation("/usuarios?tab=escalas")}
              className="-mr-2 h-8 shrink-0 rounded-lg px-2.5 text-xs text-primary hover:bg-accent"
            >
              Gerenciar <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 px-[var(--card-padding)] py-10 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <UsersRound className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">
              Ninguém escalado hoje
            </p>
            <p className="max-w-xs text-xs text-muted-foreground">
              {user?.role === "admin"
                ? "Configure turnos, folgas e home office na aba Escalas de Usuários."
                : "Nenhum funcionário com turno atribuído para a data de hoje."}
            </p>
            {user?.role === "admin" && (
              <Button
                size="sm"
                variant="outline"
                className="mt-1 rounded-xl"
                onClick={() => setLocation("/usuarios?tab=escalas")}
              >
                Configurar escalas
              </Button>
            )}
          </div>
        ) : (
          <>
            {working.length > 0 ? (
              <div className="divide-y divide-border/70">
                {working.map(entry => {
                  const meta = statusMeta(entry.status);
                  const StatusIcon = meta.icon;
                  const isCurrentShift =
                    entry.shiftId !== null &&
                    data.today.currentShiftIds.includes(entry.shiftId);
                  const coverageNote =
                    entry.covering.length > 0
                      ? `Cobrindo ${entry.covering.join(" e ")}`
                      : entry.coveredBy.length > 0
                        ? `Coberto por ${entry.coveredBy.join(" e ")}`
                        : null;
                  const shift =
                    entry.shiftId !== null
                      ? shiftById.get(entry.shiftId)
                      : undefined;
                  const activity = getShiftActivityState({
                    status: entry.status,
                    startTime: shift?.startTime ?? null,
                    endTime: shift?.endTime ?? null,
                    now: new Date(now),
                  });
                  // Fora do horário: turno com horário fixo que não está ativo
                  // neste momento e fora da janela de deslocamento (van) — a
                  // pessoa já está em casa (fim de turno) ou ainda não saiu.
                  // Ganha uma casa antes do nome e a linha fica atenuada, para
                  // diferenciar de quem está trabalhando agora. Turnos
                  // "Variável" nunca são marcados (sem horário para avaliar).
                  const hasFixedHours = Boolean(
                    shift?.startTime && shift?.endTime
                  );
                  const outsideHours =
                    hasFixedHours &&
                    !isCurrentShift &&
                    activity !== "coming" &&
                    activity !== "going-home";
                  // O selo "Home Office" da coluna de status já indica o modo
                  // de trabalho; um pill de casa no nome seria redundante (e
                  // duplicaria a casa de "fora do horário").
                  const activityInfo =
                    activity === "coming" || activity === "going-home"
                      ? activityMeta(activity)
                      : null;
                  const ActivityIcon = activityInfo?.icon;
                  return (
                    // Colunas alinhadas entre as linhas: pessoa | turno |
                    // status. No celular o turno desce para baixo do nome e a
                    // grade tem apenas duas colunas.
                    <div
                      key={entry.userId}
                      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-[var(--card-padding)] py-2.5 sm:grid-cols-[minmax(0,1fr)_10rem_7.5rem] sm:gap-x-4 ${
                        outsideHours ? "opacity-60" : ""
                      }`}
                    >
                      {/* Coluna 1 — pessoa */}
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-xs font-semibold text-primary">
                          {initials(entry.name)}
                        </div>
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-foreground">
                            {outsideHours && (
                              <span
                                className="inline-flex shrink-0 text-muted-foreground"
                                title="Fora do horário de trabalho — já em casa"
                              >
                                <HomeIcon className="h-3.5 w-3.5" />
                              </span>
                            )}
                            {entry.name}
                            {isCurrentShift && (
                              <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-px font-mono text-[9px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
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
                          <p className="truncate font-mono text-[10px] text-muted-foreground sm:hidden">
                            {entry.shiftName} · {entry.shiftHours}
                          </p>
                          {coverageNote && (
                            <p className="truncate text-[11px] text-violet-700 dark:text-violet-300">
                              {coverageNote}
                            </p>
                          )}
                        </div>
                      </div>
                      {/* Coluna 2 — turno (desktop) */}
                      <p className="hidden truncate font-mono text-[11px] text-muted-foreground sm:block">
                        {entry.shiftName} · {entry.shiftHours}
                      </p>
                      {/* Coluna 3 — status */}
                      <Badge
                        variant="outline"
                        className={`justify-self-end gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
                      >
                        <StatusIcon className="h-3 w-3" />
                        {meta.label}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-[var(--card-padding)] py-6 text-center text-sm text-muted-foreground">
                Nenhum funcionário trabalhando nesta data.
              </div>
            )}
            {onVacationToday.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 px-[var(--card-padding)] py-2.5 text-[11px] text-cyan-700 dark:text-cyan-300">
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
            {offDuty.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 px-[var(--card-padding)] py-2.5 text-[11px] text-muted-foreground">
                <MoonStar className="h-3.5 w-3.5 shrink-0" />
                <span className="font-medium">Folga hoje:</span>
                <span className="truncate">
                  {offDuty.map(entry => entry.name).join(" · ")}
                </span>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
