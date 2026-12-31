# SNMPWatch UI Guide — Guia Rápido para Devs

**Versão:** 1.0  
**Data:** 31/12/2026

---

## 🎨 Sistema de Design Tokens

### Cores Semânticas

Use sempre as variáveis CSS semânticas, nunca hex hardcoded:

```tsx
// ❌ Evite
<div className="text-[#dc2626] bg-[#fee2e2]">Erro</div>

// ✅ Use
<div className="text-destructive bg-destructive/10">Erro</div>
```

#### Tokens Disponíveis

| Token | Uso | Light | Dark |
|-------|-----|-------|------|
| `--primary` | Ações principais, links | #0d9488 | #14b8a6 |
| `--destructive` | Erros, offline, crítico | #dc2626 | #f87171 |
| `--success` | Online, sucesso, ativo | #059669 | #34d399 |
| `--warning` | Atenção, SNMP indisponível | #d97706 | #fbbf24 |
| `--info` | Informação, cobertura | #0284c7 | #38bdf8 |

### Tipografia

```tsx
// Corpo (sans-serif)
<p className="text-sm text-foreground">Texto padrão</p>

// Técnico (monospace) - IPs, portas, latência
<p className="font-mono text-xs text-muted-foreground">172.15.5.15:161</p>

// Números tabulares - contadores, métricas
<p className="tabular-nums">260 dispositivos</p>
```

---

## 🧩 Componentes Base

### Card

```tsx
<Card className="rounded-lg border-border bg-card shadow-sm">
  <CardHeader className="flex-row items-center justify-between border-b border-border px-5 py-3.5">
    <CardTitle className="text-sm font-semibold text-foreground">
      Título do Card
    </CardTitle>
    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
      Ação <ArrowUpRight className="ml-1 h-3 w-3" />
    </Button>
  </CardHeader>
  <CardContent className="p-5">
    {/* Conteúdo */}
  </CardContent>
</Card>
```

### Badge

```tsx
// Sucesso
<Badge className="rounded-md border-success/30 bg-success/10 px-2 py-0.5 text-[11px] text-success">
  Online
</Badge>

// Destrutivo
<Badge className="rounded-md border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">
  Offline
</Badge>

// Aviso
<Badge className="rounded-md border-warning/30 bg-warning/10 px-2 py-0.5 text-[11px] text-warning">
  SNMP indisponível
</Badge>
```

### Botão

```tsx
// Primário
<Button className="h-9 rounded-md bg-primary text-primary-foreground hover:bg-primary/90">
  Salvar
</Button>

// Outline
<Button variant="outline" className="h-9 rounded-md">
  Cancelar
</Button>

// Ghost
<Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
  Ver tudo <ArrowUpRight className="ml-1 h-3 w-3" />
</Button>
```

---

## 📊 KPI Strip

### Uso Básico

```tsx
import { KPIStrip } from "@/components/KPIStrip";

<KPIStrip
  loading={isLoading}
  items={[
    {
      label: "Dispositivos cadastrados",
      value: 260,
      icon: ServerCog,
      onClick: () => setLocation("/dispositivos"),
    },
    {
      label: "Online agora",
      value: 63,
      tone: "success",
      icon: CheckCircle2,
    },
    {
      label: "Offline",
      value: 2,
      tone: summary?.offline ? "destructive" : "default",
      icon: WifiOff,
    },
  ]}
/>
```

### Tone (Cores Semânticas)

```tsx
tone="default"     // Neutro (cinza)
tone="success"     // Verde (#059669 / #34d399)
tone="destructive" // Vermelho (#dc2626 / #f87171)
tone="warning"     // Amarelo (#d97706 / #fbbf24)
tone="info"        // Azul (#0284c7 / #38bdf8)
```

### StatusStrip (Coletor Ativo)

```tsx
import { StatusStrip } from "@/components/KPIStrip";

<StatusStrip
  label="Coletor"
  active={collectorActive}
  value={formatLastContact(latestCheck)}
/>
```

---

## 🎯 Status Badge (Dispositivos)

### Uso

```tsx
import { StatusBadge } from "@/pages/Home"; // ou exporte de um shared

<StatusBadge
  status={device.status}
  snmpUnreachable={isSnmpUnreachable(device, now)}
/>
```

### Estados

| Status | Condição | Badge |
|--------|----------|-------|
| `online` | SNMP respondendo | 🟢 Online (success) |
| `offline` + SNMP OK | Host fora do ar | 🔴 Offline (destructive) |
| `offline` + SNMP down | Host ping OK, SNMP bloqueado | 🟡 SNMP indisponível (warning) |
| `unknown` | Sem coleta | ⚪ Sem coleta (muted) |

---

## 📱 Sidebar Agrupada

### Estrutura

```tsx
const menuSections = [
  {
    title: "Operacional",
    items: [
      { icon: LayoutDashboard, label: "Dashboard", path: "/" },
      { icon: Bell, label: "Alertas", path: "/alertas" },
    ],
  },
  {
    title: "Inventário",
    items: [
      { icon: Boxes, label: "Dispositivos", path: "/dispositivos" },
      // ...
    ],
  },
];
```

### Renderização

```tsx
{menuSections.map(section => (
  <div key={section.title} className="mb-4">
    {!isCollapsed && (
      <p className="mb-1 px-4 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">
        {section.title}
      </p>
    )}
    <SidebarMenu className="px-2">
      {section.items.map(item => (
        <SidebarMenuItem key={item.path}>
          <SidebarMenuButton
            isActive={location === item.path}
            onClick={() => setLocation(item.path)}
            className="mb-0.5 h-9 rounded-md"
          >
            <item.icon className="h-[17px] w-[17px]" />
            <span>{item.label}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  </div>
))}
```

---

## 🌙 Dark Mode

### Toggle

```tsx
import { useTheme } from "@/contexts/ThemeContext";

const { resolvedTheme, toggleTheme } = useTheme();

<button onClick={toggleTheme}>
  {resolvedTheme === "dark" ? <Sun /> : <Moon />}
</button>
```

### Teste de Contraste

```tsx
// ❌ Evite
<div className="text-gray-600 dark:text-gray-400">Texto</div>

// ✅ Use tokens semânticos
<div className="text-muted-foreground">Texto</div>
```

---

## 🚫 O Que Evitar

### ❌ Não Faça

1. **Gradientes em cards**
   ```tsx
   // ❌
   <Card className="bg-gradient-to-br from-blue-500/10 to-purple-500/5">
   ```

2. **Bordas laterais coloridas**
   ```tsx
   // ❌
   <div className="border-l-4 border-l-red-500">
   ```

3. **Hex colors hardcoded**
   ```tsx
   // ❌
   <div className="text-[#dc2626]">Erro</div>
   ```

4. **Eyebrows repetitivos**
   ```tsx
   // ❌
   <p className="font-mono text-[10px] uppercase tracking-[0.18em]">
     TEMPO REAL
   </p>
   ```

5. **Sombras excessivas**
   ```tsx
   // ❌
   <Card className="shadow-2xl shadow-primary/20">
   ```

### ✅ Faça

1. **Bordas neutras e sutis**
   ```tsx
   <Card className="rounded-lg border border-border">
   ```

2. **Cores semânticas**
   ```tsx
   <Badge className="text-destructive bg-destructive/10">
   ```

3. **Hierarquia clara**
   ```tsx
   <p className="text-xs text-muted-foreground">Label</p>
   <p className="text-2xl font-semibold text-foreground">260</p>
   ```

4. **Espaçamento consistente**
   ```tsx
   <div className="px-5 py-3.5"> {/* padrão */}
   ```

---

## 🧪 Testes

### Rodar Todos os Testes

```bash
pnpm test
```

### Rodar Teste Específico

```bash
pnpm test client/src/components/__tests__/KPIStrip.test.tsx
```

### Estrutura de Teste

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

  it("handles onClick", () => {
    const handleClick = vi.fn();
    render(<MeuComponente onClick={handleClick} />);
    
    screen.getByRole("button").click();
    
    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});
```

---

## 📦 Imports Comuns

```tsx
// Components
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

// Icons
import { Activity, AlertTriangle, CheckCircle2 } from "lucide-react";

// Utils
import { cn } from "@/lib/utils";
import { useLocation } from "wouter";

// Hooks
import { useNowTick } from "@/hooks/useNowTick";
import { useAuth } from "@/_core/hooks/useAuth";

// tRPC
import { trpc } from "@/lib/trpc";
```

---

## 🎨 Exemplos Práticos

### Card de Métrica

```tsx
<div className="flex w-full flex-col items-start rounded-lg border border-border bg-card px-4 py-3">
  <p className="text-xs font-medium leading-none text-muted-foreground">
    Dispositivos
  </p>
  <p className="mt-2 text-2xl font-semibold leading-none tracking-tight text-foreground">
    260
  </p>
  <p className="mt-1.5 truncate text-xs leading-none text-muted-foreground">
    Total no inventário
  </p>
</div>
```

### Lista de Ocorrências

```tsx
<div className="divide-y divide-border">
  {items.map(item => (
    <button
      key={item.id}
      onClick={() => handleClick(item)}
      className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-accent/30"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-destructive/10">
          <AlertTriangle className="h-4 w-4 text-destructive" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">
            {item.name}
          </p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
            {item.ip} · fora do ar há 3h 25min
          </p>
        </div>
      </div>
      <StatusBadge status={item.status} />
    </button>
  ))}
</div>
```

### Empty State

```tsx
<div className="flex h-full min-h-[140px] items-center justify-center px-5 py-8 text-sm text-muted-foreground">
  <CheckCircle2 className="mr-2 h-4 w-4 text-success" />
  <span>Nenhum equipamento requer atenção neste momento.</span>
</div>
```

---

## 🔗 Links Úteis

- **Documentação completa:** `REFACTORING-UI-SUMMARY.md`
- **Tokens CSS:** `client/src/index.css`
- **Exemplo de uso:** `client/src/pages/Home.tsx`
- **Testes:** `client/src/components/__tests__/`

---

## 💬 Dúvidas?

**Contato:** Erickson Inacio  
**Email:** analista.erickson@gmail.com  
**WhatsApp:** (66) 99235-6909