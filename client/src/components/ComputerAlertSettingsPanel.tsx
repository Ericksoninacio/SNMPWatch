import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { trpc } from "@/lib/trpc";
import {
  Activity,
  BellRing,
  Check,
  Cpu,
  Loader2,
  Network,
  RotateCcw,
  Save,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

const groupIcons = {
  hardware: Cpu,
  security: ShieldCheck,
  resources: Activity,
  network: Network,
} as const;

function formatUpdatedAt(value: Date | string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("pt-BR");
}

export default function ComputerAlertSettingsPanel() {
  const utils = trpc.useUtils();
  const meQuery = trpc.auth.me.useQuery(undefined, { staleTime: 5 * 60_000 });
  const isAdmin = meQuery.data?.role === "admin";
  const configQuery = trpc.computerAlerts.config.useQuery(undefined, {
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const [draft, setDraft] = useState<Record<string, boolean>>({});
  const [savedSnapshot, setSavedSnapshot] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const groups = configQuery.data?.groups;
    if (!groups) return;
    const next: Record<string, boolean> = {};
    for (const group of groups) {
      for (const check of group.checks) next[check.id] = check.enabled;
    }
    setDraft(next);
    setSavedSnapshot(next);
  }, [configQuery.data]);

  const saveMutation = trpc.computerAlerts.save.useMutation({
    onSuccess: () => {
      toast.success("Verificações de alerta dos computadores salvas");
      void utils.computerAlerts.config.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  const groups = configQuery.data?.groups ?? [];
  const allChecks = useMemo(
    () => groups.flatMap(group => group.checks.map(check => check.id)),
    [groups]
  );
  const enabledCount = allChecks.filter(id => draft[id] !== false).length;
  const dirty =
    allChecks.length > 0 &&
    allChecks.some(id => (draft[id] !== false) !== (savedSnapshot[id] !== false));
  const updatedAt = formatUpdatedAt(configQuery.data?.updatedAt ?? null);

  const setAll = (value: boolean) => {
    const next: Record<string, boolean> = {};
    for (const id of allChecks) next[id] = value;
    setDraft(next);
  };

  const resetDraft = () => setDraft(savedSnapshot);

  if (configQuery.isLoading) {
    return (
      <Card className="rounded-2xl border-border bg-card">
        <CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Carregando verificações de alerta…
        </CardContent>
      </Card>
    );
  }

  if (configQuery.isError) {
    return (
      <Card className="rounded-2xl border-border bg-card">
        <CardContent className="p-6 text-sm text-destructive">
          Não foi possível carregar as verificações de alerta:{" "}
          {configQuery.error.message}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden rounded-2xl border-border bg-card">
        <CardHeader className="border-b border-muted bg-gradient-to-r from-primary/[0.07] via-card to-card px-6 py-5">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-lg">
                <BellRing className="h-5 w-5 text-primary" />
                Alertas e verificações dos computadores
              </CardTitle>
              <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
                Marque quais verificações do agente Windows devem gerar alarmes.
                A configuração é global e vale para todos os computadores GLPI
                monitorados. Verificações desmarcadas continuam sendo coletadas e
                exibidas no histórico, mas não abrem alertas.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline" className="border-primary/40 text-primary">
                  {enabledCount} de {allChecks.length} ativas
                </Badge>
                {updatedAt && (
                  <span>Última alteração: {updatedAt}</span>
                )}
                {!meQuery.isLoading && !isAdmin && (
                  <span className="text-amber-600">
                    Somente administradores podem alterar estas opções.
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-xl"
                onClick={() => setAll(true)}
                disabled={!isAdmin || saveMutation.isPending}
              >
                Ativar todas
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-xl"
                onClick={() => setAll(false)}
                disabled={!isAdmin || saveMutation.isPending}
              >
                Desativar todas
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 rounded-xl gap-1.5"
                onClick={resetDraft}
                disabled={!isAdmin || !dirty || saveMutation.isPending}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Descartar
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-9 rounded-xl gap-1.5"
                onClick={() => saveMutation.mutate({ checks: draft })}
                disabled={!isAdmin || !dirty || saveMutation.isPending}
              >
                {saveMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : dirty ? (
                  <Save className="h-3.5 w-3.5" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                {saveMutation.isPending
                  ? "Salvando…"
                  : dirty
                    ? "Salvar alterações"
                    : "Tudo salvo"}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-6">
          <div className="grid gap-4 lg:grid-cols-2">
            {groups.map(group => {
              const Icon =
                groupIcons[group.id as keyof typeof groupIcons] ?? ShieldCheck;
              const groupChecks = group.checks;
              const groupEnabled = groupChecks.filter(
                check => draft[check.id] !== false
              ).length;
              return (
                <section
                  key={group.id}
                  className="flex flex-col rounded-2xl border border-border bg-background/40"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-muted px-5 py-4">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Icon className="h-4.5 w-4.5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold">{group.label}</h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {group.description}
                        </p>
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className="shrink-0 text-[10px] text-muted-foreground"
                    >
                      {groupEnabled}/{groupChecks.length}
                    </Badge>
                  </div>
                  <div className="divide-y divide-border/60">
                    {groupChecks.map(check => {
                      const checked = draft[check.id] !== false;
                      return (
                        <label
                          key={check.id}
                          className="flex cursor-pointer items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-muted/20"
                        >
                          <span className="min-w-0">
                            <span className="block text-sm font-medium">
                              {check.label}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              {check.description}
                            </span>
                          </span>
                          <Switch
                            checked={checked}
                            onCheckedChange={value =>
                              setDraft(previous => ({
                                ...previous,
                                [check.id]: value,
                              }))
                            }
                            disabled={!isAdmin || saveMutation.isPending}
                            aria-label={`Ativar alerta: ${check.label}`}
                          />
                        </label>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
