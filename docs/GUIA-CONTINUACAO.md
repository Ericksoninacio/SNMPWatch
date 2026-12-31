# SNMPWatch — Guia de Continuação da Refatoração

**Para retomar a refatoração após pausas**

---

## 📍 Onde Paramos

**Data da última atualização:** 31/12/2026, 03:35 BRT  
**Status:** 3 de 19 páginas concluídas

### ✅ Páginas Concluídas
1. **Dashboard (Home)** — `/`
2. **Alertas** — `/alertas`
3. **Assistência** — `/assistencia`

### 🚧 Próxima Página
**Devices** — `/dispositivos`, `/impressoras`, `/rede`, `/nobreaks`, etc.

---

## 🎯 Como Retomar

### 1. Ler o Progresso Atual

```bash
# Ver progresso detalhado
cat PROGRESS-REFATORACAO.md

# Ver resumo expandido
cat RESUMO-REFATORACAO-EXPANDIDA.md
```

### 2. Revisar os Tokens

```bash
# Ver tokens CSS
cat client/src/index.css | grep -A 20 ":root"

# Ver guia de estilo
cat UI-GUIDE.md
```

### 3. Ver Exemplos de Refatoração

```bash
# Ver Dashboard refatorado
cat client/src/pages/Home.tsx | head -100

# Ver Alertas refatorado
cat client/src/pages/Alertas.tsx | head -100

# Ver Assistência refatorada
cat client/src/pages/Assistencia.tsx | head -100
```

---

## 📋 Checklist para Cada Página

Ao refatorar uma nova página, seguir este checklist:

### 1. Header
- [ ] Remover `PageHeader` com `kicker`/`eyebrow`
- [ ] Usar header minimalista:
  ```tsx
  <header className="flex items-center justify-between gap-4">
    <h1 className="text-2xl font-semibold tracking-tight text-foreground">
      Título da Página
    </h1>
    <div className="flex items-center gap-2">
      {/* Ações */}
    </div>
  </header>
  ```

### 2. Cards
- [ ] Remover gradientes (`bg-gradient-to-br`)
- [ ] Remover bordas laterais coloridas (`border-l-4`)
- [ ] Usar `border-border` (neutra)
- [ ] Usar `rounded-lg` (não `rounded-xl`)
- [ ] Adicionar `shadow-sm`

**Exemplo:**
```tsx
<Card className="rounded-lg border border-border bg-card shadow-sm">
```

### 3. Badges
- [ ] Usar tokens semânticos
- [ ] Remover hex colors hardcoded
- [ ] Usar `rounded-md` (não `rounded-full`)

**Exemplo:**
```tsx
<Badge className="rounded-md border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">
  Offline
</Badge>
```

### 4. Botões
- [ ] Usar `h-8` (não `h-9` ou `h-10`)
- [ ] Usar `rounded-md` (não `rounded-xl`)
- [ ] Remover sombras excessivas

**Exemplo:**
```tsx
<Button className="h-8 rounded-md">
  Ação
</Button>
```

### 5. Formulários
- [ ] Inputs com `h-9` e `rounded-md`
- [ ] Selects com `h-9` e `rounded-md`
- [ ] Labels com `text-sm` e `font-medium`

**Exemplo:**
```tsx
<Input className="h-9 rounded-md" />
<SelectTrigger className="rounded-md">
```

### 6. Listas
- [ ] Usar `divide-y divide-border`
- [ ] Hover com `hover:bg-accent/30`
- [ ] Padding consistente (`px-5 py-3`)

**Exemplo:**
```tsx
<div className="divide-y divide-border">
  {items.map(item => (
    <button className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-accent/30">
      {/* Conteúdo */}
    </button>
  ))}
</div>
```

### 7. Cores
- [ ] Usar tokens semânticos
- [ ] Remover hex colors hardcoded (`#dc2626`, `#059669`, etc.)
- [ ] Usar opacity para backgrounds (`bg-destructive/10`)

**Tokens disponíveis:**
- `text-destructive` — Erros, offline, crítico
- `text-success` — Online, sucesso, ativo
- `text-warning` — Atenção, SNMP indisponível
- `text-info` — Informação, cobertura
- `text-primary` — Ações principais, links

---

## 🔄 Exemplo de Refatoração Completa

### Antes
```tsx
<PageHeader
  kicker="Eventos operacionais"
  title="Alertas"
  description="Gerencie os alertas do sistema"
  actions={
    <Button className="rounded-xl">
      <Plus className="mr-2 h-4 w-4" /> Novo
    </Button>
  }
/>

<section className="grid grid-cols-2 gap-4">
  <Card className="rounded-xl border border-l-4 border-l-red-500 bg-gradient-to-br from-red-50 to-card shadow-lg">
    <CardHeader>
      <CardTitle className="text-lg">Críticos</CardTitle>
    </CardHeader>
    <CardContent>
      <p className="text-3xl font-bold text-red-600">5</p>
    </CardContent>
  </Card>
</section>
```

### Depois
```tsx
<header className="flex items-center justify-between gap-4">
  <h1 className="text-2xl font-semibold tracking-tight text-foreground">
    Alertas
  </h1>
  <Button className="h-8 rounded-md">
    <Plus className="mr-2 h-3.5 w-3.5" /> Novo
  </Button>
</header>

<section className="grid grid-cols-2 gap-4">
  <Card className="rounded-lg border border-border bg-card shadow-sm">
    <CardHeader>
      <CardTitle className="text-sm font-semibold">Críticos</CardTitle>
    </CardHeader>
    <CardContent>
      <p className="text-2xl font-semibold text-destructive">5</p>
    </CardContent>
  </Card>
</section>
```

---

## 📊 Próximas Páginas (Ordem Sugerida)

### 1. Devices (Alta Prioridade)
**Arquivo:** `client/src/pages/Devices.tsx`  
**Rotas:** `/dispositivos`, `/impressoras`, `/rede`, `/nobreaks`, `/facial`, `/termostatos`, `/outros`  
**Complexidade:** Alta (3500+ linhas)  
**Dicas:**
- Página mais complexa do sistema
- Muitos componentes reutilizáveis
- Focar primeiro nos headers e cards principais
- Depois refatorar as listas e formulários

### 2. WhatsApp (Alta Prioridade)
**Arquivo:** `client/src/pages/WhatsApp.tsx`  
**Rota:** `/whatsapp`  
**Complexidade:** Alta (interface de chat)  
**Dicas:**
- Interface muito complexa
- Muitas funcionalidades específicas
- Refatorar com cuidado para não quebrar funcionalidades
- Focar primeiro no layout geral

### 3. Topology (Média Prioridade)
**Arquivo:** `client/src/pages/Topology.tsx`  
**Rota:** `/topologia`  
**Complexidade:** Média (gráficos)  
**Dicas:**
- Visualização de topologia de rede
- Gráficos e interações
- Refatorar headers e cards primeiro

### 4. Discovery (Média Prioridade)
**Arquivo:** `client/src/pages/Discovery.tsx`  
**Rota:** `/descoberta`  
**Complexidade:** Média  
**Dicas:**
- Descoberta de dispositivos
- Listas e formulários
- Seguir checklist padrão

### 5. NetworkRanges (Média Prioridade)
**Arquivo:** `client/src/pages/NetworkRanges.tsx`  
**Rota:** `/redes`  
**Complexidade:** Média  
**Dicas:**
- Gerenciamento de redes
- Formulários e listas
- Seguir checklist padrão

---

## 🧪 Testes

### Rodar Testes Existentes
```bash
# Todos os testes
pnpm test

# Teste específico do KPIStrip
pnpm test client/src/components/__tests__/KPIStrip.test.tsx
```

### Adicionar Novos Testes
```tsx
/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MeuComponente } from "../MeuComponente";

describe("MeuComponente", () => {
  it("renders correctly", () => {
    render(<MeuComponente prop="valor" />);
    expect(screen.getByText("valor")).toBeTruthy();
  });
});
```

---

## 📚 Documentação de Referência

### Guias Principais
- **UI-GUIDE.md** — Guia rápido para desenvolvedores
- **REFACTORING-UI-SUMMARY.md** — Documentação técnica completa
- **PROGRESS-REFATORACAO.md** — Progresso detalhado

### Exemplos de Código
- **client/src/pages/UIExamples.tsx** — Exemplos visuais de componentes
- **client/src/components/KPIStrip.tsx** — Componente refatorado

### Tokens e Estilos
- **client/src/index.css** — Tokens CSS (Dark + Light)
- **UI-GUIDE.md** — Guia de estilo

---

## 🎨 Tokens Semânticos Rápidos

```css
/* Cores */
--primary: #0d9488 / #14b8a6 (dark)
--destructive: #dc2626 / #f87171 (dark)
--success: #059669 / #34d399 (dark)
--warning: #d97706 / #fbbf24 (dark)
--info: #0284c7 / #38bdf8 (dark)

/* Uso */
text-destructive
bg-destructive/10
border-destructive/30
```

---

## ✅ Validação Final

Antes de finalizar cada página, verificar:

- [ ] Header minimalista (sem eyebrow)
- [ ] Cards sem gradientes
- [ ] Badges com tokens semânticos
- [ ] Botões com h-8 e rounded-md
- [ ] Inputs com h-9 e rounded-md
- [ ] Listas com divide-y e hover:bg-accent/30
- [ ] Cores com tokens semânticos (sem hex hardcoded)
- [ ] Testes passando
- [ ] Build sem erros novos

---

## 🚀 Comandos Úteis

```bash
# Iniciar servidor de desenvolvimento
pnpm dev

# Rodar testes
pnpm test

# Build
pnpm run build

# Type check
pnpm run check

# Formatar código
pnpm run format
```

---

## 📞 Contato

**Erickson Inacio**  
📧 analista.erickson@gmail.com  
💬 WhatsApp: (66) 99235-6909  
💼 LinkedIn: [erickson-inacio-dos-santos](https://www.linkedin.com/in/erickson-inacio-dos-santos/)

---

## 📝 Notas Finais

### O Que Foi Aprendido

1. **Tokens semânticos** facilitam manutenção e consistência
2. **Hierarquia por urgência** melhora a leitura operacional
3. **Sidebar agrupada** reduz carga cognitiva
4. **Testes automatizados** garantem qualidade

### Dicas para as Próximas Páginas

1. **Começar pelos headers** — Mudança mais visível
2. **Depois os cards** — Remover gradientes e bordas coloridas
3. **Depois os botões** — h-8 e rounded-md
4. **Por último os formulários** — Inputs e selects

### Não Esquecer

- ✅ Manter funcionalidades existentes
- ✅ Não quebrar dados reais
- ✅ Testar em Dark e Light mode
- ✅ Testar em mobile e desktop
- ✅ Rodar testes após cada mudança

---

**Status:** Guia de continuação criado. Pronto para retomar a refatoração.

**Última atualização:** 31/12/2026, 03:40 BRT