# Análise de Dados Adicionais - GLPI

## 📊 Dados Disponíveis no GLPI para o Computador TRF-TI-ERICKSON (ID: 64)

### ✅ Dados Já Sincronizados

| Campo | Status | Fonte |
|-------|--------|-------|
| Nome | ✅ | `/Computer` |
| Fabricante | ✅ | `/Computer` (manufacturers_id expandido) |
| Modelo | ✅ | `/Computer` (computermodels_id expandido) |
| Tipo | ✅ | `/Computer` (computertypes_id expandido) |
| Serial | ✅ | `/Computer` |
| UUID | ✅ | `/Computer` |
| Estado | ✅ | `/Computer` (states_id expandido) |
| Domínio | ✅ | `/Computer/{id}/Domain` |
| Usuário | ✅ | `/Computer/{id}/User` |
| SO | ✅ | `Item_OperatingSystem` (corrigido!) |
| Versão SO | ✅ | `Item_OperatingSystem` → `OperatingSystemVersion` |
| IP | ✅ | `/Computer/{id}/IPNetwork` |
| Contato | ✅ | `/Computer` |
| Última modificação | ✅ | `/Computer` (date_mod) |
| Último inventário | ✅ | `/Computer` (last_inventory_update) |
| Último boot | ✅ | `/Computer` (last_boot) |
| Data criação | ✅ | `/Computer` (date_creation) |
| Dinâmico | ✅ | `/Computer` (is_dynamic) |

---

## 🔍 Dados Adicionais Disponíveis no GLPI

### 1. **Componentes (34 itens)** 📦

A aba "Componentes" mostra 34 componentes de hardware. Estes podem ser extraídos via:

**Endpoint:** `/Computer/{id}/Component?range=0-9999`

**Componentes identificados:**

| Categoria | Exemplos | Quantidade |
|-----------|----------|------------|
| **FIRMWARE** | Dell Inc. BIOS | 1 |
| **PROCESSADOR** | 11th Gen Intel Core i5-1135G7 @ 2.40GHz | 1 |
| **MEMÓRIA** | DDR4 - SODIMM | 2 |
| **DISCO RÍGIDO** | Patriot M.2 P300 2048GB | 1 |
| **PLACA DE REDE** | RTL8111/8168/8211/8411 PCI Express Gigabit Ethernet Controller | 1 |
| **WI-FI** | Wi-Fi 6 AX201 | 1 |
| **BATERIA** | DELL PG8YJ18 | 1 |
| **PLACA DE VÍDEO** | Intel(R) Iris(R) Xe Graphics | 1 |
| **PLACA DE SOM** | Tecnologia Intel® Smart Sound, Realtek Audio | 3 |
| **CONTROLADORA** | Tiger Lake-LP SATA Controller, USB Controllers, etc. | ~20 |

**Possíveis usos:**
- Exibir especificações de hardware na tela
- Detectar mudanças de hardware (alertas)
- Inventory de componentes para auditoria

---

### 2. **Volumes (3 itens)** 💾

A aba "Volumes" mostra 3 volumes de armazenamento.

**Endpoint:** `/Computer/{id}/Volume?range=0-9999`

**Possíveis dados:**
- Capacidade total
- Capacidade livre
- Sistema de arquivos
- Ponto de montagem

**Possíveis usos:**
- Monitoramento de espaço em disco
- Alertas de espaço insuficiente

---

### 3. **Softwares (303 itens)** 📚

A aba "Softwares" mostra 303 softwares instalados.

**Endpoint:** `/Computer/{id}/Software?range=0-9999`

**Possíveis dados:**
- Nome do software
- Versão
- Editor/Fabricante
- Data de instalação
- Licença

**Possíveis usos:**
- Inventário de software
- Detecção de softwares não licenciados
- Auditoria de conformidade

---

### 4. **Conexões (1 item)** 🔌

A aba "Conexões" mostra 1 conexão de rede.

**Endpoint:** `/Computer/{id}/Connection?range=0-9999`

**Possíveis dados:**
- Tipo de conexão (Ethernet, Wi-Fi, Bluetooth)
- Velocidade
- Status (ativo/desativado)

---

### 5. **Porta de rede (5 itens)** 🌐

A aba "Porta de rede" mostra 5 portas de rede.

**Endpoint:** `/Computer/{id}/NetworkPort?range=0-9999`

**Possíveis dados:**
- Nome da porta
- Tipo (Ethernet, Wi-Fi, Fiber)
- Velocidade máxima
- Status
- MAC address

**Possíveis usos:**
- Mapeamento de rede
- Detecção de portas não utilizados
- Auditoria de conectividade

---

### 6. **Gerenciamento remoto (1 item)** 🖥️

A aba "Gerenciamento remoto" mostra 1 item.

**Endpoint:** `/Computer/{id}/RemoteManagement?range=0-9999`

**Possíveis dados:**
- Protocolo (RDP, VNC, SSH)
- Porta
- Credenciais (criptografadas)

---

### 7. **Antivírus (2 itens)** 🛡️

A aba "Antivírus" mostra 2 antivírus.

**Endpoint:** `/Computer/{id}/Antivirus?range=0-9999`

**Possíveis dados:**
- Nome do antivírus
- Versão
- Status (ativo/desativado)
- Última verificação
- Assinaturas atualizadas

**Possíveis usos:**
- Verificação de conformidade de segurança
- Alertas de antivírus desativado

---

### 8. **Certificados** 📜

A aba "Certificados" pode mostrar certificados digitais.

**Endpoint:** `/Computer/{id}/Certificado?range=0-9999`

**Possíveis dados:**
- Certificado do dispositivo
- Certificado de usuário
- Validade
- Emissor

---

### 9. **Histórico (2082 itens)** 📜

A aba "Histórico" mostra 2082 eventos.

**Endpoint:** `/Computer/{id}/History?range=0-9999`

**Possíveis dados:**
- Alterações de campo
- Data/hora
- Usuário que alterou
- Valor anterior → novo valor

**Possíveis usos:**
- Auditoria completa
- Rastreabilidade de mudanças

---

### 10. **Informação de importação (30 itens)** 📥

A aba "Informação de importação" mostra 30 itens.

**Endpoint:** `/Computer/{id}/Import?range=0-9999`

**Possíveis dados:**
- Origem da importação
- Data/hora
- Status

---

## 🎯 Prioridades de Implementação

### Alta Prioridade (Mais Úteis)

1. **Componentes de Hardware** 📦
   - Processador, Memória, Disco, Placas
   - Útil para inventory e alertas de mudança

2. **Volumes** 💾
   - Capacidade e uso de disco
   - Útil para monitoramento

3. **Softwares** 📚
   - Inventário de software instalado
   - Útil para auditoria de licenças

4. **Portas de Rede** 🌐
   - Mapeamento de conectividade
   - Útil para auditoria de rede

### Média Prioridade

5. **Antivírus** 🛡️
   - Verificação de conformidade de segurança

6. **Conexões** 🔌
   - Status de conectividade

### Baixa Prioridade

7. **Certificados** 📜
8. **Histórico** 📜
9. **Informação de importação** 📥

---

## 🚀 Próximos Passos

1. **Implementar extração de Componentes**
   - Criar endpoint para buscar componentes
   - Mapear tipos de componente
   - Armazenar no banco de dados

2. **Implementar extração de Volumes**
   - Buscar capacidade e uso
   - Criar alertas de espaço insuficiente

3. **Implementar extração de Softwares**
   - Buscar lista de softwares instalados
   - Criar relatório de conformidade

4. **Implementar extração de Portas de Rede**
   - Mapear conectividade
   - Criar auditoria de rede

---

## 📝 Exemplo de Implementação

```typescript
// Exemplo: Buscar componentes do computador
export async function listGlpiComputerComponents(input: {
  baseUrl: string;
  appToken: string;
  userToken: string;
  computerId: number;
}) {
  return withGlpiSession(input, async sessionToken => {
    const rows = await glpiRequest<
      Array<{
        id: number;
        name?: string;
        manufacturers_id?: number | string;
        computermodelsets_id?: number | string;
        // ... outros campos
      }> | { data?: Array<...> }
    >(
      input.baseUrl,
      input.appToken,
      sessionToken,
      `/Computer/${input.computerId}/Component?range=0-9999&expand_dropdowns=true`
    );
    return collectionRows(rows);
  });
}
```

---

## ✅ Conclusão

O GLPI oferece **muitos dados adicionais** que podem ser extraídos e utilizados no SNMPWatch:

- **34 componentes de hardware** (processador, memória, disco, placas)
- **3 volumes** de armazenamento
- **303 softwares** instalados
- **5 portas de rede**
- **2 antivírus**
- **2082 eventos de histórico**

 Estes dados podem ser usados para:
- Inventory completo de hardware e software
- Auditoria de conformidade
- Alertas de mudança de hardware
- Monitoramento de espaço em disco
- Verificação de segurança (antivírus, certificados)

**Recomendação:** Implementar primeiro os **Componentes**, **Volumes** e **Softwares**, que são os dados mais úteis para monitoramento e auditoria.