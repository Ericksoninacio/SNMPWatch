import { useAuth } from "@/_core/hooks/useAuth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import {
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  MessageCircle,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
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
  const needsFreshPairing =
    status === "logged_out" || status === "attention_required";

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
    </div>
  );
}
