param(
  [ValidateSet("Run")]
  [string]$Mode = "Run"
)

$ErrorActionPreference = "Stop"
$ConfigPath = Join-Path $env:ProgramData "SNMPWatch\agent.json"
$config = Get-Content $ConfigPath -Raw | ConvertFrom-Json

function Get-LocalIPv4 {
  try {
    $ip = Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "IPEnabled=True" |
      ForEach-Object { $_.IPAddress } |
      Where-Object { $_ -match '^(?!127\.)(\d{1,3}\.){3}\d{1,3}$' } |
      Select-Object -First 1
    return [string]$ip
  } catch { return "" }
}

function Add-Metric($list, $category, $key, $label, $number, $unit) {
  if ($null -ne $number -and $number -is [double] -and -not [double]::IsNaN($number) -and -not [double]::IsInfinity($number)) {
    $list.Add(@{ category=$category; metricKey=$key; label=$label; valueNumeric=[double]$number; valueText=$null; unit=$unit })
  }
}

function Add-TextMetric($list, $category, $key, $label, $text) {
  if ($null -ne $text -and ([string]$text).Trim().Length -gt 0) {
    $list.Add(@{ category=$category; metricKey=$key; label=$label; valueNumeric=$null; valueText=[string]$text; unit=$null })
  }
}

$hostname = $env:COMPUTERNAME
$os = Get-CimInstance Win32_OperatingSystem
$computer = Get-CimInstance Win32_ComputerSystem
$processors = @(Get-CimInstance Win32_Processor)
$metrics = [System.Collections.Generic.List[object]]::new()

# Processador e memória
$cpuLoad = ($processors | Measure-Object -Property LoadPercentage -Average).Average
Add-Metric $metrics "cpu" "cpu_usage_percent" "Uso do processador" ([double]$cpuLoad) "%"
Add-TextMetric $metrics "cpu" "cpu_name" "Processador" ([string]$processors[0].Name)
Add-Metric $metrics "cpu" "cpu_cores" "Núcleos" ([double]($processors | Measure-Object -Property NumberOfCores -Sum).Sum) "núcleos"
Add-Metric $metrics "cpu" "cpu_logical_processors" "Processadores lógicos" ([double]($processors | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum) "threads"
Add-Metric $metrics "memory" "memory_used_percent" "Memória utilizada" ([double](100 - (($os.FreePhysicalMemory / $os.TotalVisibleMemorySize) * 100)) ) "%"
Add-Metric $metrics "memory" "memory_total_gb" "Memória total" ([double]($os.TotalVisibleMemorySize / 1MB)) "GB"
Add-Metric $metrics "memory" "memory_available_gb" "Memória disponível" ([double]($os.FreePhysicalMemory / 1MB)) "GB"

# Discos lógicos
Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
  $drive = $_.DeviceID.TrimEnd(':')
  $used = if ($_.Size) { (($_.Size - $_.FreeSpace) / $_.Size) * 100 } else { $null }
  Add-Metric $metrics "disk" ("disk_{0}_used_percent" -f $drive) ("Uso do disco {0}" -f $_.DeviceID) ([double]$used) "%"
  Add-Metric $metrics "disk" ("disk_{0}_free_gb" -f $drive) ("Espaço livre {0}" -f $_.DeviceID) ([double]($_.FreeSpace / 1GB)) "GB"
  Add-Metric $metrics "disk" ("disk_{0}_total_gb" -f $drive) ("Capacidade {0}" -f $_.DeviceID) ([double]($_.Size / 1GB)) "GB"
}

# Uptime e processos
try {
  $lastBoot = [System.Management.ManagementDateTimeConverter]::ToDateTime($os.LastBootUpTime)
  $uptimeSeconds = ((Get-Date) - $lastBoot).TotalSeconds
  Add-Metric $metrics "system" "uptime_seconds" "Tempo ligado" ([double]$uptimeSeconds) "segundos"
  Add-Metric $metrics "system" "uptime_days" "Tempo ligado" ([double]($uptimeSeconds / 86400)) "dias"
} catch {}
try { Add-Metric $metrics "system" "process_count" "Processos ativos" ([double](Get-Process | Measure-Object).Count) "processos" } catch {}
Add-TextMetric $metrics "system" "os_caption" "Sistema operacional" ([string]$os.Caption)
Add-TextMetric $metrics "system" "os_version" "Versão do Windows" ([string]$os.Version)
Add-TextMetric $metrics "system" "computer_manufacturer" "Fabricante" ([string]$computer.Manufacturer)
Add-TextMetric $metrics "system" "computer_model" "Modelo" ([string]$computer.Model)
Add-TextMetric $metrics "system" "computer_serial" "Número de série" ([string](Get-CimInstance Win32_BIOS | Select-Object -ExpandProperty SerialNumber -ErrorAction SilentlyContinue))

# SMART, saúde e temperatura dos discos, quando o módulo Storage expõe esses dados.
try {
  if (Get-Command Get-PhysicalDisk -ErrorAction SilentlyContinue) {
    Get-PhysicalDisk | ForEach-Object {
      $safeName = ("physical_disk_{0}" -f $_.FriendlyName) -replace '[^a-zA-Z0-9_]', '_'
      Add-TextMetric $metrics "storage" ($safeName + "_health") ("Saúde SMART {0}" -f $_.FriendlyName) ([string]$_.HealthStatus)
      Add-TextMetric $metrics "storage" ($safeName + "_state") ("Estado do disco {0}" -f $_.FriendlyName) ([string]$_.OperationalStatus)
      Add-Metric $metrics "storage" ($safeName + "_size_gb") ("Tamanho do disco {0}" -f $_.FriendlyName) ([double]($_.Size / 1GB)) "GB"
      try {
        if (Get-Command Get-StorageReliabilityCounter -ErrorAction SilentlyContinue) {
          $reliability = Get-StorageReliabilityCounter -PhysicalDisk $_ -ErrorAction Stop
          Add-Metric $metrics "storage" ($safeName + "_temperature_c") ("Temperatura do disco {0}" -f $_.FriendlyName) ([double]$reliability.Temperature) "°C"
          Add-Metric $metrics "storage" ($safeName + "_wear_percent") ("Desgaste do disco {0}" -f $_.FriendlyName) ([double]$reliability.Wear) "%"
          Add-Metric $metrics "storage" ($safeName + "_read_errors") ("Erros de leitura {0}" -f $_.FriendlyName) ([double]$reliability.ReadErrorsTotal) "erros"
        }
      } catch {}
    }
  }
} catch {}

# Sensores térmicos ACPI. Muitos notebooks não publicam temperatura por esta interface.
try {
  Get-CimInstance -Namespace "root/wmi" -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | ForEach-Object {
    $celsius = ($_.CurrentTemperature / 10) - 273.15
    Add-Metric $metrics "environment" "cpu_temperature" "Temperatura ACPI" ([double]$celsius) "°C"
  }
} catch {}

# Segurança do Windows: cada consulta é opcional e falha silenciosamente quando não suportada.
try {
  if (Get-Command Get-Tpm -ErrorAction SilentlyContinue) {
    $tpm = Get-Tpm
    Add-TextMetric $metrics "security" "tpm_status" "TPM" ($(if ($tpm.TpmPresent) { if ($tpm.TpmReady) { "Ativo e pronto" } else { "Presente, não pronto" } } else { "Não presente" }))
  }
} catch {}
try {
  if (Get-Command Confirm-SecureBootUEFI -ErrorAction SilentlyContinue) {
    $secureBoot = Confirm-SecureBootUEFI -ErrorAction Stop
    Add-TextMetric $metrics "security" "secure_boot" "Secure Boot" ($(if ($secureBoot) { "Ativo" } else { "Desativado" }))
  }
} catch {}
try {
  if (Get-Command Get-BitLockerVolume -ErrorAction SilentlyContinue) {
    $bitlocker = @(Get-BitLockerVolume -MountPoint $env:SystemDrive -ErrorAction Stop)[0]
    Add-TextMetric $metrics "security" "bitlocker_status" "BitLocker" ([string]$bitlocker.VolumeStatus)
    Add-TextMetric $metrics "security" "bitlocker_protection" "Proteção BitLocker" ([string]$bitlocker.ProtectionStatus)
  }
} catch {}
try {
  if (Get-Command Get-MpComputerStatus -ErrorAction SilentlyContinue) {
    $defender = Get-MpComputerStatus -ErrorAction Stop
    Add-TextMetric $metrics "security" "defender_status" "Windows Defender" ($(if ($defender.RealTimeProtectionEnabled) { "Proteção em tempo real ativa" } else { "Proteção em tempo real desativada" }))
  }
} catch {}
try {
  if (Get-Command Get-NetFirewallProfile -ErrorAction SilentlyContinue) {
    $firewall = @(Get-NetFirewallProfile -ErrorAction Stop)
    $enabled = @($firewall | Where-Object Enabled).Count
    Add-TextMetric $metrics "security" "firewall_status" "Firewall" ("{0}/{1} perfis ativos" -f $enabled, $firewall.Count)
  }
} catch {}

$payload = @{
  deviceId = [int]$config.deviceId
  hostname = $hostname
  ipAddress = Get-LocalIPv4
  domainName = [string]$computer.Domain
  osName = [string]$os.Caption
  osVersion = [string]$os.Version
  manufacturer = [string]$computer.Manufacturer
  model = [string]$computer.Model
  serialNumber = [string](Get-CimInstance Win32_BIOS | Select-Object -ExpandProperty SerialNumber -ErrorAction SilentlyContinue)
  metrics = @($metrics | Select-Object -First 100)
} | ConvertTo-Json -Depth 6

Invoke-RestMethod -Method Post -Uri ($config.serverUrl.TrimEnd('/') + "/api/agent/heartbeat") -Headers @{ Authorization = "Bearer $($config.token)" } -ContentType "application/json" -Body $payload -TimeoutSec 20 | Out-Null
