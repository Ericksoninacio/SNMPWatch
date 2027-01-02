import { describe, expect, it } from "vitest";
import {
  compactProcessorLabel,
  describeDisks,
  describeMemoryModules,
  formatDiskCapacityGb,
  formatMemoryMb,
  glpiHardwareToMetrics,
  mergeHardwareMetrics,
  totalDiskCapacityGb,
  type GlpiHardwareInventory,
  type HardwareMetric,
} from "./glpiHardwareMetrics";
import { groupMetricsByItem } from "./metricGroups";

const inventory: GlpiHardwareInventory = {
  processors: [
    {
      designation: "11th Gen Intel Core i5-1135G7 @ 2.40GHz",
      manufacturer: "Intel(R) Corporation",
      frequencyMhz: 2400,
      cores: 4,
      threads: 8,
      serial: null,
    },
  ],
  memories: [
    {
      designation: "DDR4 - SODIMM",
      manufacturer: "Samsung",
      type: "DDR4",
      sizeMb: 8192,
      frequencyMhz: 3200,
      serial: "073B0C6E",
      busId: "1",
    },
  ],
  disks: [
    {
      designation: "BC711 NVMe SK hynix 256GB",
      manufacturer: "SK hynix",
      interfaceType: "NVME",
      capacityGb: 250.1,
      rpm: null,
      serial: "FNABN45981170B608_0001",
    },
  ],
  motherboards: [],
  firmwares: [
    {
      designation: "Dell Inc. BIOS",
      manufacturer: "Dell Inc.",
      type: "BIOS",
      version: "1.46.0",
      date: "2025-12-26",
      serial: null,
    },
  ],
  graphicCards: [
    {
      designation: "Intel(R) Iris(R) Xe Graphics",
      manufacturer: "Intel",
      chipset: "Iris Xe",
      memoryMb: 2047,
    },
  ],
  batteries: [
    {
      designation: "DELL PG8YJ18",
      manufacturer: "BYD",
      type: "NCM",
      serial: "43607",
      designCapacityMwh: 41006,
      realCapacityMwh: 22961,
      healthPercent: 56,
      manufacturingDate: "2023-07-15",
      voltage: null,
    },
  ],
};

function byKey(metrics: HardwareMetric[]) {
  return new Map(metrics.map(metric => [metric.metricKey, metric]));
}

describe("métricas de hardware do GLPI", () => {
  it("converte o inventário nas categorias existentes do computador", () => {
    const metrics = byKey(glpiHardwareToMetrics(inventory));

    expect(metrics.get("cpu_name")?.valueText).toBe(
      "11th Gen Intel Core i5-1135G7 @ 2.40GHz"
    );
    expect(metrics.get("cpu_cores")?.valueNumeric).toBe(4);
    expect(metrics.get("memory_total_gb")?.valueNumeric).toBe(8);
    expect(metrics.get("memory_module_1_gb")?.valueNumeric).toBe(8);
    expect(metrics.get("memory_module_1_type")?.valueText).toBe("DDR4");
    expect(metrics.get("memory_module_1_serial")?.valueText).toBe("073B0C6E");
    expect(metrics.get("bios_version")?.valueText).toBe("1.46.0");
    expect(metrics.get("bios_date")?.valueText).toBe("26/12/2025");
    expect(metrics.get("battery_design_capacity")?.valueNumeric).toBe(41006);
    expect(metrics.get("battery_full_charge_capacity")?.valueNumeric).toBe(
      22961
    );
    expect(metrics.get("battery_health_percent")?.valueNumeric).toBe(56);
    expect(metrics.get("gpu_1_model")?.valueText).toBe(
      "Intel(R) Iris(R) Xe Graphics"
    );
    expect(metrics.get("glpi_disk_1_capacity_gb")?.valueNumeric).toBe(250.1);
  });

  it("mantém o agente como prioridade e completa com o GLPI", () => {
    const agent: HardwareMetric[] = [
      {
        category: "cpu",
        metricKey: "cpu_name",
        label: "Processador",
        valueNumeric: null,
        valueText: "Processador do agente",
        unit: null,
      },
      {
        category: "bios",
        metricKey: "bios_version",
        label: "Versão da BIOS",
        valueNumeric: null,
        valueText: "2.0.0",
        unit: null,
      },
    ];
    const merged = byKey(
      mergeHardwareMetrics(agent, glpiHardwareToMetrics(inventory))
    );

    expect(merged.get("cpu_name")?.valueText).toBe("Processador do agente");
    expect(merged.get("cpu_name")?.source).toBe("agent");
    expect(merged.get("bios_version")?.valueText).toBe("2.0.0");
    // Campos que o agente não envia continuam vindo do GLPI.
    expect(merged.get("bios_manufacturer")?.valueText).toBe("Dell Inc.");
    expect(merged.get("bios_manufacturer")?.source).toBe("glpi");
  });

  it("formata os valores do inventário para os campos existentes", () => {
    expect(formatMemoryMb(16384)).toBe("16 GB");
    expect(formatMemoryMb(512)).toBe("512 MB");
    expect(formatDiskCapacityGb(250.1)).toBe("250,1 GB");
    expect(formatDiskCapacityGb(2048)).toBe("2 TB");
    expect(compactProcessorLabel("11th Gen Intel Core i5-1135G7 @ 2.40GHz")).toBe(
      "11th Gen Intel Core i5-1135G7"
    );
    expect(
      describeMemoryModules({
        memoryModules: 2,
        memoryTypes: ["DDR4"],
        memoryFrequencyMhz: 3200,
        memoryModuleSizesMb: [8192, 8192],
      })
    ).toBe("2 × 8 GB · DDR4 · 3.200 MHz");
    expect(totalDiskCapacityGb(inventory.disks)).toBe(250.1);
    expect(describeDisks(inventory.disks)).toBe(
      "BC711 NVMe SK hynix 256GB"
    );
    expect(describeDisks([{ designation: "Disco A", capacityGb: 100 }])).toBe(
      "Disco A"
    );
  });

  it("agrupa discos, módulos e GPUs do GLPI nas tabelas de itens", () => {
    const metrics = glpiHardwareToMetrics(inventory);
    const storage = groupMetricsByItem(
      "storage",
      metrics.filter(metric => metric.category === "storage")
    );
    expect(storage.items).toHaveLength(1);
    expect(
      storage.items[0].fields.map(field => field.suffix)
    ).toEqual([
      "model",
      "manufacturer",
      "interface",
      "capacity_gb",
      "serial",
    ]);

    const memory = groupMetricsByItem(
      "memory",
      metrics.filter(metric => metric.category === "memory")
    );
    expect(memory.items).toHaveLength(1);
    expect(memory.items[0].fields.map(field => field.suffix)).toEqual([
      "gb",
      "type",
      "manufacturer",
      "designation",
      "speed_mhz",
      "serial",
      "bus_id",
    ]);

    const gpu = groupMetricsByItem(
      "gpu",
      metrics.filter(metric => metric.category === "gpu")
    );
    expect(gpu.items).toHaveLength(1);
    expect(gpu.items[0].fields.map(field => field.suffix)).toEqual([
      "model",
      "manufacturer",
      "chipset",
      "memory_mb",
    ]);
  });
});
