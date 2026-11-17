# SNMPWatch — Monitoramento de Infraestrutura

React / Express / tRPC / Drizzle starter, adapted from the Sandbox web-db-user template.

- `pnpm dev`: development server; honors `PORT` (default 3000).
- `pnpm build` / `pnpm start`: build and serve `dist/index.js` and `dist/public/`.
- `pnpm db:migrate`: apply checked-in migrations. `pnpm db:push`: generate and apply new schema changes.
- `pnpm check` / `pnpm test`: types and application tests.

## Execução com Docker Compose

Copie `.env.example` para `.env` e suba a aplicação com `docker compose up --build`. Por padrão, o Compose usa `AUTH_MODE=none`, adequado para uma instalação local na rede da empresa, sem redirecionar para o login Manus. O Compose inicia o MySQL com volume persistente e o app em `http://localhost:3000`. Para parar os containers sem apagar o banco, use `docker compose down`; para remover também os dados locais, use `docker compose down -v`.

Na inicialização, o container da aplicação executa automaticamente `pnpm db:migrate` antes de abrir o servidor. Assim, as tabelas de dispositivos, alertas e usuários são criadas no MySQL local antes do primeiro cadastro.

Para verificar a conexão com o banco, use `http://localhost:3000/api/health/db`. O retorno esperado é `{"status":"ok","database":"connected"}`. O endpoint `http://localhost:3000/api/health` verifica somente se o servidor HTTP está ativo.

O modo local não possui autenticação e deve ser usado somente em uma rede protegida. Para ativar o login Manus em outro ambiente, defina `AUTH_MODE=manus` e preencha as variáveis OAuth correspondentes.

Start with the Webdev skill's default-template guide. Platform login, storage, payments and service contracts live in its shared references; read the relevant capability before extending its helper.

`server/_core/publicConfig.ts` exposes only named public runtime values. Private keys stay server-side. The platform serves managed `/manus-storage/` assets; the application does not register a second proxy.

Platform configuration is readable and editable through `webdev.config`. Default settings are initial values, not enforced constraints. The agent may modify the files, commands and configuration or follow the flexible guide for another stack.
