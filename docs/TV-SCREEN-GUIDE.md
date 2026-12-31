# TV Screen — Guia Rápido

**Tema Escuro Fixo para Monitoramento em TVs**

---

## 🎯 O Que é?

A tela `/tv` agora usa **sempre tema escuro**, independentemente da preferência do usuário. Ideal para:
- TVs de monitoramento
- Monitores grandes
- Painéis de parede
- Visualização em grupo

---

## 🚀 Como Usar

### 1. Acessar a Tela

```
http://localhost:3000/tv
```

### 2. Resultado

A tela sempre será escura, com:
- ✅ Fundo gradiente escuro
- ✅ Texto claro e legível
- ✅ Alto contraste
- ✅ Cores vibrantes

---

## 🎨 Características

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
- **Cyan:** Férias
- **Violet:** Home office

---

## 📱 Comportamento

### Ao Entrar em `/tv`
```
Tema escuro ativado automaticamente
```

### Ao Sair de `/tv`
```
Tema volta ao preferido do usuário
```

### Outras Páginas
```
Seguem o tema preferido do usuário
```

---

## ✅ Vantagens

### 1. **Contraste Consistente**
- Sempre alto contraste
- Legível de longe
- Perfeito para TVs

### 2. **Menos Fadiga Visual**
- Tema escuro reduz cansaço
- Ideal para uso prolongado
- Melhor para monitoramento contínuo

### 3. **Sem Configuração**
- Funciona automaticamente
- Não precisa configurar nada
- Experiência consistente

### 4. **Não Afeta Outras Páginas**
- Dashboard segue o tema do usuário
- Alertas seguem o tema do usuário
- Apenas `/tv` é forçada

---

## 🔧 Detalhes Técnicos

### Código
```tsx
useEffect(() => {
  document.documentElement.classList.add("dark");
  document.documentElement.style.colorScheme = "dark";
  return () => {
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "";
  };
}, []);
```

### O Que Faz
1. Adiciona classe `dark` ao `<html>`
2. Define `color-scheme: dark`
3. Remove quando sai da tela

---

## 🎯 Casos de Uso

### 1. TV de Monitoramento
```
Tela grande na parede do NOC
Sempre escura, alto contraste
```

### 2. Monitor de Escritório
```
Monitor secundário
Tema escuro para menos fadiga
```

### 3. Painel de Parede
```
Múltiplos monitores
Visual consistente
```

### 4. Visualização em Grupo
```
Equipe olhando junto
Contraste bom para todos
```

---

## 📊 Comparação

### Antes
| Tema do Usuário | Tela /tv |
|-----------------|----------|
| Claro | Clara ❌ |
| Escuro | Escura ✅ |
| System | Varia ❌ |

### Depois
| Tema do Usuário | Tela /tv |
|-----------------|----------|
| Claro | Escura ✅ |
| Escuro | Escura ✅ |
| System | Escura ✅ |

---

## 🧪 Como Testar

### Teste 1: Tema Claro
1. Vá em Configurações
2. Selecione tema "Claro"
3. Acesse `/tv`
4. ✅ Tela deve estar escura

### Teste 2: Tema Escuro
1. Vá em Configurações
2. Selecione tema "Escuro"
3. Acesse `/tv`
4. ✅ Tela deve continuar escura

### Teste 3: Tema do Sistema
1. Vá em Configurações
2. Selecione tema "System"
3. Acesse `/tv`
4. ✅ Tela deve estar escura

### Teste 4: Sair da Tela
1. Acesse `/tv`
2. Volte para `/` (dashboard)
3. ✅ Tema deve voltar ao preferido do usuário

---

## 🎨 Exemplo Visual

### Layout da Tela
```
┌─────────────────────────────────────────┐
│  SNMPWatch · Monitoramento ao vivo      │  ← Header
├─────────────────────────────────────────┤
│  ┌──────┐  ┌──────┐  ┌──────┐  ┌──────┐ │
│  │  260 │  │   63 │  │    2 │  │  24% │ │  ← Métricas
│  │ Total│  │Online│  │Offline│ │Disp.│ │
│  └──────┘  └──────┘  └──────┘  └──────┘ │
├─────────────────────────────────────────┤
│  Alertas Críticos                       │
│  ┌─────────────────────────────────────┐│
│  │ 🔴 SW-COMPRESSOR · 172.15.5.15      ││
│  │ 🔴 HP Designjet T120 · 172.15.20.52 ││
│  └─────────────────────────────────────┘│
├─────────────────────────────────────────┤
│  Escala da Equipe · Turno C             │
│  ┌─────────────────────────────────────┐│
│  │ Diego (agora) · Erickson (folga)    ││
│  └─────────────────────────────────────┘│
└─────────────────────────────────────────┘
```

---

## 🔗 Links Úteis

- **Documentação Completa:** [TV-SCREEN-TEMA-ESCURO.md](./TV-SCREEN-TEMA-ESCURO.md)
- **Código Fonte:** `client/src/pages/TvScreen.tsx`
- **Rota:** `/tv`

---

## 💡 Dicas

### Para TVs
1. Use em tela cheia (F11)
2. Ajuste o brilho do monitor
3. Desative sleep/screensaver
4. Use fonte grande se necessário

### Para Monitores
1. Posicione como monitor secundário
2. Use tema escuro do sistema para consistência
3. Ajuste o zoom se necessário (Ctrl +)

### Para Painéis
1. múltiplos monitores podem usar a mesma tela
2. Sincronize o brilho entre monitores
3. Use fontes grandes para legibilidade

---

## 🐛 Troubleshooting

### Tela Não Está Escura
1. Limpe o cache do navegador (Ctrl+Shift+R)
2. Verifique se o JavaScript está habilitado
3. Verifique o console por erros

### Tema Não Volta ao Sair
1. Recarregue a página
2. Verifique se há erros no console
3. Limpe o localStorage

### Contraste Ruim
1. Ajuste o brilho do monitor
2. Ajuste o contraste do monitor
3. Verifique a iluminação ambiente

---

## 📚 Documentação Relacionada

- **UI-GUIDE.md** — Guia de estilo geral
- **LIQUID-GLASS-GUIDE.md** — Guia do efeito de vidro
- **TV-SCREEN-TEMA-ESCURO.md** — Documentação técnica completa

---

## ✅ Checklist

- [x] Tela `/tv` sempre escura
- [x] Não afeta outras páginas
- [x] Contraste alto
- [x] Legível de longe
- [x] Performance otimizada
- [x] Documentação completa

---

**Versão:** 1.0  
**Data:** 31/12/2026  
**Status:** ✅ Pronto para uso