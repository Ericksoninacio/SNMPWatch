# SNMPWatch — Monitoramento de Infraestrutura

React / Express / tRPC / Drizzle starter, adapted from the Sandbox web-db-user template.

- `pnpm dev`: development server on port 3000; works directly on Windows, Linux and macOS.
- `pnpm build` / `pnpm start`: build and serve `dist/index.js` and `dist/public/`.
- `pnpm db:migrate`: apply checked-in migrations. `pnpm db:push`: generate and apply new schema changes.
- `pnpm check` / `pnpm test`: types and application tests.

## Execução local no Windows (sem Docker)

Instale Node.js 22+, pnpm 10.18+ e MySQL 8. Crie o banco `snmpwatch` e configure o arquivo `.env` com `DATABASE_URL=mysql://snmpwatch:SENHA@127.0.0.1:3306/snmpwatch` e `AUTH_MODE=local`. Depois execute `pnpm install`, `pnpm db:migrate` e `pnpm dev`. Acesse `http://localhost:3000` e entre com `admin`/`admin`.

O comando `pnpm dev` não depende de `NODE_ENV=...`, portanto funciona diretamente no Prompt de Comando do Windows. Para verificar a conexão real com o MySQL, use `http://localhost:3000/api/health/db`.

## Execução opcional com Docker Compose

Copie `.env.example` para `.env` e suba a aplicação com `docker compose up --build`. Por padrão, o Compose usa `AUTH_MODE=local`, cria `admin`/`admin` na primeira inicialização e permite cadastrar outros usuários. O Compose inicia o MySQL com volume persistente e o app em `http://localhost:3000`. Para parar os containers sem apagar o banco, use `docker compose down`; para remover também os dados locais, use `docker compose down -v`.

Na inicialização, o container da aplicação executa automaticamente `pnpm db:migrate` antes de abrir o servidor. Assim, as tabelas de dispositivos, alertas e usuários são criadas no MySQL local antes do primeiro cadastro.

O modo `local` cria automaticamente o usuário inicial `admin` com senha `admin`. A senha deve ser alterada depois da primeira entrada quando a instalação estiver acessível por outras pessoas. Na tela **Usuários**, um administrador pode cadastrar contas e marcar o checkbox **Administrador**; o último administrador não pode ser removido. Para manter o login Manus legado, defina `AUTH_MODE=manus`.

O retorno esperado do healthcheck do banco é `{"status":"ok","database":"connected"}`. O endpoint `http://localhost:3000/api/health` verifica somente se o servidor HTTP está ativo.

O login local usa sessão própria assinada e armazena somente hash scrypt das senhas. Para ativar o login Manus em outro ambiente, defina `AUTH_MODE=manus` e preencha as variáveis OAuth correspondentes.

## Notificações por e-mail

Abra **Configurações → Notificações por E-mail**, mantenha o servidor `smtp.gmail.com`, escolha `465 — SSL/TLS` ou `587 — STARTTLS`, informe o Gmail remetente e cadastre os destinatários. No Google, ative a verificação em duas etapas e crie uma **senha de aplicativo**; a senha normal da conta não deve ser usada. O campo de senha fica vazio após salvar e o valor é armazenado no backend criptografado com AES-256-GCM.

Defina `SNMPWATCH_SMTP_ENCRYPTION_KEY` no ambiente com uma chave aleatória longa e estável antes de salvar a configuração. Em instalações legadas, se essa variável estiver vazia, o sistema usa `MANUS_JWT_SECRET` como fallback. Após salvar, use **Testar configuração SMTP**. Desativar o e-mail interrompe as tentativas SMTP, mas preserva as configurações e não altera o canal de notificações Manus.

## Exportação seletiva da topologia

Em **Topologia**, marque somente os switches que deseja compartilhar no painel **Dispositivos para exportar**. Use **Selecionar todos** ou **Limpar seleção** conforme necessário e clique em **Exportar em partes**. O navegador baixará seis arquivos JSON menores: um manifesto e cinco partes com dispositivos, Spanning Tree, portas STP, enlaces LLDP e layout. Os arquivos pertencem ao mesmo conjunto quando possuem o mesmo `exportId` no manifesto e nas partes. Nenhuma credencial SNMP ou community é incluída, e somente os switches selecionados entram nos dados exportados.

Start with the Webdev skill's default-template guide. Platform login, storage, payments and service contracts live in its shared references; read the relevant capability before extending its helper.

`server/_core/publicConfig.ts` exposes only named public runtime values. Private keys stay server-side. The platform serves managed `/manus-storage/` assets; the application does not register a second proxy.

Platform configuration is readable and editable through `webdev.config`. Default settings are initial values, not enforced constraints. The agent may modify the files, commands and configuration or follow the flexible guide for another stack.
