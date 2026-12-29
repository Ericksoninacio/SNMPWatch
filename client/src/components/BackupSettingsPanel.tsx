import { useState } from "react";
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
import { toast } from "sonner";
import { Archive, Download, Settings, Clock, RefreshCw } from "lucide-react";

export function BackupSettingsPanel() {
  const [selectedDevice, setSelectedDevice] = useState<number | null>(null);
  const [showCredentialsDialog, setShowCredentialsDialog] = useState(false);
  const [showIntervalDialog, setShowIntervalDialog] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [intervalMinutes, setIntervalMinutes] = useState("60");

  // Busca todos os switches (dispositivos do tipo network)
  const { data: devices, refetch: refetchDevices } = trpc.devices.list.useQuery();

  // Busca a configuração de backup do dispositivo selecionado
  const { data: backupConfig, refetch: refetchConfig } =
    trpc.deviceBackup.getConfig.useQuery(
      { deviceId: selectedDevice! },
      {
        enabled: selectedDevice !== null,
      }
    );

  // Mutation para salvar credenciais SSH
  const saveCredentials = trpc.deviceBackup.setCredentials.useMutation({
    onSuccess: () => {
      toast.success("Credenciais SSH salvas com sucesso");
      setShowCredentialsDialog(false);
      setUsername("");
      setPassword("");
      refetchConfig();
      refetchDevices();
    },
    onError: (error) => {
      toast.error(`Erro ao salvar credenciais: ${error.message}`);
    },
  });

  // Mutation para definir intervalo de backup
  const saveInterval = trpc.deviceBackup.setInterval.useMutation({
    onSuccess: () => {
      toast.success("Intervalo de backup salvo com sucesso");
      setShowIntervalDialog(false);
      refetchConfig();
      refetchDevices();
    },
    onError: (error) => {
      toast.error(`Erro ao salvar intervalo: ${error.message}`);
    },
  });

  // Mutation para fazer backup agora
  const backupNow = trpc.deviceBackup.backupNow.useMutation({
    onSuccess: (data) => {
      toast.success(`Backup realizado com sucesso: ${data.filePath}`);
      refetchConfig();
      refetchDevices();
    },
    onError: (error) => {
      toast.error(`Erro ao realizar backup: ${error.message}`);
    },
  });

  // Lista todos os dispositivos com backup habilitado
  const { data: backupDevices, refetch: refetchBackupDevices } =
    trpc.deviceBackup.list.useQuery();

  const switches = devices?.filter(device => device.deviceType === "network") ?? [];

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

  const handleSaveInterval = () => {
    if (!selectedDevice) return;
    const minutes = parseInt(intervalMinutes, 10);
    if (isNaN(minutes) || minutes < 0) {
      toast.error("Intervalo inválido");
      return;
    }
    saveInterval.mutate({
      deviceId: selectedDevice,
      intervalMinutes: minutes,
    });
  };

  const handleBackupNow = () => {
    if (!selectedDevice) return;
    if (!backupConfig) {
      toast.error("Configure as credenciais SSH primeiro");
      setShowCredentialsDialog(true);
      return;
    }
    backupNow.mutate({ deviceId: selectedDevice });
  };

  const selectedSwitch = switches.find(s => s.id === selectedDevice);

  return (
    <div className="space-y-6">
      {/* Estatísticas */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Archive className="h-5 w-5 text-primary" />
            Estatísticas de Backup
          </CardTitle>
          <CardDescription>
            Resumo dos backups configurados e realizados
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted/20 p-4">
              <p className="text-sm font-medium text-muted-foreground">
                Total de Switches
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                {switches.length}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-4">
              <p className="text-sm font-medium text-muted-foreground">
                Com Backup Habilitado
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                {backupDevices?.length ?? 0}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-4">
              <p className="text-sm font-medium text-muted-foreground">
                Com Credenciais Configuradas
              </p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                {switches.filter(s => (backupDevices ?? []).some(b => b.id === s.id)).length}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Lista de Switches */}
      <Card>
        <CardHeader>
          <CardTitle>Switches Cadastrados</CardTitle>
          <CardDescription>
            Selecione um switch para configurar o backup
          </CardDescription>
        </CardHeader>
        <CardContent>
          {switches.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum switch cadastrado. Adicione switches na página de dispositivos.
            </p>
          ) : (
            <div className="space-y-2">
              {switches.map(switchDevice => {
                const config = backupDevices?.find(b => b.id === switchDevice.id);
                const hasBackup = !!config;
                const isEnabled = (config?.backupIntervalMinutes ?? 0) > 0;

                return (
                  <div
                    key={switchDevice.id}
                    className="flex items-center justify-between rounded-lg border border-border bg-muted/20 p-4"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-foreground">
                          {switchDevice.name}
                        </p>
                        {isEnabled && (
                          <Badge variant="outline" className="text-xs">
                            Ativo
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {switchDevice.ipAddress}
                      </p>
                      {hasBackup && config?.lastBackupAt && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Último backup: {new Date(config.lastBackupAt).toLocaleString("pt-BR")}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedDevice(switchDevice.id);
                          setShowCredentialsDialog(true);
                        }}
                      >
                        <Settings className="mr-2 h-3 w-3" />
                        Configurar
                      </Button>
                      {hasBackup && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setSelectedDevice(switchDevice.id);
                            setTimeout(() => handleBackupNow(), 100);
                          }}
                          disabled={backupNow.isPending}
                        >
                          <Download className="mr-2 h-3 w-3" />
                          Backup Agora
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dialog de Credenciais */}
      <Dialog
        open={showCredentialsDialog}
        onOpenChange={setShowCredentialsDialog}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Credenciais SSH</DialogTitle>
            <DialogDescription>
              Configure as credenciais SSH para fazer backup da configuração do
              switch {selectedSwitch?.name}.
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
            <Button
              variant="outline"
              onClick={() => setShowCredentialsDialog(false)}
            >
              Cancelar
            </Button>
            <Button
              onClick={handleSaveCredentials}
              disabled={saveCredentials.isPending}
            >
              {saveCredentials.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog de Intervalo */}
      <Dialog open={showIntervalDialog} onOpenChange={setShowIntervalDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Intervalo de Backup</DialogTitle>
            <DialogDescription>
              Define a cada quantos minutos o backup será realizado
              automaticamente. Use 0 para desabilitar.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="interval">Intervalo (minutos)</Label>
              <Select
                value={intervalMinutes}
                onValueChange={setIntervalMinutes}
              >
                <SelectTrigger id="interval">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Desabilitado</SelectItem>
                  <SelectItem value="30">30 minutos</SelectItem>
                  <SelectItem value="60">1 hora</SelectItem>
                  <SelectItem value="120">2 horas</SelectItem>
                  <SelectItem value="360">6 horas</SelectItem>
                  <SelectItem value="720">12 horas</SelectItem>
                  <SelectItem value="1440">24 horas</SelectItem>
                  <SelectItem value="10080">7 dias</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowIntervalDialog(false)}
            >
              Cancelar
            </Button>
            <Button onClick={handleSaveInterval} disabled={saveInterval.isPending}>
              {saveInterval.isPending ? "Salvando..." : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
