import {
  GROUP_ID_HEADERS,
  METRIC_FIELD_LABELS,
  groupedFieldSuffixes,
  groupMetricsByItem,
} from "./metricGroups";

type Nullable<T> = T | null | undefined;

export type ComputerReportMetric = {
  category?: string | null;
  metricKey: string;
  label?: string | null;
  valueNumeric?: number | null;
  valueText?: string | null;
  unit?: string | null;
};

export type ComputerReportSnapshot = {
  id: number;
  observedAt: Date | string;
  currentUser: string | null;
  lastUser?: string | null;
  snapshot: {
    computer?: Record<string, string | number | null> | null;
    metrics: ComputerReportMetric[];
  };
};

export type ComputerReportAudit = {
  id: number;
  observedAt: Date | string;
  previousUser: string | null;
  newUser: string | null;
  snapshot: {
    computer?: Record<string, string | number | null> | null;
    metrics: ComputerReportMetric[];
  };
};

export type ComputerReportDevice = {
  id: number;
  name: string;
  ipAddress?: string | null;
  domainName?: string | null;
  groupName?: string | null;
  osName?: string | null;
  osVersion?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  location?: string | null;
  deviceType?: string | null;
  status?: string | null;
  agentLastSeenAt?: Date | string | null;
  lastCheckedAt?: Date | string | null;
};

type NumericStats = {
  min: number | null;
  max: number | null;
  average: number | null;
  samples: number;
};

export type ComputerReportAnalysis = {
  sampleCount: number;
  period?: { from: string | null; to: string | null };
  unchangedColumns: Array<{ key: string; label: string; value: unknown }>;
  configurationChanges: Array<{
    key: string;
    label: string;
    before: unknown;
    after: unknown;
    observedAt: string;
    rule?: string | null;
  }>;
  usageChanges: Array<{
    key: string;
    label: string;
    before: unknown;
    after: unknown;
    observedAt: string;
    rule?: string | null;
  }>;
  reboots: Array<{
    observedAt: string;
    estimatedBootAt: string;
    previousUptimeSeconds?: number;
    currentUptimeSeconds?: number;
  }>;
  userTimeline: Array<{
    observedAt: string;
    previousUser: string | null;
    currentUser: string | null;
    lastUser?: string | null;
  }>;
  collection: {
    normalIntervalSeconds: number | null;
    gapThresholdSeconds?: number | null;
    gaps: Array<{ from: string; to: string; intervalSeconds: number }>;
  };
  resources: {
    cpu: NumericStats;
    memory: NumericStats;
    diskUsedPercent: NumericStats;
    diskFreeGb: NumericStats;
    processes: NumericStats;
    peaks: Array<{
      observedAt: string;
      cpu: number | null;
      disk: number | null;
    }>;
  };
  securityFindings: Array<{
    key: string;
    title: string;
    detail: string;
    severity: "warning" | "critical";
    rule?: string | null;
  }>;
};

export type ComputerReportInput = {
  device: ComputerReportDevice;
  analysis: Nullable<ComputerReportAnalysis>;
  snapshots: ComputerReportSnapshot[];
  audits: ComputerReportAudit[];
  generatedAt?: Date;
};

const RULE_LABELS: Record<string, string> = {
  hardware_memory: "Mudança de memória RAM",
  hardware_storage: "Mudança de disco físico",
  hardware_gpu: "Mudança de GPU",
  hardware_cpu: "Mudança de processador",
  hardware_board: "Mudança de placa-mãe/BIOS",
  security_windows: "Segurança do Windows",
  security_disk_health: "Saúde e desgaste dos discos",
  security_diagnostics: "Diagnóstico e estabilidade do Windows",
  resource_peak: "Pico de CPU ou disco ≥ 80%",
  collection_gap: "Lacuna na coleta do agente",
  reboot: "Reinicialização detectada",
  network_change: "Mudança de rede",
  user_change: "Troca de usuário",
  system_change: "Mudança de sistema/identificação",
};

const RULE_DESCRIPTIONS: Array<[string, string]> = [
  [
    "hardware_memory",
    "Mudança em módulos de memória RAM (fabricante, part number, capacidade, velocidade ou total).",
  ],
  [
    "hardware_storage",
    "Mudança em discos físicos (capacidade ou estado operacional).",
  ],
  ["hardware_gpu", "Mudança ou remoção de GPU/driver de vídeo."],
  [
    "hardware_cpu",
    "Mudança em modelo, núcleos, threads, cache ou virtualização do processador.",
  ],
  ["hardware_board", "Mudança em placa-mãe, BIOS ou tipo de firmware."],
  [
    "security_windows",
    "Mudanças em TPM, Secure Boot, BitLocker, Defender ou Firewall.",
  ],
  [
    "security_disk_health",
    "Saúde SMART, desgaste ou temperatura dos discos físicos.",
  ],
  [
    "security_diagnostics",
    "Eventos críticos, desligamentos inesperados e dispositivos com erro no Windows.",
  ],
  ["resource_peak", "Leituras de CPU ou disco iguais ou superiores a 80%."],
  [
    "collection_gap",
    "Intervalo entre snapshots maior que o dobro do intervalo mediano (mínimo de 10 minutos).",
  ],
  [
    "reboot",
    "Queda do uptime em mais de 20% com redução superior a 60 segundos entre leituras.",
  ],
  [
    "network_change",
    "Mudanças em IP ativo, interface ativa, gateway, tipo de conexão, MAC/DNS ou IPv4.",
  ],
  ["user_change", "Troca do usuário interativo atual entre snapshots."],
  [
    "system_change",
    "Mudanças em sistema operacional, fabricante, modelo, número de série ou IP cadastrado.",
  ],
];

const CATEGORY_LABELS: Record<string, string> = {
  battery: "Bateria",
  bios: "BIOS e firmware",
  cpu: "Processador",
  diagnostics: "Diagnóstico",
  disk: "Discos",
  environment: "Ambiente",
  gpu: "GPU",
  memory: "Memória",
  motherboard: "Placa-mãe",
  network: "Rede",
  programs: "Programas instalados",
  security: "Segurança",
  storage: "Armazenamento",
  system: "Sistema",
};

function cell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const text =
    typeof value === "object"
      ? JSON.stringify(value)
      : typeof value === "boolean"
        ? value
          ? "sim"
          : "não"
        : String(value);
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim() || "—";
}

function isoDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function localDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString("pt-BR");
}

function dateWithIso(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return `${isoDate(value)} (${localDate(value)})`;
}

function numberText(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return "—";
  return value.toLocaleString("pt-BR", { maximumFractionDigits: digits });
}

function percentText(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return "—";
  return `${numberText(value, 1)}%`;
}

function metricText(metric: ComputerReportMetric | undefined): string {
  if (!metric) return "—";
  if (metric.valueText) return metric.valueText;
  if (metric.valueNumeric === null || metric.valueNumeric === undefined)
    return "—";
  const number = metric.valueNumeric.toLocaleString("pt-BR", {
    maximumFractionDigits: 2,
  });
  return metric.unit ? `${number} ${metric.unit}` : number;
}

function metricNumber(
  metrics: ComputerReportMetric[],
  ...keys: string[]
): number | null {
  for (const key of keys) {
    const metric = metrics.find(
      item => item.metricKey.toLowerCase() === key.toLowerCase()
    );
    if (
      metric &&
      metric.valueNumeric !== null &&
      metric.valueNumeric !== undefined &&
      Number.isFinite(metric.valueNumeric)
    )
      return metric.valueNumeric;
  }
  return null;
}

function table(headers: string[], rows: string[][]): string[] {
  if (!rows.length) return [];
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map(row => `| ${row.join(" | ")} |`),
  ];
}

function formatStatsRow(
  label: string,
  stats: NumericStats,
  unit: string
): string[] {
  return [
    label,
    numberText(stats.min),
    numberText(stats.average),
    numberText(stats.max),
    String(stats.samples),
    unit,
  ];
}

function normalizeRuleLabel(rule: string | null | undefined): string {
  if (!rule) return "Outros";
  return RULE_LABELS[rule] ?? rule;
}

function ruleCategory(rule: string | null | undefined): string {
  if (!rule) return "Outros";
  if (rule.startsWith("hardware_")) return "Hardware";
  if (rule === "network_change") return "Rede";
  if (rule === "security_windows") return "Segurança do Windows";
  return "Sistema e identificação";
}

function resolveLabel(
  key: string,
  snapshots: Array<ComputerReportSnapshot | ComputerReportAudit>
): string {
  if (key.startsWith("metric.")) {
    const metricKey = key.slice("metric.".length);
    for (const snapshot of snapshots) {
      const metric = snapshot.snapshot.metrics.find(
        item => item.metricKey === metricKey
      );
      if (metric?.label) return metric.label;
    }
    return metricKey;
  }
  return key.replace(/^config\./, "");
}

function buildLatestSnapshotSection(
  snapshot: ComputerReportSnapshot | undefined,
  formatDate: (value: Date | string | null | undefined) => string,
  showKeys: boolean
) {
  if (!snapshot) return ["Nenhum snapshot de agente disponível."];
  const lines: string[] = [
    `Leitura mais recente: **${formatDate(snapshot.observedAt)}**`,
    "",
  ];
  if (
    snapshot.snapshot.computer &&
    Object.keys(snapshot.snapshot.computer).length
  ) {
    lines.push("### Campos do computador no último snapshot", "");
    lines.push(
      ...table(
        ["Campo", "Valor"],
        Object.entries(snapshot.snapshot.computer).map(([key, value]) => [
          cell(key),
          cell(value),
        ])
      )
    );
    lines.push("");
  }

  const grouped = new Map<string, ComputerReportMetric[]>();
  for (const metric of snapshot.snapshot.metrics) {
    const category = metric.category || "outros";
    const list = grouped.get(category) ?? [];
    list.push(metric);
    grouped.set(category, list);
  }
  if (!grouped.size) {
    lines.push("Nenhuma métrica no snapshot mais recente.");
    return lines;
  }

  lines.push("### Métricas do último snapshot", "");
  for (const [category, metrics] of [...grouped.entries()].sort(([a], [b]) =>
    a.localeCompare(b, "pt-BR")
  )) {
    lines.push(
      `#### ${CATEGORY_LABELS[category] || category} (${metrics.length})`,
      ""
    );
    if (showKeys) {
      // Versão do assistente: tabela plana com a metricKey (referência
      // máquina-legível para o diagnóstico).
      lines.push(
        ...table(
          ["Chave", "Rótulo", "Valor"],
          metrics
            .slice()
            .sort((a, b) => a.metricKey.localeCompare(b.metricKey))
            .map(metric => [
              `\`${metric.metricKey}\``,
              cell(metric.label || metric.metricKey),
              cell(metricText(metric)),
            ])
        )
      );
    } else {
      // Versão humana: campos individuais separados e itens agrupados
      // (módulos, GPUs, interfaces, unidades), como na página de detalhes.
      const groups = groupMetricsByItem(category, metrics);
      if (groups.general.length) {
        lines.push(
          ...table(
            ["Rótulo", "Valor"],
            groups.general.map(metric => [
              cell(metric.label || metric.metricKey),
              cell(metricText(metric)),
            ])
          ),
          ""
        );
      }
      if (groups.items.length) {
        const suffixes = groupedFieldSuffixes(category, groups.items);
        const valueOf = (
          item: (typeof groups.items)[number],
          suffix: string
        ) => {
          const field = item.fields.find(f => f.suffix === suffix);
          if (!field) return "—";
          // metricText já inclui a unidade em valores numéricos.
          return metricText(field.metric);
        };
        lines.push(
          ...table(
            [
              GROUP_ID_HEADERS[category] ?? "Item",
              ...suffixes.map(suffix => METRIC_FIELD_LABELS[suffix] ?? suffix),
            ],
            groups.items.map(item => [
              cell(item.badge),
              ...suffixes.map(suffix => cell(valueOf(item, suffix))),
            ])
          )
        );
      }
    }
    lines.push("");
  }
  return lines;
}

export type ComputerReportAudience = "assistente" | "humano";

export function buildComputerReportMarkdown(
  input: ComputerReportInput,
  audience: ComputerReportAudience = "assistente"
): string {
  const { device, analysis, snapshots, audits } = input;
  const latest = snapshots[0];
  const generatedAt = input.generatedAt ?? new Date();
  const isHuman = audience === "humano";
  const lines: string[] = [];
  // Numeração dinâmica: a versão humana omite seções voltadas ao assistente.
  let sectionNumber = 0;
  const section = (title: string) => `## ${++sectionNumber}. ${title}`;
  // Datas: ISO + local para o assistente; apenas data e hora local para humanos.
  const formatDate = (value: Date | string | null | undefined) =>
    isHuman ? localDate(value) : dateWithIso(value);

  lines.push(
    isHuman
      ? "# Relatório do computador"
      : "# Relatório do computador para análise por assistente",
    ""
  );
  lines.push(`Gerado pelo SNMPWatch em **${formatDate(generatedAt)}**.`, "");
  lines.push(
    isHuman
      ? "Resumo do estado da máquina, evidências e histórico coletados pelo agente SNMPWatch."
      : "Este documento foi estruturado para ser copiado e enviado a um assistente ou modelo de IA. Ele reúne o contexto da máquina, o resumo calculado e as evidências necessárias para diagnóstico, sem exigir o download dos arquivos CSV.",
    ""
  );

  if (!isHuman) {
    lines.push(section("Objetivo e instruções para o assistente"), "");
    lines.push(
      "- **Papel:** atuar como analista sênior de infraestrutura Windows."
    );
    lines.push(
      "- **Tarefa:** avaliar o estado do computador e explicar o que merece atenção usando somente os dados deste relatório."
    );
    lines.push(
      "- **Formato de resposta esperado:** (1) resumo do estado geral; (2) principais riscos ou problemas com evidências; (3) causas prováveis sem afirmar o que os dados não provam; (4) ações recomendadas em ordem de prioridade; (5) dados ausentes que impedem uma conclusão melhor."
    );
    lines.push(
      "- **Cuidados:** não invente leituras, não trate variação normal de uso como alteração de configuração e diferencie fatos coletados de hipóteses."
    );
    lines.push(
      "- **Critério de gravidade:** priorize achados marcados como `critical` e valores de disco/CPU persistentemente altos; valores em `%` estão na escala de 0 a 100."
    );
    lines.push(
      '- **Limiares do SNMPWatch:** consulte a seção "Regras, limiares e dicionário de dados" antes de interpretar achados.'
    );
    lines.push("");
  }

  lines.push(section("Contexto do computador"), "");
  lines.push(
    ...table(
      ["Campo", "Valor"],
      [
        ["ID interno", String(device.id)],
        ["Hostname", cell(device.name)],
        ["Endereço IP cadastrado", cell(device.ipAddress)],
        ["Domínio", cell(device.domainName)],
        ["Grupo", cell(device.groupName)],
        ["Tipo", cell(device.deviceType)],
        ["Sistema operacional", cell(device.osName)],
        ["Versão do sistema", cell(device.osVersion)],
        ["Fabricante", cell(device.manufacturer)],
        ["Modelo", cell(device.model)],
        ["Número de série", cell(device.serialNumber)],
        ["Localização", cell(device.location)],
        ["Status atual", cell(device.status)],
        [
          "Último contato do agente",
          device.agentLastSeenAt ? formatDate(device.agentLastSeenAt) : "—",
        ],
        [
          "Última verificação",
          device.lastCheckedAt ? formatDate(device.lastCheckedAt) : "—",
        ],
        ["Usuário atual (último snapshot)", cell(latest?.currentUser ?? "—")],
        ["Último usuário (último snapshot)", cell(latest?.lastUser ?? "—")],
      ]
    )
  );
  lines.push("");

  lines.push(section("Resumo executivo"), "");
  if (!analysis) {
    lines.push(
      "A análise consolidada ainda não está disponível para esta máquina."
    );
    lines.push("");
  } else {
    const critical =
      analysis.securityFindings.some(item => item.severity === "critical") ||
      (analysis.resources.diskUsedPercent.max ?? 0) >= 90;
    const attention =
      !critical &&
      (analysis.securityFindings.length > 0 ||
        analysis.resources.peaks.length > 0 ||
        (analysis.resources.diskUsedPercent.max ?? 0) >= 80);
    const state = critical
      ? "Risco elevado"
      : attention
        ? "Requer atenção"
        : "Operação estável";
    lines.push(`- **Estado calculado:** ${state}`);
    lines.push(
      `- **Período analisado:** ${formatDate(analysis.period?.from)} até ${formatDate(analysis.period?.to)}`
    );
    lines.push(`- **Snapshots analisados:** ${analysis.sampleCount}`);
    lines.push(
      `- **Intervalo normal de coleta:** ${
        analysis.collection.normalIntervalSeconds === null
          ? "não determinado"
          : `${numberText(analysis.collection.normalIntervalSeconds, 0)} s (~${numberText((analysis.collection.normalIntervalSeconds ?? 0) / 60, 1)} min)`
      }`
    );
    lines.push(
      `- **Limiar de lacuna de coleta:** ${
        analysis.collection.gapThresholdSeconds !== undefined &&
        analysis.collection.gapThresholdSeconds !== null
          ? `${numberText(analysis.collection.gapThresholdSeconds, 0)} s`
          : "não determinado"
      }`
    );
    lines.push("");
    lines.push(
      ...table(
        ["Indicador", "Valor"],
        [
          [
            "Alterações reais de configuração/hardware",
            String(analysis.configurationChanges.length),
          ],
          ["Reinicializações estimadas", String(analysis.reboots.length)],
          ["Trocas/eventos de usuário", String(analysis.userTimeline.length)],
          ["Lacunas de coleta", String(analysis.collection.gaps.length)],
          ["Picos de CPU/disco ≥ 80%", String(analysis.resources.peaks.length)],
          [
            "Achados de segurança/estabilidade",
            String(analysis.securityFindings.length),
          ],
          [
            "Achados críticos",
            String(
              analysis.securityFindings.filter(
                item => item.severity === "critical"
              ).length
            ),
          ],
          ["Eventos de auditoria de usuário", String(audits.length)],
        ]
      )
    );
    lines.push("");

    lines.push(section("Recursos (estatísticas do período)"), "");
    lines.push(
      ...table(
        ["Recurso", "Mínimo", "Média", "Máximo", "Amostras", "Unidade"],
        [
          formatStatsRow("CPU", analysis.resources.cpu, "%"),
          formatStatsRow("Memória", analysis.resources.memory, "%"),
          formatStatsRow(
            "Disco usado (pior disco)",
            analysis.resources.diskUsedPercent,
            "%"
          ),
          formatStatsRow(
            "Disco livre (C:)",
            analysis.resources.diskFreeGb,
            "GB"
          ),
          formatStatsRow("Processos", analysis.resources.processes, "contagem"),
        ]
      )
    );
    lines.push("");
    if (analysis.resources.peaks.length) {
      lines.push("### Picos de CPU ou disco ≥ 80%", "");
      lines.push(
        ...table(
          ["Data", "CPU", "Disco"],
          analysis.resources.peaks.map(item => [
            formatDate(item.observedAt),
            percentText(item.cpu),
            percentText(item.disk),
          ])
        )
      );
      lines.push("");
    } else {
      lines.push("Nenhum pico de CPU ou disco ≥ 80% foi registrado.", "");
    }

    lines.push(section("Segurança e estabilidade"), "");
    if (analysis.securityFindings.length) {
      lines.push(
        ...table(
          ["Gravidade", "Regra", "Achado", "Detalhe/valor observado"],
          analysis.securityFindings.map(item => [
            item.severity,
            cell(normalizeRuleLabel(item.rule)),
            cell(item.title),
            cell(item.detail),
          ])
        )
      );
    } else {
      lines.push(
        "Nenhum ponto de atenção de segurança ou estabilidade foi detectado."
      );
    }
    lines.push("");

    lines.push(section("Alterações reais de configuração e hardware"), "");
    lines.push(
      "Somente mudanças classificadas como configuração/hardware entram aqui; variações de uso (CPU, memória, disco, processos) ficam nas estatísticas e picos.",
      ""
    );
    if (analysis.configurationChanges.length) {
      const categories = [
        "Hardware",
        "Rede",
        "Segurança do Windows",
        "Sistema e identificação",
        "Outros",
      ];
      for (const category of categories) {
        const changes = analysis.configurationChanges.filter(
          item => ruleCategory(item.rule) === category
        );
        if (!changes.length) continue;
        lines.push(`### ${category}`, "");
        lines.push(
          ...table(
            ["Data", "Regra", "Campo", "Antes", "Depois"],
            changes.map(item => [
              formatDate(item.observedAt),
              cell(normalizeRuleLabel(item.rule)),
              cell(item.label),
              cell(item.before),
              cell(item.after),
            ])
          )
        );
        lines.push("");
      }
    } else {
      lines.push(
        "Nenhuma alteração real de configuração, hardware, sistema, rede ou segurança foi detectada no período.",
        ""
      );
    }

    lines.push(section("Linha do tempo de usuários"), "");
    if (analysis.userTimeline.length) {
      lines.push(
        "O primeiro evento pode representar apenas a leitura inicial do usuário conectado, e não necessariamente uma troca.",
        ""
      );
      lines.push(
        ...table(
          ["Data", "Usuário anterior", "Usuário atual", "Último usuário"],
          analysis.userTimeline.map(item => [
            formatDate(item.observedAt),
            cell(item.previousUser ?? "Sem usuário"),
            cell(item.currentUser ?? "Sem usuário"),
            cell(item.lastUser ?? "—"),
          ])
        )
      );
    } else {
      lines.push("Nenhuma troca de usuário foi detectada no período.");
    }
    lines.push("");

    lines.push(section("Reinicializações estimadas"), "");
    if (analysis.reboots.length) {
      lines.push(
        "A estimativa usa a queda do uptime entre snapshots consecutivos; pode haver pequena imprecisão no horário de boot.",
        ""
      );
      lines.push(
        ...table(
          [
            "Leitura",
            "Início estimado",
            "Uptime anterior (s)",
            "Uptime atual (s)",
          ],
          analysis.reboots.map(item => [
            formatDate(item.observedAt),
            formatDate(item.estimatedBootAt),
            numberText(item.previousUptimeSeconds, 0),
            numberText(item.currentUptimeSeconds, 0),
          ])
        )
      );
    } else {
      lines.push("Nenhuma reinicialização foi estimada no período.");
    }
    lines.push("");

    lines.push(section("Lacunas de coleta"), "");
    if (analysis.collection.gaps.length) {
      lines.push(
        ...table(
          ["De", "Até", "Intervalo", "Limiar normal"],
          analysis.collection.gaps.map(item => [
            formatDate(item.from),
            formatDate(item.to),
            `${numberText(item.intervalSeconds, 0)} s (${numberText(item.intervalSeconds / 60, 1)} min)`,
            `${numberText(analysis.collection.gapThresholdSeconds ?? null, 0)} s`,
          ])
        )
      );
    } else {
      lines.push(
        "Nenhuma lacuna acima do limiar normal foi detectada no período."
      );
    }
    lines.push("");
  }

  lines.push(
    section("Auditoria de trocas de usuário (com snapshot da coleta)"),
    ""
  );
  if (audits.length) {
    lines.push(
      ...table(
        [
          "Data",
          "Usuário anterior",
          "Novo usuário",
          "CPU",
          "RAM",
          "Disco",
          "Uptime",
        ],
        audits.slice(0, 30).map(audit => {
          const uptime = metricNumber(audit.snapshot.metrics, "uptime_seconds");
          return [
            formatDate(audit.observedAt),
            cell(audit.previousUser ?? "Sem usuário"),
            cell(audit.newUser ?? "Sem usuário"),
            percentText(
              metricNumber(audit.snapshot.metrics, "cpu_usage_percent")
            ),
            percentText(
              metricNumber(audit.snapshot.metrics, "memory_used_percent")
            ),
            percentText(
              metricNumber(audit.snapshot.metrics, "disk_C_used_percent")
            ),
            uptime === null ? "—" : `${numberText(uptime / 3600, 1)} h`,
          ];
        })
      )
    );
    lines.push("");
    lines.push(
      "Cada evento de auditoria possui um snapshot completo próprio; os valores acima são um recorte dos recursos no momento do evento. O histórico completo está listado na seção seguinte.",
      ""
    );
  } else {
    lines.push("Nenhum evento de auditoria de usuário foi registrado.", "");
  }

  lines.push(section("Histórico recente de snapshots"), "");
  if (snapshots.length) {
    lines.push(
      ...table(
        ["Data", "Usuário", "CPU", "RAM", "Disco C:", "Uptime (h)"],
        snapshots.slice(0, 30).map(snapshot => {
          const uptime = metricNumber(
            snapshot.snapshot.metrics,
            "uptime_seconds"
          );
          return [
            formatDate(snapshot.observedAt),
            cell(snapshot.currentUser ?? "Sem usuário"),
            percentText(
              metricNumber(snapshot.snapshot.metrics, "cpu_usage_percent")
            ),
            percentText(
              metricNumber(snapshot.snapshot.metrics, "memory_used_percent")
            ),
            percentText(
              metricNumber(snapshot.snapshot.metrics, "disk_C_used_percent")
            ),
            uptime === null ? "—" : numberText(uptime / 3600, 1),
          ];
        })
      )
    );
    lines.push("");
    if (snapshots.length > 30) {
      lines.push(
        `Exibidos os 30 snapshots mais recentes de ${snapshots.length} disponíveis neste relatório.`,
        ""
      );
    }
  } else {
    lines.push("Nenhum snapshot disponível.", "");
  }

  lines.push(section("Inventário e métricas atuais (último snapshot)"), "");
  lines.push(...buildLatestSnapshotSection(latest, formatDate, !isHuman));
  lines.push("");

  lines.push(section("Configuração estável no período"), "");
  if (analysis?.unchangedColumns.length) {
    const allSnapshots = [...snapshots, ...audits];
    lines.push(
      ...table(
        ["Campo", "Valor atual"],
        analysis.unchangedColumns.map(item => [
          cell(resolveLabel(item.key, allSnapshots)),
          cell(item.value),
        ])
      )
    );
  } else {
    lines.push("Sem dados de configuração estável para exibir.");
  }
  lines.push("");

  if (!isHuman) {
    lines.push(section("Regras, limiares e dicionário de dados"), "");
    lines.push(
      ...table(
        ["Identificador da regra", "Significado", "O que indica"],
        RULE_DESCRIPTIONS.map(([rule, description]) => [
          `\`${rule}\``,
          RULE_LABELS[rule] ?? rule,
          description,
        ])
      )
    );
    lines.push("");
    lines.push("### Definições usadas no cálculo", "");
    lines.push(
      '- **Estatísticas:** mínimo, média e máximo calculados apenas sobre leituras numéricas válidas; "amostras" é a quantidade de leituras válidas.'
    );
    lines.push("- **Pico:** leitura de CPU ≥ 80% ou de qualquer disco ≥ 80%.");
    lines.push(
      "- **Reinicialização:** queda do uptime em mais de 20% com redução superior a 60 segundos entre snapshots consecutivos."
    );
    lines.push(
      "- **Lacuna de coleta:** intervalo entre snapshots maior que o dobro do intervalo mediano, com mínimo de 600 segundos."
    );
    lines.push(
      "- **Alteração de configuração:** mudança de valor em chave estática (hardware, sistema, rede ou segurança), separada de variações normais de uso."
    );
    lines.push(
      "- **Unidades:** CPU, memória e disco em percentual de 0 a 100; disco livre em GB; uptime em segundos; intervalos em segundos."
    );
    lines.push(
      "- **Limitações:** o relatório é derivado dos snapshots recebidos do agente; eventos entre coletas podem não aparecer, e a classificação depende das chaves enviadas pelo agente."
    );
    lines.push("");
    lines.push("---", "");
    lines.push(
      "Fim do relatório. Use as seções 3 a 5 para o diagnóstico inicial e as seções 6 a 12 como evidência de apoio."
    );
    lines.push("");
  }

  return lines.join("\n");
}

export const COMPUTER_REPORT_RULE_LABELS = RULE_LABELS;
