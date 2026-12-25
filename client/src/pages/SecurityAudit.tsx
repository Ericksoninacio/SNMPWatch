import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Download, ShieldCheck, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

function toISODate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function downloadCsv(rows: Array<Record<string, unknown>>) {
  const headers = ["data", "usuario", "ip", "evento", "resultado", "descricao"];
  const csv = [
    headers,
    ...rows.map(row => [
      row.occurredAt,
      row.username,
      row.ipAddress,
      row.eventType,
      row.result,
      row.description,
    ]),
  ]
    .map(row =>
      row
        .map(value => `"${String(value ?? "").replaceAll('"', '""')}"`)
        .join(",")
    )
    .join("\n");
  const url = URL.createObjectURL(
    new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" })
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "snmpwatch-auditoria.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export default function SecurityAudit() {
  const { user } = useAuth();
  const [eventType, setEventType] = useState("");
  const [result, setResult] = useState("");
  const [actor, setActor] = useState("");
  // Campos de data de pesquisa começam na data atual; "Limpar período"
  // mostra todo o histórico.
  const [fromDate, setFromDate] = useState(() => toISODate(new Date()));
  const [toDate, setToDate] = useState(() => toISODate(new Date()));
  const audit = trpc.security.audit.useQuery(
    {
      actor: actor || undefined,
      eventType: eventType || undefined,
      result: result || undefined,
      from: fromDate ? new Date(`${fromDate}T00:00:00`) : undefined,
      to: toDate ? new Date(`${toDate}T23:59:59.999`) : undefined,
      limit: 500,
    },
    { enabled: user?.role === "admin", refetchOnWindowFocus: false }
  );
  const applyPreset = (days: number) => {
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - (days - 1));
    setFromDate(toISODate(start));
    setToDate(toISODate(end));
  };
  const clearPeriod = () => {
    setFromDate("");
    setToDate("");
  };
  const sessions = trpc.security.sessions.useQuery(undefined, {
    enabled: user?.role === "admin",
  });
  const revoke = trpc.security.revokeSession.useMutation({
    onSuccess: () => sessions.refetch(),
  });
  const stats = useMemo(
    () => ({
      total: audit.data?.length ?? 0,
      success: audit.data?.filter(row => row.result === "SUCCESS").length ?? 0,
      failed: audit.data?.filter(row => row.result === "FAILURE").length ?? 0,
      blocked: audit.data?.filter(row => row.result === "BLOCKED").length ?? 0,
    }),
    [audit.data]
  );

  if (user?.role !== "admin") {
    return (
      <DashboardLayout>
        <div className="rounded-2xl border border-border bg-card p-[var(--card-padding)] text-sm text-destructive">
          Acesso negado. Somente administradores autorizados podem consultar
          esta central.
        </div>
      </DashboardLayout>
    );
  }
  return (
    <DashboardLayout>
      <PageHeader
        kicker="Segurança e auditoria"
        title="Controle de acesso e rastreabilidade"
        description="Eventos de autenticação, bloqueios e sessões ativas. Segredos e credenciais nunca são exibidos."
      />
      <div className="grid gap-[var(--card-gap)] sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Eventos", stats.total],
          ["Sucessos", stats.success],
          ["Falhas", stats.failed],
          ["Bloqueios", stats.blocked],
        ].map(([label, value]) => (
          <Card key={label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-muted-foreground">
                {label}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-3xl font-semibold">
              {value}
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Histórico de eventos
          </CardTitle>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              downloadCsv(
                (audit.data ?? []) as unknown as Array<Record<string, unknown>>
              )
            }
          >
            <Download className="mr-2 h-4 w-4" />
            CSV
          </Button>
        </CardHeader>
        <CardContent>
          <div className="mb-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              <Input
                placeholder="Usuário ou IP (ex.: admin, 192.168)"
                value={actor}
                onChange={event => setActor(event.target.value)}
                aria-label="Filtrar por usuário ou IP"
              />
              <Input
                placeholder="Tipo do evento (ex.: LOGIN_FAILED, VACATION_ADDED)"
                value={eventType}
                onChange={event => setEventType(event.target.value)}
              />
              <select
                className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                value={result}
                onChange={event => setResult(event.target.value)}
              >
                <option value="">Todos os resultados</option>
                <option value="SUCCESS">Sucesso</option>
                <option value="FAILURE">Falha</option>
                <option value="BLOCKED">Bloqueado</option>
                <option value="DENIED">Negado</option>
              </select>
              <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                De
                <Input
                  type="date"
                  className="h-10"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={event => setFromDate(event.target.value)}
                  aria-label="Filtrar eventos a partir da data"
                />
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                Até
                <Input
                  type="date"
                  className="h-10"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={event => setToDate(event.target.value)}
                  aria-label="Filtrar eventos até a data"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">
                Períodos rápidos:
              </span>
              {[7, 30, 90].map(days => (
                <Button
                  key={days}
                  variant="outline"
                  size="sm"
                  className="h-7 rounded-lg px-2.5 text-xs"
                  onClick={() => applyPreset(days)}
                >
                  Últimos {days} dias
                </Button>
              ))}
              {(fromDate || toDate) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 rounded-lg px-2.5 text-xs text-muted-foreground"
                  onClick={clearPeriod}
                >
                  Limpar período
                </Button>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="p-3">Data</th>
                  <th className="p-3">Evento</th>
                  <th className="p-3">Usuário / IP</th>
                  <th className="p-3">Resultado</th>
                  <th className="p-3">Descrição</th>
                </tr>
              </thead>
              <tbody>
                {audit.data?.map(row => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="whitespace-nowrap p-3">
                      {new Date(row.occurredAt).toLocaleString("pt-BR")}
                    </td>
                    <td className="p-3 font-mono text-xs">{row.eventType}</td>
                    <td className="p-3">
                      {row.username || "—"}
                      <br />
                      <span className="text-xs text-muted-foreground">
                        {row.ipAddress || "—"}
                      </span>
                    </td>
                    <td className="p-3">{row.result}</td>
                    <td className="p-3">{row.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!audit.data?.length && (
              <p className="p-8 text-center text-sm text-muted-foreground">
                Nenhum evento encontrado.
              </p>
            )}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Sessões ativas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {sessions.data?.map(session => (
            <div
              key={session.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
            >
              <div>
                <p className="font-medium">
                  {session.ipAddress || "IP desconhecido"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Criada em{" "}
                  {new Date(session.createdAt).toLocaleString("pt-BR")} · último
                  acesso {new Date(session.lastSeenAt).toLocaleString("pt-BR")}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => revoke.mutate({ id: session.id })}
              >
                <XCircle className="mr-2 h-4 w-4" />
                Revogar
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    </DashboardLayout>
  );
}
