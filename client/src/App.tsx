import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import Devices from "@/pages/Devices";
import Home from "@/pages/Home";
import Groups from "@/pages/Groups";
import ModulePage from "@/pages/ModulePage";
import NetworkRanges from "@/pages/NetworkRanges";
import Discovery from "@/pages/Discovery";
import Settings from "@/pages/Settings";
import Users from "@/pages/Users";
import Topology from "@/pages/Topology";
import Alertas from "@/pages/Alertas";
import WindowsComputers from "@/pages/WindowsComputers";
import WindowsComputerDetail from "@/pages/WindowsComputerDetail";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { useEffect } from "react";
import { useLocation } from "wouter";

function ScrollToTop() {
  const [location] = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [location]);

  return null;
}

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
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
      <Route path="/computadores/:id" component={WindowsComputerDetail} />
      <Route path="/computadores" component={WindowsComputers} />
      <Route path="/active-directory">
        <ModulePage
          eyebrow="Diretório corporativo"
          title="Active Directory"
          description="A organização por domínio, grupos e unidades organizacionais será vinculada aos computadores importados do GLPI na próxima etapa."
        />
      </Route>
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
      <Route path="/historico">
        <ModulePage
          eyebrow="Linha do tempo"
          title="Histórico"
          description="A retenção de disponibilidade, falhas, suprimentos, contadores e tráfego será habilitada junto ao serviço de coleta."
        />
      </Route>
      <Route path="/relatorios">
        <ModulePage
          eyebrow="Análise operacional"
          title="Relatórios"
          description="Filtros e exportação em PDF e Excel serão adicionados sobre os dados históricos persistidos."
        />
      </Route>
      <Route path="/grupos">
        <Groups />
      </Route>
      <Route path="/configuracoes">
        <Settings />
      </Route>
      <Route path="/usuarios">
        <Users />
      </Route>
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="system" switchable>
        <TooltipProvider>
          <Toaster />
          <ScrollToTop />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
export default App;
