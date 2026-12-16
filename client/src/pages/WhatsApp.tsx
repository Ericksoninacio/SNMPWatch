import { useAuth } from "@/_core/hooks/useAuth";
import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  MessageCircle,
  RefreshCw,
  Send,
  Smartphone,
  UserRound,
} from "lucide-react";
import { FormEvent, useState } from "react";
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

const statusStyles: Record<string, string> = {
  disabled: "border-border bg-muted text-muted-foreground",
  connecting: "border-primary/20 bg-primary/10 text-primary",
  awaiting_qr: "border-primary/20 bg-primary/10 text-primary",
  connected: "border-primary/20 bg-primary/10 text-primary",
  logged_out: "border-destructive/20 bg-destructive/10 text-destructive",
  attention_required:
    "border-destructive/20 bg-destructive/10 text-destructive",
  reconnecting: "border-primary/20 bg-primary/10 text-primary",
};

function formatTimestamp(value: Date) {
  return new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normalizeInternationalPhone(value: string) {
  const trimmed = value.trim();
  if (!trimmed.startsWith("+")) return trimmed;
  return `+${trimmed.slice(1).replace(/[\s().-]/g, "")}`;
}

export default function WhatsApp() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const statusQuery = trpc.whatsapp.getStatus.useQuery(undefined, {
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });
  const status = statusQuery.data?.status ?? "disabled";
  const isConnected = status === "connected";
  const qrQuery = trpc.whatsapp.getQr.useQuery(undefined, {
    enabled: isAdmin,
    refetchInterval: isAdmin && !isConnected ? 5_000 : false,
    refetchIntervalInBackground: false,
  });
  const [filterInput, setFilterInput] = useState("");
  const [phoneFilter, setPhoneFilter] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [message, setMessage] = useState("");
  const utils = trpc.useUtils();
  const messagesQuery = trpc.whatsapp.listMessages.useQuery(
    { phoneNumber: phoneFilter || undefined },
    { refetchInterval: 5_000, refetchIntervalInBackground: false }
  );

  const sendMessage = trpc.whatsapp.send.useMutation({
    onSuccess: async () => {
      setMessage("");
      await utils.whatsapp.listMessages.invalidate();
      await messagesQuery.refetch();
      toast.success("Mensagem enviada com sucesso");
    },
    onError: error =>
      toast.error(error.message || "Não foi possível enviar a mensagem"),
  });

  const resetSession = trpc.whatsapp.resetSession.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.whatsapp.getStatus.invalidate(),
        utils.whatsapp.getQr.invalidate(),
      ]);
      await Promise.all([statusQuery.refetch(), qrQuery.refetch()]);
      toast.success("Novo pareamento iniciado");
    },
    onError: error =>
      toast.error(error.message || "Não foi possível iniciar o pareamento"),
  });

  const handleSend = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedPhone = normalizeInternationalPhone(phoneNumber);
    if (!/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
      toast.error(
        "Informe o telefone em formato internacional, começando com + e o DDI"
      );
      return;
    }
    if (!message.trim()) {
      toast.error("Digite uma mensagem antes de enviar");
      return;
    }
    sendMessage.mutate({
      phoneNumber: normalizedPhone,
      message: message.trim(),
    });
  };

  const refreshPairing = async () => {
    await Promise.all([statusQuery.refetch(), qrQuery.refetch()]);
  };

  const canStartPairing =
    status === "logged_out" || status === "attention_required";
  const visibleStatusLabel = statusLabels[status] ?? status;
  const visibleStatusStyle = statusStyles[status] ?? statusStyles.disabled;
  const messages = messagesQuery.data ?? [];

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1440px] space-y-6 px-5 py-7 lg:px-9 lg:py-9">
        <header className="space-y-2">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-primary">
            Comunicação operacional
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">
              Atendimento WhatsApp
            </h1>
            <Badge
              variant="outline"
              className={`rounded-full px-3 py-1 ${visibleStatusStyle}`}
            >
              <span
                className={`mr-2 inline-block h-2 w-2 rounded-full ${isConnected ? "bg-primary" : status === "logged_out" || status === "attention_required" ? "bg-destructive" : "bg-muted-foreground"}`}
              />
              {statusQuery.isLoading
                ? "Consultando status"
                : visibleStatusLabel}
            </Badge>
          </div>
          <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
            As mensagens enviadas são assinadas automaticamente com o nome
            cadastrado do operador. A sessão do WhatsApp é compartilhada entre
            os usuários autenticados.
          </p>
        </header>

        <Card className="rounded-2xl border-border bg-card">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Smartphone className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  Sessão WhatsApp
                </p>
                <p className="mt-1 break-all text-sm text-muted-foreground">
                  {isConnected && statusQuery.data?.accountPhone
                    ? statusQuery.data.accountPhone
                    : isConnected
                      ? "Conectado — número não informado"
                      : "Nenhum número conectado"}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              className="rounded-xl border-border"
              onClick={() => void statusQuery.refetch()}
              disabled={statusQuery.isFetching}
            >
              <RefreshCw
                className={`mr-2 h-4 w-4 ${statusQuery.isFetching ? "animate-spin" : ""}`}
              />
              Atualizar status
            </Button>
          </CardContent>
        </Card>

        {statusQuery.data?.lastError && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Não foi possível manter a conexão</p>
              <p className="mt-1 break-words">{statusQuery.data.lastError}</p>
            </div>
          </div>
        )}

        {isAdmin && !isConnected && (
          <Card className="rounded-2xl border-border bg-card">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="text-lg text-foreground">
                  Parear uma sessão
                </CardTitle>
                <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
                  Abra o WhatsApp no telefone principal e leia este QR em
                  Dispositivos conectados. O QR pode expirar; atualize-o se a
                  leitura não funcionar.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                className="rounded-xl border-border"
                onClick={() => void refreshPairing()}
                disabled={statusQuery.isFetching || qrQuery.isFetching}
              >
                <RefreshCw
                  className={`mr-2 h-4 w-4 ${statusQuery.isFetching || qrQuery.isFetching ? "animate-spin" : ""}`}
                />
                Atualizar QR e status
              </Button>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-5 border-t border-border px-5 py-6 sm:flex-row sm:items-center sm:px-6">
              <div className="flex min-h-64 w-full max-w-64 items-center justify-center rounded-2xl border border-border bg-white p-3">
                {qrQuery.isLoading || status === "connecting" ? (
                  <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
                    <LoaderCircle className="h-6 w-6 animate-spin text-primary" />
                    Preparando o pareamento…
                  </div>
                ) : qrQuery.data?.qr ? (
                  <QRCodeSVG
                    value={qrQuery.data.qr}
                    size={232}
                    level="M"
                    bgColor="#ffffff"
                    fgColor="#111827"
                    className="h-auto max-w-full text-foreground"
                    aria-label="QR Code para parear o WhatsApp"
                  />
                ) : (
                  <div className="flex max-w-52 flex-col items-center gap-3 text-center text-sm text-muted-foreground">
                    <MessageCircle className="h-7 w-7 text-primary" />
                    {qrQuery.isError
                      ? "Não foi possível carregar o QR Code. Tente atualizar."
                      : status === "awaiting_qr"
                        ? "O QR ainda não está disponível. Atualize em instantes."
                        : "Aguardando o serviço disponibilizar o QR Code."}
                  </div>
                )}
              </div>
              <div className="w-full space-y-4 text-sm leading-6 text-muted-foreground">
                <div className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                    1
                  </span>
                  <p>
                    No WhatsApp, abra o menu e acesse{" "}
                    <span className="font-medium text-foreground">
                      Dispositivos conectados
                    </span>
                    .
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                    2
                  </span>
                  <p>
                    Toque em{" "}
                    <span className="font-medium text-foreground">
                      Conectar dispositivo
                    </span>{" "}
                    e leia o QR exibido ao lado.
                  </p>
                </div>
                <div className="flex items-start gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                    3
                  </span>
                  <p>
                    A conexão será compartilhada entre os usuários autenticados
                    do SNMPWatch.
                  </p>
                </div>
                {canStartPairing && (
                  <Button
                    type="button"
                    className="rounded-xl"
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
            </CardContent>
          </Card>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.85fr)]">
          <Card className="min-w-0 rounded-2xl border-border bg-card">
            <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-lg text-foreground">
                  Mensagens recentes
                </CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  Entradas e saídas da sessão compartilhada.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0 rounded-xl border-border"
                onClick={() => void messagesQuery.refetch()}
                disabled={messagesQuery.isFetching}
              >
                <RefreshCw
                  className={`mr-2 h-4 w-4 ${messagesQuery.isFetching ? "animate-spin" : ""}`}
                />
                Atualizar
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                className="flex flex-col gap-2 sm:flex-row"
                onSubmit={event => {
                  event.preventDefault();
                  setPhoneFilter(filterInput.trim());
                }}
              >
                <Input
                  type="tel"
                  value={filterInput}
                  onChange={event => setFilterInput(event.target.value)}
                  placeholder="Filtrar por telefone, ex.: +5511999999999"
                  aria-label="Filtrar mensagens por telefone"
                  className="min-w-0 rounded-xl"
                />
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    variant="outline"
                    className="rounded-xl border-border"
                  >
                    Filtrar
                  </Button>
                  {phoneFilter && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="rounded-xl"
                      onClick={() => {
                        setFilterInput("");
                        setPhoneFilter("");
                      }}
                    >
                      Limpar
                    </Button>
                  )}
                </div>
              </form>

              {messagesQuery.isLoading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                  <LoaderCircle className="h-4 w-4 animate-spin" /> Carregando
                  mensagens…
                </div>
              ) : messagesQuery.isError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive"
                >
                  Não foi possível carregar as mensagens:{" "}
                  {messagesQuery.error.message}
                </div>
              ) : messages.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
                  {phoneFilter
                    ? "Nenhuma mensagem encontrada para este número."
                    : "Ainda não há mensagens registradas."}
                </div>
              ) : (
                <ul className="max-h-[620px] space-y-3 overflow-y-auto pr-1">
                  {messages.map(item => {
                    const inbound = item.direction === "inbound";
                    return (
                      <li
                        key={item.id}
                        className={`rounded-xl border border-border p-4 ${inbound ? "bg-background" : "bg-primary/5"}`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${inbound ? "bg-muted text-muted-foreground" : "bg-primary/10 text-primary"}`}
                            >
                              {inbound ? (
                                <ArrowDownLeft className="h-4 w-4" />
                              ) : (
                                <ArrowUpRight className="h-4 w-4" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-foreground">
                                {item.contactName || item.remotePhone}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {item.remotePhone}
                              </p>
                            </div>
                          </div>
                          <Badge
                            variant="outline"
                            className="shrink-0 rounded-full border-border text-muted-foreground"
                          >
                            {inbound ? "Entrada" : "Saída"} · {item.status}
                          </Badge>
                        </div>
                        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
                          {item.content}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            <UserRound className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">
                              {item.snmpUserName ||
                                (inbound ? "Contato externo" : "Sistema")}
                            </span>
                          </span>
                          <time
                            dateTime={new Date(item.createdAt).toISOString()}
                          >
                            {formatTimestamp(item.createdAt)}
                          </time>
                        </div>
                        {item.failureReason && (
                          <p className="mt-2 break-words text-xs text-destructive">
                            Falha: {item.failureReason}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {messagesQuery.isRefetchError && !messagesQuery.isLoading && (
                <p role="status" className="text-xs text-muted-foreground">
                  Não foi possível atualizar agora. Exibindo os dados carregados
                  anteriormente.
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="h-fit rounded-2xl border-border bg-card">
            <CardHeader>
              <CardTitle className="text-lg text-foreground">
                Enviar mensagem
              </CardTitle>
              <p className="text-sm leading-6 text-muted-foreground">
                Informe o destinatário em formato internacional. Inclua o sinal
                +, o DDI e o número, por exemplo, +55 para o Brasil.
              </p>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={handleSend}>
                <div className="space-y-2">
                  <label
                    htmlFor="whatsapp-phone"
                    className="text-sm font-medium text-foreground"
                  >
                    Telefone do destinatário
                  </label>
                  <Input
                    id="whatsapp-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phoneNumber}
                    onChange={event => setPhoneNumber(event.target.value)}
                    placeholder="+5511999999999"
                    aria-describedby="whatsapp-phone-help"
                    required
                    className="rounded-xl"
                  />
                  <p
                    id="whatsapp-phone-help"
                    className="text-xs leading-5 text-muted-foreground"
                  >
                    Use apenas um número de WhatsApp válido e sempre inclua o
                    DDI.
                  </p>
                </div>
                <div className="space-y-2">
                  <label
                    htmlFor="whatsapp-message"
                    className="text-sm font-medium text-foreground"
                  >
                    Mensagem
                  </label>
                  <textarea
                    id="whatsapp-message"
                    value={message}
                    onChange={event => setMessage(event.target.value)}
                    placeholder="Escreva sua mensagem…"
                    rows={5}
                    maxLength={4000}
                    required
                    className="flex w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <p className="text-right text-xs text-muted-foreground">
                    {message.length}/4000
                  </p>
                </div>
                {sendMessage.error && (
                  <p
                    role="alert"
                    className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive"
                  >
                    {sendMessage.error.message}
                  </p>
                )}
                {sendMessage.isSuccess && (
                  <p
                    role="status"
                    className="flex items-center gap-2 text-sm text-primary"
                  >
                    <CircleCheck className="h-4 w-4" /> Mensagem enviada.
                  </p>
                )}
                <Button
                  type="submit"
                  className="w-full rounded-xl"
                  disabled={sendMessage.isPending || !isConnected}
                >
                  {sendMessage.isPending ? (
                    <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="mr-2 h-4 w-4" />
                  )}
                  {sendMessage.isPending ? "Enviando…" : "Enviar mensagem"}
                </Button>
                {!isConnected && (
                  <p className="text-xs leading-5 text-muted-foreground">
                    O envio ficará disponível quando a sessão estiver conectada.
                  </p>
                )}
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
