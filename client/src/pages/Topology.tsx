import DashboardLayout from "@/components/DashboardLayout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { Cable, CircleAlert, RefreshCw, Router, ShieldCheck } from "lucide-react";

const WIDTH = 980;
const HEIGHT = 520;

function statusColor(status: string) {
  if (status === "online") return "#0e5a63";
  if (status === "offline") return "#af2315";
  return "#9a7b31";
}

export default function Topology() {
  const query = trpc.devices.topology.useQuery(undefined, { refetchInterval: 30000 });
  const graph = query.data;
  const networkDevices = graph?.devices.filter(device => ["network", "router", "access_point"].includes(device.deviceType)) ?? [];
  const stpByDevice = new Map((graph?.stp ?? []).map(snapshot => [snapshot.deviceId, snapshot]));
  const links = graph?.links ?? [];
  const columns = Math.max(1, Math.min(4, networkDevices.length));
  const positions = new Map(networkDevices.map((device, index) => [
    device.id,
    { x: 130 + (index % columns) * ((WIDTH - 260) / Math.max(1, columns - 1)), y: 150 + Math.floor(index / columns) * 180 },
  ]));
  const root = networkDevices.find(device => {
    const snapshot = stpByDevice.get(device.id);
    return snapshot?.bridgeId && snapshot.bridgeId === snapshot.rootBridgeId;
  });
  const linksForRender = links.map(link => {
    const remote = networkDevices.find(device =>
      device.name === link.remoteSystemName || device.ipAddress === link.remoteManagementAddress
    );
    return { link, remote };
  });

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1240px] px-5 py-7 lg:px-9 lg:py-9">
        <header className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary"><span className="h-1.5 w-1.5 rounded-full bg-primary" />Descoberta operacional</div>
            <h1 className="text-3xl font-semibold tracking-tight lg:text-[38px]">Topologia de rede</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">STP e LLDP são mostrados como evidências separadas. Root Bridge não é tratado automaticamente como gateway ou roteador de internet.</p>
          </div>
          <Button variant="outline" onClick={() => query.refetch()} disabled={query.isFetching} className="h-11 rounded-xl"><RefreshCw className={`mr-2 h-4 w-4 ${query.isFetching ? "animate-spin" : ""}`} />Atualizar</Button>
        </header>

        <div className="mb-6 grid gap-4 md:grid-cols-4">
          <Card className="rounded-2xl"><CardContent className="p-5"><p className="text-xs uppercase tracking-wider text-muted-foreground">Equipamentos STP</p><p className="mt-2 text-3xl font-semibold">{networkDevices.length}</p></CardContent></Card>
          <Card className="rounded-2xl"><CardContent className="p-5"><p className="text-xs uppercase tracking-wider text-muted-foreground">Root Bridge</p><p className="mt-2 truncate text-lg font-semibold">{root?.name ?? "Não identificado"}</p></CardContent></Card>
          <Card className="rounded-2xl"><CardContent className="p-5"><p className="text-xs uppercase tracking-wider text-muted-foreground">Enlaces LLDP</p><p className="mt-2 text-3xl font-semibold">{links.length}</p></CardContent></Card>
          <Card className="rounded-2xl"><CardContent className="p-5"><p className="text-xs uppercase tracking-wider text-muted-foreground">Dados coletados</p><p className="mt-2 text-lg font-semibold">{query.dataUpdatedAt ? new Date(query.dataUpdatedAt).toLocaleTimeString("pt-BR") : "Aguardando"}</p></CardContent></Card>
        </div>

        <Card className="overflow-hidden rounded-2xl border-border"><CardHeader className="flex-row items-center justify-between border-b border-muted"><CardTitle className="flex items-center gap-2"><Cable className="h-5 w-5 text-primary" />Mapa de evidências</CardTitle><div className="flex flex-wrap gap-2 text-xs"><Badge variant="outline" className="gap-1"><ShieldCheck className="h-3 w-3 text-primary" />Root Bridge</Badge><Badge variant="outline" className="gap-1"><span className="h-2 w-2 rounded-full bg-emerald-600" />Forwarding</Badge><Badge variant="outline" className="gap-1"><span className="h-2 w-2 rounded-full bg-amber-600" />Blocking</Badge></div></CardHeader><CardContent className="overflow-x-auto p-0">
          {networkDevices.length === 0 ? <div className="flex min-h-[360px] items-center justify-center px-6 text-sm text-muted-foreground">Nenhum switch ou roteador com dados de topologia. Execute uma coleta SNMP em um equipamento de rede.</div> : <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="min-w-[760px] bg-[#f7f8f5] dark:bg-slate-950" role="img" aria-label="Grafo da topologia de rede">
            <defs><marker id="topology-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#78909c" /></marker></defs>
            {linksForRender.map(({ link, remote }) => {
              const source = positions.get(link.deviceId);
              const target = remote ? positions.get(remote.id) : undefined;
              if (!source || !target) return null;
              const sourceStp = stpByDevice.get(link.deviceId);
              const port = (graph?.ports ?? []).find(item => item.deviceId === link.deviceId && item.portIndex === link.localPort);
              const blocked = port?.state.includes("Blocking") || port?.role === "Alternate";
              return <g key={link.id}><line x1={source.x} y1={source.y} x2={target.x} y2={target.y} stroke={blocked ? "#b7791f" : "#78909c"} strokeWidth={blocked ? 3 : 2} strokeDasharray={blocked ? "7 5" : undefined} markerEnd="url(#topology-arrow)" /><text x={(source.x + target.x) / 2} y={(source.y + target.y) / 2 - 7} textAnchor="middle" className="fill-slate-600 text-[11px]">{`Gi${link.localPort} · ${blocked ? "bloqueado" : sourceStp?.protocol ?? "LLDP"}`}</text></g>;
            })}
            {networkDevices.map(device => { const position = positions.get(device.id)!; const snapshot = stpByDevice.get(device.id); const isRoot = root?.id === device.id; return <g key={device.id}><rect x={position.x - 92} y={position.y - 42} width="184" height="84" rx="16" fill={isRoot ? "#dbeeed" : "#ffffff"} stroke={isRoot ? "#0e5a63" : statusColor(device.status)} strokeWidth={isRoot ? 3 : 2} /><circle cx={position.x - 68} cy={position.y - 17} r="7" fill={statusColor(device.status)} /><Router x={position.x - 12} y={position.y - 25} width="24" height="24" stroke={isRoot ? "#0e5a63" : "#334e52"} /><text x={position.x} y={position.y + 18} textAnchor="middle" className="fill-slate-800 text-[13px] font-semibold">{device.name.slice(0, 24)}</text><text x={position.x} y={position.y + 34} textAnchor="middle" className="fill-slate-500 text-[10px]">{isRoot ? "ROOT BRIDGE" : snapshot?.rootPort ? `Root Port ${snapshot.rootPort}` : "STP sem raiz"}</text></g>; })}
          </svg>}
        </CardContent></Card>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.15fr_.85fr]">
          <Card className="rounded-2xl"><CardHeader><CardTitle>Estado Spanning Tree</CardTitle></CardHeader><CardContent className="space-y-3">{(graph?.stp ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Nenhum snapshot STP persistido.</p> : graph?.stp.map(snapshot => { const device = graph.devices.find(item => item.id === snapshot.deviceId); return <div key={snapshot.deviceId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3"><div><p className="font-medium">{device?.name ?? `Dispositivo ${snapshot.deviceId}`}</p><p className="font-mono text-xs text-muted-foreground">{snapshot.protocol} · Bridge {snapshot.bridgeId ?? "não informado"}</p></div><div className="text-right text-xs text-muted-foreground"><p>Root: {snapshot.rootBridgeId ?? "não informado"}</p><p>Custo: {snapshot.rootPathCost ?? "—"} · Mudanças: {snapshot.topologyChanges ?? "—"}</p></div></div>; })}</CardContent></Card>
          <Card className="rounded-2xl"><CardHeader><CardTitle className="flex items-center gap-2"><CircleAlert className="h-4 w-4 text-amber-600" />Observações</CardTitle></CardHeader><CardContent className="space-y-3 text-sm text-muted-foreground"><p>Linhas tracejadas em âmbar representam portas Blocking/Discarding ou Alternate segundo o último snapshot STP.</p><p>Um enlace LLDP sem equipamento remoto correspondente permanece fora do grafo para não inventar um dispositivo.</p><p>Gateway, rotas IP e caminho de internet serão uma camada posterior e independente deste mapa STP.</p></CardContent></Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
