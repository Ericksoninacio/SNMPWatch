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

# Limites do contrato do heartbeat (server/infrastructure/integrations/agent/agent.ts):
# category <= 40, metricKey <= 80, label <= 120, valueText <= 500, unit <= 20.
# Truncar aqui evita que um valor longo (ex.: nome de programa) rejeite o heartbeat inteiro.
function Add-Metric($list, $category, $key, $label, $number, $unit) {
  if ($null -ne $number -and $number -is [double] -and -not [double]::IsNaN($number) -and -not [double]::IsInfinity($number)) {
    $list.Add(@{
      category = ([string]$category).Substring(0, [Math]::Min(40, ([string]$category).Length))
      metricKey = ([string]$key).Substring(0, [Math]::Min(80, ([string]$key).Length))
      label = ([string]$label).Substring(0, [Math]::Min(120, ([string]$label).Length))
      valueNumeric = [double]$number
      valueText = $null
      unit = $unit
    })
  }
}

function Add-TextMetric($list, $category, $key, $label, $text) {
  if ($null -ne $text -and ([string]$text).Trim().Length -gt 0) {
    $list.Add(@{
      category = ([string]$category).Substring(0, [Math]::Min(40, ([string]$category).Length))
      metricKey = ([string]$key).Substring(0, [Math]::Min(80, ([string]$key).Length))
      label = ([string]$label).Substring(0, [Math]::Min(120, ([string]$label).Length))
      valueNumeric = $null
      valueText = ([string]$text).Substring(0, [Math]::Min(500, ([string]$text).Length))
      unit = $null
    })
  }
}

function Get-LastInteractiveUser {
  $ignoredUsers = @(
    "SYSTEM",
    "LOCAL SERVICE",
    "NETWORK SERVICE",
    "ANONYMOUS LOGON",
    "DWM-1",
    "UMFD-0"
  )
  try {
    $events = Get-WinEvent -FilterHashtable @{ LogName="Security"; Id=4624 } -MaxEvents 100 -ErrorAction Stop
    foreach ($event in $events) {
      $data = @(([xml]$event.ToXml()).Event.EventData.Data)
      $userNode = $data | Where-Object { $_.Name -eq "TargetUserName" } | Select-Object -First 1
      $domainNode = $data | Where-Object { $_.Name -eq "TargetDomainName" } | Select-Object -First 1
      $logonTypeNode = $data | Where-Object { $_.Name -eq "LogonType" } | Select-Object -First 1
      $user = [string]$userNode.'#text'
      $domain = [string]$domainNode.'#text'
      $logonType = [string]$logonTypeNode.'#text'
      if ([string]::IsNullOrWhiteSpace($user)) { continue }
      if (@("2", "7", "10", "11", "12", "13") -notcontains $logonType) { continue }
      if ($ignoredUsers -contains $user -or $user -match "^(DWM|UMFD)-") { continue }
      if ([string]::IsNullOrWhiteSpace($domain)) { return $user }
      return "$domain\$user"
    }
  } catch {}
  try {
    $fallbackUser = [string](Get-CimInstance Win32_ComputerSystem -ErrorAction Stop).UserName
    if (-not [string]::IsNullOrWhiteSpace($fallbackUser) -and $ignoredUsers -notcontains $fallbackUser -and $fallbackUser -notmatch "^(DWM|UMFD)-") {
      return $fallbackUser
    }
  } catch {}
  return ""
}

function Test-IPv4InCidr($ipAddress, $cidr) {
  try {
    $parts = $cidr.Split('/')
    $network = [System.Net.IPAddress]::Parse($parts[0]).GetAddressBytes()
    $address = [System.Net.IPAddress]::Parse($ipAddress).GetAddressBytes()
    $prefix = [int]$parts[1]
    $bytes = [int][Math]::Floor($prefix / 8)
    $remainder = $prefix % 8
    for ($index = 0; $index -lt $bytes; $index++) { if ($network[$index] -ne $address[$index]) { return $false } }
    if ($remainder -gt 0) {
      $mask = [byte](256 - [Math]::Pow(2, 8 - $remainder))
      if (($network[$bytes] -band $mask) -ne ($address[$bytes] -band $mask)) { return $false }
    }
    return $true
  } catch { return $false }
}

function Get-NetworkClassification($ipAddresses) {
  $hasVpn = $false
  $hasLan = $false
  foreach ($ip in $ipAddresses) {
    if (Test-IPv4InCidr $ip "172.15.20.0/24") {
      $hasLan = $true
    } else {
      # A faixa da VPN pode mudar. Todo IPv4 ativo fora da LAN fixa é tratado
      # como VPN para não depender de um prefixo específico.
      $hasVpn = $true
    }
  }
  if ($hasVpn -and $hasLan) { return "VPN + REDE_LOCAL" }
  if ($hasVpn) { return "VPN" }
  if ($hasLan) { return "REDE_LOCAL" }
  if ($ipAddresses.Count -gt 0) { return "OUTRA_REDE" }
  return "DESCONHECIDA"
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
  Add-TextMetric $metrics "disk" ("disk_{0}_label" -f $drive) ("Rótulo {0}" -f $_.DeviceID) ([string]$_.VolumeName)
}

# Uptime e processos
try {
  $lastBootValue = $os.LastBootUpTime
  if ($lastBootValue -is [datetime]) {
    $lastBoot = [datetime]$lastBootValue
  } else {
    $lastBoot = [System.Management.ManagementDateTimeConverter]::ToDateTime([string]$lastBootValue)
  }
  $uptimeSeconds = ((Get-Date) - $lastBoot).TotalSeconds
  Add-Metric $metrics "system" "uptime_seconds" "Tempo ligado" ([double]$uptimeSeconds) "segundos"
  Add-Metric $metrics "system" "uptime_days" "Tempo ligado" ([double]($uptimeSeconds / 86400)) "dias"
} catch {}
try { Add-Metric $metrics "system" "process_count" "Processos ativos" ([double](Get-Process | Measure-Object).Count) "processos" } catch {}
Add-TextMetric $metrics "system" "os_caption" "Sistema operacional" ([string]$os.Caption)
Add-TextMetric $metrics "system" "os_version" "Versão do Windows" ([string]$os.Version)
Add-TextMetric $metrics "system" "os_architecture" "Arquitetura" ([string]$os.OSArchitecture)
Add-TextMetric $metrics "system" "computer_manufacturer" "Fabricante" ([string]$computer.Manufacturer)
Add-TextMetric $metrics "system" "computer_model" "Modelo" ([string]$computer.Model)
Add-TextMetric $metrics "system" "computer_serial" "Número de série" ([string](Get-CimInstance Win32_BIOS | Select-Object -ExpandProperty SerialNumber -ErrorAction SilentlyContinue))
Add-TextMetric $metrics "system" "current_interactive_user" "Usuário atualmente conectado" ([string]$computer.UserName)
Add-TextMetric $metrics "system" "last_interactive_user" "Último usuário a acessar" (Get-LastInteractiveUser)

# SMART, saúde e temperatura dos discos, quando o módulo Storage expõe esses dados.
try {
  if (Get-Command Get-PhysicalDisk -ErrorAction SilentlyContinue) {
    Get-PhysicalDisk | ForEach-Object {
      $safeName = ("physical_disk_{0}" -f $_.FriendlyName) -replace '[^a-zA-Z0-9_]', '_'
      Add-TextMetric $metrics "storage" ($safeName + "_health") ("Saúde SMART {0}" -f $_.FriendlyName) ([string]$_.HealthStatus)
      Add-TextMetric $metrics "storage" ($safeName + "_state") ("Estado do disco {0}" -f $_.FriendlyName) ([string]$_.OperationalStatus)
      Add-Metric $metrics "storage" ($safeName + "_size_gb") ("Tamanho do disco {0}" -f $_.FriendlyName) ([double]($_.Size / 1GB)) "GB"
      # MediaType distingue SSD de HDD (Get-PhysicalDisk); Win32_DiskDrive não distingue.
      Add-TextMetric $metrics "storage" ($safeName + "_media") ("Tipo de mídia {0}" -f $_.FriendlyName) ([string]$_.MediaType)
      # Nome original da unidade (o metricKey usa versão sanitizada sem hífens/espaços).
      Add-TextMetric $metrics "storage" ($safeName + "_name") ("Nome do disco {0}" -f $_.FriendlyName) ([string]$_.FriendlyName)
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

# Inventário avançado de CPU, memória, placa-mãe, BIOS, GPU e bateria.
try {
  Add-Metric $metrics "cpu" "cpu_current_mhz" "Frequência atual" ([double]$processors[0].CurrentClockSpeed) "MHz"
  Add-Metric $metrics "cpu" "cpu_max_mhz" "Frequência máxima" ([double]$processors[0].MaxClockSpeed) "MHz"
  Add-Metric $metrics "cpu" "cpu_l2_cache_kb" "Cache L2" ([double]$processors[0].L2CacheSize) "KB"
  Add-Metric $metrics "cpu" "cpu_l3_cache_kb" "Cache L3" ([double]$processors[0].L3CacheSize) "KB"
  Add-TextMetric $metrics "cpu" "cpu_virtualization" "Virtualização" ($(if ($processors[0].VirtualizationFirmwareEnabled) { "Habilitada" } else { "Desabilitada ou não informado" }))
} catch {}
try {
  $memoryModules = @(Get-CimInstance Win32_PhysicalMemory)
  Add-Metric $metrics "memory" "memory_module_count" "Módulos de memória" ([double]$memoryModules.Count) "módulos"
  $moduleIndex = 1
  foreach ($module in $memoryModules) {
    $moduleName = "memory_module_{0}" -f $moduleIndex
    Add-Metric $metrics "memory" ($moduleName + "_gb") ("Capacidade do módulo {0}" -f $moduleIndex) ([double]($module.Capacity / 1GB)) "GB"
    Add-TextMetric $metrics "memory" ($moduleName + "_manufacturer") ("Fabricante do módulo {0}" -f $moduleIndex) ([string]$module.Manufacturer)
    Add-TextMetric $metrics "memory" ($moduleName + "_part_number") ("Modelo do módulo {0}" -f $moduleIndex) ([string]$module.PartNumber)
    Add-Metric $metrics "memory" ($moduleName + "_speed_mhz") ("Frequência do módulo {0}" -f $moduleIndex) ([double]$module.ConfiguredClockSpeed) "MHz"
    $moduleIndex++
  }
  # Total de slots da placa-mãe (relatorio_pc.ps1: "Slots usados: X de Y").
  try {
    $memArray = Get-CimInstance Win32_PhysicalMemoryArray -ErrorAction Stop | Select-Object -First 1
    if ($memArray -and $memArray.MemoryDevices) {
      Add-Metric $metrics "memory" "memory_slots_total" "Total de slots de memória" ([double]$memArray.MemoryDevices) "slots"
    }
  } catch {}
} catch {}
try {
  $bios = Get-CimInstance Win32_BIOS
  $baseboard = Get-CimInstance Win32_BaseBoard
  Add-TextMetric $metrics "motherboard" "motherboard_manufacturer" "Fabricante da placa-mãe" ([string]$baseboard.Manufacturer)
  Add-TextMetric $metrics "motherboard" "motherboard_model" "Modelo da placa-mãe" ([string]$baseboard.Product)
  Add-TextMetric $metrics "motherboard" "motherboard_serial" "Série da placa-mãe" ([string]$baseboard.SerialNumber)
  Add-TextMetric $metrics "bios" "bios_version" "Versão da BIOS" ([string]$bios.SMBIOSBIOSVersion)
  Add-TextMetric $metrics "bios" "bios_date" "Data da BIOS" ([string]$bios.ReleaseDate)
  Add-TextMetric $metrics "bios" "firmware_type" "Firmware" ($(if (Get-Command Confirm-SecureBootUEFI -ErrorAction SilentlyContinue) { "UEFI" } else { "Legacy ou não informado" }))
} catch {}
try {
  $gpus = @(Get-CimInstance Win32_VideoController)
  $gpuIndex = 1
  foreach ($gpu in $gpus) {
    $gpuName = "gpu_{0}" -f $gpuIndex
    Add-TextMetric $metrics "gpu" ($gpuName + "_model") ("GPU {0}" -f $gpuIndex) ([string]$gpu.Name)
    Add-TextMetric $metrics "gpu" ($gpuName + "_driver") ("Driver da GPU {0}" -f $gpuIndex) ([string]$gpu.DriverVersion)
    Add-Metric $metrics "gpu" ($gpuName + "_memory_mb") ("Memória da GPU {0}" -f $gpuIndex) ([double]($gpu.AdapterRAM / 1MB)) "MB"
    Add-TextMetric $metrics "gpu" ($gpuName + "_status") ("Estado da GPU {0}" -f $gpuIndex) ([string]$gpu.Status)
    $gpuIndex++
  }
} catch {}
try {
  $batteries = @(Get-CimInstance Win32_Battery)
  foreach ($battery in $batteries) {
    Add-Metric $metrics "battery" "battery_design_capacity" "Capacidade original da bateria" ([double]$battery.DesignCapacity) "mWh"
    Add-Metric $metrics "battery" "battery_full_charge_capacity" "Capacidade atual da bateria" ([double]$battery.FullChargeCapacity) "mWh"
    Add-Metric $metrics "battery" "battery_charge_percent" "Carga da bateria" ([double]$battery.EstimatedChargeRemaining) "%"
    Add-TextMetric $metrics "battery" "battery_status" "Estado da bateria" ([string]$battery.Status)
  }
} catch {}

# Rede: cada adaptador é classificado pelos IPs e pelas faixas configuradas.
try {
  $networkIps = @()
  $networkAdapters = @(Get-NetAdapter -ErrorAction Stop | Where-Object { $_.Status -ne "Disabled" })
  $adapterIndex = 1
  foreach ($adapter in $networkAdapters) {
    $adapterName = "network_interface_{0}" -f $adapterIndex
    $ipConfig = Get-NetIPConfiguration -InterfaceIndex $adapter.ifIndex -ErrorAction SilentlyContinue
    $ipv4 = @($ipConfig.IPv4Address | ForEach-Object { $_.IPAddress } | Where-Object { $_ -and $_ -notmatch '^169\.254\.' -and $_ -ne '127.0.0.1' })
    $ipv6 = @($ipConfig.IPv6Address | ForEach-Object { $_.IPAddress } | Where-Object { $_ })
    $networkIps += $ipv4
    Add-TextMetric $metrics "network" ($adapterName + "_name") ("Interface {0}" -f $adapterIndex) ([string]$adapter.Name)
    Add-TextMetric $metrics "network" ($adapterName + "_mac") ("MAC {0}" -f $adapterIndex) ([string]$adapter.MacAddress)
    Add-TextMetric $metrics "network" ($adapterName + "_status") ("Estado da interface {0}" -f $adapterIndex) ([string]$adapter.Status)
    Add-TextMetric $metrics "network" ($adapterName + "_ipv4") ("IPv4 {0}" -f $adapterIndex) (($ipv4 -join ", "))
    Add-TextMetric $metrics "network" ($adapterName + "_ipv6") ("IPv6 {0}" -f $adapterIndex) (($ipv6 -join ", "))
    Add-TextMetric $metrics "network" ($adapterName + "_gateway") ("Gateway {0}" -f $adapterIndex) ([string]$ipConfig.IPv4DefaultGateway.NextHop)
    Add-TextMetric $metrics "network" ($adapterName + "_dns") ("DNS {0}" -f $adapterIndex) ((@($ipConfig.DnsServer.ServerAddresses) -join ", "))
    Add-Metric $metrics "network" ($adapterName + "_speed_mbps") ("Velocidade {0}" -f $adapterIndex) ([double]($adapter.LinkSpeed -replace '[^0-9.]', '')) "Mbps"
    # DHCP vem da classe Win32 (Get-NetIPConfiguration não expõe); o MAC do
    # Get-NetAdapter usa hífen e o WMI usa dois-pontos, por isso normaliza.
    $macForWmi = ([string]$adapter.MacAddress) -replace '-', ':'
    $dhcpConfig = Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "MACAddress='$macForWmi'" -ErrorAction SilentlyContinue | Select-Object -First 1
    Add-TextMetric $metrics "network" ($adapterName + "_dhcp") ("DHCP {0}" -f $adapterIndex) ($(if ($dhcpConfig -and $dhcpConfig.DHCPEnabled) { "Sim" } else { "Não" }))
    $adapterIndex++
  }
  $classification = Get-NetworkClassification $networkIps
  Add-TextMetric $metrics "network" "network_connection_type" "Tipo de conexão" $classification
  Add-TextMetric $metrics "network" "network_vpn_connected" "VPN conectada" ($(if ($classification -match "VPN") { "Sim" } else { "Não" }))
  Add-TextMetric $metrics "network" "network_lan_connected" "Rede local conectada" ($(if ($classification -match "REDE_LOCAL") { "Sim" } else { "Não" }))
  if ($networkIps.Count -gt 0) { Add-TextMetric $metrics "network" "network_active_ip" "IP ativo" ([string]$networkIps[0]) }
  $activeConfig = Get-NetIPConfiguration -ErrorAction SilentlyContinue | Where-Object { $_.IPv4DefaultGateway -and $_.NetProfile.Name } | Select-Object -First 1
  if ($activeConfig) {
    Add-TextMetric $metrics "network" "network_active_interface" "Interface ativa" ([string]$activeConfig.InterfaceAlias)
    Add-TextMetric $metrics "network" "network_gateway" "Gateway ativo" ([string]$activeConfig.IPv4DefaultGateway.NextHop)
  }
} catch {}

# Diagnóstico resumido, sem gerar alertas duplicados nem modificar o sistema.
try {
  $problemDevices = @(Get-CimInstance Win32_PnPEntity -Filter "ConfigManagerErrorCode <> 0" -ErrorAction Stop)
  Add-Metric $metrics "diagnostics" "problem_device_count" "Dispositivos com erro" ([double]$problemDevices.Count) "dispositivos"
} catch {}
try {
  $criticalEvents = @(Get-WinEvent -FilterHashtable @{ LogName="System"; Level=1,2; StartTime=(Get-Date).AddHours(-24) } -MaxEvents 200 -ErrorAction Stop)
  Add-Metric $metrics "diagnostics" "critical_event_count_24h" "Eventos críticos em 24h" ([double]$criticalEvents.Count) "eventos"
} catch {}
try {
  $unexpectedShutdowns = @(Get-WinEvent -FilterHashtable @{ LogName="System"; Id=41,6008; StartTime=(Get-Date).AddDays(-7) } -MaxEvents 100 -ErrorAction Stop)
  Add-Metric $metrics "diagnostics" "unexpected_shutdown_count_7d" "Reinicializações inesperadas em 7 dias" ([double]$unexpectedShutdowns.Count) "eventos"
} catch {}

# Programas instalados: mesma fonte do relatorio_pc.ps1 (chaves Uninstall do registro,
# sem atualizações do Windows, agrupados por DisplayName). Fica por último na lista para
# que um eventual corte do limite de métricas atinja os programas antes das métricas operacionais.
try {
  $regPaths = @(
    "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
    "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
    "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"
  )
  $apps = @()
  foreach ($path in $regPaths) {
    if (Test-Path $path) {
      $apps += Get-ChildItem $path -ErrorAction SilentlyContinue |
        Get-ItemProperty -ErrorAction SilentlyContinue
    }
  }
  $apps = @($apps | Where-Object {
      $_.DisplayName -and
      $_.DisplayName.Trim() -ne '' -and
      -not $_.SystemComponent -and
      -not $_.ParentKeyName -and
      $_.DisplayName -notmatch '^(Update for|Security Update|Cumulative Update|Service Pack|Update for Microsoft)'
    } | Group-Object DisplayName | ForEach-Object { $_.Group[0] } | Sort-Object DisplayName)

  $programIndex = 0
  foreach ($app in $apps) {
    $programIndex++
    $parts = @()
    if ($app.DisplayVersion) { $parts += "Versão: $($app.DisplayVersion)" }
    if ($app.Publisher) { $parts += [string]$app.Publisher }
    if ($app.InstallDate -and $app.InstallDate -match '^\d{8}$') {
      $parts += ("Instalado em: {0}/{1}/{2}" -f $app.InstallDate.Substring(4, 2), $app.InstallDate.Substring(6, 2), $app.InstallDate.Substring(0, 4))
    }
    # Programas sem versão/fabricante/data (ex.: "Application Compatibility Fix Database")
    # receberiam valueText vazio e seriam descartados por Add-TextMetric; usa "N/D".
    $programValue = if ($parts.Count -gt 0) { $parts -join " · " } else { "N/D" }
    Add-TextMetric $metrics "programs" ("installed_program_{0:D2}" -f $programIndex) ([string]$app.DisplayName) $programValue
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
  metrics = @($metrics | Select-Object -First 300)
} | ConvertTo-Json -Depth 6

# O Invoke-RestMethod do Windows PowerShell 5.1 codifica o corpo string em ANSI (cp1252)
# quando não há charset, corrompendo acentos vindos do registro (ex.: "gráficos" -> byte E1).
# Enviando bytes UTF-8 explícitos com charset no Content-Type, o servidor recebe UTF-8 íntegro.
$utf8SemBom = New-Object System.Text.UTF8Encoding($false)
Invoke-RestMethod -Method Post -Uri ($config.serverUrl.TrimEnd('/') + "/api/agent/heartbeat") -Headers @{ Authorization = "Bearer $($config.token)" } -ContentType "application/json; charset=utf-8" -Body ($utf8SemBom.GetBytes($payload)) -TimeoutSec 20 | Out-Null
