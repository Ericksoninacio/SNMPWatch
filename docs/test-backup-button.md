# Teste do Botão de Backup

## Como Encontrar o Botão de Backup

1. **Acesse a página de dispositivos**: http://localhost:3000/rede
2. **Procure por um switch** (dispositivo do tipo "network")
3. **Clique no botão "Backup"** que deve aparecer na coluna de ações

## Onde o Botão Deve Aparecer

O botão "Backup" deve aparecer:
- Na lista de dispositivos, na coluna de ações
- Ao lado dos botões "Diagnóstico", "Copiar", "Atualizar", "Editar" e "Excluir"
- Apenas para dispositivos do tipo "network" (Switch)

## Se o Botão Não Aparecer

### Possíveis Causas:

1. **Você não está logado**
   - Faça login primeiro

2. **O dispositivo não é do tipo "network"**
   - Verifique se o dispositivo é um switch (tipo "network")
   - O botão só aparece para switches

3. **O servidor não foi reiniciado após as mudanças**
   - Reinicie o servidor: `pnpm dev`

4. **Cache do navegador**
   - Limpe o cache: Ctrl+Shift+R ou Ctrl+F5

5. **Erro no console do navegador**
   - Abra o console (F12) e verifique se há erros

## Estrutura do Botão

O botão deve aparecer assim:

```
[Diagnóstico] [Backup] [Copiar] [Atualizar] [Editar] [Excluir]
```

## Teste Manual

Se o botão ainda não aparecer, você pode testar a funcionalidade diretamente via API:

```bash
# Verificar se o servidor está rodando
curl http://localhost:3000/api/health

# Listar dispositivos com backup habilitado
# (isso será feito através da interface web)
```

## Próximos Passos

1. Verifique se você está logado
2. Verifique se o dispositivo é um switch (tipo "network")
3. Limpe o cache do navegador
4. Recarregue a página
5. Verifique o console do navegador (F12) para erros
