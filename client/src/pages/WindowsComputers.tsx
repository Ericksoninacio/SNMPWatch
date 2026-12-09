import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { Globe2, Monitor, Search, Server, ShieldCheck, Wifi } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";

function resourceTone(value: number | null) {
  if (value === null) return { bar: "bg-slate-300", text: "text-muted-foreground" };
  if (value >= 90) return { bar: "bg-red-500", text: "text-red-600" };
  if (value >= 75) return { bar: "bg-amber-500", text: "text-amber-600" };
  return { bar: "bg-emerald-500", text: "text-emerald-600" };
}

function MiniResourceBar({ label, value }: { label: string; value: number | null }) {
  const safeValue = value === null ? 0 : Math.max(0, Math.min(100, value));
  const tone = resourceTone(value);
  return <div className="min-w-[76px] flex-1"><div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-medium uppercase tracking-[0.08em]"><span className="text-muted-foreground">{label}</span><span className={`font-mono text-[11px] normal-case tracking-normal ${tone.text}`}>{value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full transition-all ${tone.bar}`} style={{ width: `${safeValue}%` }} /></div></div>;
}

export default function WindowsComputers() {
  const [search, setSearch] = useState("");
  const [, setLocation] = useLocation();
  const overviewQuery = trpc.devices.windowsOverview.useQuery(undefined, { refetchInterval: 30_000 });
  const allComputers = overviewQuery.data?.computers ?? [];
  const computers = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return allComputers.filter(device => {
      if (device.source !== "glpi") return false;
      if (!needle) return true;
      return [
        device.name,
        device.ipAddress,
        device.serialNumber,
        device.osName,
        device.osVersion,
        device.domainName,
        device.location,
        device.manufacturer,
        device.model,
      ].some(value => value?.toLocaleLowerCase().includes(needle));
    });
  }, [allComputers, search]);
  const summary = overviewQuery.data?.summary ?? { imported: allComputers.length, online: 0, offlineOrPending: allComputers.length, localNetwork: 0, vpn: 0 };

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1400px] px-5 py-7 lg:px-9 lg:py-9">
        <header className="mb-7">
          <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" /> Monitoramento de estações
          </div>
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight text-foreground lg:text-[38px]">Computadores Onno</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                Computadores Windows importados do GLPI e preparados para receber métricas do agente.
              </p>
            </div>
            <div className="relative w-full lg:w-[360px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Pesquisar máquina, IP, serial ou domínio..." className="h-11 rounded-xl pl-9" />
            </div>
          </div>
        </header>

        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Card className="rounded-2xl"><CardContent className="flex items-center gap-4 p-5"><Monitor className="h-8 w-8 text-primary" /><div><p className="text-xs text-muted-foreground">Computadores importados</p><p className="text-2xl font-semibold">{summary.imported}</p></div></CardContent></Card>
          <Card className="rounded-2xl"><CardContent className="flex items-center gap-4 p-5"><ShieldCheck className="h-8 w-8 text-emerald-600" /><div><p className="text-xs text-muted-foreground">Online</p><p className="text-2xl font-semibold text-emerald-700">{summary.online}</p></div></CardContent></Card>
          <Card className="rounded-2xl"><CardContent className="flex items-center gap-4 p-5"><Server className="h-8 w-8 text-amber-600" /><div><p className="text-xs text-muted-foreground">Offline ou aguardando agente</p><p className="text-2xl font-semibold text-amber-700">{summary.offlineOrPending}</p></div></CardContent></Card>
          <Card className="rounded-2xl"><CardContent className="flex items-center gap-4 p-5"><Wifi className="h-8 w-8 text-sky-600" /><div><p className="text-xs text-muted-foreground">Rede local</p><p className="text-2xl font-semibold text-sky-700">{summary.localNetwork}</p></div></CardContent></Card>
          <Card className="rounded-2xl"><CardContent className="flex items-center gap-4 p-5"><Globe2 className="h-8 w-8 text-violet-600" /><div><p className="text-xs text-muted-foreground">VPN</p><p className="text-2xl font-semibold text-violet-700">{summary.vpn}</p></div></CardContent></Card>
        </div>

        <Card className="rounded-2xl border-border bg-card">
          <CardHeader className="border-b border-muted px-6 py-5">
            <CardTitle className="text-lg">Inventário de computadores</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">A origem patrimonial é o GLPI. CPU, RAM, discos, SMART, temperatura e alertas serão preenchidos pelo agente Windows.</p>
          </CardHeader>
          <CardContent className="p-0">
            {overviewQuery.isLoading ? <p className="p-6 text-sm text-muted-foreground">Carregando computadores…</p> : computers.length === 0 ? <p className="p-6 text-sm text-muted-foreground">Nenhum computador importado do GLPI encontrado.</p> : (
              <div className="divide-y divide-border">
                {computers.map(device => (
                  <div key={device.id} role="button" tabIndex={0} onClick={() => setLocation(`/computadores/${device.id}`)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") setLocation(`/computadores/${device.id}`); }} className="grid cursor-pointer gap-4 px-6 py-5 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:grid-cols-[1.3fr_1fr_1fr_1.35fr_auto] lg:items-center" title="Abrir detalhes do computador">
                    <div className="min-w-0"><p className="truncate font-semibold text-foreground">{device.name}</p><p className="mt-1 text-xs text-muted-foreground">{device.manufacturer || "Fabricante não informado"}{device.model ? ` · ${device.model}` : ""}</p></div>
                    <div><p className="text-xs text-muted-foreground">IP / serial</p><p className="mt-1 text-sm text-foreground">{device.ipAddress || "IP não informado"}</p><p className="text-xs text-muted-foreground">{device.serialNumber || "Serial não informado"}</p></div>
                    <div><p className="text-xs text-muted-foreground">Sistema / domínio</p><p className="mt-1 text-sm text-foreground">{device.osName || "Windows não informado"}{device.osVersion ? ` · ${device.osVersion}` : ""}</p><p className="text-xs text-muted-foreground">{device.domainName || "Domínio não informado"}</p></div>
                    <div className="min-w-0"><p className="mb-2 text-xs text-muted-foreground">Saúde do Hardware</p><div className="flex flex-wrap items-center gap-x-3 gap-y-2"><MiniResourceBar label="CPU" value={device.resourceMetrics.cpu} /><MiniResourceBar label="RAM" value={device.resourceMetrics.memory} /><MiniResourceBar label="Disco" value={device.resourceMetrics.disk} /></div></div>
                    <Badge variant="outline" className={device.status === "online" ? "border-emerald-300 text-emerald-700" : device.status === "offline" && device.agentLastSeenAt ? "border-red-300 text-red-700" : "text-muted-foreground"}>{device.status === "online" && device.agentLastSeenAt ? "Online" : device.status === "offline" && device.agentLastSeenAt ? "Offline" : "Aguardando agente"}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
