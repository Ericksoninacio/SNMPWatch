# Análise de Divisão do Banco de Dados

## 📊 Situação Atual

**Tamanho atual**: ~12 MB (muito pequeno, não precisa de divisão)

**Tabelas principais**:
- `devices`: 260 registros
- `deviceMetrics`: 19.582 registros
- `alerts`: 18 registros
- `alertOccurrences`: 19 registros
- `interfaceMetricHistory`: 128.798.734 registros (BANCO ANTIGO - não foi copiado)

## 🤔 Quando Dividir o Banco?

### ✅ Vantagens de Dividir

1. **Performance**: Queries mais rápidas em tabelas menores
2. **Manutenção**: Mais fácil gerenciar partes específicas
3. **Escalabilidade**: Preparado para crescimento futuro
4. **Backup**: Mais fácil fazer backup seletivo
5. **Arquivamento**: Mais fácil arquivar dados antigos

### ❌ Desvantagens de Dividir

1. **Complexidade**: Código mais complexo
2. **Joins**: Queries que precisam de múltiplas tabelas ficam mais lentas
3. **Transações**: Difícil fazer transações entre bancos diferentes
4. **Overhead**: Mais arquivos para gerenciar

## 📋 Estratégias de Divisão

### Opção 1: **Dividir por Domínio** (Recomendado)

Separar por tipo de dados:

1. **banco_dispositivos.sqlite**
   - `devices`
   - `deviceMetrics`
   - `deviceAuditSnapshots`
   - `deviceMetricSnapshots`

2. **banco_alertas.sqlite**
   - `alerts`
   - `alertOccurrences`
   - `computerAlertSettings`

3. **banco_usuarios.sqlite**
   - `users`
   - `workShifts`
   - `userShiftDays`
   - `shiftCoverages`
   - `userVacations`
   - `userTwoFactor`

4. **banco_rede.sqlite**
   - `networkRanges`
   - `topologyLinks`
   - `stpPorts`
   - `stpSnapshots`

5. **banco_config.sqlite**
   - `glpiSettings`
   - `glpiComputerTypes`
   - `snmpProfiles`
   - `weatherSettings`
   - etc.

### Opção 2: **Dividir por Tempo**

Separar por período:

1. **banco_atual.sqlite** (últimos 30 dias)
2. **banco_historico_2026.sqlite** (ano 2026)
3. **banco_historico_2025.sqlite** (ano 2025)
4. etc.

### Opção 3: **Dividir por Tamanho**

Separar tabelas grandes:

1. **banco_principal.sqlite** (tabelas pequenas)
2. **banco_metricas.sqlite** (deviceMetrics, interfaceMetricHistory)
3. **banco_snapshots.sqlite** (deviceAuditSnapshots, deviceMetricSnapshots)

## 🎯 Minha Recomendação

**NÃO dividir agora!**

### Por quê?

1. **Banco muito pequeno**: 12 MB é muito pequeno para justificar divisão
2. **Performance já boa**: Com os índices criados, o banco está rápido
3. **Complexidade desnecessária**: Dividir agora adiciona complexidade sem benefício
4. **Facilidade de manutenção**: Um banco é mais fácil de gerenciar

### Quando dividir?

Dividir quando:

1. **Banco > 1 GB**: Quando o banco crescer muito
2. **Performance degradada**: Quando as queries ficarem lentas
3. **Muitas métricas**: Quando deviceMetrics > 1 milhão de registros
4. **Histórico grande**: Quando interfaceMetricHistory > 10 milhões de registros

## 🚀 Alternativas Mais Simples

Ao invés de dividir o banco, considere:

### 1. **Limpeza periódica**

```sql
-- Remover métricas antigas (> 90 dias)
DELETE FROM deviceMetrics 
WHERE observedAt < datetime('now', '-90 days');

-- Remover alertas resolvidos antigos (> 30 dias)
DELETE FROM alerts 
WHERE status = 'resolved' 
AND resolvedAt < datetime('now', '-30 days');
```

### 2. **Arquivamento**

Mover dados antigos para outro arquivo:

```sql
-- Criar tabela de arquivo
CREATE TABLE deviceMetrics_archive AS 
SELECT * FROM deviceMetrics 
WHERE observedAt < datetime('now', '-90 days');

-- Remover do banco principal
DELETE FROM deviceMetrics 
WHERE observedAt < datetime('now', '-90 days');
```

### 3. **Particionamento**

Criar particionamento por data (SQLite suporta):

```sql
-- Criar tabela particionada por mês
CREATE TABLE deviceMetrics_2027_01 AS 
SELECT * FROM deviceMetrics 
WHERE strftime('%Y_%m', observedAt) = '2027_01';
```

## 📊 Monitoramento

Para saber quando dividir o banco, monitore:

1. **Tamanho do banco**: `SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size();`
2. **Tempo de queries**: Medir tempo das queries principais
3. **Uso de disco**: Verificar espaço em disco
4. **Crescimento**: Monitorar crescimento mensal

## ✅ Conclusão

**Não divida o banco agora**. Ele está muito pequeno (12 MB) e rápido com os índices criados.

**Monitore o crescimento** e considere dividir quando:
- Banco > 1 GB
- Queries > 1 segundo
- deviceMetrics > 1 milhão de registros

**Enquanto isso**, foque em:
- ✅ Limpeza periódica de dados antigos
- ✅ Arquivamento de dados históricos
- ✅ Monitoramento de performance
- ✅ Otimização de queries

---

**Data da análise**: 01/01/2027  
**Tamanho atual**: 12 MB  
**Recomendação**: NÃO dividir agora