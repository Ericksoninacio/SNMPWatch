# Análise dos Alertas SNMP indisponível e Notificações WhatsApp

**Data:** 30/12/2026  
**Análise:** Sistema de monitoramento SNMPWatch

---

## 1. Alerta "SNMP indisponível"

### Situação atual

O alerta `device_snmp_unreachable` está aberto para o dispositivo **SW-COMPRESSOR** (172.15.5.15).

### O que significa

Este alerta **não é um erro**. É o comportamento esperado do sistema quando:

- ✅ O **ping responde** (o equipamento está ligado e acessível na rede)
- ❌ O **SNMP não responde** (serviço SNMP desativado, comunidade inválida, ou porta 161 bloqueada)

### Detalhes do caso SW-COMPRESSOR

```
IP: 172.15.5.15
Status: offline (SNMP não responde, mas ping sim)
Latência do ping: 7ms (equipamento está vivo!)
Erro SNMP: Request timed out
ignoreAlerts: 0 (não está ignorando alertas)
```

**Conclusão:** O equipamento está **ligado**, mas o serviço SNMP está indisponível. Isso é um estado legítimo que o sistema detecta e reporta corretamente.

### Comportamento esperado do sistema

O sistema tem três estados possíveis quando um equipamento não responde ao SNMP:

1. **Ping falha + SNMP falha** → `device_offline` (equipamento fora do ar)
2. **Ping responde + SNMP falha** → `device_snmp_unreachable` (equipamento ligado, mas SNMP indisponível) ← **Caso do SW-COMPRESSOR**
3. **Ping responde + SNMP responde** → Equipment online (funcionamento normal)

### Sobre a opção "Ignorar alertas deste dispositivo"

A opção `ignoreAlerts` está funcionando corretamente:

- ✅ **SW-ARMAZEM-H** (ignoreAlerts=1): Não gera alertas, mesmo quando o SNMP falha
- ✅ **SW-COMPRESSOR** (ignoreAlerts=0): Gera alertas normalmente (comportamento esperado)

**Verificação no código:**

```typescript
// server/polling.ts, linha 160
async function markSnmpUnreachable(...) {
  await setDeviceLastReachableAt(device.id, new Date());
  if (device.ignoreAlerts) return;  // ← Respeita a opção
  await openOperationalAlert({...});
}

// server/polling.ts, linha 179
function notifySnmpUnreachable(...) {
  if (device.ignoreAlerts) return;  // ← Respeita a opção
  // ... notificação
}
```

---

## 2. Notificações WhatsApp para conversas/grupos silenciados

### Situação

Você mencionou que conversas ou grupos **silenciados** não devem gerar notificações de mensagem no WhatsApp.

### Análise do código

O sistema **não tem** um mecanismo de "silenciar conversas" no backend. As flags de conversa (muted/pinned/archived) são armazenadas **apenas no localStorage do navegador do usuário**, não no servidor.

Isso significa:

- ❌ O servidor **não sabe** quais conversas o usuário silenciou
- ❌ As notificações de alertas do WhatsApp são enviadas **independentemente** das flags do cliente
- ✅ As flags afetam apenas a **exibição visual** na página WhatsApp do cliente

### Fluxo atual de notificações

```
1. Polling detecta problema (ex: equipamento offline)
2. notifyStatusChange() é chamado
3. Se ignoreAlerts=false:
   a. notifyOwner() → E-mail (Gmail)
   b. notifyWhatsAppUsers() → WhatsApp (todos os usuários elegíveis)
4. WhatsApp envia mensagem para cada usuário com whatsappAlerts=1
```

**Problema:** Não há verificação de "conversa silenciada" antes de enviar.

### Solução proposta

Para respeitar conversas/grupos silenciados, seria necessário:

1. **Sincronizar as flags de conversa** entre cliente e servidor
2. **Adicionar tabela no banco** para armazenar flags de conversa por usuário
3. **Verificar as flags** antes de enviar notificações do WhatsApp

Exemplo de implementação:

```typescript
// Nova tabela no banco
export const whatsappConversationFlags = sqliteTable("whatsappConversationFlags", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("userId").notNull().references(() => users.id),
  conversationId: text("conversationId").notNull(),
  muted: integer("muted", { mode: "boolean" }).default(false).notNull(),
  pinned: integer("pinned", { mode: "boolean" }).default(false).notNull(),
  archived: integer("archived", { mode: "boolean" }).default(false).notNull(),
}, (table) => ({
  userIdx: uniqueIndex("whatsappConversationFlags_user_conv").on(table.userId, table.conversationId),
}));

// No notifyWhatsAppUsers(), verificar antes de enviar
export async function notifyWhatsAppUsers(content: string, options?: { conversationId?: string }) {
  if (options?.conversationId) {
    const flags = await getConversationFlags(options.conversationId);
    if (flags?.muted) return; // Não enviar se silenciado
  }
  // ... resto da lógica
}
```

---

## 3. Recomendações

### Para o alerta "SNMP indisponível"

**Nenhuma ação é necessária** — o comportamento está correto:

- O alerta é legítimo e informativo
- O equipamento está ligado (ping responde)
- O serviço SNMP está indisponível (verificar configuração no equipamento)

**Ações possíveis no equipamento SW-COMPRESSOR:**

1. Verificar se o SNMP está ativado
2. Verificar se a comunidade SNMP está correta (padrão: "public")
3. Verificar se a porta 161/UDP está aberta no firewall
4. Testar manualmente: `snmpwalk -v 2c -c public 172.15.5.15 system`

### Para notificações WhatsApp

**Decisão necessária:** Deseja implementar sincronização de flags de conversa?

**Opção A (Atual):** Notificações são enviadas para todos os usuários elegíveis, independentemente das flags do cliente
- ✅ Simples de manter
- ❌ Usuário pode receber notificações de conversas que silenciou

**Opção B (Nova funcionalidade):** Sincronizar flags e respeitar "silenciado"
- ✅ Respeita preferência do usuário
- ❌ Requer migração no banco + sincronização cliente-servidor

---

## 4. Testes

Os testes existentes confirmam o comportamento correto:

```bash
✓ server/polling-snmp-unreachable.test.ts (5 tests)
  ✓ classifica como SNMP indisponível quando o ping responde
  ✓ mantem o tratamento de offline quando o ping tambem falha
  ✓ encerra o alerta de SNMP indisponivel quando o host cai de vez
  ✓ resolve o alerta especifico quando o equipamento volta
  ✓ respeita alertas ignorados: sem alerta nem notificacao
```

---

## Resumo

| Item | Status | Ação |
|------|--------|------|
| Alerta "SNMP indisponível" | ✅ Correto | Nenhuma (comportamento esperado) |
| Opção "Ignorar alertas" | ✅ Funcionando | Nenhuma |
| Notificações WhatsApp silenciado | ❌ Não implementado | Decidir se implementação é necessária |
