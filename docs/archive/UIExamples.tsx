import DashboardLayout from "@/components/DashboardLayout";
import { KPIStrip, StatusStrip } from "@/components/KPIStrip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Battery,
  Bell,
  CheckCircle2,
  MonitorCheck,
  ServerCog,
  WifiOff,
} from "lucide-react";

/**
 * Página de exemplo para demonstrar os componentes refatorados.
 * 
 * Rota: /ui-examples
 * 
 * Esta página NÃO deve ser incluída em produção.
 * Use apenas para desenvolvimento e demonstração.
 */
export default function UIExamples() {
  return (
    <DashboardLayout>
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          UI Examples
        </h1>
        <StatusStrip
          label="Coletor"
          active={true}
          value="há menos de 1 min"
        />
      </header>

      {/* KPI Strip */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-foreground">
          KPI Strip
        </h2>
        <KPIStrip
          items={[
            {
              label: "Dispositivos cadastrados",
              value: 260,
              icon: ServerCog,
              onClick: () => {},
            },
            {
              label: "Online agora",
              value: 63,
              tone: "success",
              icon: CheckCircle2,
            },
            {
              label: "Computadores ativos",
              value: 0,
              icon: MonitorCheck,
            },
            {
              label: "Offline",
              value: 2,
              tone: "destructive",
              icon: WifiOff,
            },
            {
              label: "Disponibilidade",
              value: "24%",
              tone: "info",
              icon: Activity,
            },
          ]}
        />
      </section>

      {/* Badges */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-foreground">
          Badges Semânticos
        </h2>
        <div className="flex flex-wrap gap-2">
          <Badge className="rounded-md border-success/30 bg-success/10 px-2 py-0.5 text-[11px] text-success">
            Online
          </Badge>
          <Badge className="rounded-md border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">
            Offline
          </Badge>
          <Badge className="rounded-md border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] text-warning">
            SNMP indisponível
          </Badge>
          <Badge className="rounded-md border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            Sem coleta
          </Badge>
        </div>
      </section>

      {/* Botões */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-foreground">
          Botões
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button className="h-9 rounded-md bg-primary text-primary-foreground hover:bg-primary/90">
            Primário
          </Button>
          <Button variant="outline" className="h-9 rounded-md">
            Outline
          </Button>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
            Ghost <ArrowUpRight className="ml-1 h-3 w-3" />
          </Button>
        </div>
      </section>

      {/* Cards */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="rounded-lg border-border bg-card shadow-sm">
          <CardHeader className="flex-row items-center justify-between border-b border-border px-5 py-3.5">
            <CardTitle className="text-sm font-semibold text-foreground">
              Card Exemplo
            </CardTitle>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
              Ação <ArrowUpRight className="ml-1 h-3 w-3" />
            </Button>
          </CardHeader>
          <CardContent className="p-5">
            <p className="text-sm text-muted-foreground">
              Conteúdo do card com tokens semânticos.
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-lg border-border bg-card shadow-sm">
          <CardHeader className="border-b border-border px-5 py-3.5">
            <CardTitle className="text-sm font-semibold text-foreground">
              Lista de Ocorrências
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-border">
              {[
                {
                  id: 1,
                  name: "SW-COMPRESSOR",
                  ip: "172.15.5.15",
                  status: "offline",
                  downtime: "3h 25min",
                },
                {
                  id: 2,
                  name: "HP Designjet T120",
                  ip: "172.15.20.52",
                  status: "offline",
                  downtime: "1h 12min",
                },
                {
                  id: 3,
                  name: "SW-SRV-01",
                  ip: "172.15.10.5",
                  status: "online",
                  downtime: null,
                },
              ].map(item => (
                <button
                  key={item.id}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-accent/30"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-destructive/10">
                      <AlertTriangle className="h-4 w-4 text-destructive" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {item.name}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                        {item.ip}
                        {item.downtime && ` · fora do ar há ${item.downtime}`}
                      </p>
                    </div>
                  </div>
                  <Badge
                    className={`rounded-md px-2 py-0.5 text-[11px] ${
                      item.status === "online"
                        ? "border-success/30 bg-success/10 text-success"
                        : "border-destructive/30 bg-destructive/10 text-destructive"
                    }`}
                  >
                    {item.status === "online" ? "Online" : "Offline"}
                  </Badge>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Empty State */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-foreground">
          Empty State
        </h2>
        <Card className="rounded-lg border-border bg-card shadow-sm">
          <CardContent className="flex h-full min-h-[140px] items-center justify-center px-5 py-8 text-sm text-muted-foreground">
            <CheckCircle2 className="mr-2 h-4 w-4 text-success" />
            <span>Nenhum equipamento requer atenção neste momento.</span>
          </CardContent>
        </Card>
      </section>

      {/* Sidebar Preview */}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-foreground">
          Sidebar Agrupada
        </h2>
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Operacional
            </p>
            <div className="space-y-1">
              <div className="flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm">
                <Activity className="h-4 w-4 text-primary" />
                <span>Dashboard</span>
              </div>
              <div className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground">
                <Bell className="h-4 w-4" />
                <span>Alertas</span>
              </div>
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Inventário
            </p>
            <div className="space-y-1">
              <div className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground">
                <ServerCog className="h-4 w-4" />
                <span>Dispositivos</span>
              </div>
              <div className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground">
                <Battery className="h-4 w-4" />
                <span>Nobreaks</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </DashboardLayout>
  );
}