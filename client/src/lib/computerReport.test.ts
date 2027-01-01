import { describe, expect, it } from "vitest";
import {
  buildComputerReportMarkdown,
  type ComputerReportAnalysis,
  type ComputerReportAudit,
  type ComputerReportDevice,
  type ComputerReportSnapshot,
} from "./computerReport";

const stats = { min: 1, max: 90, average: 42.5, samples: 3 };

const device: ComputerReportDevice = {
  id: 292,
  name: "PC-FINANCEIRO-01",
  ipAddress: "10.0.0.10",
  domainName: "CORP",
  groupName: "Financeiro",
  osName: "Windows 11",
  osVersion: "23H2",
  manufacturer: "Dell",
  model: "OptiPlex",
  serialNumber: "ABC123",
  location: "Sala 2",
  status: "online",
  agentLastSeenAt: "2026-01-01T10:05:00.000Z",
};

const analysis: ComputerReportAnalysis = {
  sampleCount: 3,
  period: { from: "2026-01-01T10:00:00.000Z", to: "2026-01-01T10:05:00.000Z" },
  unchangedColumns: [
    { key: "metric.cpu_name", label: "cpu name", value: "Intel i5" },
    { key: "config.ipAddress", label: "ipAddress", value: "10.0.0.10" },
  ],
  configurationChanges: [
    {
      key: "metric.memory_module_1_part_number",
      label: "Modelo do módulo 1",
      before: "MEM-A",
      after: "MEM-B",
      observedAt: "2026-01-01T10:05:00.000Z",
      rule: "hardware_memory",
    },
    {
      key: "config.ipAddress",
      label: "IP cadastrado",
      before: "10.0.0.10",
      after: "10.0.0.11",
      observedAt: "2026-01-01T10:05:00.000Z",
      rule: "network_change",
    },
  ],
  usageChanges: [],
  reboots: [
    {
      observedAt: "2026-01-01T10:05:00.000Z",
      estimatedBootAt: "2026-01-01T09:30:00.000Z",
      previousUptimeSeconds: 9000,
      currentUptimeSeconds: 1200,
    },
  ],
  userTimeline: [
    {
      observedAt: "2026-01-01T10:05:00.000Z",
      previousUser: "alice",
      currentUser: "bob",
      lastUser: "bob",
    },
  ],
  collection: {
    normalIntervalSeconds: 300,
    gapThresholdSeconds: 600,
    gaps: [
      {
        from: "2026-01-01T10:00:00.000Z",
        to: "2026-01-01T10:05:00.000Z",
        intervalSeconds: 900,
      },
    ],
  },
  resources: {
    cpu: stats,
    memory: stats,
    diskUsedPercent: { min: 1, max: 75, average: 50, samples: 3 },
    diskFreeGb: { min: 10, average: 20, max: 30, samples: 3 },
    processes: { min: 100, average: 150, max: 200, samples: 3 },
    peaks: [{ observedAt: "2026-01-01T10:05:00.000Z", cpu: 91, disk: 55 }],
  },
  securityFindings: [
    {
      key: "secure_boot",
      title: "Secure Boot desativado",
      detail: "Desativado | atenção",
      severity: "warning",
      rule: "security_windows",
    },
  ],
};

const snapshots: ComputerReportSnapshot[] = [
  {
    id: 2,
    observedAt: "2026-01-01T10:05:00.000Z",
    currentUser: "bob",
    snapshot: {
      computer: { hostname: "PC-FINANCEIRO-01" },
      metrics: [
        {
          category: "cpu",
          metricKey: "cpu_name",
          label: "Processador",
          valueText: "Intel i5",
        },
        {
          category: "cpu",
          metricKey: "cpu_usage_percent",
          label: "Uso de CPU",
          valueNumeric: 91,
          unit: "%",
        },
        {
          category: "memory",
          metricKey: "memory_module_1_part_number",
          label: "Modelo do módulo 1",
          valueText: "MEM-B",
        },
      ],
    },
  },
];

const audits: ComputerReportAudit[] = [
  {
    id: 7,
    observedAt: "2026-01-01T10:05:00.000Z",
    previousUser: "alice",
    newUser: "bob",
    snapshot: {
      computer: { hostname: "PC-FINANCEIRO-01" },
      metrics: [
        {
          category: "cpu",
          metricKey: "cpu_usage_percent",
          label: "Uso de CPU",
          valueNumeric: 91,
          unit: "%",
        },
        {
          category: "memory",
          metricKey: "memory_used_percent",
          label: "Uso de memória",
          valueNumeric: 60,
          unit: "%",
        },
        {
          category: "disk",
          metricKey: "disk_C_used_percent",
          label: "Disco C:",
          valueNumeric: 70,
          unit: "%",
        },
        {
          category: "system",
          metricKey: "uptime_seconds",
          label: "Uptime",
          valueNumeric: 7200,
          unit: "s",
        },
      ],
    },
  },
];

describe("buildComputerReportMarkdown", () => {
  it("monta relatório estruturado e autocontido para o assistente", () => {
    const report = buildComputerReportMarkdown({
      device,
      analysis,
      snapshots,
      audits,
      generatedAt: new Date("2026-01-01T10:06:00.000Z"),
    });
    expect(report).toContain(
      "# Relatório do computador para análise por assistente"
    );
    expect(report).toContain("## 1. Objetivo e instruções para o assistente");
    expect(report).toContain("**Tarefa:**");
    expect(report).toContain("PC-FINANCEIRO-01");
    expect(report).toContain("**Estado calculado:** Requer atenção");
    expect(report).toContain("Mudança de memória RAM");
    expect(report).toContain("Mudança de rede");
    expect(report).toContain("MEM-A");
    expect(report).toContain("MEM-B");
    expect(report).toContain("Secure Boot desativado");
    expect(report).toContain("Desativado \\| atenção");
    expect(report).toContain("2026-01-01T10:05:00.000Z");
    expect(report).toContain("alice");
    expect(report).toContain("bob");
    expect(report).toContain("Reinicializações estimadas");
    expect(report).toContain("Lacunas de coleta");
    expect(report).toContain("Regras, limiares e dicionário de dados");
    expect(report).toContain("| Chave | Rótulo | Valor");
    expect(report).toContain("`hardware_memory`");
    expect(report).toContain("Processador");
    expect(report).toContain("CPU");
  });

  it("versão humana omite conteúdo do assistente, coluna Chave e datas ISO", () => {
    const report = buildComputerReportMarkdown(
      {
        device,
        analysis,
        snapshots,
        audits,
        generatedAt: new Date("2026-01-01T10:06:00.000Z"),
      },
      "humano"
    );
    expect(report).toContain("# Relatório do computador\n");
    expect(report).toContain("## 1. Contexto do computador");
    expect(report).not.toContain("para análise por assistente");
    expect(report).not.toContain("Objetivo e instruções para o assistente");
    expect(report).not.toContain("Regras, limiares e dicionário de dados");
    expect(report).not.toContain("| Chave |");
    expect(report).not.toContain("Fim do relatório. Use as seções");
    // Datas normalizadas: sem timestamp ISO no corpo do relatório humano.
    expect(report).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/);
    // Métricas agrupadas por item (como na página de detalhes).
    expect(report).toContain("#### Memória (1)");
    expect(report).toContain("| Módulo | Modelo do módulo |");
  });

  it("lida com análise ausente e listas vazias", () => {
    const report = buildComputerReportMarkdown({
      device,
      analysis: null,
      snapshots: [],
      audits: [],
    });
    expect(report).toContain("A análise consolidada ainda não está disponível");
    expect(report).toContain("Nenhum snapshot disponível");
    expect(report).toContain("Nenhum evento de auditoria de usuário");
  });
});
