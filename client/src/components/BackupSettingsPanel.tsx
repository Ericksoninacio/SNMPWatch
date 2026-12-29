import { useState, useMemo } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";
import {
  Archive,
  Download,
  Settings,
  Clock,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Play,
  XCircle,
  FileText,
  Eye,
  Trash2,
} from "lucide-react";

const WEEKDAY_NAMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

type SwitchBackupInfo = {
  id: number;
  name: string;
  ipAddress: string;
  backupIntervalMinutes: number;
  backupAutoEnabled: boolean;
  backupFrequency: string;
  backupScheduleTime: string;
  backupHourlyInterval: number;
  backupDaysInterval: number;
  backupWeeklyWeekday: number;
  backupRetentionCount: number;
  backupRetentionDays: number;
  lastBackupAt: Date | string | null;
  lastBackupPath: string | null;
  lastBackupStatus: string | null;
  lastBackupError: string | null;
  nextBackupAt: Date | string | null;
  hasCredentials: boolean;
};

export function BackupSettingsPanel() {
  const [selectedDevice, setSelectedDevice] = useState<number | null>(null);
  const [showCredentialsDialog, setShowCredentialsDialog] = useState(false);
  const [showScheduleDialog, setShowScheduleDialog] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  // Estado do agendamento
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [frequency, setFrequency] = useState<"daily" | "weekly" | "hourly" | "days">("daily");
  const [hourlyInterval, setHourlyInterval] = useState("24");
  const [daysInterval, setDaysInterval] = useState("30");
  const [scheduleTime, setScheduleTime] = useState("02:00");
  const [weeklyWeekday, setWeeklyWeekday] = useState("1");
  const [retentionCount, setRetentionCount] = useState("10");
  const [retentionDays, setRetentionDays] = useState("0");

  // Estado de execução em lote
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchResults, setBatchResults] = useState<
    Array<{ deviceName: string; success: boolean; error?: string }> | null
  >(null);

  // Backup individual em andamento
  const [backupInProgress, setBackupInProgress] = useState<number | null>(null);

  // Estado para visualização/download de arquivos
  const [showFilesDialog, setShowFilesDialog] = useState(false);
  const [filesDeviceId, setFilesDeviceId] = useState<number | null>(null);
  const [viewingFile, setViewingFile] = useState<{ name: string; content: string } | null>(null);

  const { data: devices, refetch: refetchDevices } = trpc.devices.list.useQuery();
  const { data: backupDevices, refetch: refetchBackupDevices } =
    trpc.deviceBackup.list.useQuery();

  const backupFiles = trpc.deviceBackup.listFiles.useQuery(
    { deviceId: filesDeviceId! },
    { enabled: filesDeviceId !== null }
  );

  const [fileContent, setFileContent] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);

  const saveCredentials = trpc.deviceBackup.setCredentials.useMutation({
    onSuccess: () => {
      toast.success("Credenciais SSH salvas com sucesso");
      setShowCredentialsDialog(false);
      setUsername("");
      setPassword("");
      void refetchBackupDevices();
      void refetchDevices();
    },
    onError: (error) => {
      toast.error(`Erro ao salvar credenciais: ${error.message}`);
    },
  });

  const saveSchedule = trpc.deviceBackup.setSchedule.useMutation({
    onSuccess: () => {
      toast.success("Agendamento salvo com sucesso");
      setShowScheduleDialog(false);
      void refetchBackupDevices();
    },
    onError: (error) => {
      toast.error(`Erro ao salvar agendamento: ${error.message}`);
    },
  });

  const backupNow = trpc.deviceBackup.backupNow.useMutation({
    onMutate: (variables) => {
      setBackupInProgress(variables.deviceId);
    },
    onSuccess: (_data, variables) => {
      const sw = backupDevices?.find(b => b.id === variables.deviceId);
      toast.success(`Backup de ${sw?.name ?? "switch"} realizado com sucesso`);
      void refetchBackupDevices();
    },
    onError: (error, variables) => {
      const sw = backupDevices?.find(b => b.id === variables.deviceId);
      toast.error(`Erro no backup de ${sw?.name ?? "switch"}: ${error.message}`);
    },
    onSettled: () => {
      setBackupInProgress(null);
    },
  });

  const backupAll = trpc.deviceBackup.backupAll.useMutation({
    onMutate: () => {
      setBatchRunning(true);
      setBatchResults(null);
    },
    onSuccess: (data) => {
      setBatchRunning(false);
      setBatchResults(
        data.results.map(r => ({
          deviceName: r.deviceName,
          success: r.success,
          error: r.error,
        }))
      );
      toast.success(
        `Backup em lote: ${data.succeeded} sucesso(s), ${data.failed} falha(s)`
      );
      void refetchBackupDevices();
    },
    onError: (error) => {
      setBatchRunning(false);
      toast.error(`Erro no backup em lote: ${error.message}`);
    },
  });

  // Ordenação estática por ID
  const switches = useMemo(() => {
    const list = devices?.filter(d => d.deviceType === "network") ?? [];
    return [...list].sort((a, b) => a.id - b.id);
  }, [devices]);

  const backupMap = useMemo(() => {
    const map = new Map<number, SwitchBackupInfo>();
    for (const b of backupDevices ?? []) {
      map.set(b.id, b as SwitchBackupInfo);
    }
    return map;
  }, [backupDevices]);

  const stats = useMemo(() => {
    const total = switches.length;
    const withCredentials = switches.filter(s => backupMap.get(s.id)?.hasCredentials).length;
    const withAutoBackup = switches.filter(s => backupMap.get(s.id)?.backupAutoEnabled).length;
    return { total, withCredentials, withAutoBackup };
  }, [switches, backupMap]);

  const selectedSwitchInfo = selectedDevice ? backupMap.get(selectedDevice) : null;

  const openCredentialsDialog = (deviceId: number) => {
    setSelectedDevice(deviceId);
    const info = backupMap.get(deviceId);
    setUsername(info?.hasCredentials ? "" : "");
    setPassword("");
    setShowCredentialsDialog(true);
  };

  const openFilesDialog = (deviceId: number) => {
    setFilesDeviceId(deviceId);
    setViewingFile(null);
    setShowFilesDialog(true);
    void backupFiles.refetch();
  };

  const handleViewFile = async (deviceId: number, fileName: string) => {
    setLoadingFile(true);
    try {
      const input = encodeURIComponent(JSON.stringify({ json: { deviceId, fileName } }));
      const res = await fetch(`/api/trpc/deviceBackup.downloadFile?input=${input}`);
      const json = await res.json();
      const content = json?.result?.data?.json?.content;
      if (content) {
        setViewingFile({ name: fileName, content });
      } else {
        toast.error("Arquivo vazio ou não encontrado");
      }
    } catch {
      toast.error("Erro ao carregar arquivo");
    } finally {
      setLoadingFile(false);
    }
  };

  const handleDownloadFile = (fileName: string, content: string) => {
    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Download iniciado");
  };

  const openScheduleDialog = (deviceId: number) => {
    setSelectedDevice(deviceId);
    const info = backupMap.get(deviceId);
    setAutoEnabled(info?.backupAutoEnabled ?? false);
    setFrequency((info?.backupFrequency as "daily" | "weekly" | "hourly" | "days") ?? "daily");
    setHourlyInterval(String(info?.backupHourlyInterval ?? 24));
    setDaysInterval(String(info?.backupDaysInterval ?? 30));
    setScheduleTime(info?.backupScheduleTime ?? "02:00");
    setWeeklyWeekday(String(info?.backupWeeklyWeekday ?? 1));
    setRetentionCount(String(info?.backupRetentionCount ?? 10));
    setRetentionDays(String(info?.backupRetentionDays ?? 0));
    setShowScheduleDialog(true);
  };

  const handleSaveCredentials = () => {
    if (!selectedDevice || !username.trim() || !password.trim()) {
      toast.error("Preencha todos os campos");
      return;
    }
    saveCredentials.mutate({
      deviceId: selectedDevice,
      username: username.trim(),
      password: password.trim(),
    });
  };

  const handleSaveSchedule = () => {
    if (!selectedDevice) return;
    saveSchedule.mutate({
      deviceId: selectedDevice,
      autoEnabled,
      frequency,
      hourlyInterval: parseInt(hourlyInterval, 10) || 24,
      daysInterval: parseInt(daysInterval, 10) || 30,
      scheduleTime,
      weeklyWeekday: parseInt(weeklyWeekday, 10),
      retentionCount: parseInt(retentionCount, 10) || 0,
      retentionDays: parseInt(retentionDays, 10) || 0,
    });
  };

  const handleBackupNow = (deviceId: number) => {
    const info = backupMap.get(deviceId);
    if (!info?.hasCredentials) {
      toast.error("Configure as credenciais SSH primeiro");
      openCredentialsDialog(deviceId);
      return;
    }
    backupNow.mutate({ deviceId });
  };

  const handleBackupAll = () => {
    if (stats.withCredentials === 0) {
      toast.error("Nenhum switch tem credenciais configuradas");
      return;
    }
    backupAll.mutate();
  };

  const formatDate = (date: Date | string | null) => {
    if (!date) return "—";
    return new Date(date).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const frequencyLabel = (info: SwitchBackupInfo) => {
    if (!info.backupAutoEnabled) return "Desabilitado";
    if (info.backupFrequency === "hourly") {
      return `A cada ${info.backupHourlyInterval}h às ${info.backupScheduleTime}`;
    }
    if (info.backupFrequency === "days") {
      return `A cada ${info.backupDaysInterval} dias às ${info.backupScheduleTime}`;
    }
    if (info.backupFrequency === "weekly") {
      return `Semanal · ${WEEKDAY_NAMES[info.backupWeeklyWeekday]} às ${info.backupScheduleTime}`;
    }
    return `Diário às ${info.backupScheduleTime}`;
  };

  return (
    <div className="space-y-6">
      {/* Estatísticas */}
      <Card className="rounded-2xl border-border bg-card">
        <CardHeader className="border-b border-muted px-6 py-5">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Archive className="h-5 w-5 text-primary" />
            Estatísticas de Backup
          </CardTitle>
          <CardDescription>
            Resumo dos backups configurados e realizados
          </CardDescription>
        </CardHeader>
        <CardContent className="px-6 py-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted/20 p-4">
              <p className="text-sm font-medium text-muted-foreground">
                Total de Switches
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                {stats.total}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-4">
              <p className="text-sm font-medium text-muted-foreground">
                Com Credenciais Configuradas
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                {stats.withCredentials}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-4">
              <p className="text-sm font-medium text-muted-foreground">
                Com Backup Automático Ativo
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                {stats.withAutoBackup}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Lista de Switches */}
      <Card className="rounded-2xl border-border bg-card">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 border-b border-muted px-6 py-5">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Settings className="h-5 w-5 text-primary" />
              Switches Cadastrados
            </CardTitle>
            <CardDescription>
              Selecione um switch para configurar credenciais ou agendamento
            </CardDescription>
          </div>
          <Button
            size="sm"
            onClick={handleBackupAll}
            disabled={batchRunning || stats.withCredentials === 0}
            className="rounded-xl"
          >
            {batchRunning ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="mr-2 h-3.5 w-3.5" />
            )}
            {batchRunning ? "Executando..." : "Executar backup em todos"}
          </Button>
        </CardHeader>
        <CardContent className="px-6 py-5">
          {/* Resultados do backup em lote */}
          {batchResults && (
            <div className="mb-4 rounded-lg border border-border bg-muted/20 p-3">
              <p className="mb-2 text-sm font-medium">Resultado do backup em lote:</p>
              <div className="max-h-40 space-y-1 overflow-y-auto">
                {batchResults.map((r, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs">
                    {r.success ? (
                      <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <XCircle className="h-3 w-3 text-red-500" />
                    )}
                    <span className="font-medium">{r.deviceName}</span>
                    {r.success ? (
                      <span className="text-emerald-600">Sucesso</span>
                    ) : (
                      <span className="text-red-500">{r.error}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {switches.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum switch cadastrado. Adicione switches na página de dispositivos.
            </p>
          ) : (
            <div className="space-y-2">
              {switches.map(switchDevice => {
                const info = backupMap.get(switchDevice.id);
                const isConfigured = info?.hasCredentials ?? false;
                const isAutoEnabled = info?.backupAutoEnabled ?? false;
                const isInProgress = backupInProgress === switchDevice.id;

                return (
                  <div
                    key={switchDevice.id}
                    className="flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-medium text-foreground truncate">
                          {switchDevice.name}
                        </p>
                        {isConfigured && (
                          <span
                            className="inline-flex items-center gap-1 text-xs text-emerald-500"
                            title="Configurado"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Configurado
                          </span>
                        )}
                        {isAutoEnabled && (
                          <Badge
                            variant="outline"
                            className="text-[10px] border-emerald-500/40 text-emerald-500"
                          >
                            Auto
                          </Badge>
                        )}
                        {info?.lastBackupStatus === "error" && (
                          <span
                            className="inline-flex items-center gap-1 text-xs text-red-500"
                            title={info.lastBackupError ?? undefined}
                          >
                            <AlertCircle className="h-3.5 w-3.5" />
                            Erro
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {switchDevice.ipAddress}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>Agendamento: {info ? frequencyLabel(info as SwitchBackupInfo) : "Desabilitado"}</span>
                        {info?.lastBackupAt && (
                          <span>
                            Último: {formatDate(info.lastBackupAt)}
                            {info.lastBackupStatus === "success" && (
                              <CheckCircle2 className="ml-1 inline h-3 w-3 text-emerald-500" />
                            )}
                          </span>
                        )}
                        {info?.nextBackupAt && (
                          <span>Próximo: {formatDate(info.nextBackupAt)}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openCredentialsDialog(switchDevice.id)}
                        className="rounded-lg"
                      >
                        <Settings className="mr-1.5 h-3 w-3" />
                        Credenciais
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openScheduleDialog(switchDevice.id)}
                        className="rounded-lg"
                      >
                        <Clock className="mr-1.5 h-3 w-3" />
                        Agendamento
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleBackupNow(switchDevice.id)}
                        disabled={isInProgress || !isConfigured}
                        className="rounded-lg"
                      >
                        {isInProgress ? (
                          <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                        ) : (
                          <Download className="mr-1.5 h-3 w-3" />
                        )}
                        {isInProgress ? "Fazendo..." : "Backup agora"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openFilesDialog(switchDevice.id)}
                        className="rounded-lg"
                        title="Ver e baixar backups"
                      >
                        <FileText className="mr-1.5 h-3 w-3" />
                        Arquivos
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dialog de Credenciais */}
      <Dialog open={showCredentialsDialog} onOpenChange={setShowCredentialsDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Credenciais SSH</DialogTitle>
            <DialogDescription>
              Configure as credenciais SSH para backup do switch.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ssh-username">Usuário SSH</Label>
              <Input
                id="ssh-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ssh-password">Senha SSH</Label>
              <Input
                id="ssh-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCredentialsDialog(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveCredentials} disabled={saveCredentials.isPending}>
              {saveCredentials.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog de Agendamento */}
      <Dialog open={showScheduleDialog} onOpenChange={setShowScheduleDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Agendamento Automático</DialogTitle>
            <DialogDescription>
              Configure o backup automático e a política de retenção.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            {/* Toggle Ativar/Desativar */}
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 p-3">
              <div>
                <p className="text-sm font-medium">Backup automático</p>
                <p className="text-xs text-muted-foreground">
                  Ativa a execução automática conforme a frequência abaixo
                </p>
              </div>
              <Switch checked={autoEnabled} onCheckedChange={setAutoEnabled} />
            </div>

            {autoEnabled && (
              <>
                {/* Frequência */}
                <div className="space-y-2">
                  <Label>Frequência</Label>
                  <Select value={frequency} onValueChange={(v) => setFrequency(v as typeof frequency)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="daily">Diário</SelectItem>
                      <SelectItem value="weekly">Semanal</SelectItem>
                      <SelectItem value="hourly">A cada X horas</SelectItem>
                      <SelectItem value="days">A cada X dias</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Campo condicional: horário ou intervalo */}
                {frequency === "daily" && (
                  <div className="space-y-2">
                    <Label>Horário de execução (America/Cuiaba)</Label>
                    <Input
                      type="time"
                      value={scheduleTime}
                      onChange={(e) => setScheduleTime(e.target.value)}
                    />
                  </div>
                )}

                {frequency === "weekly" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label>Dia da semana</Label>
                      <Select value={weeklyWeekday} onValueChange={setWeeklyWeekday}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {WEEKDAY_NAMES.map((name, idx) => (
                            <SelectItem key={idx} value={String(idx)}>
                              {name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Horário</Label>
                      <Input
                        type="time"
                        value={scheduleTime}
                        onChange={(e) => setScheduleTime(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {frequency === "hourly" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label>Intervalo (horas)</Label>
                      <Select value={hourlyInterval} onValueChange={setHourlyInterval}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {[1, 2, 4, 6, 8, 12, 24, 48, 72, 168].map(h => (
                            <SelectItem key={h} value={String(h)}>
                              {h} {h === 1 ? "hora" : "horas"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Iniciar às</Label>
                      <Input
                        type="time"
                        value={scheduleTime}
                        onChange={(e) => setScheduleTime(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                {frequency === "days" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label>Intervalo (dias)</Label>
                      <Select value={daysInterval} onValueChange={setDaysInterval}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {[15, 30, 60, 90].map(d => (
                            <SelectItem key={d} value={String(d)}>
                              A cada {d} dias
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Iniciar às</Label>
                      <Input
                        type="time"
                        value={scheduleTime}
                        onChange={(e) => setScheduleTime(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Retenção */}
            <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-3">
              <p className="text-sm font-medium">Política de Retenção</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Manter últimos N backups</Label>
                  <Input
                    type="number"
                    min={0}
                    value={retentionCount}
                    onChange={(e) => setRetentionCount(e.target.value)}
                    placeholder="10"
                  />
                  <p className="text-[10px] text-muted-foreground">0 = sem limite</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Manter últimos X dias</Label>
                  <Input
                    type="number"
                    min={0}
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(e.target.value)}
                    placeholder="0"
                  />
                  <p className="text-[10px] text-muted-foreground">0 = sem limite</p>
                </div>
              </div>
            </div>

            {/* Info do último/next backup */}
            {selectedSwitchInfo && (
              <div className="rounded-lg border border-border bg-muted/10 p-3 text-xs text-muted-foreground space-y-1">
                {selectedSwitchInfo.lastBackupAt && (
                  <p>
                    Último backup: {formatDate(selectedSwitchInfo.lastBackupAt)}
                    {selectedSwitchInfo.lastBackupStatus && (
                      <span className={selectedSwitchInfo.lastBackupStatus === "success" ? "text-emerald-500 ml-1" : "text-red-500 ml-1"}>
                        ({selectedSwitchInfo.lastBackupStatus === "success" ? "sucesso" : `erro: ${selectedSwitchInfo.lastBackupError}`})
                      </span>
                    )}
                  </p>
                )}
                {selectedSwitchInfo.nextBackupAt && selectedSwitchInfo.backupAutoEnabled && (
                  <p>Próxima execução: {formatDate(selectedSwitchInfo.nextBackupAt)}</p>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowScheduleDialog(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveSchedule} disabled={saveSchedule.isPending}>
              {saveSchedule.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog de Arquivos de Backup */}
      <Dialog open={showFilesDialog} onOpenChange={(open) => {
        setShowFilesDialog(open);
        if (!open) {
          setFilesDeviceId(null);
          setViewingFile(null);
        }
      }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" />
              Arquivos de Backup
            </DialogTitle>
            <DialogDescription>
              {viewingFile
                ? `Visualizando: ${viewingFile.name}`
                : "Lista de backups disponíveis para download"}
            </DialogDescription>
          </DialogHeader>

          {viewingFile ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setViewingFile(null)}
                  className="rounded-lg"
                >
                  ← Voltar
                </Button>
                <Button
                  size="sm"
                  onClick={() => handleDownloadFile(viewingFile.name, viewingFile.content)}
                  className="rounded-lg"
                >
                  <Download className="mr-1.5 h-3 w-3" />
                  Baixar arquivo
                </Button>
              </div>
              <ScrollArea className="h-[400px] rounded-lg border border-border bg-muted/20 p-3">
                <pre className="whitespace-pre-wrap break-words text-xs font-mono text-foreground">
                  {viewingFile.content}
                </pre>
              </ScrollArea>
            </div>
          ) : (
            <div className="space-y-3">
              {backupFiles.isLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : !backupFiles.data || backupFiles.data.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Nenhum arquivo de backup encontrado.
                </p>
              ) : (
                <div className="max-h-[400px] space-y-1 overflow-y-auto">
                  {backupFiles.data.map((file) => (
                    <div
                      key={file.name}
                      className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">
                          {file.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {(file.size / 1024).toFixed(1)} KB · {new Date(file.modifiedAt).toLocaleString("pt-BR")}
                        </p>
                      </div>
                      <div className="flex gap-1.5 shrink-0 ml-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 w-8 p-0"
                          onClick={() => filesDeviceId && handleViewFile(filesDeviceId, file.name)}
                          title="Visualizar"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 w-8 p-0"
                          onClick={async () => {
                            if (!filesDeviceId) return;
                            setLoadingFile(true);
                            try {
                              const input = encodeURIComponent(JSON.stringify({ json: { deviceId: filesDeviceId, fileName: file.name } }));
                              const res = await fetch(`/api/trpc/deviceBackup.downloadFile?input=${input}`);
                              const json = await res.json();
                              const content = json?.result?.data?.json?.content;
                              if (content) {
                                handleDownloadFile(file.name, content);
                              } else {
                                toast.error("Arquivo vazio ou não encontrado");
                              }
                            } catch {
                              toast.error("Erro ao baixar arquivo");
                            } finally {
                              setLoadingFile(false);
                            }
                          }}
                          title="Baixar"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setShowFilesDialog(false);
              setFilesDeviceId(null);
              setViewingFile(null);
            }}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
