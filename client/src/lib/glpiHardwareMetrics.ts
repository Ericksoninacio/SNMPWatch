/**
 * Converte o inventário de hardware do GLPI nas mesmas métricas/categorias
 * usadas pelo agente Windows ("Dados adicionais" do computador). Assim o GLPI
 * preenche o lugar já existente e o agente tem prioridade quando envia o mesmo
 * campo.
 */

export type GlpiHardwareInventory = {
  processors: Array<{
    designation: string | null;
    manufacturer: string | null;
    frequencyMhz: number | null;
    cores: number | null;
    threads: number | null;
    serial: string | null;
  }>;
  memories: Array<{
    designation: string | null;
    manufacturer: string | null;
    type: string | null;
    sizeMb: number | null;
    frequencyMhz: number | null;
    serial: string | null;
    busId: string | null;
  }>;
  disks: Array<{
    designation: string | null;
    manufacturer: string | null;
    interfaceType: string | null;
    capacityGb: number | null;
    rpm: number | null;
    serial: string | null;
  }>;
  motherboards: Array<{
    designation: string | null;
    manufacturer: string | null;
    chipset: string | null;
    serial: string | null;
  }>;
  firmwares: Array<{
    designation: string | null;
    manufacturer: string | null;
    type: string | null;
    version: string | null;
    date: string | null;
    serial: string | null;
  }>;
  graphicCards: Array<{
    designation: string | null;
    manufacturer: string | null;
    chipset: string | null;
    memoryMb: number | null;
  }>;
  batteries: Array<{
    designation: string | null;
    manufacturer: string | null;
    type: string | null;
    serial: string | null;
    designCapacityMwh: number | null;
    realCapacityMwh: number | null;
    healthPercent: number | null;
    manufacturingDate: string | null;
    voltage: number | null;
  }>;
};

export type HardwareMetricSource = "agent" | "glpi";

export type HardwareMetric = {
  category: string;
  metricKey: string;
  label: string;
  valueNumeric: number | null;
  valueText: string | null;
  unit: string | null;
  source?: HardwareMetricSource;
};

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function round(value: number, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function numericMetric(
  category: string,
  metricKey: string,
  label: string,
  value: number | null,
  unit: string | null
): HardwareMetric | null {
  if (value === null || !Number.isFinite(value)) return null;
  return {
    category,
    metricKey,
    label,
    valueNumeric: value,
    valueText: null,
    unit,
    source: "glpi",
  };
}

function textMetric(
  category: string,
  metricKey: string,
  label: string,
  value: string | null
): HardwareMetric | null {
  if (!value) return null;
  return {
    category,
    metricKey,
    label,
    valueNumeric: null,
    valueText: value,
    unit: null,
    source: "glpi",
  };
}

function compact(metrics: Array<HardwareMetric | null>): HardwareMetric[] {
  return metrics.filter((metric): metric is HardwareMetric => metric !== null);
}

/**
 * Converte o inventário GLPI em métricas nas categorias existentes do
 * computador (cpu, memory, storage, motherboard, bios, gpu, battery).
 */
export function glpiHardwareToMetrics(
  hardware: GlpiHardwareInventory | null | undefined
): HardwareMetric[] {
  if (!hardware) return [];
  const metrics: HardwareMetric[] = [];

  // Processador
  const processor = hardware.processors[0];
  if (processor) {
    metrics.push(
      ...compact([
        textMetric("cpu", "cpu_name", "Processador", processor.designation),
        textMetric(
          "cpu",
          "cpu_manufacturer",
          "Fabricante do processador",
          processor.manufacturer
        ),
        numericMetric(
          "cpu",
          "cpu_max_mhz",
          "Frequência do processador",
          processor.frequencyMhz,
          "MHz"
        ),
        numericMetric(
          "cpu",
          "cpu_cores",
          "Núcleos",
          processor.cores,
          "núcleos"
        ),
        numericMetric(
          "cpu",
          "cpu_logical_processors",
          "Threads",
          processor.threads,
          "threads"
        ),
        textMetric(
          "cpu",
          "cpu_serial",
          "Serial do processador",
          processor.serial
        ),
      ])
    );
  }

  // Memória
  const totalMb = hardware.memories.reduce(
    (total, memory) => total + (memory.sizeMb ?? 0),
    0
  );
  metrics.push(
    ...compact([
      numericMetric(
        "memory",
        "memory_total_gb",
        "Memória total",
        totalMb > 0 ? round(totalMb / 1024, 1) : null,
        "GB"
      ),
      numericMetric(
        "memory",
        "memory_module_count",
        "Módulos de memória",
        hardware.memories.length > 0 ? hardware.memories.length : null,
        "módulos"
      ),
    ])
  );
  hardware.memories.forEach((memory, index) => {
    const prefix = `memory_module_${index + 1}`;
    metrics.push(
      ...compact([
        numericMetric(
          "memory",
          `${prefix}_gb`,
          `Capacidade do módulo ${index + 1}`,
          memory.sizeMb !== null ? round(memory.sizeMb / 1024, 1) : null,
          "GB"
        ),
        textMetric(
          "memory",
          `${prefix}_type`,
          `Tipo do módulo ${index + 1}`,
          memory.type
        ),
        textMetric(
          "memory",
          `${prefix}_manufacturer`,
          `Fabricante do módulo ${index + 1}`,
          memory.manufacturer
        ),
        textMetric(
          "memory",
          `${prefix}_designation`,
          `Designação do módulo ${index + 1}`,
          memory.designation
        ),
        numericMetric(
          "memory",
          `${prefix}_speed_mhz`,
          `Frequência do módulo ${index + 1}`,
          memory.frequencyMhz,
          "MHz"
        ),
        textMetric(
          "memory",
          `${prefix}_serial`,
          `Serial do módulo ${index + 1}`,
          memory.serial
        ),
        textMetric(
          "memory",
          `${prefix}_bus_id`,
          `Banco do módulo ${index + 1}`,
          memory.busId
        ),
      ])
    );
  });

  // Discos físicos (inventário GLPI, separado dos discos lógicos do agente)
  hardware.disks.forEach((disk, index) => {
    const prefix = `glpi_disk_${index + 1}`;
    metrics.push(
      ...compact([
        textMetric(
          "storage",
          `${prefix}_model`,
          `Modelo do disco ${index + 1}`,
          disk.designation
        ),
        textMetric(
          "storage",
          `${prefix}_manufacturer`,
          `Fabricante do disco ${index + 1}`,
          disk.manufacturer
        ),
        textMetric(
          "storage",
          `${prefix}_interface`,
          `Interface do disco ${index + 1}`,
          disk.interfaceType
        ),
        numericMetric(
          "storage",
          `${prefix}_capacity_gb`,
          `Capacidade do disco ${index + 1}`,
          disk.capacityGb,
          "GB"
        ),
        numericMetric(
          "storage",
          `${prefix}_rpm`,
          `Rotação do disco ${index + 1}`,
          disk.rpm,
          "RPM"
        ),
        textMetric(
          "storage",
          `${prefix}_serial`,
          `Serial do disco ${index + 1}`,
          disk.serial
        ),
      ])
    );
  });

  // Placa-mãe
  const motherboard = hardware.motherboards[0];
  if (motherboard) {
    metrics.push(
      ...compact([
        textMetric(
          "motherboard",
          "motherboard_manufacturer",
          "Fabricante da placa-mãe",
          motherboard.manufacturer
        ),
        textMetric(
          "motherboard",
          "motherboard_model",
          "Modelo da placa-mãe",
          motherboard.designation
        ),
        textMetric(
          "motherboard",
          "motherboard_chipset",
          "Chipset da placa-mãe",
          motherboard.chipset
        ),
        textMetric(
          "motherboard",
          "motherboard_serial",
          "Série da placa-mãe",
          motherboard.serial
        ),
      ])
    );
  }

  // BIOS / Firmware
  const firmware = hardware.firmwares[0];
  if (firmware) {
    metrics.push(
      ...compact([
        textMetric(
          "bios",
          "bios_model",
          "Firmware",
          firmware.designation
        ),
        textMetric(
          "bios",
          "bios_manufacturer",
          "Fabricante do firmware",
          firmware.manufacturer
        ),
        textMetric("bios", "firmware_type", "Tipo de firmware", firmware.type),
        textMetric("bios", "bios_version", "Versão da BIOS", firmware.version),
        textMetric(
          "bios",
          "bios_date",
          "Data da BIOS",
          formatDate(firmware.date)
        ),
        textMetric("bios", "bios_serial", "Serial do firmware", firmware.serial),
      ])
    );
  }

  // Placas de vídeo
  hardware.graphicCards.forEach((card, index) => {
    const prefix = `gpu_${index + 1}`;
    metrics.push(
      ...compact([
        textMetric("gpu", `${prefix}_model`, `GPU ${index + 1}`, card.designation),
        textMetric(
          "gpu",
          `${prefix}_manufacturer`,
          `Fabricante da GPU ${index + 1}`,
          card.manufacturer
        ),
        textMetric(
          "gpu",
          `${prefix}_chipset`,
          `Chipset da GPU ${index + 1}`,
          card.chipset
        ),
        numericMetric(
          "gpu",
          `${prefix}_memory_mb`,
          `Memória da GPU ${index + 1}`,
          card.memoryMb,
          "MB"
        ),
      ])
    );
  });

  // Baterias
  hardware.batteries.forEach((battery, index) => {
    const suffix = index === 0 ? "" : `_battery_${index + 1}`;
    metrics.push(
      ...compact([
        textMetric(
          "battery",
          `battery_model${suffix}`,
          "Modelo da bateria",
          battery.designation
        ),
        textMetric(
          "battery",
          `battery_manufacturer${suffix}`,
          "Fabricante da bateria",
          battery.manufacturer
        ),
        textMetric(
          "battery",
          `battery_type${suffix}`,
          "Tipo da bateria",
          battery.type
        ),
        numericMetric(
          "battery",
          `battery_design_capacity${suffix}`,
          "Capacidade original da bateria",
          battery.designCapacityMwh,
          "mWh"
        ),
        numericMetric(
          "battery",
          `battery_full_charge_capacity${suffix}`,
          "Capacidade atual da bateria",
          battery.realCapacityMwh,
          "mWh"
        ),
        numericMetric(
          "battery",
          `battery_health_percent${suffix}`,
          "Saúde da bateria",
          battery.healthPercent,
          "%"
        ),
        numericMetric(
          "battery",
          `battery_voltage${suffix}`,
          "Tensão da bateria",
          battery.voltage,
          "mV"
        ),
        textMetric(
          "battery",
          `battery_serial${suffix}`,
          "Serial da bateria",
          battery.serial
        ),
        textMetric(
          "battery",
          `battery_manufacturing_date${suffix}`,
          "Fabricação da bateria",
          formatDate(battery.manufacturingDate)
        ),
      ])
    );
  });

  return metrics;
}

/**
 * Junta as métricas do agente com as do GLPI. Em colisão de categoria + chave,
 * as do agente prevalecem (leitura operacional em tempo real).
 */
export function mergeHardwareMetrics<TMetric extends HardwareMetric>(
  agentMetrics: TMetric[],
  glpiMetrics: HardwareMetric[]
): Array<TMetric | HardwareMetric> {
  const seen = new Set(
    agentMetrics.map(metric => `${metric.category}|${metric.metricKey}`)
  );
  const merged: Array<TMetric | HardwareMetric> = agentMetrics.map(metric => ({
    ...metric,
    source: metric.source ?? "agent",
  }));
  for (const metric of glpiMetrics) {
    const key = `${metric.category}|${metric.metricKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(metric);
  }
  return merged;
}
