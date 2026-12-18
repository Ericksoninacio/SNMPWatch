import { useAuth } from "@/_core/hooks/useAuth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { trpc } from "@/lib/trpc";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  LoaderCircle,
  LogOut,
  MessageCircle,
  RefreshCw,
  Smartphone,
  Trash2,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

const statusLabels: Record<string, string> = {
  disabled: "Desativado",
  connecting: "Conectando",
  awaiting_qr: "Aguardando leitura do QR",
  connected: "Conectado",
  logged_out: "Desconectado",
  attention_required: "Atenção necessária",
  reconnecting: "Reconectando",
};
const RESET_HOLD_DURATION_MS = 3000;

export default function WhatsAppSettingsPanel() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const statusQuery = trpc.whatsapp.getStatus.useQuery(undefined, {
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });
  const status = statusQuery.data?.status ?? "disabled";
  const isConnected = status === "connected";
  const qrQuery = trpc.whatsapp.getQr.useQuery(undefined, {
    enabled: isAdmin && !isConnected,
    refetchInterval: isAdmin && !isConnected ? 5_000 : false,
    refetchIntervalInBackground: false,
  });
  const utils = trpc.useUtils();
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [isHoldingReset, setIsHoldingReset] = useState(false);
  const [resetHoldRemainingMs, setResetHoldRemainingMs] = useState(
    RESET_HOLD_DURATION_MS
  );
  const resetHoldTimerRef = useRef<number | null>(null);
  const resetHoldCompletedRef = useRef(false);

  const clearResetHoldTimer = () => {
    if (resetHoldTimerRef.current !== null) {
      window.clearInterval(resetHoldTimerRef.current);
      resetHoldTimerRef.current = null;
    }
  };

  const resetResetHold = () => {
    clearResetHoldTimer();
    resetHoldCompletedRef.current = false;
    setIsHoldingReset(false);
    setResetHoldRemainingMs(RESET_HOLD_DURATION_MS);
  };

  const stopResetHold = () => {
    if (resetHoldCompletedRef.current) return;
    clearResetHoldTimer();
    setIsHoldingReset(false);
    setResetHoldRemainingMs(RESET_HOLD_DURATION_MS);
  };

  useEffect(() => {
    if (!resetOpen) resetResetHold();
  }, [resetOpen]);

  useEffect(
    () => () => {
      clearResetHoldTimer();
    },
    []
  );

  const resetSession = trpc.whatsapp.resetSession.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.whatsapp.getStatus.invalidate(),
        utils.whatsapp.getQr.invalidate(),
      ]);
      await Promise.all([statusQuery.refetch(), qrQuery.refetch()]);
      toast.success("Novo pareamento iniciado");
    },
    onError: error => toast.error(error.message),
  });
  const disconnect = trpc.whatsapp.disconnect.useMutation({
    onSuccess: async () => {
      setDisconnectOpen(false);
      await Promise.all([
        utils.whatsapp.getStatus.invalidate(),
        utils.whatsapp.getQr.invalidate(),
      ]);
      await statusQuery.refetch();
      toast.success("WhatsApp desconectado. A sessão local foi removida.");
    },
    onError: error => toast.error(error.message),
  });
  const resetEverything = trpc.whatsapp.resetEverything.useMutation({
    onSuccess: async () => {
      resetResetHold();
      setResetOpen(false);
      toast.success(
        "Dados do WhatsApp apagados. Novo pareamento iniciado."
      );
      await Promise.all([
        utils.whatsapp.getStatus.invalidate(),
        utils.whatsapp.getQr.invalidate(),
      ]);
      await Promise.all([statusQuery.refetch(), qrQuery.refetch()]);
    },
    onError: error => {
      resetResetHold();
      toast.error(error.message);
    },
  });

  const beginResetHold = () => {
    if (resetEverything.isPending || resetHoldTimerRef.current !== null) return;
    clearResetHoldTimer();
    resetHoldCompletedRef.current = false;
    setIsHoldingReset(true);
    setResetHoldRemainingMs(RESET_HOLD_DURATION_MS);
    const startedAt = Date.now();
    resetHoldTimerRef.current = window.setInterval(() => {
      const remaining = Math.max(
        0,
        RESET_HOLD_DURATION_MS - (Date.now() - startedAt)
      );
      setResetHoldRemainingMs(remaining);
      if (remaining > 0) return;
      clearResetHoldTimer();
      if (resetHoldCompletedRef.current) return;
      resetHoldCompletedRef.current = true;
      resetEverything.mutate({ confirm: "APAGAR TUDO" });
    }, 50);
  };

  const resetHoldProgress = Math.min(
    100,
    Math.max(
      0,
      ((RESET_HOLD_DURATION_MS - resetHoldRemainingMs) /
        RESET_HOLD_DURATION_MS) *
        100
    )
  );
  const resetHoldSecondsLeft = Math.max(
    0,
    Math.ceil(resetHoldRemainingMs / 1000)
  );
  const needsFreshPairing =
    status === "logged_out" || status === "attention_required";
  const canDisconnect =
    isAdmin && status !== "logged_out" && status !== "disabled";

  const refreshStatus = async () => {
    await statusQuery.refetch();
    if (isAdmin && !isConnected) await qrQuery.refetch();
  };

  return (
    <div className="space-y-6">
      <Card className="rounded-2xl border-border bg-card">
        <CardHeader className="flex-row items-start justify-between gap-4 border-b border-border">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MessageCircle className="h-5 w-5 text-[#00a884]" />
              Atendimento WhatsApp
            </CardTitle>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Gerencie a conexão compartilhada do SNMPWatch. A sessão é salva no
              servidor e usada pelos operadores autenticados.
            </p>
          </div>
          <Badge
            variant="outline"
            className={
              isConnected
                ? "shrink-0 border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300"
                : "shrink-0 border-border text-muted-foreground"
            }
          >
            <span
              className={`mr-2 inline-block h-2 w-2 rounded-full ${isConnected ? "bg-emerald-500" : status === "logged_out" || status === "attention_required" ? "bg-destructive" : "bg-amber-500"}`}
            />
            {statusLabels[status] ?? status}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-muted/30 p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#00a884]/10 text-[#008f72] dark:text-[#42d9b1]">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">
                  Número conectado
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {statusQuery.data?.accountPhone ??
                    (isConnected
                      ? "Número não informado"
                      : "Nenhum número conectado")}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              onClick={() => void refreshStatus()}
              disabled={statusQuery.isFetching || qrQuery.isFetching}
            >
              <RefreshCw
                className={`mr-2 h-4 w-4 ${statusQuery.isFetching || qrQuery.isFetching ? "animate-spin" : ""}`}
              />
              Atualizar
            </Button>
          </div>

          {statusQuery.data?.lastError && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{statusQuery.data.lastError}</p>
            </div>
          )}

          {isConnected ? (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:text-emerald-200">
              <CheckCircle2 className="h-5 w-5 shrink-0" />O WhatsApp está
              conectado. Não é necessário manter esta tela aberta.
            </div>
          ) : isAdmin ? (
            <div className="grid gap-6 rounded-2xl border border-border p-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-center">
              <div className="flex min-h-[250px] items-center justify-center rounded-xl border border-border bg-white p-4">
                {statusQuery.isLoading || status === "connecting" ? (
                  <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
                    <LoaderCircle className="h-7 w-7 animate-spin text-[#00a884]" />
                    Preparando o pareamento…
                  </div>
                ) : qrQuery.data?.qr ? (
                  <QRCodeSVG
                    value={qrQuery.data.qr}
                    size={220}
                    level="M"
                    bgColor="#ffffff"
                    fgColor="#111827"
                    className="h-auto max-w-full"
                    aria-label="QR Code para parear o WhatsApp"
                  />
                ) : (
                  <div className="flex max-w-48 flex-col items-center gap-3 text-center text-sm text-muted-foreground">
                    {qrQuery.isFetching ? (
                      <LoaderCircle className="h-7 w-7 animate-spin text-[#00a884]" />
                    ) : (
                      <MessageCircle className="h-7 w-7 text-[#00a884]" />
                    )}
                    {qrQuery.isError
                      ? "Não foi possível carregar o QR Code. Tente atualizar."
                      : status === "awaiting_qr"
                        ? "Aguardando o serviço disponibilizar o QR Code."
                        : "O QR será exibido aqui quando o serviço estiver pronto."}
                  </div>
                )}
              </div>
              <div className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-foreground">
                    Parear dispositivo
                  </h3>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    No telefone, abra o WhatsApp e acesse{" "}
                    <strong className="font-medium text-foreground">
                      Dispositivos conectados → Conectar dispositivo
                    </strong>
                    . Leia o QR Code exibido ao lado. O código é temporário e
                    atualiza automaticamente.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-xl"
                    onClick={() => void refreshStatus()}
                    disabled={statusQuery.isFetching || qrQuery.isFetching}
                  >
                    <RefreshCw
                      className={`mr-2 h-4 w-4 ${statusQuery.isFetching || qrQuery.isFetching ? "animate-spin" : ""}`}
                    />
                    Atualizar QR
                  </Button>
                  {needsFreshPairing && (
                    <Button
                      type="button"
                      className="rounded-xl bg-[#00a884] text-white hover:bg-[#008f72]"
                      onClick={() => resetSession.mutate()}
                      disabled={resetSession.isPending}
                    >
                      {resetSession.isPending ? (
                        <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCw className="mr-2 h-4 w-4" />
                      )}
                      Iniciar novo pareamento
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm leading-6 text-muted-foreground">
              O QR Code e o novo pareamento ficam disponíveis apenas para
              administradores do SNMPWatch.
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-2xl border-border bg-card">
        <CardHeader className="border-b border-border">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Database className="h-5 w-5 text-destructive" />
            Desconectar e zerar dados
          </CardTitle>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            Use estas ações para trocar o número conectado ou limpar os dados do
            WhatsApp sem afetar dispositivos, alertas, usuários e demais
            configurações.
          </p>
        </CardHeader>
        <CardContent className="space-y-4 p-6">
          {isAdmin ? (
            <>
              <div className="flex flex-col justify-between gap-4 rounded-xl border border-border p-4 sm:flex-row sm:items-center">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Desconectar WhatsApp
                  </p>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
                    Encerra a sessão no aparelho vinculado e remove a sessão
                    local. O histórico de mensagens e mídias continua salvo.
                    Depois, use “Iniciar novo pareamento” para conectar outro
                    número.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0 rounded-xl border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setDisconnectOpen(true)}
                  disabled={!canDisconnect || disconnect.isPending}
                >
                  {disconnect.isPending ? (
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <LogOut className="mr-2 h-4 w-4" />
                  )}
                  {disconnect.isPending
                    ? "Desconectando…"
                    : "Desconectar WhatsApp"}
                </Button>
              </div>
              <div className="flex flex-col justify-between gap-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:flex-row sm:items-center">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Apagar tudo / zerar banco (somente WhatsApp)
                  </p>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">
                    Apaga todas as mensagens, contatos, mídias e a sessão do
                    WhatsApp, e inicia um novo pareamento vazio. Dispositivos,
                    métricas, alertas, usuários e as demais configurações do
                    SNMPWatch são mantidos. Esta ação não pode ser desfeita.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="destructive"
                  className="shrink-0 rounded-xl"
                  onClick={() => setResetOpen(true)}
                  disabled={resetEverything.isPending}
                >
                  {resetEverything.isPending ? (
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="mr-2 h-4 w-4" />
                  )}
                  {resetEverything.isPending
                    ? "Apagando tudo…"
                    : "Apagar tudo / zerar banco"}
                </Button>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm leading-6 text-muted-foreground">
              Desconectar o WhatsApp e apagar os dados ficam disponíveis apenas
              para administradores do SNMPWatch.
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={disconnectOpen}
        onOpenChange={open => {
          if (!disconnect.isPending) setDisconnectOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Desconectar WhatsApp?</DialogTitle>
            <DialogDescription>
              A sessão atual será encerrada e o aparelho vinculado será
              desconectado. O histórico de conversas e mídias salvo no SNMPWatch
              será mantido. Para conectar outro número será necessário ler um
              novo QR Code.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDisconnectOpen(false)}
              disabled={disconnect.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => disconnect.mutate()}
              disabled={disconnect.isPending}
            >
              {disconnect.isPending ? (
                <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <LogOut className="mr-2 h-4 w-4" />
              )}
              {disconnect.isPending ? "Desconectando…" : "Desconectar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={resetOpen}
        onOpenChange={open => {
          if (resetEverything.isPending) return;
          setResetOpen(open);
          if (!open) resetResetHold();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-destructive">
              Apagar tudo do WhatsApp e zerar o banco?
            </DialogTitle>
            <DialogDescription>
              Esta ação é irreversível. Todas as mensagens, contatos, mídias e a
              sessão do WhatsApp serão apagados, e um novo pareamento será
              iniciado. Dispositivos, métricas, alertas, usuários e as demais
              configurações do SNMPWatch não serão alterados. Baixe um backup
              antes se precisar preservar conversas ou mídias.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Para confirmar, mantenha o botão pressionado por{" "}
              {RESET_HOLD_DURATION_MS / 1000} segundos. Se soltar antes, a ação
              é cancelada.
            </p>
            <Button
              type="button"
              variant="destructive"
              className="relative w-full touch-none select-none overflow-hidden rounded-xl"
              onPointerDown={event => {
                if (event.button !== 0) return;
                beginResetHold();
              }}
              onPointerUp={stopResetHold}
              onPointerLeave={stopResetHold}
              onPointerCancel={stopResetHold}
              onKeyDown={event => {
                if (event.repeat) return;
                if (event.key !== " " && event.key !== "Enter") return;
                event.preventDefault();
                beginResetHold();
              }}
              onKeyUp={event => {
                if (event.key !== " " && event.key !== "Enter") return;
                stopResetHold();
              }}
              onBlur={stopResetHold}
              onContextMenu={event => event.preventDefault()}
              disabled={resetEverything.isPending}
            >
              {isHoldingReset && !resetEverything.isPending ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 bg-white/25 transition-[width] duration-75 ease-linear"
                  style={{ width: `${resetHoldProgress}%` }}
                />
              ) : null}
              <span className="relative z-10 inline-flex items-center justify-center">
                {resetEverything.isPending ? (
                  <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="mr-2 h-4 w-4" />
                )}
                {resetEverything.isPending
                  ? "Apagando tudo…"
                  : isHoldingReset
                    ? `Continue segurando… (${resetHoldSecondsLeft}s)`
                    : "Segure para apagar tudo"}
              </span>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full rounded-xl"
              onClick={() => {
                resetResetHold();
                setResetOpen(false);
              }}
              disabled={resetEverything.isPending}
            >
              Cancelar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
