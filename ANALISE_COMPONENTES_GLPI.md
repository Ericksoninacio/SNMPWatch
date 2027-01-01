# Análise de Componentes do GLPI

## 📊 Situação Atual

A API REST do GLPI **não expõe** os componentes de hardware (processador, memória, wifi, bateria, etc.) que aparecem na aba "Componentes" da interface web.

### Testes Realizados

Os seguintes endpoints foram testados e **não funcionam**:

- ❌ `/Computer/{id}/Component` - Retorna erro 400
- ❌ `/Computer/{id}/Device` - Retorna erro 400
- ❌ `/Computer/{id}/Item_Device` - Retorna erro 400
- ❌ `/Item_Device` - Retorna erro 400
- ❌ `/Item_DeviceComponent` - Retorna erro 400
- ❌ `/DeviceComponent` - Retorna erro 400
- ❌ `/Computer/{id}/DeviceComponent` - Retorna erro 400
- ❌ `/ComponentDefaulvalue` - Retorna erro 400
- ❌ `/Item_Plugin` - Retorna erro 400

### Endpoints que Funcionam

Os seguintes endpoints funcionam, mas não retornam componentes de hardware:

- ✅ `/Computer/{id}/Monitor` - Retorna monitores (11 itens)
- ✅ `/Computer/{id}/Peripheral` - Retorna periféricos (11 itens)
- ✅ `/Computer/{id}/Plugin` - Retorna plugins (11 itens)

## 🔍 Por que não funciona?

A API REST do GLPI não implementa os endpoints para componentes de hardware porque:

1. **Componentes são dados do inventário**: Os componentes (processador, memória, etc.) são coletados pelo agente de inventário e armazenados em tabelas específicas do GLPI que não são expostas via API REST.

2. **Limitação da API**: A API REST do GLPI foca em itens principais (computadores, monitores, softwares, etc.) e não em componentes detalhados de hardware.

3. **Dados no banco**: Os componentes estão armazenados no banco de dados do GLPI em tabelas como:
   - `glpi_items_devicessensors`
   - `glpi_deviceprocessors`
   - `glpi_devicememories`
   - `glpi_devicesounds`
   - `glpi_devicescreens`
   - etc.

## 💡 Alternativas

### 1. **Acessar diretamente o banco de dados do GLPI**

Se você tiver acesso ao banco de dados do GLPI (MySQL/MariaDB), pode consultar as tabelas diretamente:

```sql
-- Exemplo: Consultar processadores de um computador
SELECT * FROM glpi_deviceprocessors 
WHERE items_id = 20 
AND itemtype = 'Computer';

-- Exemplo: Consultar memórias
SELECT * FROM glpi_devicememories 
WHERE items_id = 20 
AND itemtype = 'Computer';
```

### 2. **Usar o agente SNMPWatch**

O agente SNMPWatch já coleta muitas dessas informações:

- ✅ Processador (nome, uso, núcleos, threads)
- ✅ Memória (uso, total, disponível)
- ✅ Discos (uso, espaço livre, capacidade)
- ✅ Rede (classificação: LAN, VPN)
- ✅ Sistema operacional
- ✅ Usuário atual

### 3. **Aguardar suporte da API REST do GLPI**

A API REST do GLPI pode adicionar suporte a componentes em versões futuras. Acompanhe as atualizações do GLPI.

## 📝 Recomendação

Para o SNMPWatch, a melhor abordagem é:

1. **Usar o agente SNMPWatch** para coletar métricas de hardware em tempo real
2. **Usar a API REST do GLPI** para informações de inventário (software, domínio, usuário, etc.)
3. **Complementar com acesso direto ao banco do GLPI** se necessário (requer configuração adicional)

## 🔧 Próximos Passos

Se você precisar dos componentes de hardware no SNMPWatch, as opções são:

1. **Implementar um conector direto ao banco de dados do GLPI** (requer credenciais de acesso)
2. **Usar o agente SNMPWatch** para coletar essas informações (já está implementado)
3. **Aguardar suporte da API REST do GLPI** para componentes de hardware

---

**Data da análise**: 01/01/2027  
**Versão do GLPI**: 10.0.x (aproximada)  
**Status**: Componentes não disponíveis via API REST