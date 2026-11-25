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
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";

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
      <Route path="/nobreaks">
        <Devices deviceTypeFilter="ups" />
      </Route>
      <Route path="/servidores">
        <Devices deviceTypeFilter="server" />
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
        <ModulePage
          eyebrow="Eventos operacionais"
          title="Alertas"
          description="O motor de regras será conectado às transições reais de disponibilidade, suprimentos e falhas de comunicação."
        />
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
        <ModulePage
          eyebrow="Acesso"
          title="Usuários"
          description="Permissões e administração de usuários usarão o modelo de autenticação real do projeto."
        />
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
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
export default App;
