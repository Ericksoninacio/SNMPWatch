# Funcionalidade de Acompanhamento do Folguista

## Visão Geral

O sistema agora suporta dois tipos de cobertura para o Folguista:

1. **Substitui (replace)**: O folguista substitui a pessoa que está folgando, assumindo seu turno e trabalhando no lugar dela.

2. **Acompanha (accompany)**: O folguista trabalha junto com a pessoa no mesmo turno, mas apenas quando o turno da pessoa coberta está ativo.

## Comportamento

### Tipo "Substitui" (replace)
- O folguista aparece como trabalhando presencialmente (status: "work") no dia da semana configurado
- Herda automaticamente o turno da pessoa coberta
- Substitui a pessoa que está folgando no posto de trabalho

### Tipo "Acompanha" (accompany)
- O folguista aparece como trabalhando em home office (status: "home") no dia da semana configurado
- Herda automaticamente o turno da pessoa coberta (mesmo horário)
- Trabalha junto com a pessoa coberta, mas de casa (home office)

## Configuração Atual da Equipe

### Diego (Folguista)

**Regras de Cobertura:**
- **Segunda-feira**: Diego **Substitui** Alan (Turno A: 07:00 - 16:00)
- **Terça-feira**: Diego **Substitui** Lucas (Turno B: 15:30 - 00:10)
- **Quarta-feira**: Diego **Substitui** Erickson (Turno C: 23:30 - 07:30) - Erickson folga
- **Quinta-feira**: Diego **Acompanha** Erickson (Turno C: 23:30 - 07:30)

**Grade Semanal:**
- **Segunda a Quarta**: Trabalha presencial (herdando turno de quem cobre)
- **Quinta-feira**: Home Office acompanhando Erickson no Turno C (mesmo horário)
- **Sexta-feira**: Home Office
- **Sábado**: Folga
- **Domingo**: Folga

## Implementação Técnica

### Banco de Dados

Adicionada coluna `coverageType` na tabela `shiftCoverages`:
- Tipo: TEXT
- Valores: "replace" | "accompany"
- Valor padrão: "replace"

### Lógica de Negócio

O folguista herda o turno da pessoa coberta quando:
1. Tem turno variável (Folguista)
2. Está cobrindo/acompanhando alguém no dia da semana atual
3. Herda o `shiftId` e todas as características do turno da pessoa coberta

Para o tipo "accompany", o status "work" só é atribuído se:
- O turno da pessoa coberta está ativo no momento atual
- Não há regra do tipo "replace" no mesmo dia

### Interface

No painel de escalas:
- Campo "Quem cobre" mostra apenas funcionários com turno variável (Folguista)
- Novo campo "Tipo" para escolher entre "Substitui" ou "Acompanha"
- Badge visual indicando o tipo de cobertura em cada regra

## Testes

Todos os testes passaram (36 testes):
- ✅ Herança de turno do folguista
- ✅ Comportamento "Substitui" (replace)
- ✅ Comportamento "Acompanha" (accompany)
- ✅ Ordenação correta das entradas
- ✅ Identificação de turno herdado

## Migrações Executadas

1. `0029_add_coverage_type.sql`: Adiciona coluna `coverageType` na tabela `shiftCoverages`
2. Configuração de dias da semana do Diego:
   - Sexta-feira: Home Office
   - Sábado: Folga
   - Domingo: Folga
3. Ajuste de coberturas:
   - Quinta-feira: Atualizada para tipo "accompany"
   - Sexta-feira: Cobertura removida (Diego está em home office)
