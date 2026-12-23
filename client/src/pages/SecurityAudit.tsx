import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Download, ShieldCheck, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

function downloadCsv(rows: Array<Record<string, unknown>>) {
  const headers = ["data", "usuario", "ip", "evento", "resultado", "descricao"];
  const csv = [headers, ...rows.map(row => [row.occurredAt, row.username, row.ipAddress, row.eventType, row.result, row.description])]
    .map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(","))
    .join("\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = "snmpwatch-auditoria.csv"; link.click(); URL.revokeObjectURL(url);
}

export default function SecurityAudit() {
  const { user } = useAuth();
  const [eventType, setEventType] = useState("");
  const [result, setResult] = useState("");
  const audit = trpc.security.audit.useQuery({ eventType: eventType || undefined, result: result || undefined, limit: 500 }, { enabled: user?.role === "admin" });
  const sessions = trpc.security.sessions.useQuery(undefined, { enabled: user?.role === "admin" });
  const revoke = trpc.security.revokeSession.useMutation({ onSuccess: () => sessions.refetch() });
  const stats = useMemo(() => ({ total: audit.data?.length ?? 0, success: audit.data?.filter(row => row.result === "SUCCESS").length ?? 0, failed: audit.data?.filter(row => row.result === "FAILURE").length ?? 0, blocked: audit.data?.filter(row => row.result === "BLOCKED").length ?? 0 }), [audit.data]);

  if (user?.role !== "admin") {
    return (
      <DashboardLayout>
        <div className="rounded-2xl border border-border bg-card p-[var(--card-padding)] text-sm text-destructive">
          Acesso negado. Somente administradores autorizados podem consultar esta central.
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
      <div className="grid gap-[var(--card-gap)] sm:grid-cols-2 lg:grid-cols-4">{[["Eventos", stats.total], ["Sucessos", stats.success], ["Falhas", stats.failed], ["Bloqueios", stats.blocked]].map(([label, value]) => <Card key={label}><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">{label}</CardTitle></CardHeader><CardContent className="text-3xl font-semibold">{value}</CardContent></Card>)}</div>
      <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" />Histórico de eventos</CardTitle><Button variant="outline" size="sm" onClick={() => downloadCsv((audit.data ?? []) as unknown as Array<Record<string, unknown>>)}><Download className="mr-2 h-4 w-4" />CSV</Button></CardHeader><CardContent><div className="mb-4 grid gap-3 sm:grid-cols-2"><Input placeholder="Tipo do evento (ex.: LOGIN_FAILED)" value={eventType} onChange={event => setEventType(event.target.value)} /><select className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={result} onChange={event => setResult(event.target.value)}><option value="">Todos os resultados</option><option value="SUCCESS">Sucesso</option><option value="FAILURE">Falha</option><option value="BLOCKED">Bloqueado</option><option value="DENIED">Negado</option></select></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b text-xs text-muted-foreground"><th className="p-3">Data</th><th className="p-3">Evento</th><th className="p-3">Usuário / IP</th><th className="p-3">Resultado</th><th className="p-3">Descrição</th></tr></thead><tbody>{audit.data?.map(row => <tr key={row.id} className="border-b last:border-0"><td className="whitespace-nowrap p-3">{new Date(row.occurredAt).toLocaleString("pt-BR")}</td><td className="p-3 font-mono text-xs">{row.eventType}</td><td className="p-3">{row.username || "—"}<br /><span className="text-xs text-muted-foreground">{row.ipAddress || "—"}</span></td><td className="p-3">{row.result}</td><td className="p-3">{row.description}</td></tr>)}</tbody></table>{!audit.data?.length && <p className="p-8 text-center text-sm text-muted-foreground">Nenhum evento encontrado.</p>}</div></CardContent></Card>
      <Card><CardHeader><CardTitle>Sessões ativas</CardTitle></CardHeader><CardContent className="space-y-2">{sessions.data?.map(session => <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"><div><p className="font-medium">{session.ipAddress || "IP desconhecido"}</p><p className="text-xs text-muted-foreground">Criada em {new Date(session.createdAt).toLocaleString("pt-BR")} · último acesso {new Date(session.lastSeenAt).toLocaleString("pt-BR")}</p></div><Button variant="outline" size="sm" onClick={() => revoke.mutate({ id: session.id })}><XCircle className="mr-2 h-4 w-4" />Revogar</Button></div>)}</CardContent></Card>
    </DashboardLayout>
  );
}
