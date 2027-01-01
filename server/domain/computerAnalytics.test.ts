import { describe, expect, it } from "vitest";
import { buildComputerAnalytics } from "./computerAnalytics";

const snapshot = (
  observedAt: string,
  uptime: number,
  cpu: number,
  disk: number,
  user: string,
  secureBoot = "Ativo"
) => ({
  observedAt,
  currentUser: user,
  lastUser: user,
  snapshot: {
    computer: {
      hostname: "PC-01",
      serialNumber: "SERIAL-1",
      ipAddress: "10.0.0.10",
    },
    metrics: [
      {
        category: "system",
        metricKey: "uptime_seconds",
        label: "Uptime",
        valueNumeric: uptime,
        valueText: null,
      },
      {
        category: "cpu",
        metricKey: "cpu_usage_percent",
        label: "CPU",
        valueNumeric: cpu,
        valueText: null,
      },
      {
        category: "disk",
        metricKey: "disk_C_used_percent",
        label: "Disco C",
        valueNumeric: disk,
        valueText: null,
      },
      {
        category: "disk",
        metricKey: "disk_C_free_gb",
        label: "Livre C",
        valueNumeric: 50,
        valueText: null,
      },
      {
        category: "system",
        metricKey: "process_count",
        label: "Processos",
        valueNumeric: 100,
        valueText: null,
      },
      {
        category: "security",
        metricKey: "secure_boot",
        label: "Secure Boot",
        valueNumeric: null,
        valueText: secureBoot,
      },
    ],
  },
});

describe("computer analytics", () => {
  it("separa configuração estável, mudança real e variação normal de uso", () => {
    const result = buildComputerAnalytics([
      snapshot("2026-01-01T10:00:00.000Z", 3600, 20, 40, "alice"),
      {
        ...snapshot("2026-01-01T10:05:00.000Z", 3900, 85, 82, "alice"),
        snapshot: {
          ...snapshot("2026-01-01T10:05:00.000Z", 3900, 85, 82, "alice")
            .snapshot,
          computer: {
            hostname: "PC-01",
            serialNumber: "SERIAL-2",
            ipAddress: "10.0.0.10",
          },
        },
      },
    ]);
    expect(
      result.unchangedColumns.some(item => item.key === "config.hostname")
    ).toBe(true);
    expect(
      result.configurationChanges.some(
        item => item.key === "config.serialNumber"
      )
    ).toBe(true);
    expect(
      result.usageChanges.some(item => item.key === "metric.cpu_usage_percent")
    ).toBe(true);
    expect(result.resources.peaks).toHaveLength(1);
  });

  it("detecta reboot pela queda do uptime, troca de usuário e lacuna", () => {
    const result = buildComputerAnalytics([
      snapshot("2026-01-01T10:00:00.000Z", 10000, 10, 30, "alice"),
      snapshot("2026-01-01T10:05:00.000Z", 10300, 10, 30, "alice"),
      snapshot("2026-01-01T10:10:00.000Z", 10600, 10, 30, "alice"),
      snapshot("2026-01-01T12:00:00.000Z", 120, 10, 30, "bob"),
    ]);
    expect(result.reboots).toHaveLength(1);
    expect(
      result.userTimeline.some(
        item => item.previousUser === "alice" && item.currentUser === "bob"
      )
    ).toBe(true);
    expect(result.collection.gaps).toHaveLength(1);
  });

  it("aponta riscos de segurança e estabilidade", () => {
    const result = buildComputerAnalytics([
      snapshot("2026-01-01T10:00:00.000Z", 1000, 10, 30, "alice", "Desativado"),
      snapshot("2026-01-01T10:05:00.000Z", 1300, 10, 30, "alice", "Desativado"),
    ]);
    expect(
      result.securityFindings.some(item => item.key === "secure_boot")
    ).toBe(true);
    expect(
      result.securityFindings.every(item => item.rule === "security_windows")
    ).toBe(true);
  });

  it("classifica mudanças de hardware removido e de rede nas regras configuráveis", () => {
    const hardwareSnapshot = (
      observedAt: string,
      ipAddress: string,
      memoryModel: string,
      includeGpu: boolean
    ) => ({
      observedAt,
      currentUser: "alice",
      lastUser: "alice",
      snapshot: {
        computer: { hostname: "PC-01", serialNumber: "SERIAL-1", ipAddress },
        metrics: [
          {
            category: "cpu",
            metricKey: "cpu_usage_percent",
            label: "CPU",
            valueNumeric: 12,
            valueText: null,
          },
          {
            category: "memory",
            metricKey: "memory_module_1_part_number",
            label: "Modelo do módulo 1",
            valueNumeric: null,
            valueText: memoryModel,
          },
          ...(includeGpu
            ? [
                {
                  category: "gpu",
                  metricKey: "gpu_1_model",
                  label: "GPU 1",
                  valueNumeric: null,
                  valueText: "RTX 3060",
                },
              ]
            : []),
          {
            category: "network",
            metricKey: "network_active_ip",
            label: "IP ativo",
            valueNumeric: null,
            valueText: ipAddress,
          },
        ],
      },
    });
    const result = buildComputerAnalytics([
      hardwareSnapshot("2026-01-01T10:00:00.000Z", "10.0.0.10", "MEM-A", true),
      hardwareSnapshot("2026-01-01T10:05:00.000Z", "10.0.0.11", "MEM-B", false),
    ]);
    expect(
      result.configurationChanges.find(
        item => item.key === "metric.memory_module_1_part_number"
      )?.rule
    ).toBe("hardware_memory");
    expect(
      result.configurationChanges.find(
        item => item.key === "metric.gpu_1_model"
      )?.rule
    ).toBe("hardware_gpu");
    expect(
      result.configurationChanges.find(item => item.key === "config.ipAddress")
        ?.rule
    ).toBe("network_change");
    expect(
      result.configurationChanges.find(
        item => item.key === "metric.network_active_ip"
      )?.rule
    ).toBe("network_change");
    expect(result.usageChanges.some(item => item.rule === "hardware_gpu")).toBe(
      false
    );
  });

  it("ignora ruído numérico de medição e mantém mudanças reais", () => {
    const noiseSnapshot = (
      observedAt: string,
      memoryTotal: number,
      diskSize: number,
      gpuMemory: number
    ) => ({
      observedAt,
      currentUser: "alice",
      lastUser: "alice",
      snapshot: {
        computer: {
          hostname: "PC-01",
          serialNumber: "SERIAL-1",
          ipAddress: "10.0.0.10",
        },
        metrics: [
          {
            category: "memory",
            metricKey: "memory_total_gb",
            label: "Memória total",
            valueNumeric: memoryTotal,
            valueText: null,
          },
          {
            category: "storage",
            metricKey: "physical_disk_A_size_gb",
            label: "Tamanho do disco A",
            valueNumeric: diskSize,
            valueText: null,
          },
          {
            category: "gpu",
            metricKey: "gpu_1_memory_mb",
            label: "Memória da GPU 1",
            valueNumeric: gpuMemory,
            valueText: null,
          },
        ],
      },
    });
    // Ruído de medição/WMI: não pode gerar alerta de configuração/hardware.
    const noise = buildComputerAnalytics([
      noiseSnapshot("2026-01-01T10:00:00.000Z", 28, 238.47, 4096),
      noiseSnapshot(
        "2026-01-01T10:05:00.000Z",
        27.916542053222656,
        238.47493743896484,
        4095
      ),
    ]);
    expect(
      noise.configurationChanges.some(
        item => item.key === "metric.memory_total_gb"
      )
    ).toBe(false);
    expect(
      noise.configurationChanges.some(
        item => item.key === "metric.physical_disk_A_size_gb"
      )
    ).toBe(false);
    expect(
      noise.configurationChanges.some(
        item => item.key === "metric.gpu_1_memory_mb"
      )
    ).toBe(false);

    // Mudança real (queda de 28 GB para 20 GB) continua detectada.
    const real = buildComputerAnalytics([
      noiseSnapshot("2026-01-01T10:00:00.000Z", 28, 238.47, 4096),
      noiseSnapshot("2026-01-01T10:05:00.000Z", 20, 238.47, 4096),
    ]);
    expect(
      real.configurationChanges.some(
        item => item.key === "metric.memory_total_gb"
      )
    ).toBe(true);
  });
});
