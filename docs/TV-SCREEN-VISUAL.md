# TV Screen — Tema Escuro Fixo (Guia Visual)

**Como fica a tela de TV com tema escuro fixo**

---

## 🎨 O Que Você Vai Ver

### Tela `/tv` — Sempre Escura

```
┌─────────────────────────────────────────────────────────┐
│  ┌───┐  SNMPWatch                          [●] Conectado│  ← Header
│  │ ⚡│  Monitoramento de infraestrutura · ao vivo       │
│  └───┘                                                  │
├─────────────────────────────────────────────────────────┤
│                                                         │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐│
│  │    260   │  │    63    │  │    2     │  │   24%    ││  ← Métricas
│  │Dispositivos│ │  Online  │  │ Offline  │  │  Disp.  ││
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘│
│                                                         │
├─────────────────────────────────────────────────────────┤
│  Alertas Críticos                          [3] Ativos   │
│  ┌─────────────────────────────────────────────────────┐│
│  │ 🔴 SW-COMPRESSOR · 172.15.5.15 · fora do ar há 3h  ││
│  │ 🔴 HP Designjet T120 · 172.15.20.52 · fora do ar...││
│  │ 🔴 SW-PATIO-NORTE · 172.15.10.5 · fora do ar há... ││
│  └─────────────────────────────────────────────────────┘│
├─────────────────────────────────────────────────────────┤
│  Escala da Equipe · Turno C                             │
│  ┌─────────────────────────────────────────────────────┐│
│  │ 👤 Diego (Agora) · 👤 Erickson (Folga)              ││
│  └─────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────┘
```

---

## 🎨 Características Visuais

### Background
- **Gradiente radial:** De azul escuro (#0b1a2b) para preto (#020617)
- **Sempre escuro:** Independentemente do tema do usuário

### Texto
- **Principal:** slate-100 (branco claro)
- **Secundário:** slate-400 (cinza)
- **Contraste:** Excelente (WCAG AAA)

### Cores de Acento
- **Emerald:** Sucesso, online
- **Red:** Crítico, erro
- **Amber:** Aviso, atenção
- **Sky:** Informação

---

## 🌙 vs ☀️ Comparação

### Antes (Tema Claro)
```
┌─────────────────────────────────────────────────────────┐
│  Fundo claro (#fafaf9)                                  │
│  Texto escuro (#1c1917)                                 │
│  Contraste: Bom                                         │
│  ❌ Menos ideal para TVs                                │
└─────────────────────────────────────────────────────────┘
```

### Depois (Sempre Escuro)
```
┌─────────────────────────────────────────────────────────┐
│  Gradiente radial escuro                                │
│  (#0b1a2b → #020617)                                    │
│  Texto claro (slate-100)                                │
│  Contraste: Excelente                                   │
│  ✅ Perfeito para TVs                                   │
└─────────────────────────────────────────────────────────┘
```

---

## 📱 Elementos da Tela

### 1. Header
```
┌─────────────────────────────────────────────────────────┐
│  [Logo]  SNMPWatch                    [●] Conectado     │
│          Monitoramento de infraestrutura · ao vivo      │
└─────────────────────────────────────────────────────────┘
```

- **Fundo:** Gradiente escuro
- **Texto:** slate-100 (claro)
- **Status:** Badge verde (conectado) ou vermelho (erro)

### 2. Métricas
```
┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐
│    260   │  │    63    │  │    2     │  │   24%    │
│Dispositivos│ │  Online  │  │ Offline  │  │  Disp.  │
└──────────┘  └──────────┘  └──────────┘  └──────────┘
```

- **Fundo:** Gradiente com transparência
- **Borda:** Colorida conforme o status
- **Texto:** Branco (valor) e cinza (label)

### 3. Alertas
```
┌─────────────────────────────────────────────────────────┐
│ 🔴 SW-COMPRESSOR · 172.15.5.15 · fora do ar há 3h      │
│ 🔴 HP Designjet T120 · 172.15.20.52 · fora do ar...    │
└─────────────────────────────────────────────────────────┘
```

- **Fundo:** Vermelho com transparência
- **Borda:** Vermelha
- **Ícone:** Alert triangle vermelho

### 4. Escala da Equipe
```
┌─────────────────────────────────────────────────────────┐
│ 👤 Diego (Agora) · 👤 Erickson (Folga)                  │
└─────────────────────────────────────────────────────────┘
```

- **Fundo:** Gradiente escuro
- **Avatar:** Círculo com iniciais
- **Badge:** Colorido conforme status

---

## 🎯 Comportamento

### Ao Entrar em `/tv`
```
1. useEffect executa
2. Adiciona classe "dark" ao <html>
3. Tela fica escura
4. color-scheme: dark ativado
```

### Ao Sair de `/tv`
```
1. Cleanup do useEffect executa
2. Remove classe "dark" do <html>
3. Tela volta ao tema preferido do usuário
4. color-scheme restaurado
```

### Outras Páginas
```
1. Não são afetadas
2. Seguem o tema preferido do usuário
3. Dashboard, Alertas, etc. funcionam normalmente
```

---

## 🎨 Exemplo de Cores

### Background
```css
background: radial-gradient(
  ellipse at top,
  #0b1a2b 0%,
  #020617 55%
);
```

### Texto
```css
/* Principal */
color: #f1f5f9; /* slate-100 */

/* Secundário */
color: #94a3b8; /* slate-400 */
```

### Acentos
```css
/* Sucesso */
color: #34d399; /* emerald-400 */

/* Erro */
color: #f87171; /* red-400 */

/* Aviso */
color: #fbbf24; /* amber-400 */

/* Informação */
color: #38bdf8; /* sky-400 */
```

---

## 📊 Tabela de Cores

| Elemento | Cor | Código |
|----------|-----|--------|
| **Background** | Azul escuro | #0b1a2b → #020617 |
| **Texto principal** | Branco claro | slate-100 |
| **Texto secundário** | Cinza | slate-400 |
| **Sucesso** | Verde | emerald-400 |
| **Erro** | Vermelho | red-400 |
| **Aviso** | Amarelo | amber-400 |
| **Info** | Azul | sky-400 |

---

## 🚀 Como Testar

### 1. Acessar a Tela
```
http://localhost:3000/tv
```

### 2. Verificar
- ✅ Fundo escuro
- ✅ Texto claro
- ✅ Alto contraste
- ✅ Cores vibrantes

### 3. Testar com Diferentes Temas
1. Configure tema "Claro" → Acesse `/tv` → ✅ Tela escura
2. Configure tema "Escuro" → Acesse `/tv` → ✅ Tela escura
3. Configure tema "System" → Acesse `/tv` → ✅ Tela escura

### 4. Testar Sair da Tela
1. Acesse `/tv`
2. Volte para `/` (dashboard)
3. ✅ Tema volta ao preferido do usuário

---

## 💡 Dicas Visuais

### Para TVs
1. **Tela cheia:** Pressione F11
2. **Brilho:** Ajuste para 50-70%
3. **Contraste:** Ajuste para 80-100%
4. **Sleep:** Desative screensaver

### Para Monitores
1. **Posição:** Monitor secundário
2. **Zoom:** Ajuste com Ctrl + ou Ctrl -
3. **Brilho:** Similar ao da TV

### Para Painéis
1. **Múltiplos monitores:** Todos escuros
2. **Sincronização:** Mesmo brilho em todos
3. **Fonte:** Grande para legibilidade

---

## 🎯 Casos de Uso Visuais

### 1. TV de Monitoramento (NOC)
```
┌─────────────────────────────────────────────────────────┐
│  Tela grande na parede                                  │
│  Sempre escura                                          │
│  Alto contraste                                         │
│  Legível de longe                                       │
└─────────────────────────────────────────────────────────┘
```

### 2. Monitor de Escritório
```
┌─────────────────────────────────────────────────────────┐
│  Monitor secundário                                     │
│  Tema escuro para menos fadiga                          │
│  Ideal para uso prolongado                              │
└─────────────────────────────────────────────────────────┘
```

### 3. Painel de Parede
```
┌─────────────────────────────────────────────────────────┐
│  Múltiplos monitores                                    │
│  Visual consistente                                     │
│  Profissional                                           │
└─────────────────────────────────────────────────────────┘
```

### 4. Visualização em Grupo
```
┌─────────────────────────────────────────────────────────┐
│  Equipe olhando junto                                   │
│  Contraste bom para todos                               │
│  Sem problemas de legibilidade                          │
└─────────────────────────────────────────────────────────┘
```

---

## 🎨 Paleta de Cores

### Background
- **#0b1a2b** — Azul escuro (topo)
- **#020617** — Preto (base)

### Texto
- **#f1f5f9** — slate-100 (principal)
- **#94a3b8** — slate-400 (secundário)

### Acentos
- **#34d399** — emerald-400 (sucesso)
- **#f87171** — red-400 (erro)
- **#fbbf24** — amber-400 (aviso)
- **#38bdf8** — sky-400 (info)

---

## ✅ Checklist Visual

- [x] Fundo escuro gradiente
- [x] Texto claro e legível
- [x] Alto contraste
- [x] Cores vibrantes
- [x] Bordas sutis
- [x] Sombras suaves
- [x] Ícones coloridos
- [x] Badges visíveis

---

## 📚 Documentação Relacionada

- **TV-SCREEN-TEMA-ESCURO.md** — Documentação técnica
- **TV-SCREEN-GUIDE.md** — Guia de uso
- **TV-SCREEN-RESUMO.md** — Resumo executivo
- **RESUMO-FINAL-TV-SCREEN.md** — Resumo final

---

**Versão:** 1.0  
**Data:** 31/12/2026  
**Status:** ✅ Pronto para uso