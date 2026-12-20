# Segurança e Auditoria

## Implementado

- Sessões locais persistentes no SQLite, com token armazenado somente como SHA-256, expiração de 8 horas, atualização de último acesso e revogação individual.
- Rate limiting por combinação usuário/IP, bloqueio progressivo após cinco falhas e mensagens de autenticação genéricas.
- TOTP compatível com Google Authenticator e Microsoft Authenticator. O segredo é protegido com AES-256-GCM usando uma chave derivada de `SNMPWATCH_AUTH_SECRET`.
- Códigos de recuperação de uso único, armazenados apenas como hash.
- Auditoria encadeada por hash para login, falhas, bloqueios, 2FA, consultas de auditoria e revogação de sessões.
- Central administrativa `/seguranca-auditoria`, protegida por `adminProcedure`, com métricas, filtros, histórico CSV e sessões ativas.
- Segunda etapa visual no login quando o usuário tem 2FA habilitado.

## Migração

A migração `drizzle-sqlite/0022_security-audit.sql` cria:

- `authSessions`
- `loginAttempts`
- `userTwoFactor`
- `recoveryCodes`
- `securityAuditLogs`

Execute `pnpm db:migrate` no ambiente de implantação.

## Endpoints tRPC

- `auth.localLogin`: valida credenciais, aplica bloqueio e retorna um desafio de 2FA quando necessário.
- `auth.verifyTwoFactor`: conclui o login com TOTP ou código de recuperação.
- `auth.twoFactorSetup`: gera segredo e URI `otpauth://` para configuração do aplicativo autenticador.
- `auth.twoFactorConfirm`: valida o primeiro código e devolve os códigos de recuperação uma única vez.
- `security.audit`: consulta eventos apenas para administradores.
- `security.sessions`: lista sessões ativas apenas para administradores.
- `security.revokeSession`: revoga uma sessão específica apenas para administradores.

## Operação segura

Defina `SNMPWATCH_AUTH_SECRET` com um valor aleatório longo e estável. Não use o segredo padrão de desenvolvimento. Na primeira execução, altere imediatamente a senha inicial `admin/admin`; em produção, habilite 2FA para todas as contas administrativas e mantenha HTTPS para que o cookie seja `Secure`.

A auditoria não registra senha, código TOTP, token, cookie ou segredo. A retenção física e backup do SQLite continuam sendo responsabilidade da operação; o sistema não remove registros de auditoria pela interface.

## Validação executada

- Migração aplicada em SQLite limpo.
- `pnpm check` aprovado.
- `pnpm build` aprovado.
- `pnpm test` aprovado: 14 arquivos e 78 testes.
