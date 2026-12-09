# Agente Windows do SNMPWatch

O agente usa dois tokens diferentes. O `SNMPWATCH_AGENT_ENROLLMENT_TOKEN` é um segredo temporário de implantação. Ele é usado apenas para localizar a estação no inventário GLPI e gerar um token individual. Depois do enrollment, a estação usa somente o próprio token no heartbeat.

## 1. Configurar o backend

No servidor do SNMPWatch, gere um segredo longo:

```powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

Adicione ao `.env` do backend:

```env
SNMPWATCH_AGENT_ENROLLMENT_TOKEN=COLE_UM_SEGREDO_LONGO_AQUI
```

Reinicie o backend. O segredo não deve ser colocado no frontend, no banco ou em uma tela pública.

A rota de enrollment é:

```text
POST /api/agent/enroll
X-Agent-Enrollment-Token: segredo-de-implantação
{"hostname":"NOME-DA-ESTACAO"}
```

A rota de heartbeat é:

```text
POST /api/agent/heartbeat
Authorization: Bearer TOKEN_INDIVIDUAL_DA_ESTACAO
```

O backend salva somente o hash do token individual no campo `devices.agentTokenHash`. O token em texto puro fica no arquivo local protegido da estação.

## 2. Publicar os scripts no NETLOGON

Crie uma pasta no controlador de domínio:

```text
\\jmlink.corp\\netlogon\\snmpwatch-agent
```

Copie para ela:

```text
SNMPWatchAgent.ps1
Install-SNMPWatchAgent.ps1
```

A conta `Domain Computers` precisa ter permissão de leitura nessa pasta. O instalador deve ser executado como administrador ou como `SYSTEM` pela GPO.

## 3. Criar a GPO

No Group Policy Management, crie:

```text
SNMPWatch - Agente Windows
```

Vincule à OU:

```text
jmlink.corp/JMLINK/ROO/TI/COMPUTADORES
```

Em **Configuração do Computador → Políticas → Configurações do Windows → Scripts → Inicialização**, adicione um script que execute:

```text
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "\\jmlink.corp\\netlogon\\snmpwatch-agent\\Install-SNMPWatchAgent.ps1" -ServerUrl "http://IP-DO-SNMPWATCH:3000" -EnrollmentToken "SEGREDO_DE_IMPLANTACAO" -SourceRoot "\\jmlink.corp\\netlogon\\snmpwatch-agent" -IntervalMinutes 5
```

Para uma implantação permanente, não deixe o segredo exposto em um script acessível a todos os usuários. O ideal é usar uma GPO de inicialização com permissões somente para `Domain Computers` ou criar tokens individuais antecipadamente. Use HTTPS quando o SNMPWatch estiver fora de uma rede de administração confiável.

## 4. O que acontece na estação

O instalador:

1. Copia o agente para `C:\ProgramData\SNMPWatch`.
2. Consulta o enrollment pelo hostname.
3. Recebe um token exclusivo para aquela estação.
4. Salva o `deviceId` e o token em `agent.json`.
5. Cria a tarefa agendada `SNMPWatch Agent` executada como `SYSTEM`.
6. Envia heartbeat a cada cinco minutos e também imediatamente a cada logon do Windows.

O agente coleta CPU, RAM, discos lógicos, sistema operacional, domínio, IP, hostname, fabricante, modelo e número de série. Quando o Windows disponibiliza os dados, também envia uptime, processos, SMART, temperatura de disco, desgaste, BIOS, placa-mãe, módulos de memória, GPU, bateria, TPM, Secure Boot, BitLocker, Defender, Firewall e diagnósticos resumidos.

### Rede, VPN e rede local

O agente classifica as interfaces pelo endereço IPv4, sem depender do nome do adaptador. A faixa fixa da rede local é `172.15.20.0/24`. Qualquer outro IPv4 ativo é tratado como VPN, pois o endereço da VPN pode mudar. A classificação pode ser `VPN`, `REDE_LOCAL`, `VPN + REDE_LOCAL` ou `DESCONHECIDA`.

Também são enviados, quando disponíveis, nome da interface, MAC, IPv4, IPv6, gateway, DNS, estado, velocidade, interface ativa e IP ativo. As métricas principais são `network_connection_type`, `network_vpn_connected`, `network_lan_connected`, `network_active_interface`, `network_active_ip` e `network_gateway`.

Os dados ausentes não são enviados como zero. Um sensor ou recurso não suportado pelo hardware, firmware, edição do Windows ou permissões da conta fica indicado como indisponível na interface.

O agente envia `current_interactive_user` com o usuário atualmente conectado e `last_interactive_user` com o último usuário interativo encontrado no log de segurança do Windows. O heartbeat continua limitado a um snapshot atual. O histórico de CPU, RAM, tráfego, temperatura e diagnósticos ainda requer uma estrutura de retenção separada.

## 5. Validar em uma estação piloto

Antes de aplicar a GPO às 189 estações, use uma OU piloto. Na estação:

```bat
gpupdate /force
schtasks /query /tn "SNMPWatch Agent" /v /fo list
```

Teste também:

```powershell
Get-Content C:\ProgramData\SNMPWatch\agent.json
Get-ScheduledTask -TaskName "SNMPWatch Agent"
Start-ScheduledTask -TaskName "SNMPWatch Agent"
```

No SNMPWatch, abra **Computadores Onno**. Após o primeiro envio, o equipamento deixa de aparecer como `Aguardando agente` e passa a mostrar `Online`, com horário de último contato e métricas coletadas.

## 6. Regras de status

- `Aguardando agente`: ainda não houve heartbeat válido.
- `Online`: houve heartbeat dentro do intervalo esperado.
- `Offline`: o agente já funcionou, mas deixou de enviar heartbeat dentro da janela configurada.

A verificação do SNMPWatch e o heartbeat do agente são eventos diferentes. A mensagem `Última verificação` não prova que o agente Windows se comunicou; a confirmação correta é o campo `Último contato do agente`.
