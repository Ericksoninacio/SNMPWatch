# SNMPWatch — entregas

## 1. Fundação conectada ao banco — em andamento

- [ ] A aplicação deve ter autenticação de usuários e controle de permissões usando o fluxo real de autenticação do projeto; não usar usuário ou login simulado.
- [ ] O dashboard deve exibir total de dispositivos cadastrados, online, offline, impressoras com alertas, toner baixo, equipamentos com falhas, alertas não reconhecidos e disponibilidade geral calculada a partir dos registros persistidos.
- [ ] O dashboard deve atualizar dados sem recarregar a página e deve mostrar estado vazio honesto quando não houver coleta ou dispositivo.
- [ ] O cadastro manual deve persistir dispositivo, tipo, IP, porta, fabricante, modelo, localização, grupo/setor e configurações de intervalo sem expor credenciais na resposta.

## 2. Modelo de dispositivos e configurações SNMP — aberto

- [ ] Suportar SNMP v1, v2c e v3; configurar individualmente versão, community para v1/v2c, usuário SNMPv3, autenticação, senha de autenticação, criptografia, senha de privacidade, timeout, tentativas e intervalo.
- [ ] Permitir teste de comunicação SNMP e registrar falhas de comunicação, timeout e indisponibilidade sem travar a interface.
- [ ] Priorizar SNMPv3 e proteger credenciais em repouso; não expor community, senha ou segredo em API, logs ou detalhes do dispositivo.

## 3. Coleta assíncrona e descoberta — aberto

- [ ] Descobrir por IP inicial/final ou CIDR, com porta, versão e credenciais configuráveis, identificando apenas equipamentos que respondem ao SNMP.
- [ ] Identificar fabricante, modelo, descrição, firmware, nome, MAC, localização e contato quando disponíveis; dados não disponíveis devem aparecer como “Não suportado” ou “Não informado”.
- [ ] Permitir limitar a velocidade das consultas e restringir descoberta a redes autorizadas.
- [ ] O serviço de coleta deve ser independente, assíncrono, com timeout, tentativas, intervalos por dispositivo/grupo e recuperação após reinicialização.

## 4. Monitoramento de impressoras — aberto

- [x] Coletar Printer-MIB de impressoras compatíveis no polling e persistir o snapshot atual por dispositivo.
- [x] Monitorar suprimentos disponíveis, incluindo preto/ciano/magenta/amarelo e cartucho de manutenção, exibindo percentual quando fornecido.
- [x] Exibir modelo, número de série, tipos de mídia e bandejas informadas pelo equipamento.
- [ ] Monitorar informações gerais, estado online/offline/indisponível/em impressão/ociosa/aquecendo/erro/tampa aberta/papel ausente/atolamento/bandeja vazia e demais estados reportados.
- [ ] Monitorar toner preto/ciano/magenta/amarelo, cartuchos, cilindro, unidade de imagem, fusão e outros suprimentos disponíveis, exibindo percentual quando fornecido.
- [ ] Usar verde para normal, amarelo para baixo, vermelho para crítico e cinza para indisponível.
- [ ] Monitorar total de páginas, monocromáticas, coloridas, cópias e variação por período quando fornecidos.

## 5. Monitoramento de rede — aberto

- [ ] Monitorar disponibilidade, identificação, firmware, temperatura, uptime, interfaces, status e velocidade das portas, tráfego de entrada/saída, erros, descartes, utilização, PoE e VLAN quando suportados.
- [ ] Exibir gráficos de tráfego por interface e histórico de disponibilidade.

## 6. OIDs e perfis — aberto

- [ ] Usar inicialmente SNMPv2-MIB, IF-MIB, HOST-RESOURCES-MIB, Printer-MIB RFC 3805, extensões Printer-MIB e UPS-MIB RFC 1628.
- [ ] Identificar automaticamente OIDs conhecidos e permitir OIDs personalizados e perfis por fabricante/modelo sem modificar o núcleo.

## 7. Alertas e notificações — em andamento

- [ ] Alertar offline/online, toner abaixo de 20%/10%, papel acabado, atolamento, switch indisponível, porta caída, temperatura acima do limite, ausência SNMP e falha recorrente.
- [ ] Cada alerta deve ter dispositivo, ocorrência, data/hora, severidade, descrição, status aberto/reconhecido/resolvido e histórico de alterações.
- [x] Preparar o canal adicional de e-mail via Gmail SMTP, com porta 465/SSL ou 587/STARTTLS, senha de aplicativo criptografada em AES-256-GCM, ativação independente, múltiplos destinatários, teste SMTP e tolerância a falhas sem bloquear o canal Manus.
- [ ] Preparar notificações Telegram e WhatsApp somente através de integração autorizada.

## 8. Histórico e relatórios — aberto

- [ ] Persistir históricos de disponibilidade, falhas, suprimentos, contadores, tráfego, alertas e alterações dos dispositivos.
- [ ] Permitir filtros por dispositivo, fabricante, modelo, período, ocorrência e status.
- [ ] Exportar relatórios em PDF e Excel.

## 9. Administração e segurança — aberto

- [ ] Permitir edição, exclusão, grupos de dispositivos, setores, unidades, localizações, configurações por dispositivo/grupo, usuários e permissões.
- [ ] Implementar HTTPS no ambiente publicado, hash seguro de senhas quando aplicável, auditoria, limitação de tentativas e restrição de IPs/redes monitoradas.
- [ ] Usar Docker/Docker Compose, variáveis de ambiente, logs estruturados, backup do banco e documentação para Linux/Windows.

## 10. Qualidade e entrega — aberto

- [ ] Suportar dezenas ou centenas de dispositivos, evitar consultas desnecessárias, manter a interface responsiva durante coletas e recuperar monitoramento após reinicializações.
- [ ] Cada etapa concluída deve registrar arquivos criados, alterações e testes executados.
- [ ] A implantação deve manter o endpoint `/api/health`, build reproduzível e estrutura modular para expansão.
