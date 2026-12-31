# Liquid Glass — Guia Rápido de Uso

**Versão:** 1.0  
**Data:** 31/12/2026

---

## 🎯 O Que é Liquid Glass?

Efeito de vidro iOS-faithful que combina:
- **Backdrop blur** (desfoque do fundo)
- **Saturação** (cores mais vivas)
- **Brilho** (elementos mais luminosos)
- **Rim lighting** (luz nas bordas)
- **Specular highlights** (reflexos de luz)
- **Ambient glow** (brilho ambiente)

---

## 🚀 Como Usar

### 1. Cards (Automático)

Cards já têm o efeito automaticamente:

```tsx
<Card className="rounded-lg border border-border bg-card shadow-sm">
  <CardHeader>
    <CardTitle>Título</CardTitle>
  </CardHeader>
  <CardContent>
    Conteúdo
  </CardContent>
</Card>
```

### 2. Overlays (Automático)

Dialogs, Popovers, Dropdowns têm o efeito automaticamente:

```tsx
<Dialog>
  <DialogContent>
    {/* Efeito automático */}
  </DialogContent>
</Dialog>
```

### 3. Elementos Customizados

Para aplicar em outros elementos:

```tsx
<div className="liquid-glass-surface rounded-lg p-6">
  Seu conteúdo aqui
</div>
```

### 4. Chrome (Topbar, Header)

Já tem o efeito aplicado via classe `.liquid-glass-chrome`:

```tsx
<div className="liquid-glass-chrome">
  Topbar ou Header
</div>
```

---

## 🎨 Controlar Intensidade

### Globalmente

Ajuste a variável `--glass-level` (0 a 1):

```css
:root {
  --glass-level: 0.45; /* Padrão */
}
```

- **0** = Sem efeito
- **0.3** = Sutil
- **0.45** = Moderado (padrão)
- **0.7** = Intenso
- **1** = Máximo

### Por Elemento

```css
/* Cards mais transparentes */
[data-slot="card"] {
  --glass-level: 0.3;
}

/* Overlays mais opacos */
[data-slot="dialog-content"] {
  --glass-level: 0.6;
}
```

### Via JavaScript

```tsx
<html data-liquid-glass="on" style={{ '--glass-level': '0.7' }}>
```

---

## 🌙 Dark Mode

O efeito funciona automaticamente em Dark Mode com ajustes automáticos:
- Cores de luz mais vibrantes
- Sombras mais profundas
- Rim lighting mais intenso

Não precisa fazer nada diferente!

---

## ♿ Acessibilidade

O efeito respeita a preferência do usuário:

```css
@media (prefers-reduced-transparency: reduce) {
  /* Remove todos os efeitos de vidro */
  /* Usa cores sólidas */
}
```

**Não precisa fazer nada** — funciona automaticamente!

---

## 🔧 Desativar o Efeito

### Globalmente

```html
<html data-liquid-glass="off">
```

### Por Elemento

```css
.no-glass {
  backdrop-filter: none !important;
  background-color: var(--card) !important;
}
```

```tsx
<div className="no-glass">
  Sem efeito de vidro
</div>
```

---

## 📊 Tokens Disponíveis

```css
--glass-level: 0.45;
--glass-blur: calc(var(--glass-level) * 24px);
--glass-saturate: calc(1 + var(--glass-level) * 0.75);
--glass-card-opacity: calc(100% - var(--glass-level) * 38%);
--glass-chrome-opacity: calc(100% - var(--glass-level) * 44%);
--glass-overlay-opacity: calc(100% - var(--glass-level) * 26%);
--glass-ambient-opacity: calc(var(--glass-level) * 0.34);
--glass-rim-alpha: calc(var(--glass-level) * 68%);
--glass-edge-alpha: calc(var(--glass-level) * 22%);
--glass-shadow-alpha: calc(var(--glass-level) * 14%);
--glass-refraction: calc(var(--glass-level) * 1.5px);
```

**Não precisa alterar** — todas são calculadas automaticamente a partir de `--glass-level`.

---

## 🎯 Exemplos Práticos

### Card Simples

```tsx
<Card className="rounded-lg border border-border bg-card shadow-sm">
  <CardHeader>
    <CardTitle>Dispositivos</CardTitle>
  </CardHeader>
  <CardContent>
    <p className="text-2xl font-semibold">260</p>
  </CardContent>
</Card>
```

### Surface Customizada

```tsx
<div className="liquid-glass-surface rounded-lg p-6">
  <h2 className="text-lg font-semibold">Título</h2>
  <p className="mt-2 text-sm text-muted-foreground">
    Conteúdo com efeito de vidro
  </p>
</div>
```

### Badge com Glass

```tsx
<Badge className="rounded-md border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">
  Offline
</Badge>
```

---

## 🐛 Troubleshooting

### Efeito Não Aparece

1. Verifique se `data-liquid-glass="on"` está no `<html>`
2. Verifique se `--glass-level` > 0
3. Verifique se o navegador suporta `backdrop-filter`

### Efeito Muito Forte

Reduza `--glass-level`:

```css
:root {
  --glass-level: 0.3;
}
```

### Efeito Muito Fraco

Aumente `--glass-level`:

```css
:root {
  --glass-level: 0.7;
}
```

### Performance Ruim

Reduza a intensidade ou desative em elementos específicos:

```css
.no-glass {
  backdrop-filter: none !important;
}
```

---

## 📚 Documentação Completa

Para mais detalhes, veja:
- [LIQUID-GLASS-IOS.md](./LIQUID-GLASS-IOS.md) — Documentação técnica completa
- [UI-GUIDE.md](./UI-GUIDE.md) — Guia de estilo geral

---

## 🎨 Dicas de Design

### ✅ Faça

- Use em cards principais
- Use em overlays (dialogs, popovers)
- Use em topbar e header
- Ajuste intensidade conforme o contexto

### ❌ Não Faça

- Use em elementos muito pequenos
- Use em texto longo (dificulta leitura)
- Use intensidade máxima em tudo
- Esqueça a acessibilidade

---

## 🔗 Links Úteis

- **Documentação Técnica:** [LIQUID-GLASS-IOS.md](./LIQUID-GLASS-IOS.md)
- **Guia de Estilo:** [UI-GUIDE.md](./UI-GUIDE.md)
- **Exemplos Visuais:** `client/src/pages/UIExamples.tsx`

---

**Versão:** 1.0  
**Última atualização:** 31/12/2026