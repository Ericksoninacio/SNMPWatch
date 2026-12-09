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
  if ($null -ne $number) {
    $list.Add(@{ category=$category; metricKey=$key; label=$label; valueNumeric=[double]$number; valueText=$null; unit=$unit })
  }
}

$hostname = $env:COMPUTERNAME
$os = Get-CimInstance Win32_OperatingSystem
$computer = Get-CimInstance Win32_ComputerSystem
$processors = Get-CimInstance Win32_Processor
$metrics = [System.Collections.Generic.List[object]]::new()

$cpuLoad = ($processors | Measure-Object -Property LoadPercentage -Average).Average
Add-Metric $metrics "cpu" "cpu_usage_percent" "Uso do processador" $cpuLoad "%"
Add-Metric $metrics "memory" "memory_used_percent" "Memória utilizada" (100 - (($os.FreePhysicalMemory / $os.TotalVisibleMemorySize) * 100)) "%"
Add-Metric $metrics "memory" "memory_total_gb" "Memória total" ($os.TotalVisibleMemorySize / 1MB) "GB"
Add-Metric $metrics "memory" "memory_available_gb" "Memória disponível" ($os.FreePhysicalMemory / 1MB) "GB"

Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
  $used = if ($_.Size) { (($_.Size - $_.FreeSpace) / $_.Size) * 100 } else { $null }
  Add-Metric $metrics "disk" ("disk_{0}_used_percent" -f $_.DeviceID.TrimEnd(':')) ("Uso do disco {0}" -f $_.DeviceID) $used "%"
  Add-Metric $metrics "disk" ("disk_{0}_free_gb" -f $_.DeviceID.TrimEnd(':')) ("Espaço livre {0}" -f $_.DeviceID) ($_.FreeSpace / 1GB) "GB"
  Add-Metric $metrics "disk" ("disk_{0}_total_gb" -f $_.DeviceID.TrimEnd(':')) ("Capacidade {0}" -f $_.DeviceID) ($_.Size / 1GB) "GB"
}

$payload = @{
  deviceId = [int]$config.deviceId
  hostname = $hostname
  ipAddress = Get-LocalIPv4
  domainName = [string]$computer.Domain
  osName = [string]$os.Caption
  osVersion = [string]$os.Version
  metrics = @($metrics)
} | ConvertTo-Json -Depth 6

Invoke-RestMethod -Method Post -Uri ($config.serverUrl.TrimEnd('/') + "/api/agent/heartbeat") -Headers @{ Authorization = "Bearer $($config.token)" } -ContentType "application/json" -Body $payload -TimeoutSec 20 | Out-Null
