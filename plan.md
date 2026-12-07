# SNMPWatch — plano de implementação

## Visão do produto

O SNMPWatch será uma central web para descobrir, cadastrar e acompanhar impressoras, switches, roteadores, access points, nobreaks, servidores e outros dispositivos SNMP autorizados. A primeira entrega estabelece uma fundação funcional: dashboard conectado ao banco, cadastro de dispositivos, estados reais derivados das coletas disponíveis e espaço de evolução para descoberta, alertas, históricos e relatórios. Dados inexistentes serão exibidos como “Não informado”/“Não suportado”; nenhum dado simulado será apresentado como telemetria real.

## Arquitetura proposta

- **Frontend:** React + TypeScript + Tailwind CSS + componentes Radix/shadcn existentes + Recharts. O menu lateral organiza Dashboard, Dispositivos, Impressoras, Equipamentos de rede, Descoberta, Alertas, Histórico, Relatórios, Grupos e setores, Configurações e Usuários.
- **Backend HTTP:** Express do template gerenciado, com tRPC para consultas/mutações tipadas e endpoint de saúde. A preferência original por FastAPI será atendida conceitualmente por uma API modular, mas o projeto usa Express/tRPC porque é a stack nativa já provisionada pelo Webdev; não haverá um segundo servidor concorrente sem necessidade.
- **Persistência:** Drizzle ORM com SQLite (`better-sqlite3`, modo WAL), arquivo local em `data/`. A modelagem será relacional e portátil: `devices`, `device_credentials`, `device_metrics`, `alerts`, `alert_events`, `device_groups`, `locations`, `oid_profiles` e `audit_logs`, além de `users`. Credenciais não retornam nas queries de leitura e serão criptografadas em repouso quando o worker for implementado.
- **Coleta:** hoje o worker (`server/polling.ts`) e o cliente SNMP (`server/snmp.ts`) rodam no mesmo processo do servidor; a evolução planejada é um serviço isolado em `server/monitoring/`, com scheduler por intervalo, fila de jobs, timeout, retries e limite de concorrência. Adaptadores por família consultam MIBs padronizadas (SNMPv2-MIB, IF-MIB, HOST-RESOURCES-MIB, Printer-MIB RFC 3805 e extensões, UPS-MIB RFC 1628) e perfis de OIDs por fabricante/modelo. A API só persiste/expõe resultados normalizados; o coletor não bloqueia a interface.
- **SNMP:** v1/v2c/v3, UDP 161 para polling e base preparada para UDP 162/traps. Cada dispositivo poderá definir versão, community ou usuário/segurança SNMPv3, timeout, tentativas e intervalo. Descoberta terá CIDR ou faixa inicial/final, porta, credenciais e rate limit, com restrição explícita a redes autorizadas.
- **Atualização:** polling assíncrono atualiza métricas e alertas; o dashboard será preparado para invalidação tRPC e, posteriormente, WebSocket/SSE quando houver eventos em tempo real.
- **Segurança:** login local (usuários próprios, hash scrypt, sessão assinada) com Manus OAuth opcional (`AUTH_MODE=manus`), `protectedProcedure`/`adminProcedure`, auditoria, ausência de comunidades/senhas na API, restrição de faixas monitoradas e prioridade para SNMPv3. Cookies do starter permanecem compatíveis com Preview.
- **Entrega:** Dockerfile existente, variáveis de ambiente e endpoint `/api/health`. O código continua full-stack no projeto gerenciado; se for preparada uma implantação Vercel no futuro, será criada uma variante frontend-only conforme a preferência do projeto, sem remover o backend desta base funcional.

## Fluxo de dados do coletor

1. Usuário autorizado cadastra um dispositivo ou inicia descoberta em uma faixa permitida.
2. A API valida IP/CIDR, porta, versão e intervalo; credenciais são armazenadas fora do payload de leitura.
3. O scheduler seleciona jobs vencidos e os envia à fila com timeout e limite de concorrência.
4. O adaptador executa `get`/`walk` apenas nos OIDs necessários, normaliza valores e registra sucesso ou falha de comunicação.
5. O resultado atualiza o snapshot do dispositivo, grava uma amostra histórica e compara regras de alerta.
6. Transições como offline/online, toner abaixo de 20%/10%, papel, atolamento, porta caída, temperatura alta e falhas recorrentes geram eventos idempotentes.
7. O dashboard consulta snapshots e agregados; quando um dado não existe, mostra o estado suportado/indisponível em vez de inferir um valor.

## Módulo de topologia STP e LLDP

O módulo de topologia mantém três camadas independentes: o snapshot Spanning Tree por equipamento, as portas STP normalizadas e os enlaces físicos observados por LLDP. A coleta inicial usa BRIDGE-MIB e RSTP-MIB para Root Bridge ID, Bridge ID, prioridade, MAC, Root Port, custo, estados, papéis e contador de mudanças; usa LLDP-MIB para chassis, porta, nome e endereço de gerenciamento remoto. Agentes que não respondem a uma MIB são representados como dado não informado, sem inferência.

O backend persiste `stpSnapshots`, `stpPorts` e `topologyLinks` em SQLite, atualizados junto do polling de equipamentos de rede. A consulta tRPC `devices.topology` entrega o snapshot atual ao frontend. A página `/topologia` desenha um grafo SVG operacional: Root Bridge recebe destaque próprio, dispositivos sem confirmação de raiz continuam neutros, portas Blocking/Alternate aparecem em âmbar tracejado e enlaces LLDP sem correspondente cadastrado não criam nós fictícios.

Esta fase não mistura STP com roteamento: gateway, tabela de rotas, caminho até a internet e redundância L3 serão uma camada posterior. PVST/PVST+ e MSTP proprietários serão adicionados por perfis quando a MIB específica do fabricante estiver disponível.

### Exportação seletiva da topologia

Na página `/topologia`, o usuário pode marcar os switches que deseja compartilhar antes de exportar. A exportação considera somente os equipamentos selecionados e seus snapshots STP, portas STP e enlaces LLDP de origem correspondente; o mapa operacional continua exibindo todos os switches descobertos. Para evitar arquivos grandes, o botão **Exportar em partes** gera um conjunto de JSON menores: `00-manifest.json`, `01-dispositivos.json`, `02-spanning-tree.json`, `03-portas-stp.json`, `04-enlaces-lldp.json` e `05-layout.json`. Todos carregam o mesmo `exportId`, e o manifesto registra os nomes dos arquivos, o escopo `switches-only` e as quantidades para conferência. Credenciais SNMP e communities nunca fazem parte do pacote.

O papel do switch principal/core é persistido no dispositivo como `automatic` ou `core`. Quando automático, o mapa prioriza a evidência de Root Bridge confirmada pelo STP e usa o menor IP somente como fallback quando não há confirmação. Quando um dispositivo é marcado manualmente como core, ele tem prioridade sobre a descoberta automática; o cadastro mantém apenas um core manual por vez.

## Histórico e retenção

Cada coleta grava somente métricas observadas, com `observedAt`, `deviceId`, `metricType`, `metricKey`, valor numérico/textual e unidade. Estado e disponibilidade possuem tabela própria de eventos para calcular uptime; contadores de páginas e tráfego preservam leituras brutas para calcular variação por período. Alertas possuem ciclo aberto/reconhecido/resolvido e trilha de alterações. A retenção será configurável por ambiente/grupo e preparada para agregação diária, evitando consultas desnecessárias em centenas de dispositivos.

## Estrutura de diretórios

```text
snmpwatch/
├── client/
│   └── src/
│       ├── components/          # shell, cartões e componentes visuais
│       ├── pages/               # dashboard e módulos por rota
│       ├── lib/                 # cliente tRPC e utilitários
│       └── index.css            # tokens e estilo visual
├── server/
│   ├── _core/                   # Express, autenticação, tRPC e configuração
│   ├── snmp.ts                  # cliente SNMP, MIBs padrão e normalização
│   ├── snmpProfiles.ts          # perfis de OIDs por fabricante/modelo
│   ├── polling.ts               # worker de coleta e geração de alertas
│   ├── db.ts                    # conexão e queries de persistência
│   └── routers.ts               # composição da API tRPC
├── drizzle/
│   └── schema.ts                # schema Drizzle (SQLite)
├── drizzle-sqlite/              # migrações SQL versionadas
├── shared/                      # tipos e contratos compartilhados
├── plan.md
├── TODO.md
└── Dockerfile
```

## Dependências necessárias

A base possui React, TypeScript, Tailwind, tRPC, Drizzle (SQLite), `net-snmp`, Nodemailer, Recharts, Zod e Vitest. Para a etapa SNMP será adicionada uma biblioteca consolidada compatível com Node para v1/v2c/v3, mais um mecanismo de agendamento/fila somente se a implementação exigir; a etapa de fundação não instalará dependências SNMP sem código que as utilize. Exportação PDF/Excel, notificações e traps entram em etapas posteriores.

## Direção de design

### Alternativas consideradas

- **Observability editorial — 0,07:** painel claro, tipografia forte e leitura por blocos editoriais.
- **Console operacional escuro — 0,05:** superfície grafite, dados em alto contraste e sensação de sala de operações.
- **Industrial quieto — 0,08:** neutros quentes, acentos âmbar e organização compacta inspirada em painéis de manutenção.

### Escolha: Industrial quieto

- **Movimento:** utilitário industrial contemporâneo, com precisão de painel de manutenção e sem estética cyberpunk.
- **Princípios:** hierarquia imediata; estado sempre explícito; densidade controlada; confiança por ausência de dados inventados.
- **Filosofia de cor:** fundo marfim/cinza quente para reduzir fadiga, grafite para estrutura, azul petróleo como assinatura de controle e âmbar/vermelho apenas para atenção e falha.
- **Paradigma de layout:** shell lateral persistente e canvas assimétrico; cabeçalho contextual, cartões com números à esquerda e módulos de tendência/ocorrência à direita, evitando uma grade centralizada genérica.
- **Elementos assinatura:** marca formada por dois sinais de pulso; indicador vertical de saúde; tabelas com faixa lateral de estado.
- **Interação:** ações primárias ficam próximas do contexto (adicionar dispositivo, reconhecer alerta); filtros preservam o contexto da rota; estados vazios explicam o próximo passo.
- **Animação:** transições de 160–220 ms, entrada suave de dados, pulso discreto apenas em estado “coletando”; nada deve piscar ou competir com alertas.
- **Tipografia:** IBM Plex Sans para interface e IBM Plex Mono para IPs, OIDs, portas e valores técnicos; títulos com peso 600, labels em caixa alta pequena e métricas com números tabulares.
- **Essência:** “clareza operacional para cada equipamento conectado”; preciso, calmo, acionável.
- **Voz:** direta e técnica, sem alarmismo. Exemplos: “A infraestrutura está respondendo.” / “Nenhuma coleta registrada ainda — cadastre um dispositivo para começar.”
- **Wordmark:** “SNMP” em peso forte com “Watch” monoespaçado e um pequeno traço de pulso no W.
- **Cor proprietária:** azul petróleo `#0E5A63`, usado em navegação ativa, links e elementos de confiança.
