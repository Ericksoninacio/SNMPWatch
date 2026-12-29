import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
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
import { toast } from "sonner";
import { Archive, Download, Settings, Clock } from "lucide-react";

interface DeviceBackupManagerProps {
  deviceId: number;
  deviceName: string;
  deviceType: string;
}

export function DeviceBackupManager({
  deviceId,
  deviceName,
  deviceType,
}: DeviceBackupManagerProps) {
  const [showCredentialsDialog, setShowCredentialsDialog] = useState(false);
  const [showIntervalDialog, setShowIntervalDialog] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [intervalMinutes, setIntervalMinutes] = useState("60");

  // Busca a configuração de backup do dispositivo
  const { data: backupConfig, refetch: refetchConfig } =
    trpc.deviceBackup.getConfig.useQuery(
      { deviceId },
      {
        enabled: deviceType === "network", // Apenas para switches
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
    },
    onError: (error) => {
      toast.error(`Erro ao salvar intervalo: ${error.message}`);
    },
  });

  // Mutation para fazer backup agora
  const backupNow = trpc.deviceBackup.backupNow.useMutation({
    onSuccess: (data) => {
      toast.success(`Backup realizado com sucesso: ${data.filePath}`);
    },
    onError: (error) => {
      toast.error(`Erro ao realizar backup: ${error.message}`);
    },
  });

  // Apenas mostra para dispositivos do tipo "network" (Switch)
  if (deviceType !== "network") {
    return null;
  }

  const hasCredentials = !!backupConfig;
  const backupEnabled = (backupConfig?.backupIntervalMinutes ?? 0) > 0;
  const lastBackup = backupConfig?.lastBackupAt
    ? new Date(backupConfig.lastBackupAt).toLocaleString("pt-BR")
    : "Nunca";

  const handleSaveCredentials = () => {
    if (!username.trim() || !password.trim()) {
      toast.error("Preencha todos os campos");
      return;
    }
    saveCredentials.mutate({
      deviceId,
      username: username.trim(),
      password: password.trim(),
    });
  };

  const handleSaveInterval = () => {
    const minutes = parseInt(intervalMinutes, 10);
    if (isNaN(minutes) || minutes < 0) {
      toast.error("Intervalo inválido");
      return;
    }
    saveInterval.mutate({
      deviceId,
      intervalMinutes: minutes,
    });
  };

  const handleBackupNow = () => {
    if (!hasCredentials) {
      toast.error("Configure as credenciais SSH primeiro");
      setShowCredentialsDialog(true);
      return;
    }
    backupNow.mutate({ deviceId });
  };

  return (
    <div className="space-y-3">
      {/* Status do Backup */}
      <div className="rounded-lg border border-border bg-muted/20 p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Archive className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">Backup de Configuração</span>
          </div>
          <div className="flex items-center gap-2">
            {backupEnabled ? (
              <span className="text-xs text-green-600 dark:text-green-400">
                ✓ Ativo ({backupConfig?.backupIntervalMinutes || 0} min)
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">
                ○ Desabilitado
              </span>
            )}
          </div>
        </div>
        <div className="mt-2 text-xs text-muted-foreground">
          Último backup: {lastBackup}
        </div>
      </div>

      {/* Botões de Ação */}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowCredentialsDialog(true)}
        >
          <Settings className="mr-2 h-3 w-3" />
          {hasCredentials ? "Alterar Credenciais" : "Configurar Credenciais"}
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowIntervalDialog(true)}
        >
          <Clock className="mr-2 h-3 w-3" />
          Intervalo
        </Button>

        <Button
          size="sm"
          onClick={handleBackupNow}
          disabled={backupNow.isPending}
        >
          <Download className="mr-2 h-3 w-3" />
          {backupNow.isPending ? "Fazendo backup..." : "Backup Agora"}
        </Button>
      </div>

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
              switch.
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
