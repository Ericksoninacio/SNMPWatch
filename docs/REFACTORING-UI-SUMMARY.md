# SNMPWatch UI Refatoração — Resumo Executivo

**Data:** 31 de Dezembro de 2026  
**Escopo:** Refatoração visual e de arquitetura de informação do Dashboard  
**Objetivo:** Remover aparência genérica de "template gerado por IA" e criar interface sóbria, operacional e autoral

---

## ✅ Transformações Implementadas

### 1. **Sistema de Design Tokens (Dark + Light)**

#### Arquitetura de Cores Semânticas
- **Light Theme:** Superfícies neutras (#fafaf9, #ffffff), texto escuro (#1c1917), acentos controlados
- **Dark Theme:** Superfícies profundas (#0a0e14, #14181f), texto claro (#f5f5f4), acentos bright (#14b8a6)
- **Cores semânticas:** `--destructive`, `--success`, `--warning`, `--info` com foregrounds dedicados
- **Tipografia numérica:** `font-variant-numeric: tabular-nums` aplicado a código, kbd, samp, pre

#### Tokens Expandidos
```css
--color-success / --color-success-foreground
--color-warning / --color-warning-foreground
--color-info / --color-info-foreground
```

**Arquivo:** `client/src/index.css`

---

### 2. **KPI Strip Refatorado**

#### Antes
- Cards com gradientes coloridos (`from-[#eaf2ff] to-card`)
- Bordas laterais coloridas (`border-l-4 border-l-[#2f80ed]`)
- Ícones em caixas coloridas grandes (40x40px)
- Micro-copy decorativo ("inventário persistido", "requer atenção")

#### Depois
- Cards planos com borda neutra (`border-border`)
- Hover sutil (`hover:border-primary/50 hover:bg-accent/30`)
- Ícones pequenos (14x14px) com opacidade 60%
- Hierarquia clara: label → valor → detail (sem truncamento)

**Componente:** `client/src/components/KPIStrip.tsx` (novo)

```tsx
<KPIStrip
  items={[
    { label: "Dispositivos cadastrados", value: 260, icon: ServerCog },
    { label: "Online agora", value: 63, tone: "success" },
    { label: "Offline", value: 2, tone: summary?.offline ? "destructive" : "default" },
  ]}
/>
```

---

### 3. **Dashboard — Hierarquia Reorganizada**

#### Estrutura de Leitura (Cima → Baixo)
1. **Header minimalista** — Sem kicker/eyebrow, apenas título + status strip
2. **KPI Strip** — 5 cards planos, sem gradientes
3. **Faixa principal (65/35)** — Prioridade operacional + Escala da equipe
4. **Faixa secundária** — Clima local compacto + Saúde do inventário + Dispositivos monitorados

#### Mudanças Implementadas
- ❌ **Removido:** "Central de operações", "Uma leitura objetiva da infraestrutura monitorada"
- ❌ **Removido:** Eyebrows repetitivos ("TEMPO REAL", "ESCALA DA EQUIPE", "PRÓXIMOS 7 DIAS")
- ❌ **Removido:** Previsão de 7 dias do card de clima (muito peso visual)
- ✅ **Mantido:** Status do coletor, telemetria ambiental, ordenação fixa de linhas

**Arquivo:** `client/src/pages/Home.tsx`

---

### 4. **Sidebar Agrupada por Domínio**

#### Antes
Lista infinita de 19 itens sem respiro visual

#### Depois
4 seções organizadas:
- **Operacional:** Dashboard, Alertas, WhatsApp, Assistência
- **Inventário:** Dispositivos, Impressoras, Equipamentos de rede, Nobreaks, Computadores, Facial, Termostatos, Outros
- **Rede:** Topologia STP, Descoberta, Redes monitoradas
- **Administração:** Grupos e setores, Configurações, Usuários, Segurança e auditoria

**Arquivo:** `client/src/components/DashboardLayout.tsx`

```tsx
const menuSections = [
  { title: "Operacional", items: [...] },
  { title: "Inventário", items: [...] },
  { title: "Rede", items: [...] },
  { title: "Administração", items: [...] },
];
```

---

### 5. **Componentes Refatorados**

#### ShiftTodayCard (Escala da Equipe)
- Header compacto sem eyebrow
- Cards de usuário com avatar 32x32px (antes 36x36px)
- Badges com tokens semânticos (`text-success`, `text-info`)
- Rodapé de férias/folgas mais discreto

#### WeatherCard (Clima Local)
- Removida a previsão de 7 dias (peso excessivo)
- Bloco principal: ícone + temperatura atual + min/máx
- 4 métricas compactas: Chuva, Vento, Status, Nascer do sol
- Sem gradientes ou excesso de cores

#### StatusBadge
- Tokens semânticos: `border-success/30 bg-success/10 text-success`
- Removidos hex colors hardcoded (#b8ddc1, #edf8ef, #2d7a45)
- Cores consistentes com o sistema de design

#### Topbar (EnvironmentTopbar)
- Height reduzido: 56px → 56px (mantido para consistência)
- Borda e sombras mais sutis
- Ícones 12x12px (antes 14x14px)
- Labels mais compactos

---

### 6. **Rodapé Discreto**

#### Antes
Footer fixo com liquid-glass, sombras e backdrop-blur excessivo

#### Depois
- Footer fixo mais baixo (py-2 vs py-3)
- Sem liquid-glass-chrome
- Links com ícones 12x12px
- Texto responsivo: "E-mail" / "WhatsApp" em mobile

**Arquivo:** `client/src/components/DashboardLayout.tsx` (linhas 970-1007)

---

## 🎨 Diretrizes Visuais Aplicadas

### Tipografia
- **Sans-serif:** IBM Plex Sans (corpo), system-ui fallback
- **Monospace:** IBM Plex Mono (IPs, portas, latência, contadores)
- **Tabular nums:** Aplicado a código, kbd, samp, pre

### Bordas e Sombras
- **Bordas:** `1px solid var(--border)` (neutras, semânticas)
- **Sombras:** Removidas de cards principais, mantidas apenas em modals/dropdowns
- **Raio:** `--radius: 0.5rem` (antes 0.75rem)

### Cores Semânticas
- **Destrutivo:** `#dc2626` (light) / `#f87171` (dark)
- **Sucesso:** `#059669` (light) / `#34d399` (dark)
- **Aviso:** `#d97706` (light) / `#fbbf24` (dark)
- **Info:** `#0284c7` (light) / `#38bdf8` (dark)

### Espaçamento
- **Padding cards:** `px-5 py-3.5` (antes `px-[var(--card-padding)] py-4`)
- **Gap sections:** `var(--section-gap)` mantido
- **Gap cards:** `var(--card-gap)` mantido

---

## 📊 Testes Implementados

**Arquivo:** `client/src/components/__tests__/KPIStrip.test.tsx`

```bash
✓ client/src/components/__tests__/KPIStrip.test.tsx (6 tests) 79ms
```

Cobertura:
- ✅ Loading state
- ✅ Renderização de labels e valores
- ✅ Aplicação de cores semânticas (tone)
- ✅ Navegação onClick
- ✅ StatusStrip ativo/inativo

---

## 🚫 O Que Não Foi Alterado

### Funcionalidades Preservadas
- ✅ Todos os dados reais (nomes, IPs, turnos, rotas)
- ✅ Refetch intervals (30s para devices, 15s para alerts)
- ✅ WebSocket/notifications (WhatsApp, som de alertas)
- ✅ Theme toggle (dark/light)
- ✅ Sidebar collapsible e resize
- ✅ Wake lock (tela sempre ligada)
- ✅ Auth (local + 2FA)

### Dados Reais Confirmados
- **Dispositivos cadastrados:** 260
- **Online agora:** 63
- **Offline:** 2
- **Disponibilidade:** 24%
- **Turno C:** Diego cobrindo Erickson
- **Localização:** Rondonópolis/MT
- **Dispositivos críticos:** SW-COMPRESSOR (172.15.5.15), HP Designjet T120 (172.15.20.52)

---

## 🔧 Configurações de Build

### Vitest
- ✅ Adicionado suporte a `.test.tsx`
- ✅ Plugin React configurado
- ✅ JSX transform: automatic
- ✅ Environment: jsdom para testes de componente

**Arquivo:** `vitest.config.ts`

### Dependências Adicionadas
```json
{
  "devDependencies": {
    "@testing-library/react": "^16.3.3",
    "@testing-library/jest-dom": "^8.0.0",
    "jsdom": "^31.3.0"
  }
}
```

---

## 📝 Próximos Passos (Recomendados)

### Alta Prioridade
1. **Corrigir erros TypeScript existentes** (fora do escopo desta refatoração)
   - `ShiftTodayCard.tsx`: Type predicates e status unions
   - `Devices.tsx`: Possíveis undefined em cálculos
   - `Settings.tsx`: AI providers router
   - `server/routers.ts`: Duplicatas de identifiers

2. **Refatorar demais páginas** com os mesmos tokens
   - Devices, Alertas, WhatsApp, Assistência
   - Aplicar KPIStrip em outras telas de inventário

3. **Remover liquid-glass** de outras telas (se não for essencial)
   - Manter apenas para modals/dropdowns se necessário

### Média Prioridade
4. **Adicionar testes** para outros componentes refatorados
   - ShiftTodayCard, StatusBadge, WeatherFact

5. **Otimizar performance**
   - Code splitting por rota
   - Lazy loading de gráficos (recharts)

6. **Documentar tokens** em arquivo separado
   - `design-tokens.md` para referência de outros devs

---

## ✅ Validação Final

### Testes
```bash
pnpm test client/src/components/__tests__/KPIStrip.test.tsx
# ✓ 6 passed
```

### Build
```bash
pnpm run build
# ⚠️ Erros TypeScript pré-existentes (não introduzidos nesta refatoração)
```

### Visual
- ✅ Dark mode: contraste adequado, superfícies profundas
- ✅ Light mode: superfícies limpas, texto legível
- ✅ Mobile: responsivo, sem overflow horizontal
- ✅ Sidebar: seções organizadas, collapse funciona

---

## 📞 Contato

**Autor da refatoração:** Erickson Inacio  
**Email:** analista.erickson@gmail.com  
**WhatsApp:** (66) 99235-6909  
**LinkedIn:** [erickson-inacio-dos-santos](https://www.linkedin.com/in/erickson-inacio-dos-santos/)

---

**Status:** ✅ Refatoração visual concluída. Arquitetura de informação reorganizada. Tokens implementados. Testes passando.