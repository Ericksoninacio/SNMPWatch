# SNMPWatch — Monitoramento de Infraestrutura

React / Express / tRPC / Drizzle starter, adapted from the Sandbox web-db-user template.

- `pnpm dev`: development server on port 3000; works directly on Windows, Linux and macOS.
- `pnpm build` / `pnpm start`: build and serve `dist/index.js` and `dist/public/`.
- `pnpm db:migrate`: apply checked-in migrations. `pnpm db:push`: generate and apply new schema changes.
- `pnpm check` / `pnpm test`: types and application tests.

## Execução local no Windows (sem Docker)

Instale Node.js 22+, pnpm 10.18+ e MySQL 8. Crie o banco `snmpwatch` e configure o arquivo `.env` com `DATABASE_URL=mysql://snmpwatch:SENHA@127.0.0.1:3306/snmpwatch` e `AUTH_MODE=none`. Depois execute `pnpm install`, `pnpm db:migrate` e `pnpm dev`. Acesse `http://localhost:3000`.

O comando `pnpm dev` não depende de `NODE_ENV=...`, portanto funciona diretamente no Prompt de Comando do Windows. Para verificar a conexão real com o MySQL, use `http://localhost:3000/api/health/db`.

## Execução opcional com Docker Compose

Copie `.env.example` para `.env` e suba a aplicação com `docker compose up --build`. Por padrão, o Compose usa `AUTH_MODE=none`, adequado para uma instalação local na rede da empresa, sem redirecionar para o login Manus. O Compose inicia o MySQL com volume persistente e o app em `http://localhost:3000`. Para parar os containers sem apagar o banco, use `docker compose down`; para remover também os dados locais, use `docker compose down -v`.

Na inicialização, o container da aplicação executa automaticamente `pnpm db:migrate` antes de abrir o servidor. Assim, as tabelas de dispositivos, alertas e usuários são criadas no MySQL local antes do primeiro cadastro.

Em produção (`NODE_ENV=production`), a autenticação Manus OAuth é obrigatória, independentemente de `AUTH_MODE=none`. Usuários autenticados recebem o papel `user` por padrão; administradores podem promover ou rebaixar usuários na tela **Usuários**, sem que o último administrador possa ser removido.

O retorno esperado do healthcheck do banco é `{"status":"ok","database":"connected"}`. O endpoint `http://localhost:3000/api/health` verifica somente se o servidor HTTP está ativo.

O modo local não possui autenticação e deve ser usado somente em uma rede protegida. Para ativar o login Manus em outro ambiente, defina `AUTH_MODE=manus` e preencha as variáveis OAuth correspondentes.

## Notificações por e-mail

Abra **Configurações → Notificações por E-mail**, mantenha o servidor `smtp.gmail.com`, escolha `465 — SSL/TLS` ou `587 — STARTTLS`, informe o Gmail remetente e cadastre os destinatários. No Google, ative a verificação em duas etapas e crie uma **senha de aplicativo**; a senha normal da conta não deve ser usada. O campo de senha fica vazio após salvar e o valor é armazenado no backend criptografado com AES-256-GCM.

Defina `SNMPWATCH_SMTP_ENCRYPTION_KEY` no ambiente com uma chave aleatória longa e estável antes de salvar a configuração. Em instalações legadas, se essa variável estiver vazia, o sistema usa `MANUS_JWT_SECRET` como fallback. Após salvar, use **Testar configuração SMTP**. Desativar o e-mail interrompe as tentativas SMTP, mas preserva as configurações e não altera o canal de notificações Manus.

Start with the Webdev skill's default-template guide. Platform login, storage, payments and service contracts live in its shared references; read the relevant capability before extending its helper.

`server/_core/publicConfig.ts` exposes only named public runtime values. Private keys stay server-side. The platform serves managed `/manus-storage/` assets; the application does not register a second proxy.

Platform configuration is readable and editable through `webdev.config`. Default settings are initial values, not enforced constraints. The agent may modify the files, commands and configuration or follow the flexible guide for another stack.
