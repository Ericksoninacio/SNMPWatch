import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import Devices from "@/pages/Devices";
import Home from "@/pages/Home";
import ModulePage from "@/pages/ModulePage";
import NetworkRanges from "@/pages/NetworkRanges";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/dispositivos" component={Devices} />
      <Route path="/redes" component={NetworkRanges} />
      <Route path="/impressoras">
        <ModulePage
          eyebrow="Módulo de impressão"
          title="Impressoras"
          description="As métricas Printer-MIB aparecem nos detalhes de cada impressora cadastrada: suprimentos, identificação e bandejas disponíveis."
        />
      </Route>
      <Route path="/rede">
        <ModulePage
          eyebrow="Módulo de rede"
          title="Equipamentos de rede"
          description="Interfaces, tráfego, portas, PoE e disponibilidade serão conectados às leituras da IF-MIB e perfis específicos."
        />
      </Route>
      <Route path="/descoberta">
        <ModulePage
          eyebrow="Descoberta autorizada"
          title="Descoberta de dispositivos"
          description="A varredura por CIDR ou faixa de IP será ativada com limites de velocidade e validação de redes autorizadas."
        />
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
        <ModulePage
          eyebrow="Organização"
          title="Grupos e setores"
          description="A organização por unidade, setor, localização e grupo será conectada ao cadastro persistente."
        />
      </Route>
      <Route path="/configuracoes">
        <ModulePage
          eyebrow="Parâmetros do sistema"
          title="Configurações"
          description="Intervalos, retenção, redes autorizadas, notificações e perfis de OID serão configuráveis nesta área."
        />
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
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
export default App;
