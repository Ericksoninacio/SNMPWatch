# ✅ Sistema de Backup de Switches - Implementado

## 📋 Resumo

Sistema de backup automático e manual da configuração dos switches via SSH, com agendamento configurável.

## 🎯 Funcionalidades

### 1. Backup Manual
- Botão "Backup" na lista de dispositivos (apenas para tipo "network"/Switch)
- Realiza backup imediato da configuração via SSH

### 2. Backup Automático
- Agendador que verifica a cada 5 minutos
- Executa backup automaticamente conforme intervalo configurado
- Suporta intervalos de 30 minutos até 7 dias

### 3. Estrutura de Pastas
```
backup/
├── SW-COMPRESSOR/
│   ├── backup_2026-12-29_10-30-00.cfg
│   ├── backup_2026-12-29_11-30-00.cfg
│   └── ...
├── SWITCH-CORE/
│   └── backup_2026-12-29_10-30-00.cfg
└── ...
```

## 🔧 Configuração

### Migração do Banco de Dados
✅ **Já executada** - Colunas adicionadas na tabela `devices`:
- `sshUsername` - Usuário SSH
- `sshPasswordEncrypted` - Senha SSH (cifrada)
- `backupIntervalMinutes` - Intervalo em minutos (0 = desabilitado)
- `lastBackupAt` - Timestamp do último backup
- `lastBackupPath` - Caminho do último arquivo de backup

### Credenciais SSH
Para cada switch, configure:
1. Clique no botão "Backup" na lista de dispositivos
2. Preencha usuário e senha SSH
3. Configure o intervalo de backup desejado
4. Clique em "Backup Agora" para testar

## 📁 Arquivos Criados

### Backend
- `server/backup.ts` - Serviço de backup
- `server/backupScheduler.ts` - Agendador de backups
- `server/routers.ts` - Rotas da API (deviceBackup)

### Frontend
- `client/src/components/DeviceBackupManager.tsx` - Componente de gerenciamento
- `client/src/pages/Devices.tsx` - Integrado com botão de backup

### Scripts
- `scripts/add-backup-columns.ts` - Migração do banco de dados

## 🚀 Como Usar

### 1. Reiniciar o Servidor
```bash
# Pare o servidor atual (Ctrl+C)
# Inicie novamente
pnpm dev
```

### 2. Configurar um Switch
1. Acesse http://localhost:3000/rede
2. Encontre o switch que deseja fazer backup
3. Clique no botão "Backup"
4. Configure as credenciais SSH:
   - Usuário: `admin` (ou outro usuário com permissão)
   - Senha: `sw@jmlink123` (ou outra senha)
5. Clique em "Salvar"

### 3. Configurar Backup Automático
1. No mesmo diálogo, clique em "Intervalo"
2. Escolha o intervalo desejado:
   - 30 minutos
   - 1 hora
   - 2 horas
   - 6 horas
   - 12 horas
   - 24 horas
   - 7 dias
3. Clique em "Salvar"

### 4. Fazer Backup Manual
1. Clique no botão "Backup"
2. Clique em "Backup Agora"
3. Aguarde a confirmação

## 🔍 Verificação

### Verificar se as Colunas Foram Adicionadas
```bash
npx tsx scripts/add-backup-columns.ts
```

### Verificar Logs do Servidor
O servidor deve mostrar:
```
🚀 Iniciando agendador de backups...
✅ Agendador de backups iniciado (verificação a cada 5 minutos)
```

### Verificar Arquivos de Backup
```bash
# Lista os arquivos de backup
ls -la backup/

# Lista os backups de um switch específico
ls -la backup/SW-COMPRESSOR/
```

## 📊 API - Rotas Disponíveis

### `deviceBackup.setCredentials`
Configura as credenciais SSH de um dispositivo
```typescript
{
  deviceId: number;
  username: string;
  password: string;
}
```

### `deviceBackup.setInterval`
Define o intervalo de backup
```typescript
{
  deviceId: number;
  intervalMinutes: number; // 0 = desabilitado
}
```

### `deviceBackup.backupNow`
Realiza backup imediato
```typescript
{
  deviceId: number;
}
```

### `deviceBackup.list`
Lista dispositivos com backup habilitado

### `deviceBackup.getConfig`
Retorna a configuração de backup de um dispositivo

## 🔒 Segurança

- ✅ Senhas SSH são cifradas antes de salvar no banco
- ✅ Apenas administradores podem configurar credenciais
- ✅ Backups são salvos localmente no servidor
- ✅ Conexão SSH usa timeout de 15 segundos

## ⚙️ Configuração do Agendador

O agendador roda automaticamente quando o servidor inicia. Para iniciar manualmente:

```typescript
import { startBackupScheduler } from "./server/backupScheduler";

// No arquivo principal do servidor
startBackupScheduler();
```

## 🐛 Troubleshooting

### Erro: "no such column: sshUsername"
**Solução**: Execute a migração
```bash
npx tsx scripts/add-backup-columns.ts
```

### Erro: "Credenciais SSH não configuradas"
**Solução**: Configure as credenciais SSH primeiro

### Erro: "Timeout ao conectar via SSH"
**Solução**: 
- Verifique se o SSH está habilitado no switch
- Verifique se o IP e porta estão corretos
- Verifique se há firewall bloqueando

### Backup não está sendo feito automaticamente
**Solução**:
- Verifique se o intervalo está configurado (> 0)
- Verifique os logs do servidor
- Verifique se as credenciais SSH estão corretas

## 📝 Notas

- O backup é feito executando `show running-config` via SSH
- O arquivo de backup tem o formato: `backup_YYYY-MM-DD_HH-MM-SS.cfg`
- Cada switch tem sua própria pasta na pasta `backup/`
- O agendador verifica a cada 5 minutos se algum switch precisa de backup

## ✅ Status

- ✅ Banco de dados migrado
- ✅ Backend implementado
- ✅ Frontend implementado
- ✅ Agendador criado
- ✅ Documentação completa

**Sistema pronto para uso!** 🎉
