# SNMPWatch — entregas e pendências

Este arquivo reflete o estado observado no código atual. A avaliação considera **implementado**, **parcial** e **aberto**.

- `[x]` Implementado e funcional no código atual.
- `[~]` Parcial: existe uma base funcional, mas faltam requisitos importantes ou há limitações conhecidas.
- `[ ]` Aberto: ainda não implementado de forma funcional.

## 1. Fundação, autenticação e dashboard

- [~] **Autenticação e permissões:** login local com usuário inicial `admin`/`admin`, hash scrypt, sessão assinada, procedimentos protegidos/admin, cadastro de usuários e checkbox de administrador estão implementados; ainda falta fluxo de troca obrigatória da senha inicial e recuperação de senha.
- [~] **Dashboard:** exibe total, online, offline, desconhecidos, disponibilidade e falhas básicas. Ainda faltam contagem real de impressoras com alertas, suprimentos baixos e equipamentos com falhas detalhadas; alguns valores do resumo permanecem fixos ou derivados apenas do status offline.
- [~] **Atualização sem recarregar:** há polling/atualizações da interface e worker de coleta, mas o dashboard ainda precisa validar estados vazios e indicadores com dados reais em todos os cenários.
- [~] **Cadastro manual:** persiste dispositivo, tipo, IP, porta, fabricante, modelo, localização, setor/grupo e intervalo. A resposta de criação e alguns fluxos internos ainda podem carregar `snmpCommunity`; credenciais não estão totalmente isoladas da API.
- [x] **Endpoint de saúde HTTP:** `/api/health` está disponível.
- [x] **Endpoint de saúde do banco:** `/api/health/db` verifica a conexão com o SQLite.

## 2. Modelo de dispositivos e configurações SNMP

- [~] **SNMP v1 e v2c:** coleta, teste de comunicação e descoberta funcionam para essas versões.
- [ ] **SNMPv3:** o schema aceita `v3`, mas o coletor e o polling rejeitam explicitamente essa versão.
- [~] **Configuração por dispositivo:** versão e community são configuráveis, além de porta e intervalo. Usuário SNMPv3, autenticação, privacidade, timeout e tentativas não estão persistidos no modelo do dispositivo.
- [~] **Teste de comunicação:** existe teste com timeout e tentativas configuráveis na descoberta; ainda falta padronizar o tratamento e a persistência de falhas de teste na interface.
- [ ] **Proteção das credenciais SNMP:** a community fica armazenada em texto simples e é retornada pelo endpoint de configuração; deve ser criptografada ou protegida e nunca devolvida em respostas, logs ou detalhes do dispositivo.
- [x] **Timeout e tentativas na descoberta:** há parâmetros validados para o scan CIDR.

## 3. Coleta assíncrona e descoberta

- [x] **Descoberta por CIDR:** cadastra redes, expande IPv4/CIDR e identifica hosts que respondem ao SNMP.
- [~] **Descoberta configurável:** porta, versão, community, timeout e tentativas são configuráveis; SNMPv3, perfis avançados e credenciais por rede ainda faltam.
- [~] **Identificação automática:** coleta descrição, nome, localização, contato, object ID e tenta inferir fabricante/modelo/tipo. MAC, firmware e alguns campos adicionais ainda não são coletados de forma geral.
- [~] **Controle de velocidade e redes autorizadas:** o scan usa concorrência fixa de 16 consultas e aceita CIDRs cadastrados, mas não possui rate limit configurável, fila de trabalho nem política explícita de autorização de redes.
- [~] **Serviço de coleta independente:** existe worker de polling com timeout, retry para offline e proteção contra consultas duplicadas. A descoberta ainda ocorre dentro da requisição HTTP, e o estado do worker/filas não é recuperável como uma tarefa persistente após reinicialização.
- [x] **Migrações automáticas na inicialização:** o servidor aplica as migrações Drizzle antes de iniciar.

## 4. Monitoramento de impressoras

- [x] **Printer-MIB básica:** coleta e persiste snapshot atual de identificação, suprimentos e bandejas quando o equipamento fornece os OIDs.
- [x] **Suprimentos:** reconhece diversos tipos de toner/cartucho, corantes, fusor e unidade fotocondutora; calcula percentual quando nível máximo é informado.
- [x] **Informações de modelo e número de série:** coletadas quando suportadas pelo equipamento.
- [~] **Estado operacional:** o coletor atualmente grava estados padrão como “Não informado pelo equipamento”; ainda não interpreta de forma completa os estados da Printer-MIB como imprimindo, ociosa, atolamento, tampa aberta e falta de papel.
- [~] **Suprimentos completos:** há suporte inicial a suprimentos e alertas persistidos de nível baixo/papel; ainda faltam classificação visual verde/amarelo/vermelho/cinza e cobertura consistente entre fabricantes.
- [ ] **Contadores de páginas:** total, monocromáticas, coloridas, cópias e variação por período ainda não são coletados nem armazenados historicamente.
- [x] **Alertas de suprimentos e papel:** o polling transforma níveis baixos e bandejas sem papel em alertas persistidos e resolve o incidente quando a leitura normaliza.

## 5. Monitoramento de rede

- [~] **Disponibilidade e identificação:** status, descrição, nome, object ID e uptime são coletados.
- [~] **Interfaces:** coleta nome, descrição, estado operacional e velocidade das portas.
- [~] **Tráfego:** calcula taxas de entrada/saída a partir de contadores SNMP e agrupa métricas por interface; a amostra anterior fica somente em memória.
- [x] **Erros e descartes:** a coleta mantém contadores absolutos, delta e taxa por minuto por interface; alertas usam a variação observada, distinguindo legado acumulado de problema atual. Histórico temporal completo continua pendente.
- [~] **Temperatura, PoE e VLAN:** temperatura e sensores ambientais padronizados têm suporte inicial; PoE e VLAN ainda não estão implementados.
- [~] **Gráficos:** existem dados resumidos para a interface, mas ainda falta histórico persistido e gráficos completos por interface/período.
- [ ] **Histórico de disponibilidade:** não implementado como série histórica persistida.

## 5.1 Topologia STP, RSTP e LLDP

- [~] **Coleta Spanning Tree:** BRIDGE-MIB e RSTP-MIB agora são consultadas durante o polling de equipamentos de rede; o sistema normaliza Root Bridge ID, Bridge ID, prioridade, MAC, Root Port, custo, estados e papéis. MSTP/PVST/PVST+ proprietários ainda dependem de perfis específicos.
- [~] **Persistência STP:** snapshots por equipamento e portas STP são persistidos em tabelas próprias, incluindo contador e último valor de mudanças de topologia; ainda falta histórico temporal de cada alteração.
- [x] **Visualização gráfica:** a rota `/topologia` diferencia Root Bridge, switches sem confirmação de raiz, enlaces LLDP, portas Blocking/Discarding ou Alternate e equipamentos indisponíveis. Enlaces remotos sem correspondência cadastrada não são inventados no grafo.
- [x] **Switch principal/core configurável:** dispositivos de rede possuem papel automático ou manual; o modo automático prioriza Root Bridge confirmado por STP e usa o menor IP como fallback, enquanto a marcação manual de core tem prioridade e é exclusiva.
- [x] **Exportação compartilhável e seletiva:** a rota `/topologia` permite marcar switches individualmente, selecionar todos ou limpar a seleção; o botão **Exportar em partes** gera manifesto, dispositivos, STP, portas, enlaces LLDP e layout em arquivos JSON menores, todos vinculados por `exportId` e contendo apenas os equipamentos selecionados.
- [~] **Descoberta de enlaces e uplinks:** LLDP-MIB coleta chassis remoto, porta remota, nome e endereço de gerenciamento; a confirmação bidirecional e a classificação completa de uplinks ainda serão refinadas.
- [~] **Gateway e internet:** busca IP/MAC agora consulta ARP e FDB/MAC em switches/roteadores SNMP e informa porta ou uplink/desconhecida; ainda faltam ND IPv6, IP-FORWARD-MIB e cálculo de caminho até gateway/internet.
- [~] **Instabilidade e redundância:** há detecção de reincidência/flapping por quedas e alertas de eventos STP; ainda faltam histórico completo de mudanças, enlaces alternativos e cálculo de redundância.

## 6. OIDs e perfis

- [~] **OIDs padrão:** há uso inicial de SNMPv2-MIB, IF-MIB, Printer-MIB, UPS-MIB e ENTITY-SENSOR-MIB, além de OIDs específicos de alguns equipamentos.
- [~] **Detecção por fabricante/modelo:** há heurísticas de classificação e alguns fallbacks de layouts de impressora.
- [ ] **OIDs personalizados:** não há cadastro ou execução de OIDs definidos pelo usuário.
- [~] **Perfis por fabricante/modelo:** Fase 1 implementada com schema SQLite, catálogo built-in ampliado (Dell N-Series, Intelbras, Cisco, SG 1002, DCM SE-10, iDFace, impressora e UPS), modo automático/manual, prioridade manual e compatibilidade de backup v1/v2; ainda faltam OIDs proprietários personalizados e execução extensível por cadastro.

## 7. Alertas e notificações

### Fases 1–3 do diagnóstico operacional

- [x] **Baseline e taxa de variação:** deltas e taxas por minuto de erros/descartes são métricas distintas dos contadores acumulados.
- [x] **Localizador IP/MAC:** busca global cruza ARP e `dot1dTpFdbTable` quando suportados; resultados indicam explicitamente quando vieram somente da tabela MAC/uplink.
- [x] **Action Center:** ping, traceroute e MTR são executados exclusivamente no servidor, com alvo IP validado, timeout, limite de 12 saltos e concorrência máxima de dois testes.
- [~] **Histórico de diagnóstico:** o resultado atual aparece no modal; persistência temporal e cancelamento cooperativo ficam para a próxima iteração.

- [x] **Modelo de alertas:** incidentes persistidos têm primeira/última ocorrência, contador, detalhes JSON, vínculo com dispositivo e rotas de consulta, reconhecimento e resolução.
- [~] **Alertas operacionais:** o polling gera/resolve alertas de indisponibilidade, latência, erros/descartes, tráfego alto, flapping, mudança de velocidade/duplex, CPU, memória, temperatura, ventoinha/fonte quando suportadas, suprimentos/papel, nobreak em bateria, ambiente fora da faixa e eventos STP; ainda faltam regras específicas de atolamento, porta caída e OIDs proprietários.
- [~] **Histórico de alertas:** a tabela `alertOccurrences` registra ocorrências e as transições operacionais estão disponíveis; ainda faltam trilha de auditoria por usuário e histórico temporal geral de coletas.
- [x] **E-mail via Gmail SMTP:** configuração de Gmail, portas 465/587, senha de aplicativo criptografada com AES-256-GCM, múltiplos destinatários, teste e tolerância a falhas estão implementados.
- [~] **Notificação de transição online/offline:** o polling envia notificações para o canal existente e para o e-mail opcional e também persiste o incidente; ainda não há canais Telegram/WhatsApp.
- [ ] **Telegram e WhatsApp:** não implementados; dependem de integração autorizada.

## 8. Histórico e relatórios

- [~] **Snapshot atual:** métricas atuais por dispositivo são persistidas e substituídas a cada coleta.
- [~] **Histórico temporal:** alertas já possuem ocorrências persistidas; disponibilidade, falhas, suprimentos, contadores, tráfego e alterações ainda não possuem séries históricas completas.
- [ ] **Filtros históricos:** ainda não há filtros funcionais por dispositivo, fabricante, modelo, período, ocorrência e status.
- [ ] **Relatórios PDF e Excel:** as rotas existem como placeholder, mas não há geração/exportação funcional.
- [ ] **Retenção e limpeza:** não há política de retenção, agregação ou limpeza de dados históricos.

## 9. Administração e segurança

- [~] **Grupos e setores:** há campos de grupo/setor e tela de grupos, mas faltam configurações completas por grupo e aplicação de políticas de monitoramento.
- [~] **Usuários e permissões:** há tabela de usuários e papéis básicos, mas falta interface e controle completo de permissões.
- [ ] **HTTPS obrigatório em produção:** não há configuração própria de HTTPS, proxy reverso ou requisito de ambiente seguro documentado como validação.
- [~] **Segredos e credenciais:** senha SMTP é criptografada; communities SNMP ainda não são protegidas adequadamente.
- [ ] **Auditoria:** não há registro de alterações, ações administrativas ou acessos.
- [ ] **Limitação de tentativas e restrição de IPs:** não implementadas.
- [~] **Backup e operação:** variáveis de ambiente e documentação local existem; backup automatizado, logs estruturados e procedimento de restauração ainda faltam.

## 10. Qualidade e entrega

- [~] **Escala para dezenas/centenas de dispositivos:** há polling concorrente e proteção contra duplicidade por dispositivo, mas falta teste de carga, fila controlada, limites de recursos e observabilidade.
- [~] **Interface responsiva durante coleta:** as chamadas são assíncronas e há estados de carregamento, mas faltam testes de comportamento sob scans/coletas longas.
- [~] **Recuperação após reinicialização:** o worker reinicia junto com o processo e usa dados persistidos do dispositivo; amostras temporárias de tráfego, filas e contexto da descoberta não são recuperados.
- [x] **Build reproduzível:** `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm test` e `pnpm build` foram executados com sucesso nesta auditoria.
- [~] **Testes automatizados:** os testes existentes cobrem logout/autenticação e perfis SNMP; ainda faltam testes unitários/integrados específicos para regras de polling, banco de alertas, descoberta, segurança e interface.
- [x] **Estrutura modular inicial:** servidor, cliente, schema/migrações e integrações estão separados em módulos.
- [~] **Documentação:** README cobre execução local, SMTP, backup e healthchecks; faltam documentação operacional, segurança, SNMPv3, backup, troubleshooting e critérios de produção.

## 11. Escalas da equipe

- [x] **Turnos administráveis:** CRUD de turnos com horário ou "Variável"; seed inicial com Administrativo, Turno A, Turno B, Turno C e Folguista (migração 0028).
- [x] **Escala 5x2 editável:** folgas e home office por dia da semana para cada funcionário na aba Escalas de Usuários; padrão segunda a sexta presencial sem ajuste manual.
- [x] **Coberturas recorrentes:** regra por dia da semana em que um funcionário cobre outro; o cobridor aparece presencial no posto e o coberto mantém a folga.
- [x] **Card "Quem trabalha hoje" no dashboard:** retrato do dia ao lado do clima, com turno ativo destacado, notas de cobertura e link para gestão.
- [ ] **Presença real no terminal:** cruzar a escala com o usuário logado coletado pelo agente Windows para confirmar quem está de fato no posto.

## Prioridade sugerida para as próximas etapas

1. Corrigir exposição e armazenamento da community SNMP; separar dados secretos das respostas da API.
2. Implementar autenticação obrigatória em ambientes publicados e completar usuários/permissões.
3. Implementar SNMPv3 com armazenamento seguro de credenciais.
4. Criar histórico persistido de coletas, disponibilidade, tráfego e suprimentos, além do histórico de alertas já entregue.
5. Refinar o motor de alertas com auditoria por usuário, regras de atolamento/porta caída e notificações adicionais.
6. Completar o dashboard com dados reais, relatórios e filtros históricos.
7. Adicionar testes de integração da coleta SNMP, polling, descoberta, alertas e segurança.
