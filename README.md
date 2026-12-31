# SNMPWatch — Monitoramento de Infraestrutura

Central web para descobrir e acompanhar impressoras, switches, roteadores, access points, nobreaks, servidores e outros equipamentos compatíveis com SNMP (v1/v2c). Também acompanha computadores Windows importados do GLPI por meio de um agente PowerShell. Dados que o equipamento não informa aparecem como "Não informado" ou "Não suportado"; nada é simulado.

> Estado das funcionalidades (o que está pronto, parcial ou aberto): veja o [`docs/TODO.md`](docs/TODO.md). Decisões de arquitetura: [`docs/plan.md`](docs/plan.md).

## Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS 4, Radix/shadcn, Recharts, wouter, TanStack Query
- **Backend:** Node.js 22, Express, tRPC, `net-snmp`, Nodemailer
- **Banco:** SQLite (`better-sqlite3`, modo WAL) com Drizzle ORM. Não há MySQL nem PostgreSQL nesta versão.
- **Coleta:** worker de polling no mesmo processo do servidor (`server/polling.ts`)

## Requisitos

- Node.js 22+ e pnpm 10.18+
- Acesso de rede (UDP 161) aos equipamentos monitorados

## Instalação rápida no Windows

No Prompt de Comando, execute a sequência abaixo dentro da pasta do projeto:

```bat
cd C:\Projetos\snmpwatch
git pull origin main
pnpm install
pnpm check
pnpm db:migrate
pnpm dev
```

Abra [http://localhost:3000](http://localhost:3000) no navegador. O segundo `pnpm install` não é necessário quando a instalação inicial terminou com sucesso.

Se o `git pull` informar que existem alterações locais que seriam sobrescritas, preserve-as com `git stash` ou faça commit antes de atualizar:

```bat
git status
git add .
git commit -m "salva alteracoes locais"
git pull origin main
```

## Execução local (Windows, Linux ou macOS)

```bash
pnpm install
cp .env.example .env      # no Windows: copy .env.example .env
pnpm dev                  # http://localhost:3000
```

As migrações também são aplicadas automaticamente quando o servidor inicia; `pnpm db:migrate` permite aplicá-las explicitamente antes de iniciar. O banco é criado em `./data/snmpwatch.sqlite` (ajustável por `SQLITE_DATABASE_PATH`).

Primeiro acesso: usuário `admin`, senha `admin`. **Troque a senha logo após entrar** na tela Usuários.

## Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta HTTP |
| `SQLITE_DATABASE_PATH` | `./data/snmpwatch.sqlite` | Caminho do arquivo SQLite |
| `WHATSAPP_AUTH_DATABASE_PATH` | `./data/whatsapp-auth/session.sqlite` | Caminho local do banco privado da sessão Baileys |
| `AUTH_MODE` | `local` | `local` (usuários do próprio sistema) ou `manus` (OAuth Manus legado) |
| `SNMPWATCH_AUTH_SECRET` | *(vazio)* | Segredo que assina as sessões. **Defina uma chave aleatória longa.** Sem ela o sistema usa um valor padrão público, o que não é seguro fora de desenvolvimento |
| `SNMPWATCH_SMTP_ENCRYPTION_KEY` | *(vazio)* | Chave que criptografa (AES-256-GCM) a senha SMTP salva. Defina uma chave aleatória longa e estável |
| `AGENT_HISTORY_RETENTION_DAYS` | `183` | Retenção do histórico e da auditoria do agente Windows, limitada a no máximo 183 dias |
| `IDFACE_API_*` | `admin` / `admin` / `http` / `80` / `5000` | Credenciais e conexão da API Control iD usadas pelo comando "Abrir Porta". Altere o usuário e a senha padrão |
| `MANUS_*`, `OWNER_OPEN_ID` | vazio | Só são usados com `AUTH_MODE=manus` e com o canal de notificação Manus |

Gerar uma chave aleatória: `openssl rand -base64 48`.

## Usuários e permissões

Na tela **Usuários**, administradores cadastram contas e marcam **Administrador**. O último administrador não pode ser removido. As senhas são guardadas com hash scrypt e a sessão é um cookie assinado.

## Escalas da equipe

Na aba **Escalas** da tela **Usuários**, administradores cadastram turnos (nome e horário de início/fim, ou "Variável" para turnos sem horário fixo), atribuem turnos aos usuários e marcam as folgas e os dias de home office de cada funcionário por dia da semana. Sem ajuste manual, vale o padrão 5x2 (segunda a sexta presencial, fim de semana folgado). Turnos noturnos são suportados (ex.: 23:30 - 07:30).

Regras de cobertura recorrente (ex.: "Quarta: Diego cobre Erickson") fazem o cobridor aparecer **Presencial** no posto no dia da semana configurado, sem alterar a folga de quem é coberto. O card **Escala da equipe — Quem trabalha hoje** no dashboard mostra, ao lado do clima, quem está presencial, quem está home office, quem cobre quem e destaca o turno ativo no momento. O link **Gerenciar** do card abre a aba Escalas.

## Atendimento WhatsApp no Windows

O módulo usa `@whiskeysockets/baileys` 7.2.3 por WebSocket. Não inicia navegador, Puppeteer, Chromium, Docker ou container. O servidor conecta uma única conta do WhatsApp; todos os usuários autenticados compartilham a sessão e o histórico. Cada envio recebe no servidor a assinatura `Olá! Aqui é [nome cadastrado]: [mensagem]`.

Instale as dependências e aplique as migrações no PowerShell ou Prompt de Comando:

```bat
pnpm install
pnpm approve-builds
pnpm check
pnpm db:migrate
pnpm dev
```

Se `pnpm approve-builds` abrir a lista de scripts, aprove somente `@whiskeysockets/baileys` e `better-sqlite3`. O primeiro valida a versão do Node. O segundo instala o módulo SQLite nativo. O workspace já declara esses dois pacotes como builds permitidos.

Depois de entrar no SNMPWatch, um administrador abre **Atendimento WhatsApp** e lê o QR Code em **WhatsApp → Dispositivos conectados → Conectar dispositivo**. O pareamento ocorre na tela do SNMPWatch; o serviço inicia automaticamente com o servidor e tenta reconectar após interrupções temporárias. Mantenha somente um processo do SNMPWatch conectado a cada número. Se a sessão for removida no telefone ou substituída por outro processo, um administrador deve iniciar novo pareamento.

A sessão fica em `data/whatsapp-auth/session.sqlite`, fora do controle de versão. Esse arquivo contém chaves privadas da conta. Restrinja as permissões NTFS da pasta ao usuário que executa o servidor, ao SYSTEM e aos administradores do Windows. Em PowerShell, use:

```powershell
$sessionDir = ".\data\whatsapp-auth"
New-Item -ItemType Directory -Force $sessionDir | Out-Null
$account = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
icacls $sessionDir /inheritance:r /grant:r "$($account):(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" /T
```

Execute o comando com a mesma conta Windows usada para iniciar o SNMPWatch. Ative também a criptografia BitLocker no volume. O histórico, incluindo o conteúdo das mensagens, fica no SQLite principal e permanece até ser removido junto com o banco. Grupos e arquivos de mídia não são baixados; mensagens de mídia recebidas são registradas como marcador de conteúdo.

Baileys é uma biblioteca comunitária, não oficial e não afiliada ao WhatsApp/Meta. O projeto não cobra uma assinatura de API para usá-la, mas depende de uma conta WhatsApp e de conexão à internet. Mudanças no protocolo podem interromper o serviço e o WhatsApp pode restringir uma conta. Use apenas para conversas esperadas pelos destinatários; o módulo não oferece disparos em massa.

## Notificações por e-mail (Gmail)

Em **Configurações → Notificações por E-mail**, mantenha `smtp.gmail.com`, escolha `465 — SSL/TLS` ou `587 — STARTTLS`, informe o Gmail remetente e os destinatários. Use uma **senha de aplicativo** do Google (verificação em duas etapas ativada), nunca a senha da conta. O campo de senha fica vazio depois de salvo; o valor é armazenado criptografado. Defina `SNMPWATCH_SMTP_ENCRYPTION_KEY` **antes** de salvar e use **Testar configuração SMTP** em seguida.

## Backup e restauração

Em **Configurações**, administradores podem baixar e restaurar um backup da aplicação (dispositivos, redes, grupos, alertas e configurações). Cuidado: o arquivo contém dados de cadastro; guarde-o com o mesmo cuidado dado ao banco. Também é possível copiar o arquivo SQLite com a aplicação parada.

## Exportação seletiva da topologia

Em **Topologia**, marque os switches desejados e use **Exportar em partes**. São gerados seis JSON menores (manifesto, dispositivos, Spanning Tree, portas STP, enlaces LLDP e layout) ligados pelo mesmo `exportId`. Credenciais SNMP não são incluídas.

## Computadores Windows, histórico e auditoria

O instalador em `agent-windows/` cria a tarefa agendada `SNMPWatch Agent`, executada como `SYSTEM`, com heartbeat periódico e envio imediato no logon do Windows. O agente coleta inventário, recursos, rede, segurança, uptime e o usuário atualmente conectado.

Na tela de detalhes de cada computador, o SNMPWatch atualiza os dados automaticamente, guarda um snapshot completo a cada heartbeat e registra uma auditoria quando o usuário conectado muda. Os snapshots incluem a identidade da estação e todas as métricas coletadas. A tela permite exportar relatórios CSV com cada dado em sua própria coluna.

O histórico e a auditoria são mantidos por no máximo 183 dias. Registros mais antigos são removidos durante os heartbeats seguintes. Como computadores Windows não são consultados por SNMP, a ausência de heartbeat os marca como offline sem gerar alertas operacionais.

## Healthchecks

- `GET /api/health`: o servidor HTTP está ativo.
- `GET /api/health/db`: o SQLite responde. Retorno esperado: `{"status":"ok","database":"connected"}`.

## Scripts

| Comando | O que faz |
|---|---|
| `pnpm dev` | Servidor de desenvolvimento (Express + Vite) |
| `pnpm build` / `pnpm start` | Gera `dist/` e inicia em produção |
| `pnpm check` | Verificação de tipos (TypeScript) |
| `pnpm test` | Testes (Vitest) |
| `pnpm db:push` | Gera uma nova migração a partir do schema e a aplica |
| `pnpm db:migrate` | Aplica as migrações pendentes (o servidor já faz isso ao iniciar) |

## Estrutura do projeto

```text
client/src/         # interface React (pages, components, hooks)
server/             # API tRPC, coleta SNMP (snmp.ts), polling, alertas, e-mail
agent-windows/      # agente PowerShell e instalador da tarefa agendada Windows
server/_core/       # Express, autenticação, tRPC, configuração
shared/             # constantes e tipos compartilhados
drizzle/schema.ts   # schema do banco (SQLite)
drizzle-sqlite/     # migrações SQL versionadas
```

## Licença

MIT
