# Solução: Dashboard Parado (Sem Monitoramento em Tempo Real)

**Data:** 31/12/2026  
**Problema:** Dashboard estático, sem atualização em tempo real

---

## 🔍 Diagnóstico

O dashboard está **estático** porque o **servidor de desenvolvimento não está rodando**.

---

## ✅ Solução

### 1. Iniciar o Servidor de Desenvolvimento

```bash
cd C:\Projetos\snmpwatch
pnpm dev
```

**Aguarde** até ver a mensagem:
```
✓ ready in XXX ms
➜ Local: http://localhost:3000/
```

### 2. Acessar o Dashboard

Abra no navegador:
```
http://localhost:3000/
```

### 3. Verificar o Monitoramento

O dashboard deve agora:
- ✅ Atualizar a cada **30 segundos** (summary e devices)
- ✅ Atualizar a cada **15 segundos** (alertas)
- ✅ Mostrar o status do coletor ("Coletor ativo · há menos de 1 min")
- ✅ Atualizar os contadores de dispositivos online/offline
- ✅ Mostrar downtime em tempo real

---

## 🎯 Como Verificar Se Está Funcionando

### 1. Status do Coletor
No topo do dashboard, você deve ver:
```
● Coletor ativo · há menos de 1 min
```

Se estiver cinza instead de verde, o coletor não está rodando.

### 2. Contadores Atualizando
Os números de "Dispositivos cadastrados", "Online agora", "Offline" devem atualizar automaticamente a cada 30 segundos.

### 3. Downtime em Tempo Real
Se houver dispositivos offline, o texto "fora do ar há X min" deve aumentar a cada 10 segundos.

### 4. Console do Navegador
Abra o DevTools (F12) e verifique se não há erros de JavaScript.

---

## 🔧 Se o Servidor Não Iniciou

### Verificar Porta 3000
```bash
# Windows
netstat -ano | findstr :3000

# Se a porta estiver em uso, mude no vite.config.ts
```

### Verificar Logs
```bash
# Ver se há erros no console
pnpm dev 2>&1 | tee dev.log
```

### Reinstalar Dependências
```bash
# Se houver erro de módulo não encontrado
pnpm install
```

---

## 📊 Configurações de Refetch

O dashboard já está configurado para atualizar automaticamente:

| Query | Intervalo | Descrição |
|-------|-----------|-----------|
| `overview.summary` | 30s | Resumo geral (dispositivos, alertas) |
| `devices.list` | 30s | Lista de dispositivos |
| `alerts.list` | 15s | Lista de alertas |
| `weather.forecast` | 30min | Previsão do tempo |
| `shifts.overview` | 60s | Escala da equipe |

**Código em:** `client/src/pages/Home.tsx`

```tsx
const summaryQuery = trpc.overview.summary.useQuery(undefined, {
  enabled: Boolean(user),
  refetchInterval: 30_000, // 30 segundos
});

const devicesQuery = trpc.devices.list.useQuery(undefined, {
  enabled: Boolean(user),
  refetchInterval: 30_000, // 30 segundos
});

const alertsQuery = trpc.alerts.list.useQuery(undefined, {
  enabled: Boolean(user),
  refetchInterval: 15_000, // 15 segundos
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
});
```

---

## 🐛 Se Ainda Estiver Parado

### 1. Verificar se o Backend Está Rodando

O servidor de desenvolvimento (`pnpm dev`) inicia **apenas o frontend**.

Se o backend (API tRPC) estiver em outro processo, você precisa iniciá-lo separadamente.

### 2. Verificar Conexão com o Banco

```bash
# Verificar se o banco de dados está acessível
pnpm run db:push
```

### 3. Limpar Cache do Navegador

```
Ctrl+Shift+R (Windows/Linux)
Cmd+Shift+R (Mac)
```

### 4. Verificar Logs do Servidor

```bash
# Ver logs em tempo real
pnpm dev --log-level debug
```

---

## 📝 Comandos Úteis

```bash
# Iniciar servidor de desenvolvimento
pnpm dev

# Iniciar em modo produção
pnpm build && pnpm start

# Verificar TypeScript
pnpm run check

# Rodar testes
pnpm test

# Ver logs do servidor
pnpm dev 2>&1 | tee dev.log
```

---

## ✅ Checklist de Verificação

- [ ] Servidor de desenvolvimento rodando (`pnpm dev`)
- [ ] Acessando http://localhost:3000/
- [ ] Status do coletor visível (verde = ativo)
- [ ] Contadores atualizando a cada 30s
- [ ] Downtime aumentando em tempo real
- [ ] Console do navegador sem erros
- [ ] Banco de dados acessível
- [ ] Backend/API rodando (se separado)

---

## 🎯 Resultado Esperado

Após iniciar o servidor, o dashboard deve:

1. ✅ Mostrar "Coletor ativo · há menos de 1 min" (verde)
2. ✅ Atualizar contadores a cada 30 segundos
3. ✅ Mostrar downtime em tempo real
4. ✅ Atualizar alertas a cada 15 segundos
5. ✅ Funcionar em tempo real sem refresh manual

---

## 📞 Contato

**Erickson Inacio**  
📧 analista.erickson@gmail.com  
💬 WhatsApp: (66) 99235-6909

---

**Status:** ✅ Solução documentada. Inicie o servidor com `pnpm dev` e o dashboard voltará a funcionar.