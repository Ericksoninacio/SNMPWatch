import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useNowTick } from "@/hooks/useNowTick";
import {
  getShiftActivityState,
  type ShiftActivityState,
} from "@/lib/shiftActivity";
import { trpc } from "@/lib/trpc";
import {
  AlertTriangle,
  ArrowRightLeft,
  Bus,
  CalendarDays,
  Clock3,
  Home as HomeIcon,
  Loader2,
  MapPin,
  MoonStar,
  Palmtree,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type ShiftStatus = "work" | "home" | "off";
/** Status do retrato do dia: a grade semanal soma as férias ("vacation"). */
type ShiftTodayStatus = ShiftStatus | "vacation";

/** Período de férias (datas ISO "YYYY-MM-DD" inclusivas). */
type ShiftsVacation = {
  id: number;
  startDate: string;
  endDate: string;
};

type ShiftsOverviewShift = {
  id: number;
  name: string;
  startTime: string | null;
  endTime: string | null;
  hoursLabel: string;
  isActive: boolean;
};

type ShiftsCoverageRule = {
  id: number;
  weekday: number;
  coverUserId: number;
  coveredUserId: number;
  coverName: string;
  coveredName: string;
  /** Tipo de cobertura: "replace" (substitui) ou "accompany" (trabalha junto). */
  coverageType: "replace" | "accompany";
};

type ShiftsEmployee = {
  id: number;
  name: string | null;
  username: string | null;
  isActive: boolean;
  shiftId: number | null;
  shiftName: string | null;
  shiftHours: string | null;
  days: ShiftStatus[];
  overriddenDays: boolean[];
  covering: ShiftsCoverageRule[];
  coveredBy: ShiftsCoverageRule[];
  vacations: ShiftsVacation[];
};

type ShiftsTodayEntry = {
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
  /** true quando o funcionário herdou o turno de quem está cobrindo. */
  inheritedShift: boolean;
};

const WEEKDAYS = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

const WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const inputClass =
  "h-10 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none transition placeholder:text-muted-foreground/80 focus:border-primary focus:ring-2 focus:ring-primary/20";
const selectClass =
  "h-10 rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20";
const labelClass =
  "block space-y-1.5 text-xs font-medium text-muted-foreground";

function employeeDisplayName(employee: {
  id: number;
  name: string | null;
  username: string | null;
}) {
  return (
    employee.name?.trim() ||
    employee.username?.trim() ||
    `Usuário ${employee.id}`
  );
}

function formatVacationRangeLabel(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T12:00:00`).toLocaleDateString("pt-BR");
  const end = new Date(`${endDate}T12:00:00`).toLocaleDateString("pt-BR");
  return `${start} a ${end}`;
}

function statusMeta(status: ShiftTodayStatus) {
  if (status === "vacation")
    return {
      label: "Férias",
      className:
        "border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
      icon: Palmtree,
    };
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
 * quem está em home office.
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

type ShiftDialogState =
  | { mode: "create" }
  | {
      mode: "edit";
      id: number;
      name: string;
      startTime: string;
      endTime: string;
    };

/** Data local de hoje no formato ISO (AAAA-MM-DD) para campos de pesquisa. */
function todayISODate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/**
 * Painel de gestão das escalas da equipe: retrato do dia, turnos,
 * funcionários com folgas/home office por dia da semana e regras de
 * cobertura recorrente. Usado na aba "Escalas" da tela de Usuários.
 */
export function ShiftsPanel() {
  // Campo de data de pesquisa começa na data atual; limpar o campo também
  // consulta hoje. Outra data serve para planejar (ex.: cobertura de férias).
  const [queryDate, setQueryDate] = useState(() => todayISODate());
  const todayISO = todayISODate();
  const isToday = queryDate === "" || queryDate === todayISO;
  const overview = trpc.shifts.overview.useQuery(
    { date: queryDate || todayISO },
    { refetchInterval: isToday ? 60_000 : false }
  );
  const utils = trpc.useUtils();
  const refresh = async () => {
    await utils.shifts.overview.invalidate();
  };

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | null>(
    null
  );
  const [shiftDialog, setShiftDialog] = useState<ShiftDialogState | null>(null);
  const [shiftName, setShiftName] = useState("");
  const [shiftStart, setShiftStart] = useState("");
  const [shiftEnd, setShiftEnd] = useState("");
  const [shiftToDelete, setShiftToDelete] =
    useState<ShiftsOverviewShift | null>(null);
  const [pendingDayKey, setPendingDayKey] = useState<string | null>(null);
  const [coverageWeekday, setCoverageWeekday] = useState(3);
  const [coverageCoverUserId, setCoverageCoverUserId] = useState("");
  const [coverageCoveredUserId, setCoverageCoveredUserId] = useState("");
  const [coverageType, setCoverageType] = useState<"replace" | "accompany">("replace");

  const now = useNowTick(30_000);
  const data = overview.data;
  const shifts = data?.shifts ?? [];
  const employees = data?.employees ?? [];
  const coverages = data?.coverages ?? [];
  const todayEntries = data?.today.entries ?? [];
  const shiftById = new Map(shifts.map(shift => [shift.id, shift]));

  const saveShift = trpc.shifts.createShift.useMutation({
    onSuccess: async () => {
      toast.success("Turno salvo com sucesso");
      closeShiftDialog();
      await refresh();
    },
    onError: error => toast.error(error.message),
  });

  const updateShift = trpc.shifts.updateShift.useMutation({
    onSuccess: async () => {
      toast.success("Turno atualizado");
      closeShiftDialog();
      await refresh();
    },
    onError: error => toast.error(error.message),
  });

  const deleteShift = trpc.shifts.deleteShift.useMutation({
    onSuccess: async () => {
      toast.success("Turno excluído");
      setShiftToDelete(null);
      await refresh();
    },
    onError: error => toast.error(error.message),
  });

  const setEmployeeShift = trpc.shifts.setEmployeeShift.useMutation({
    onSuccess: refresh,
    onError: error => toast.error(error.message),
  });

  const setDayStatus = trpc.shifts.setDayStatus.useMutation({
    onSuccess: refresh,
    onError: error => toast.error(error.message),
    onSettled: () => setPendingDayKey(null),
  });

  const addCoverage = trpc.shifts.addCoverage.useMutation({
    onSuccess: async () => {
      toast.success("Regra de cobertura adicionada");
      setCoverageCoverUserId("");
      setCoverageCoveredUserId("");
      setCoverageType("replace");
      await refresh();
    },
    onError: error => toast.error(error.message),
  });

  const removeCoverage = trpc.shifts.removeCoverage.useMutation({
    onSuccess: async () => {
      toast.success("Cobertura removida");
      await refresh();
    },
    onError: error => toast.error(error.message),
  });

  const [vacationForm, setVacationForm] = useState<
    Record<number, { start: string; end: string }>
  >({});

  const addVacation = trpc.shifts.addVacation.useMutation({
    onSuccess: async (_result, variables) => {
      toast.success("Período de férias cadastrado");
      setVacationForm(previous => {
        const next = { ...previous };
        delete next[variables.userId];
        return next;
      });
      await refresh();
    },
    onError: error => toast.error(error.message),
  });

  const removeVacation = trpc.shifts.removeVacation.useMutation({
    onSuccess: async () => {
      toast.success("Período de férias removido");
      await refresh();
    },
    onError: error => toast.error(error.message),
  });

  const submitVacation = (employeeId: number) => {
    const form = vacationForm[employeeId];
    if (!form?.start || !form?.end) {
      toast.error("Informe a data inicial e a data final das férias");
      return;
    }
    if (form.end < form.start) {
      toast.error("A data final deve ser igual ou posterior à data inicial");
      return;
    }
    addVacation.mutate({
      userId: employeeId,
      startDate: form.start,
      endDate: form.end,
    });
  };

  const closeShiftDialog = () => {
    setShiftDialog(null);
    setShiftName("");
    setShiftStart("");
    setShiftEnd("");
  };

  const openCreateShiftDialog = () => {
    setShiftName("");
    setShiftStart("");
    setShiftEnd("");
    setShiftDialog({ mode: "create" });
  };

  const openEditShiftDialog = (shift: ShiftsOverviewShift) => {
    setShiftName(shift.name);
    setShiftStart(shift.startTime ?? "");
    setShiftEnd(shift.endTime ?? "");
    setShiftDialog({
      mode: "edit",
      id: shift.id,
      name: shift.name,
      startTime: shift.startTime ?? "",
      endTime: shift.endTime ?? "",
    });
  };

  const submitShiftDialog = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const payload = {
      name: shiftName,
      startTime: shiftStart,
      endTime: shiftEnd,
    };
    if (shiftDialog?.mode === "edit") {
      updateShift.mutate({ id: shiftDialog.id, ...payload });
    } else {
      saveShift.mutate(payload);
    }
  };

  const toggleDay = (
    employee: ShiftsEmployee,
    weekday: number,
    row: "off" | "home"
  ) => {
    const current = employee.days[weekday];
    const next: ShiftStatus =
      row === "off"
        ? current === "off"
          ? "work"
          : "off"
        : current === "home"
          ? "work"
          : "home";
    setPendingDayKey(`${employee.id}:${weekday}`);
    setDayStatus.mutate({
      userId: employee.id,
      weekday,
      status: next,
    });
  };

  const submitCoverage = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!coverageCoverUserId || !coverageCoveredUserId) {
      toast.error("Escolha quem cobre e quem será coberto");
      return;
    }
    if (coverageCoverUserId === coverageCoveredUserId) {
      toast.error("Um funcionário não pode cobrir a si mesmo");
      return;
    }
    addCoverage.mutate({
      coverUserId: Number(coverageCoverUserId),
      coveredUserId: Number(coverageCoveredUserId),
      weekday: coverageWeekday,
      coverageType: coverageType,
    });
  };

  const visibleTodayEntries =
    selectedEmployeeId === null
      ? todayEntries
      : todayEntries.filter(entry => entry.userId === selectedEmployeeId);
  const visibleEmployees =
    selectedEmployeeId === null
      ? employees
      : employees.filter(employee => employee.id === selectedEmployeeId);

  if (overview.isLoading) {
    return (
      <div className="space-y-4">
        {Array.from({ length: 3 }).map((_, index) => (
          <Card
            key={index}
            className="rounded-2xl border-border bg-card shadow-sm"
          >
            <CardContent className="space-y-3 p-[var(--card-padding)]">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-24 w-full rounded-xl" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (overview.isError || !data) {
    return (
      <Card className="rounded-2xl border-border bg-card shadow-sm">
        <CardContent className="flex flex-col items-start gap-3 p-[var(--card-padding)] sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Não foi possível carregar as escalas agora.
          </p>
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
    <div className="flex flex-col gap-[var(--section-gap)]">
      {/* Escala do dia */}
      <Card className="overflow-hidden rounded-2xl border-border bg-card shadow-sm">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70 px-[var(--card-padding)] py-4">
          <div className="min-w-0">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-primary">
              Escala da equipe
            </p>
            <CardTitle className="mt-1.5 flex items-center gap-2 text-base font-semibold text-foreground">
              <CalendarDays className="h-4 w-4 text-primary" />
              {isToday ? "Hoje" : "Escala"} ·{" "}
              <span className="capitalize">{data.today.dateLabel}</span>
            </CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              Consultar data
              <input
                type="date"
                className={selectClass}
                value={queryDate}
                onChange={event => setQueryDate(event.target.value)}
                aria-label="Consultar a escala de outra data"
              />
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              Ver escala de
              <select
                className={selectClass}
                value={selectedEmployeeId ?? "all"}
                onChange={event =>
                  setSelectedEmployeeId(
                    event.target.value === "all"
                      ? null
                      : Number(event.target.value)
                  )
                }
                aria-label="Filtrar escala por funcionário"
              >
                <option value="all">Toda a equipe</option>
                {employees.map(employee => (
                  <option key={employee.id} value={employee.id}>
                    {employeeDisplayName(employee)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </CardHeader>
        <CardContent className="p-[var(--card-padding)]">
          {visibleTodayEntries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
              <UsersRound className="h-6 w-6 text-muted-foreground" />
              <p className="text-sm font-semibold text-foreground">
                Nenhum funcionário com turno hoje
              </p>
              <p className="max-w-sm text-xs text-muted-foreground">
                Atribua turnos aos funcionários na seção abaixo para montar a
                escala.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {visibleTodayEntries.map(entry => {
                const meta = statusMeta(entry.status);
                const StatusIcon = meta.icon;
                // "Turno ativo agora" só faz sentido no dia atual e nunca em férias.
                const isCurrentShift =
                  isToday &&
                  !entry.onVacation &&
                  entry.shiftId !== null &&
                  data.today.currentShiftIds.includes(entry.shiftId);
                const coverageNote = entry.onVacation
                  ? entry.coveredBy.length > 0
                    ? `Coberto por ${entry.coveredBy.join(" e ")}`
                    : entry.coverageNeeded
                      ? "Sem cobertura configurada para este dia"
                      : null
                  : entry.covering.length > 0
                    ? `Cobrindo ${entry.covering.join(" e ")}`
                    : entry.coveredBy.length > 0
                      ? `Coberto por ${entry.coveredBy.join(" e ")}`
                      : null;
                const coverageTone = entry.onVacation
                  ? entry.coveredBy.length > 0
                    ? "violet"
                    : "amber"
                  : "violet";
                const shift =
                  entry.shiftId !== null
                    ? shiftById.get(entry.shiftId)
                    : undefined;
                // Em férias não há deslocamento (van/casa) a exibir.
                const activity =
                  entry.status === "vacation"
                    ? null
                    : getShiftActivityState({
                        status: entry.status,
                        startTime: shift?.startTime ?? null,
                        endTime: shift?.endTime ?? null,
                        now: new Date(now),
                      });
                const activityInfo = activityMeta(activity);
                const ActivityIcon = activityInfo?.icon;
                return (
                  <div
                    key={entry.userId}
                    className="rounded-xl border border-border bg-background/60 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                          <span className="truncate">{entry.name}</span>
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
                        <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                          {entry.shiftName} · {entry.shiftHours}
                        </p>
                        {entry.onVacation && entry.vacationReturn && (
                          <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                            <Palmtree className="h-3 w-3" />
                            Retorno em {entry.vacationReturn}
                          </p>
                        )}
                      </div>
                      <Badge
                        variant="outline"
                        className={`shrink-0 gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
                      >
                        <StatusIcon className="h-3 w-3" />
                        {meta.label}
                      </Badge>
                    </div>
                    {isCurrentShift && (
                      <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                        <span className="pulse-dot h-1 w-1 rounded-full bg-emerald-500" />
                        Turno ativo agora
                      </p>
                    )}
                    {coverageNote && (
                      <p
                        className={`mt-2 flex items-center gap-1 text-[11px] ${
                          coverageTone === "amber"
                            ? "text-amber-700 dark:text-amber-300"
                            : "text-violet-700 dark:text-violet-300"
                        }`}
                      >
                        {coverageTone === "amber" ? (
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                        ) : (
                          <ArrowRightLeft className="h-3 w-3 shrink-0" />
                        )}
                        {coverageNote}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-[var(--card-gap)] xl:grid-cols-[1fr_1.35fr]">
        {/* Turnos */}
        <Card className="overflow-hidden rounded-2xl border-border bg-card shadow-sm">
          <CardHeader className="flex-row items-center justify-between gap-3 border-b border-border/70 px-[var(--card-padding)] py-4">
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                horários
              </p>
              <CardTitle className="mt-1.5 flex items-center gap-2 text-base font-semibold text-foreground">
                <Clock3 className="h-4 w-4 text-primary" />
                Turnos
              </CardTitle>
            </div>
            <Button
              size="sm"
              className="h-8 shrink-0 rounded-lg px-3"
              onClick={openCreateShiftDialog}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Novo turno
            </Button>
          </CardHeader>
          <CardContent className="space-y-2 p-[var(--card-padding)]">
            {shifts.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                Nenhum turno cadastrado.
              </p>
            ) : (
              shifts.map(shift => (
                <div
                  key={shift.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/60 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {shift.name}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {shift.hoursLabel}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 rounded-lg"
                      onClick={() => openEditShiftDialog(shift)}
                      aria-label={`Editar turno ${shift.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => setShiftToDelete(shift)}
                      aria-label={`Excluir turno ${shift.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Regras de cobertura */}
        <Card className="overflow-hidden rounded-2xl border-border bg-card shadow-sm">
          <CardHeader className="border-b border-border/70 px-[var(--card-padding)] py-4">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              coberturas recorrentes
            </p>
            <CardTitle className="mt-1.5 flex items-center gap-2 text-base font-semibold text-foreground">
              <ArrowRightLeft className="h-4 w-4 text-primary" />
              Regras de cobertura
            </CardTitle>
            <CardDescription className="text-xs">
              Quando alguém folga, o cobridor aparece presencial no posto.
              Exemplo: Diego cobre Erickson às quartas.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 p-[var(--card-padding)]">
            {coverages.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma regra de cobertura cadastrada.
              </p>
            ) : (
              <div className="space-y-2">
                {coverages.map(rule => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/60 px-4 py-2.5"
                  >
                    <p className="min-w-0 text-sm text-foreground">
                      <span className="font-semibold">
                        {WEEKDAYS[rule.weekday]}:
                      </span>{" "}
                      <span className="font-semibold text-foreground">
                        {rule.coverName}
                      </span>{" "}
                      {rule.coverageType === "replace" ? "cobre" : "acompanha"}{" "}
                      <span className="font-semibold text-foreground">
                        {rule.coveredName}
                      </span>
                      <Badge
                        variant="outline"
                        className="ml-2 text-[10px] font-medium"
                      >
                        {rule.coverageType === "replace" ? "Substitui" : "Acompanha"}
                      </Badge>
                    </p>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0 rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={removeCoverage.isPending}
                      onClick={() => removeCoverage.mutate({ id: rule.id })}
                      aria-label="Remover cobertura"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <form
              className="flex flex-wrap items-end gap-2 rounded-xl border border-border/70 bg-muted/25 p-3"
              onSubmit={submitCoverage}
            >
              <label className={labelClass}>
                Dia
                <select
                  className={selectClass}
                  value={coverageWeekday}
                  onChange={event =>
                    setCoverageWeekday(Number(event.target.value))
                  }
                >
                  {WEEKDAYS.map((label, weekday) => (
                    <option key={weekday} value={weekday}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={`${labelClass} min-w-[150px] flex-1`}>
                Quem cobre
                <select
                  className={selectClass}
                  value={coverageCoverUserId}
                  onChange={event => setCoverageCoverUserId(event.target.value)}
                >
                  <option value="">Selecione…</option>
                  {employees
                    .filter(employee => {
                      // Apenas funcionários com turno variável (Folguista) podem cobrir
                      const shift = employee.shiftId !== null ? shiftById.get(employee.shiftId) : undefined;
                      return shift && (!shift.startTime || !shift.endTime);
                    })
                    .map(employee => (
                      <option key={employee.id} value={employee.id}>
                        {employeeDisplayName(employee)}
                      </option>
                    ))}
                </select>
              </label>
              <label className={`${labelClass} min-w-[150px] flex-1`}>
                Cobre quem
                <select
                  className={selectClass}
                  value={coverageCoveredUserId}
                  onChange={event =>
                    setCoverageCoveredUserId(event.target.value)
                  }
                >
                  <option value="">Selecione…</option>
                  {employees.map(employee => (
                    <option key={employee.id} value={employee.id}>
                      {employeeDisplayName(employee)}
                    </option>
                  ))}
                </select>
              </label>
              <label className={`${labelClass} min-w-[140px]`}>
                Tipo
                <select
                  className={selectClass}
                  value={coverageType}
                  onChange={event =>
                    setCoverageType(event.target.value as "replace" | "accompany")
                  }
                >
                  <option value="replace">Substitui</option>
                  <option value="accompany">Acompanha</option>
                </select>
              </label>
              <Button
                type="submit"
                size="sm"
                className="h-10 rounded-xl"
                disabled={
                  addCoverage.isPending ||
                  !coverageCoverUserId ||
                  !coverageCoveredUserId ||
                  coverageCoverUserId === coverageCoveredUserId
                }
              >
                {addCoverage.isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                )}
                Adicionar
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Funcionários */}
      <Card className="overflow-hidden rounded-2xl border-border bg-card shadow-sm">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-border/70 px-[var(--card-padding)] py-4">
          <div className="min-w-0">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              equipe 5x2
            </p>
            <CardTitle className="mt-1.5 flex items-center gap-2 text-base font-semibold text-foreground">
              <UsersRound className="h-4 w-4 text-primary" />
              Funcionários
            </CardTitle>
            <CardDescription className="text-xs">
              Escolha o turno e marque as folgas e os dias de home office de
              cada funcionário. Sem ajuste, vale o padrão 5x2 (segunda a sexta
              presencial, fim de semana folgado).
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="p-[var(--card-padding)]">
          {visibleEmployees.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhum usuário cadastrado. Cadastre os funcionários na aba
              Usuários para montar a escala.
            </p>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {visibleEmployees.map(employee => (
                <div
                  key={employee.id}
                  className={`rounded-xl border border-border bg-background/60 p-4 ${employee.isActive ? "" : "opacity-75"}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                        <span className="truncate">
                          {employeeDisplayName(employee)}
                        </span>
                        {!employee.isActive && (
                          <Badge
                            variant="outline"
                            className="border-border bg-muted text-[10px] text-muted-foreground"
                          >
                            Inativo
                          </Badge>
                        )}
                        {employee.shiftName && (
                          <Badge
                            variant="outline"
                            className="border-primary/30 bg-primary/10 text-[10px] text-primary"
                          >
                            {employee.shiftName}
                          </Badge>
                        )}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        @{employee.username || "sem usuário"}
                      </p>
                    </div>
                    <select
                      className={selectClass}
                      value={employee.shiftId ?? ""}
                      disabled={setEmployeeShift.isPending}
                      onChange={event =>
                        setEmployeeShift.mutate({
                          userId: employee.id,
                          shiftId:
                            event.target.value === ""
                              ? null
                              : Number(event.target.value),
                        })
                      }
                      aria-label={`Turno de ${employeeDisplayName(employee)}`}
                    >
                      <option value="">Sem turno</option>
                      {shifts.map(shift => (
                        <option key={shift.id} value={shift.id}>
                          {shift.name} · {shift.hoursLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="mt-4 space-y-2.5">
                    {(
                      [
                        {
                          row: "off" as const,
                          label: "Dias de folga",
                          activeClass:
                            "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
                        },
                        {
                          row: "home" as const,
                          label: "Dias de home office",
                          activeClass:
                            "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
                        },
                      ] as const
                    ).map(({ row, label, activeClass }) => (
                      <div
                        key={row}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <span className="w-32 shrink-0 text-[11px] font-medium text-muted-foreground">
                          {label}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {WEEKDAYS_SHORT.map((short, weekday) => {
                            const active = employee.days[weekday] === row;
                            const pending =
                              pendingDayKey === `${employee.id}:${weekday}`;
                            return (
                              <button
                                key={weekday}
                                type="button"
                                disabled={pending}
                                onClick={() =>
                                  toggleDay(employee, weekday, row)
                                }
                                className={`inline-flex h-7 min-w-11 items-center justify-center rounded-lg border px-2 font-mono text-[11px] font-semibold transition ${
                                  active
                                    ? activeClass
                                    : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
                                } ${pending ? "cursor-wait opacity-60" : ""}`}
                                title={
                                  pending
                                    ? "Salvando…"
                                    : active
                                      ? `${WEEKDAYS[weekday]}: clique para remover`
                                      : `Marcar ${WEEKDAYS[weekday].toLowerCase()}`
                                }
                                aria-pressed={active}
                              >
                                {short}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Férias: períodos específicos por data, sem alterar a grade semanal */}
                  <div className="mt-4 border-t border-border/70 pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                        <Palmtree className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-400" />
                        Férias
                      </span>
                      <input
                        type="date"
                        className="h-8 rounded-lg border border-input bg-background px-2 text-xs text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                        value={vacationForm[employee.id]?.start ?? ""}
                        onChange={event =>
                          setVacationForm(previous => ({
                            ...previous,
                            [employee.id]: {
                              start: event.target.value,
                              end: previous[employee.id]?.end ?? "",
                            },
                          }))
                        }
                        aria-label={`Data inicial de férias de ${employeeDisplayName(employee)}`}
                      />
                      <span className="text-[11px] text-muted-foreground">
                        a
                      </span>
                      <input
                        type="date"
                        className="h-8 rounded-lg border border-input bg-background px-2 text-xs text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
                        value={vacationForm[employee.id]?.end ?? ""}
                        onChange={event =>
                          setVacationForm(previous => ({
                            ...previous,
                            [employee.id]: {
                              start: previous[employee.id]?.start ?? "",
                              end: event.target.value,
                            },
                          }))
                        }
                        aria-label={`Data final de férias de ${employeeDisplayName(employee)}`}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg px-2.5 text-xs"
                        disabled={
                          addVacation.isPending &&
                          addVacation.variables?.userId === employee.id
                        }
                        onClick={() => submitVacation(employee.id)}
                      >
                        {addVacation.isPending &&
                        addVacation.variables?.userId === employee.id ? (
                          <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                        ) : (
                          <Plus className="mr-1 h-3 w-3" />
                        )}
                        Adicionar
                      </Button>
                    </div>
                    {employee.vacations.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {employee.vacations.map(vacation => (
                          <Badge
                            key={vacation.id}
                            variant="outline"
                            className="gap-1 rounded-full border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-medium text-cyan-700 dark:text-cyan-300"
                          >
                            <Palmtree className="h-3 w-3" />
                            {formatVacationRangeLabel(
                              vacation.startDate,
                              vacation.endDate
                            )}
                            <button
                              type="button"
                              className="ml-0.5 rounded-full p-0.5 transition hover:bg-cyan-500/20"
                              disabled={removeVacation.isPending}
                              onClick={() =>
                                removeVacation.mutate({ id: vacation.id })
                              }
                              aria-label={`Remover férias ${formatVacationRangeLabel(vacation.startDate, vacation.endDate)}`}
                              title="Remover período"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  {(employee.covering.length > 0 ||
                    employee.coveredBy.length > 0) && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/70 pt-3">
                      {employee.covering.map(rule => (
                        <Badge
                          key={`cover-${rule.id}`}
                          variant="outline"
                          className="gap-1 rounded-full border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium text-violet-700 dark:text-violet-300"
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          {WEEKDAYS_SHORT[rule.weekday]}: cobre{" "}
                          {rule.coveredName}
                        </Badge>
                      ))}
                      {employee.coveredBy.map(rule => (
                        <Badge
                          key={`covered-${rule.id}`}
                          variant="outline"
                          className="gap-1 rounded-full border-border bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                        >
                          {WEEKDAYS_SHORT[rule.weekday]}: coberto por{" "}
                          {rule.coverName}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Diálogo de turno */}
      <Dialog
        open={shiftDialog !== null}
        onOpenChange={open => {
          if (!open) closeShiftDialog();
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl border-border bg-card p-6 sm:max-w-[460px]">
          <DialogHeader className="space-y-2 pb-1">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/25">
                <Clock3 className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-lg font-semibold text-foreground">
                  {shiftDialog?.mode === "edit" ? "Editar turno" : "Novo turno"}
                </DialogTitle>
                <DialogDescription className="text-xs sm:text-sm">
                  Defina o nome e o horário do turno.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <form className="space-y-4 pt-2" onSubmit={submitShiftDialog}>
            <label className={labelClass}>
              Nome do turno *
              <input
                className={inputClass}
                placeholder="Ex.: Turno C"
                value={shiftName}
                onChange={event => setShiftName(event.target.value)}
                required
                maxLength={80}
              />
            </label>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className={labelClass}>
                Início
                <input
                  className={`${inputClass} tabular-nums`}
                  type="time"
                  value={shiftStart}
                  onChange={event => setShiftStart(event.target.value)}
                />
              </label>
              <label className={labelClass}>
                Fim
                <input
                  className={`${inputClass} tabular-nums`}
                  type="time"
                  value={shiftEnd}
                  onChange={event => setShiftEnd(event.target.value)}
                />
              </label>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Deixe os dois horários vazios para turno de horário variável (ex.:
              Folguista). Turnos noturnos são suportados (ex.: 23:30 - 07:30).
            </p>
            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                className="rounded-xl"
                onClick={closeShiftDialog}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                className="rounded-xl"
                disabled={saveShift.isPending || updateShift.isPending}
              >
                {saveShift.isPending || updateShift.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : null}
                Salvar turno
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirmação de exclusão de turno */}
      <Dialog
        open={shiftToDelete !== null}
        onOpenChange={open => {
          if (!open) setShiftToDelete(null);
        }}
      >
        <DialogContent className="rounded-2xl border-border bg-card p-6 sm:max-w-[420px]">
          <DialogHeader className="space-y-2 pb-1">
            <DialogTitle className="text-lg font-semibold text-foreground">
              Excluir turno
            </DialogTitle>
            <DialogDescription className="text-sm">
              O turno <strong>{shiftToDelete?.name}</strong> será removido e os
              funcionários atribuídos a ele ficarão sem turno. As folgas e
              coberturas cadastradas são mantidas. Deseja continuar?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-3">
            <Button
              variant="ghost"
              className="rounded-xl"
              onClick={() => setShiftToDelete(null)}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              className="rounded-xl"
              disabled={deleteShift.isPending}
              onClick={() => {
                if (shiftToDelete) deleteShift.mutate({ id: shiftToDelete.id });
              }}
            >
              {deleteShift.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
