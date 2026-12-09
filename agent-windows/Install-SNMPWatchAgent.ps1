param(
  [Parameter(Mandatory=$true)] [string]$ServerUrl,
  [Parameter(Mandatory=$true)] [string]$EnrollmentToken,
  [string]$SourceRoot = "\\jmlink.corp\netlogon\snmpwatch-agent",
  [int]$IntervalMinutes = 5
)

$ErrorActionPreference = "Stop"
$InstallRoot = Join-Path $env:ProgramData "SNMPWatch"
New-Item -ItemType Directory -Path $InstallRoot -Force | Out-Null
Copy-Item (Join-Path $SourceRoot "SNMPWatchAgent.ps1") (Join-Path $InstallRoot "SNMPWatchAgent.ps1") -Force

$hostname = $env:COMPUTERNAME
$enroll = Invoke-RestMethod -Method Post -Uri ($ServerUrl.TrimEnd('/') + "/api/agent/enroll") -Headers @{ "X-Agent-Enrollment-Token" = $EnrollmentToken } -ContentType "application/json" -Body (@{ hostname=$hostname } | ConvertTo-Json) -TimeoutSec 20

$config = @{ serverUrl=$ServerUrl; deviceId=$enroll.deviceId; token=$enroll.token; installedAt=(Get-Date).ToUniversalTime().ToString("o") } | ConvertTo-Json
$configPath = Join-Path $InstallRoot "agent.json"
Set-Content -Path $configPath -Value $config -Encoding UTF8

$taskName = "SNMPWatch Agent"
$run = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$InstallRoot\SNMPWatchAgent.ps1`" -Mode Run"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$InstallRoot\SNMPWatchAgent.ps1`" -Mode Run"
$triggerStartup = New-ScheduledTaskTrigger -AtStartup
$triggerRepeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) -RepetitionDuration (New-TimeSpan -Days 3650)
$triggerLogon = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -MultipleInstances Parallel -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($triggerStartup, $triggerRepeat, $triggerLogon) -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Output "SNMPWatch Agent instalado em $env:COMPUTERNAME"
