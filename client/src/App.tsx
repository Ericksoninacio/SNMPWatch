import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import Devices from "@/pages/Devices";
import NewDevice from "@/pages/NewDevice";
import Home from "@/pages/Home";
import Groups from "@/pages/Groups";
import NetworkRanges from "@/pages/NetworkRanges";
import Discovery from "@/pages/Discovery";
import Settings from "@/pages/Settings";
import Users from "@/pages/Users";
import SecurityAudit from "@/pages/SecurityAudit";
import Topology from "@/pages/Topology";
import Alertas from "@/pages/Alertas";
import WindowsComputers from "@/pages/WindowsComputers";
import WindowsComputerDetail from "@/pages/WindowsComputerDetail";
import WhatsApp from "@/pages/WhatsApp";
import Assistencia from "@/pages/Assistencia";
import TvScreen from "@/pages/TvScreen";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import DashboardLayout from "./components/DashboardLayout";
import { useAuth } from "./_core/hooks/useAuth";
import { ThemeProvider } from "./contexts/ThemeContext";
import { useEffect, type ReactNode } from "react";
import { useLocation } from "wouter";
import { useWakeLock } from "./hooks/useWakeLock";
import { WhatsAppNotificationsProvider } from "./hooks/useWhatsAppNotifications";

function ScrollToTop() {
  const [location] = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [location]);

  return null;
}

function LoginRoute() {
  const { loading, user } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (!loading && user) setLocation("/");
  }, [loading, setLocation, user]);

  return (
    <DashboardLayout>
      <div />
    </DashboardLayout>
  );
}

function AdminRoute({ children }: { children: ReactNode }) {
  const { loading, user } = useAuth();
  const [, setLocation] = useLocation();

  useEffect(() => {
    if (!loading && user && user.role !== "admin") setLocation("/");
  }, [loading, setLocation, user]);

  if (loading) {
    return (
      <DashboardLayout>
        <div className="rounded-2xl border border-border bg-card p-[var(--card-padding)] text-sm text-muted-foreground">
          Carregando…
        </div>
      </DashboardLayout>
    );
  }

  if (!user || user.role !== "admin") {
    return (
      <DashboardLayout>
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          Acesso restrito a administradores.
        </div>
      </DashboardLayout>
    );
  }

  return <>{children}</>;
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={LoginRoute} />
      <Route path="/tv" component={TvScreen} />
      <Route path="/" component={Home} />
      <Route path="/assistencia">
        <Assistencia />
      </Route>
      <Route path="/dispositivos/novo" component={NewDevice} />
      <Route path="/dispositivos">
        <Devices />
      </Route>
      <Route path="/redes" component={NetworkRanges} />
      <Route path="/impressoras">
        <Devices deviceTypeFilter="printer" />
      </Route>
      <Route path="/rede">
        <Devices deviceTypeFilter="network" />
      </Route>
      <Route path="/topologia">
        <Topology />
      </Route>
      <Route path="/nobreaks">
        <Devices deviceTypeFilter="ups" />
      </Route>
      <Route path="/computadores/glpi" component={WindowsComputers} />
      <Route path="/computadores/GLPI" component={WindowsComputers} />
      <Route path="/computadores/:id" component={WindowsComputerDetail} />
      <Route path="/computadores" component={WindowsComputers} />
      <Route path="/facial">
        <Devices deviceTypeFilter="facial" />
      </Route>
      <Route path="/termostatos">
        <Devices deviceTypeFilter="thermostat" />
      </Route>
      <Route path="/outros">
        <Devices deviceTypeFilter="other" />
      </Route>
      <Route path="/descoberta">
        <Discovery />
      </Route>
      <Route path="/alertas">
        <Alertas />
      </Route>
      <Route path="/grupos">
        <AdminRoute>
          <Groups />
        </AdminRoute>
      </Route>
      <Route path="/configuracoes">
        <AdminRoute>
          <Settings />
        </AdminRoute>
      </Route>
      <Route path="/usuarios">
        <AdminRoute>
          <Users />
        </AdminRoute>
      </Route>
      <Route path="/seguranca-auditoria">
        <AdminRoute>
          <SecurityAudit />
        </AdminRoute>
      </Route>
      <Route path="/whatsapp">
        <WhatsApp />
      </Route>
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  // Mantém a tela do celular ligada enquanto o sistema estiver aberto.
  useWakeLock();

  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="system" switchable>
        <WhatsAppNotificationsProvider>
          <TooltipProvider>
            <Toaster />
            <ScrollToTop />
            <Router />
          </TooltipProvider>
        </WhatsAppNotificationsProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
export default App;
