import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/useMobile";
import { trpc } from "@/lib/trpc";
import {
  Activity,
  Battery,
  Bell,
  Boxes,
  Cable,
  FileBarChart,
  History,
  LayoutDashboard,
  LogOut,
  Network,
  PanelLeft,
  Printer,
  Router,
  SearchCheck,
  ScanFace,
  Server,
  Thermometer,
  Droplets,
  Settings2,
  Users,
} from "lucide-react";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";
import { Button } from "./ui/button";

const menuItems = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/" },
  { icon: Boxes, label: "Dispositivos", path: "/dispositivos" },
  { icon: Printer, label: "Impressoras", path: "/impressoras" },
  { icon: Network, label: "Equipamentos de rede", path: "/rede" },
  { icon: Battery, label: "Nobreaks", path: "/nobreaks" },
  { icon: Server, label: "Servidores", path: "/servidores" },
  { icon: ScanFace, label: "Facial", path: "/facial" },
  { icon: Thermometer, label: "Termostatos", path: "/termostatos" },
  { icon: Boxes, label: "Outros dispositivos", path: "/outros" },
  { icon: SearchCheck, label: "Descoberta", path: "/descoberta" },
  { icon: Cable, label: "Redes monitoradas", path: "/redes" },
  { icon: Bell, label: "Alertas", path: "/alertas" },
  { icon: History, label: "Histórico", path: "/historico" },
  { icon: FileBarChart, label: "Relatórios", path: "/relatorios" },
  { icon: Router, label: "Grupos e setores", path: "/grupos" },
  { icon: Settings2, label: "Configurações", path: "/configuracoes" },
  { icon: Users, label: "Usuários", path: "/usuarios" },
];

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 264;
const MIN_WIDTH = 220;
const MAX_WIDTH = 420;

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const { loading, user } = useAuth();
  const authDisabled = window.__MANUS_CONFIG__?.authMode === "none";

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  if (loading && !authDisabled) return <DashboardLayoutSkeleton />;

  if (!user && !authDisabled) {
    return (
      <div className="min-h-screen bg-[#f5f4f0] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#dce0d9] bg-white p-9 shadow-[0_20px_60px_rgba(28,46,49,0.08)]">
          <div className="mb-8 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0e5a63] text-white">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.25em] text-[#0e5a63]">
                SNMPWatch
              </p>
              <p className="text-sm text-[#6d7975]">
                Monitoramento de infraestrutura
              </p>
            </div>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#203033]">
            Acesso operacional
          </h1>
          <p className="mt-3 text-sm leading-6 text-[#6d7975]">
            Entre para acompanhar os equipamentos autorizados da sua rede.
          </p>
          <Button
            onClick={() => startLogin()}
            className="mt-8 h-11 w-full rounded-xl bg-[#0e5a63] text-white hover:bg-[#0a4750]"
          >
            Entrar no SNMPWatch
          </Button>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider
      style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
    >
      <DashboardLayoutContent setSidebarWidth={setSidebarWidth}>
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
};

function DashboardLayoutContent({
  children,
  setSidebarWidth,
}: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const { state, toggleSidebar } = useSidebar();
  const isCollapsed = state === "collapsed";
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const activeMenuItem = menuItems.find(item => item.path === location);
  const isMobile = useIsMobile();
  const environmentDevicesQuery = trpc.devices.list.useQuery(undefined, {
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const environmentDevices = (environmentDevicesQuery.data ?? []).filter(
    device => device.deviceType === "thermostat"
  );
  const environmentQueries = trpc.useQueries(t =>
    environmentDevices.map(device =>
      t.devices.metrics(
        { deviceId: device.id },
        {
          refetchInterval: 30_000,
          refetchIntervalInBackground: false,
          refetchOnWindowFocus: true,
        }
      )
    )
  );
  const environmentMetrics = environmentQueries.flatMap(query =>
    (query.data ?? []).filter(
      metric =>
        metric.category === "environment" &&
        (metric.valueNumeric !== null || Boolean(metric.valueText))
    )
  );
  const temperatureMetric = environmentMetrics.find(metric =>
    /temperature|temperatura/i.test(`${metric.metricKey} ${metric.label}`)
  );
  const humidityMetric = environmentMetrics.find(metric =>
    /humidity|umidade/i.test(`${metric.metricKey} ${metric.label}`)
  );
  const environmentLoading =
    environmentDevicesQuery.isLoading ||
    environmentQueries.some(query => query.isLoading);

  useEffect(() => {
    if (isCollapsed) setIsResizing(false);
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      if (!isResizing) return;
      const sidebarLeft = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = event.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH)
        setSidebarWidth(newWidth);
    };
    const handleMouseUp = () => setIsResizing(false);
    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar
          collapsible="icon"
          className="border-r border-[#dce0d9] bg-[#f8f8f5]"
          disableTransition={isResizing}
        >
          <SidebarHeader className="h-[78px] justify-center border-b border-[#e5e8e3]">
            <div className="flex w-full items-center gap-3 px-2">
              <button
                onClick={toggleSidebar}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0e5a63] text-white transition hover:bg-[#0a4750]"
                aria-label="Alternar navegação"
              >
                <Activity className="h-4 w-4" />
              </button>
              {!isCollapsed && (
                <div className="min-w-0">
                  <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-[#0e5a63]">
                    SNMPWatch
                  </p>
                  <p className="truncate text-xs text-[#7b8581]">
                    Operational console
                  </p>
                </div>
              )}
            </div>
          </SidebarHeader>
          <SidebarContent className="gap-0 py-3">
            <SidebarMenu className="px-2">
              {menuItems.map(item => {
                const isActive = location === item.path;
                return (
                  <SidebarMenuItem key={item.path}>
                    <SidebarMenuButton
                      isActive={isActive}
                      onClick={() => setLocation(item.path)}
                      tooltip={item.label}
                      className={`mb-1 h-10 rounded-xl font-normal transition ${isActive ? "bg-[#e2efed] text-[#0e5a63]" : "text-[#65716d] hover:bg-[#edf0eb] hover:text-[#203033]"}`}
                    >
                      <item.icon
                        className={`h-[17px] w-[17px] ${isActive ? "text-[#0e5a63]" : ""}`}
                      />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarContent>
          <SidebarFooter className="border-t border-[#e5e8e3] p-3">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex w-full items-center gap-3 rounded-xl px-1 py-2 text-left transition hover:bg-[#edf0eb] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0e5a63] group-data-[collapsible=icon]:justify-center">
                  <Avatar className="h-9 w-9 shrink-0 border border-[#cbd4d0] bg-white">
                    <AvatarFallback className="bg-[#e2efed] text-xs font-semibold text-[#0e5a63]">
                      {user?.name?.charAt(0).toUpperCase() || "U"}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
                    <p className="truncate text-sm font-medium text-[#203033]">
                      {user?.name || "Usuário"}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[#7b8581]">
                      {user?.email || "Sessão ativa"}
                    </p>
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer text-red-700 focus:text-red-700"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Sair da sessão
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
        </Sidebar>
        <div
          className={`absolute right-0 top-0 z-50 h-full w-1 cursor-col-resize hover:bg-[#0e5a63]/20 ${isCollapsed ? "hidden" : ""}`}
          onMouseDown={() => !isCollapsed && setIsResizing(true)}
        />
      </div>
      <SidebarInset className="bg-[#f5f4f0]">
        <EnvironmentTopbar
          isMobile={isMobile}
          activeLabel={activeMenuItem?.label ?? "Menu"}
          loading={environmentLoading}
          temperature={temperatureMetric}
          humidity={humidityMetric}
        />
        <main className="min-h-screen flex-1">{children}</main>
      </SidebarInset>
    </>
  );
}

function EnvironmentTopbar({
  isMobile,
  activeLabel,
  loading,
  temperature,
  humidity,
}: {
  isMobile: boolean;
  activeLabel: string;
  loading: boolean;
  temperature?: { valueNumeric: number | null; valueText: string | null };
  humidity?: { valueNumeric: number | null; valueText: string | null };
}) {
  const temperatureAlert =
    temperature?.valueNumeric !== null &&
    temperature?.valueNumeric !== undefined &&
    (temperature.valueNumeric < 0 || temperature.valueNumeric > 40);
  const humidityAlert =
    humidity?.valueNumeric !== null &&
    humidity?.valueNumeric !== undefined &&
    (humidity.valueNumeric < 20 || humidity.valueNumeric > 80);
  const hasAlert = temperatureAlert || humidityAlert;
  const formatValue = (metric?: {
    valueNumeric: number | null;
    valueText: string | null;
  }) => {
    if (!metric) return "Sem leitura";
    if (metric.valueNumeric !== null)
      return `${metric.valueNumeric.toFixed(2)}${metric.valueText?.includes("%") ? " %" : " °C"}`;
    return metric.valueText || "Sem leitura";
  };
  return (
    <div className="sticky top-0 z-40 flex min-h-14 items-center gap-3 border-b border-[#dce0d9] bg-[#f8f8f5]/95 px-3 py-2 backdrop-blur sm:px-6">
      {isMobile && (
        <>
          <SidebarTrigger className="h-9 w-9 shrink-0 rounded-lg" />
          <span className="hidden text-sm font-medium text-[#203033] sm:inline">
            {activeLabel}
          </span>
        </>
      )}
      <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${hasAlert ? "bg-[#b94b42]" : loading ? "bg-[#a76c16]" : temperature || humidity ? "bg-[#2d7a45]" : "bg-[#87918d]"}`}
          />
          <span className="truncate font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#0e5a63]">
            Ambiente monitorado
          </span>
          {hasAlert && (
            <span className="hidden rounded-full bg-[#fff0ee] px-2 py-0.5 text-[10px] font-semibold text-[#b94b42] sm:inline">
              Fora da faixa
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3 text-xs sm:gap-5">
          <span
            className={
              temperatureAlert
                ? "font-semibold text-[#b94b42]"
                : "text-[#203033]"
            }
          >
            <Thermometer className="mr-1 inline h-3.5 w-3.5 text-[#0e5a63]" />
            {loading ? "…" : formatValue(temperature)}
          </span>
          <span
            className={
              humidityAlert ? "font-semibold text-[#b94b42]" : "text-[#203033]"
            }
          >
            <Droplets className="mr-1 inline h-3.5 w-3.5 text-[#0e5a63]" />
            {loading ? "…" : formatValue(humidity)}
          </span>
        </div>
      </div>
    </div>
  );
}
