# Plano de ação — Monitoramento de impressoras

## Objetivo

Evoluir o módulo de impressoras para que cada equipamento apresente, de forma confiável, **impressora/local**, **IP e protocolo**, **suprimentos**, **saúde/contato** e **ações**, sem confundir “O equipamento não informou o dado” com “o equipamento está com problema”.

O plano considera o snapshot fornecido com 11 impressoras. No momento da coleta, 8 estavam online e 3 offline. Apenas 2 apresentavam suprimentos legíveis e 3 apresentavam leitura de papel. Isso indica que a primeira prioridade não é somente a tela: é validar a matriz de OIDs por fabricante/modelo e separar claramente falha de comunicação, OID não suportado e dado realmente crítico.

## Diagnóstico do estado atual

O projeto já coleta a Printer-MIB básica, identifica modelo e número de série quando disponíveis, lê suprimentos e bandejas em alguns equipamentos e persiste um snapshot atual por dispositivo. Também há polling, estado online/offline e notificação de transição.

As principais limitações atuais são:

- o coletor grava `printer_status` e `paper_status` como “Não informado pelo equipamento” em parte dos casos, sem interpretar todos os estados da Printer-MIB;
- a leitura de suprimentos é dependente de layouts de OID que variam por fabricante e hoje funciona somente para uma parte dos equipamentos;
- não existe distinção persistida entre `unsupported`, `not_reported`, `communication_error` e `stale`;
- não há regras persistidas para níveis normal, baixo e crítico;
- métricas são substituídas pelo snapshot atual, sem histórico de níveis, páginas ou estados;
- não existem ações completas na tela para testar, atualizar, editar, silenciar ou abrir o detalhe técnico da impressora;
- a community SNMP ainda precisa ser protegida e não deve ser devolvida pela API ao frontend.

## Resultado esperado na interface

Cada cartão ou linha de impressora deverá apresentar:

### Impressora / local

Nome amigável, fabricante, modelo, número de série, firmware quando disponível, localização, setor e última atualização dos dados.

Quando uma informação não existir no equipamento, mostrar `Não informado` ou `Não suportado`, sem transformar isso em alerta.

### IP e protocolo

Exibir IP, porta, versão SNMP e estado da última comunicação. A community deve aparecer apenas como `Configurada` ou `Não configurada`, nunca em texto aberto.

Também exibir:

- último contato bem-sucedido;
- última tentativa;
- tempo desde a última resposta;
- quantidade de falhas consecutivas;
- tempo de resposta, quando medido.

### Suprimentos

Exibir cada suprimento separadamente, com nome, cor/tipo, nível, unidade, máximo e data da leitura. Usar quatro estados visuais:

- **verde:** normal;
- **amarelo:** abaixo do limite de atenção;
- **vermelho:** crítico ou esgotado;
- **cinza:** indisponível, não suportado ou sem leitura.

O estado cinza não deve ser confundido com toner vazio.

### Saúde / contato

Exibir online/offline, estado operacional da impressora, papel, bandejas, tampa, atolamento, aquecimento, erro geral, `sysContact`, `sysLocation`, uptime e descrição SNMP.

### Ações

Adicionar as ações:

1. Atualizar agora;
2. Testar comunicação;
3. Ver detalhes SNMP;
4. Editar cadastro;
5. Ver métricas e histórico;
6. Reconhecer/silenciar alerta, quando o motor de alertas estiver disponível;
7. Ver última falha técnica sem expor credenciais.

## Fases de implementação

## Fase 0 — Baseline e segurança

Antes de alterar a interpretação dos OIDs:

1. Corrigir a API para nunca devolver `snmpCommunity` ao frontend.
2. Definir um formato interno de erro de coleta: código, mensagem segura, timestamp e tentativa.
3. Garantir que logs não imprimam community, senha ou credenciais.
4. Criar uma captura de diagnóstico por equipamento contendo apenas OID consultado, tipo de resposta, valor sanitizado e tempo de resposta.
5. Criar testes unitários para conversão de valores SNMP, normalização de OID e fechamento correto de sessões.

**Critério de aceite:** o frontend consegue cadastrar e testar uma impressora sem receber a community; falhas de autenticação, timeout e OID ausente são diferenciadas.

## Fase 1 — Contrato de dados de impressora

Expandir `deviceMetrics` ou criar tabelas especializadas para que o coletor não precise representar tudo como uma lista genérica de métricas.

Estrutura recomendada:

- `printerStatus`: estado operacional normalizado, código original, descrição original e observado em;
- `printerSupplies`: dispositivo, índice, nome, cor, tipo, unidade, nível atual, capacidade máxima, percentual, estado e observado em;
- `printerTrays`: bandeja, nome, mídia, nível, capacidade, estado e observado em;
- `printerCounters`: contador, valor, unidade e observado em;
- `printerCollectionState`: última tentativa, último sucesso, erro, código, duração, quantidade de falhas e status da leitura.

Manter `deviceMetrics` para compatibilidade durante a migração, mas fazer o novo modelo ser a fonte para alertas e histórico.

Estados mínimos de coleta:

- `ok`;
- `not_reported` — o equipamento respondeu, mas não informou o OID;
- `unsupported` — o OID ou grupo não é suportado;
- `communication_error` — timeout, erro SNMP ou credencial recusada;
- `stale` — há dado anterior, mas a coleta atual não teve sucesso.

**Critério de aceite:** a tela consegue mostrar “sem leitura de suprimentos” com a causa correta, sem apresentar isso como toner vazio.

## Fase 2 — Coletor Printer-MIB padrão

Organizar o coletor em blocos independentes, cada um com timeout e resultado próprio:

1. identificação: `prtGeneralPrinterName`, modelo, serial e firmware;
2. estado geral: `prtPrinterStatus`, `prtCoverStatus`, `prtInputStatus`, `prtOutputStatus`;
3. suprimentos: `prtMarkerSuppliesType`, descrição, unidade, máximo, nível e cor;
4. bandejas: mídia, nome, máximo, nível e estado;
5. contadores: páginas totais e contadores disponíveis;
6. diagnóstico geral: sysDescr, sysName, sysLocation, sysContact e uptime.

Para cada grupo, executar consulta padrão e registrar quais OIDs responderam. Não descartar o resultado inteiro porque um único OID falhou.

Implementar normalizadores:

- níveis negativos da Printer-MIB, que podem indicar `unknown`, `other` ou `notPresent`;
- capacidade máxima `-1` como desconhecida;
- unidades percentuais, folhas e unidades;
- códigos de estado da Printer-MIB para texto em português;
- cores por `prtMarkerColorantValue` e fallback pelo nome do suprimento;
- percentuais somente quando o cálculo for semanticamente válido.

**Critério de aceite:** uma falha na leitura de toner não apaga estado online, modelo, serial, papel ou contato.

## Fase 3 — Matriz de compatibilidade por fabricante

Usar as 11 impressoras fornecidas como matriz de homologação. O objetivo inicial é obter evidência de cada grupo de OIDs por equipamento, não assumir que o modelo exibido é suficiente para escolher um perfil.

| Equipamento         |           IP | Fabricante/modelo             | Versão | Prioridade de validação                    |
| ------------------- | -----------: | ----------------------------- | ------ | ------------------------------------------ |
| ONNO-ADM-IMP-COLOR  |  172.15.20.2 | Canon GX7000 series           | v1     | validar tanques de tinta, papel e estado   |
| ONNO-MAN-IMP-COLOR  |  172.15.20.4 | Kyocera GX 7010               | v2c    | validar comunicação, modelo e Printer-MIB  |
| ONNO-ADM-IMP-PB     |  172.15.20.5 | Brother NC-8900h              | v2c    | descobrir OIDs de suprimentos e contadores |
| Brother DCP-L5652DN |  172.15.20.6 | Brother NC-8900h              | v2c    | comparar respostas com 172.15.20.5         |
| ONNO-SUP-IMP-COLOR  |  172.15.20.8 | Canon iR1643i II              | v1     | validar papel, estado e suprimentos        |
| ONNO-OPE-IMP-PB     |  172.15.20.9 | Brother NC-8900h              | v2c    | comparar com os outros Brother             |
| ONNO-EXP-IMP-NOTAS  | 172.15.20.10 | Canon iR-ADV 529              | v1     | validar toner, papel, contadores e estado  |
| ONNO-QUA-IMP-A3     | 172.15.20.11 | Brother NC-430w               | v2c    | descobrir perfil específico e suprimentos  |
| ONNO-EXP-IMP-COLOR  | 172.15.20.15 | Canon iR1643i II              | v1     | comparar com 172.15.20.8                   |
| ONNO-TOTEM          | 172.15.20.17 | LaserJet Pro 4003dw           | v2c    | validar Printer-MIB/HP e causa do offline  |
| HP Designjet T120   | 172.15.20.51 | HP Ethernet Multi-Environment | v1     | validar plotter, consumíveis e bandejas    |

### Ordem prática de homologação

1. **Canon GX7000 em 172.15.20.2:** usar como caso positivo de tinta e papel, preservando o comportamento que já retorna `Canon Preto Ink Tank` e `Papel 0 folhas`.
2. **Canon iR-ADV 529 em 172.15.20.10:** usar como caso positivo de toner, papel e contadores.
3. **Canon iR1643i II em 172.15.20.8 e .15:** comparar os dois equipamentos para separar diferença de configuração SNMP de diferença de modelo.
4. **Brother .5, .6, .9 e .11:** coletar respostas brutas dos mesmos OIDs e criar um perfil comum somente onde houver evidência; não assumir que `NC-8900h` é o modelo comercial.
5. **Kyocera .4, HP .17 e HP Designjet .51:** validar individualmente e registrar OIDs específicos somente como perfis, sem contaminar o coletor padrão.
6. **Offline .4, .8 e .17:** confirmar se a causa é rede, ACL, community, versão, timeout ou equipamento desligado; manter o último snapshot em vez de substituí-lo por “sem leitura”.

**Critério de aceite:** cada equipamento tem um relatório de compatibilidade dizendo quais grupos funcionam: identificação, estado, suprimentos, papel, contadores e contato.

## Fase 4 — Regras de saúde e suprimentos

Criar um avaliador determinístico separado do coletor.

### Suprimentos

- normal: percentual acima de 20%;
- atenção: percentual entre 10% e 20%;
- crítico: percentual abaixo de 10%;
- vazio: nível zero ou estado de ausência;
- desconhecido: sem nível válido ou capacidade desconhecida.

Os limites devem ficar configuráveis por dispositivo ou grupo. Para impressoras que retornam nível absoluto em folhas/unidades, mostrar quantidade e não inventar percentual.

### Comunicação

- online: consulta SNMP bem-sucedida dentro do intervalo;
- degradada: falha isolada ou tempo de resposta acima do limite;
- offline: três falhas consecutivas, mantendo último sucesso;
- recuperada: primeira resposta após estado offline.

### Estado da impressora

Mapear códigos de estado para `idle`, `printing`, `warming`, `stopped`, `error`, `cover_open`, `paper_empty`, `paper_jam`, `offline` e `unknown`, preservando o código original para diagnóstico.

**Critério de aceite:** “sem leitura de suprimentos” permanece cinza; “toner abaixo de 10%” fica vermelho; “offline” não apaga a última leitura conhecida.

## Fase 5 — Histórico, alertas e ações

Adicionar persistência temporal para:

- nível e percentual de cada suprimento;
- papel por bandeja;
- estado operacional;
- online/offline e causa;
- contadores de páginas;
- tempo de resposta;
- falhas consecutivas.

Criar regras de abertura, atualização, reconhecimento e resolução de alertas. Deve haver deduplicação por `deviceId + type + supplyIndex`, para que cada polling não crie um alerta novo.

Alertas iniciais:

1. impressora offline;
2. impressora recuperada;
3. suprimento abaixo de 20%;
4. suprimento abaixo de 10%;
5. suprimento vazio;
6. papel ausente;
7. atolamento;
8. tampa aberta;
9. erro operacional;
10. SNMP sem leitura após tentativas.

**Critério de aceite:** um mesmo toner gera um alerta aberto, pode ser reconhecido, recebe novas ocorrências e é resolvido automaticamente quando o nível volta ao normal ou o estado desaparece.

## Fase 6 — Interface e experiência operacional

Substituir o placeholder de métricas por uma visão de detalhe da impressora com abas:

- **Resumo:** estado, último contato, local e ações;
- **Suprimentos:** cards por toner/tinta, limites e data da leitura;
- **Papel e bandejas:** nível, capacidade e mídia;
- **Saúde:** estado, uptime, erros, contato e localização SNMP;
- **Métricas:** contadores e histórico;
- **Diagnóstico:** grupos de OID, duração, falhas e motivo de indisponibilidade.

Na lista, manter uma leitura rápida semelhante ao snapshot fornecido, mas com os estados normalizados e sem mostrar segredos.

**Critério de aceite:** um operador consegue identificar em poucos segundos se o problema é falta de toner, falta de papel, impressora offline, OID não suportado ou falha de configuração SNMP.

## Fase 7 — Testes e rollout

### Testes automatizados

Criar fixtures de varbinds para:

- Canon com tinta e papel;
- Canon com toner;
- Brother sem OIDs de suprimentos;
- equipamento com níveis negativos;
- capacidade desconhecida;
- bandeja vazia;
- atolamento e tampa aberta;
- timeout, community inválida e resposta parcial;
- contador SNMP reiniciado ou com wrap.

Testar também que:

- falha de um grupo não apaga os demais;
- offline mantém o último snapshot;
- alerta é deduplicado;
- community não aparece nas respostas;
- polling não cria duas coletas simultâneas do mesmo dispositivo.

### Implantação gradual

1. Implementar Fases 0 e 1 sem mudar a apresentação.
2. Ativar Fase 2 em modo diagnóstico, armazenando resultados sem gerar alertas.
3. Homologar os 11 equipamentos e fechar a matriz por fabricante.
4. Ativar regras de saúde e suprimentos em apenas um grupo piloto.
5. Comparar por alguns ciclos com a tela atual.
6. Ativar alertas e histórico para todos.
7. Remover compatibilidade antiga somente após confirmar os equipamentos homologados.

## Definition of Done

O item 4 poderá ser considerado concluído quando:

- as 11 impressoras tiverem identificação, local, IP, versão SNMP e último contato corretos;
- online, offline, sem resposta, não suportado e dado desatualizado forem estados distintos;
- cada suprimento disponível tiver nível, unidade, percentual quando válido e severidade;
- papel e bandejas forem apresentados sem valores inventados;
- estado, contato, uptime e erros SNMP forem visíveis;
- histórico de suprimentos, papel, contadores e disponibilidade estiver persistido;
- alertas forem deduplicados, reconhecíveis e resolvidos;
- ações de atualizar, testar e diagnosticar funcionarem;
- nenhum segredo SNMP aparecer na API, interface ou log;
- os testes automatizados cobrirem respostas reais e falhas dos fabricantes presentes na rede.

## Primeira entrega recomendada

A primeira implementação deve ser pequena e segura: **corrigir o vazamento da community, criar o estado detalhado da coleta e melhorar a leitura Printer-MIB sem ainda ativar alertas automáticos**. Em seguida, validar Canon `.2` e `.10`, comparar os quatro Brother e investigar os três offline. Essa sequência reduz o risco de gerar alertas falsos enquanto a compatibilidade dos OIDs ainda está sendo descoberta.
