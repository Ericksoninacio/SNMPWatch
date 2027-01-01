import type { ComputerAlertCheckId } from "./computerAlertRules";

export type AnalyticsMetric = {
  category?: string | null;
  metricKey: string;
  label?: string | null;
  valueNumeric?: number | null;
  valueText?: string | null;
  unit?: string | null;
};

export type AnalyticsSnapshot = {
  observedAt: Date | string;
  currentUser?: string | null;
  lastUser?: string | null;
  snapshot?: {
    computer?: Record<string, unknown> | null;
    metrics?: AnalyticsMetric[];
  };
};

type Value = string | number | boolean | null;

type Sample = {
  observedAt: string;
  currentUser: string | null;
  lastUser: string | null;
  values: Map<string, Value>;
  metrics: Map<string, AnalyticsMetric>;
};

const configurationMetricPattern =
  /serial|bios|firmware|os_|secure_boot|bitlocker|defender|firewall|tpm|mac|network_(active_ip|active_interface|gateway|connection_type)|motherboard|computer_/i;
const dynamicMetricCategories = new Set([
  "cpu",
  "memory",
  "disk",
  "storage",
  "environment",
  "diagnostics",
]);

function asDate(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text || null;
}

function metricValue(metric?: AnalyticsMetric): Value {
  if (!metric) return null;
  if (
    metric.valueNumeric !== null &&
    metric.valueNumeric !== undefined &&
    Number.isFinite(metric.valueNumeric)
  )
    return metric.valueNumeric;
  return asText(metric.valueText);
}

function valueText(value: Value) {
  return value === null || value === undefined ? null : String(value);
}

function valueNumber(value: Value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

// Tolerância para comparações numéricas: ruído de ponto flutuante e variações
// de medição de até 1% (ex.: WMI reportando 238.47 vs 238.4749 ou 4096 vs 4095)
// não são alterações reais de configuração/hardware. Mudanças verdadeiras
// (capacidade de RAM, troca de disco/GPU) sempre excedem essa margem.
const NUMERIC_CHANGE_TOLERANCE = 0.01;

function sameValue(left: Value, right: Value) {
  const leftNumber = valueNumber(left);
  const rightNumber = valueNumber(right);
  if (leftNumber !== null && rightNumber !== null) {
    const diff = Math.abs(leftNumber - rightNumber);
    const scale = Math.max(Math.abs(leftNumber), Math.abs(rightNumber), 1);
    return diff <= scale * NUMERIC_CHANGE_TOLERANCE;
  }
  return valueText(left) === valueText(right);
}

function toSamples(input: AnalyticsSnapshot[]) {
  return input
    .map(snapshot => {
      const observedAt = asDate(snapshot.observedAt);
      if (!observedAt) return null;
      const values = new Map<string, Value>();
      for (const [key, value] of Object.entries(
        snapshot.snapshot?.computer ?? {}
      ))
        values.set(`config.${key}`, value as Value);
      const metrics = new Map<string, AnalyticsMetric>();
      for (const metric of snapshot.snapshot?.metrics ?? []) {
        metrics.set(metric.metricKey, metric);
        values.set(`metric.${metric.metricKey}`, metricValue(metric));
      }
      return {
        observedAt: observedAt.toISOString(),
        currentUser: asText(snapshot.currentUser),
        lastUser: asText(snapshot.lastUser),
        values,
        metrics,
      } satisfies Sample;
    })
    .filter((item): item is Sample => Boolean(item))
    .sort((left, right) => left.observedAt.localeCompare(right.observedAt));
}

function metricFrom(sample: Sample, ...keys: string[]) {
  return keys.map(key => sample.metrics.get(key)).find(Boolean);
}

function numericMetric(sample: Sample, ...keys: string[]) {
  const metric = metricFrom(sample, ...keys);
  return metricValue(metric) === null ? null : valueNumber(metricValue(metric));
}

function maxDiskUsed(sample: Sample) {
  const values = [...sample.metrics.entries()]
    .filter(
      ([key, metric]) =>
        /^disk_.+_used_percent$/i.test(key) ||
        (metric.category === "disk" && /used_percent/i.test(key))
    )
    .map(([, metric]) => valueNumber(metricValue(metric)))
    .filter((value): value is number => value !== null);
  return values.length ? Math.max(...values) : null;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function statistics(values: Array<number | null>) {
  const valid = values.filter(
    (value): value is number => value !== null && Number.isFinite(value)
  );
  if (!valid.length) return { min: null, max: null, average: null, samples: 0 };
  return {
    min: Math.min(...valid),
    max: Math.max(...valid),
    average: valid.reduce((sum, value) => sum + value, 0) / valid.length,
    samples: valid.length,
  };
}

function labelForKey(key: string) {
  return key.replace(/^(config|metric)\./, "").replace(/_/g, " ");
}

type ChangeClassification = {
  configuration: boolean;
  rule: ComputerAlertCheckId | null;
};

function classifyConfigKey(field: string): ChangeClassification {
  return {
    configuration: true,
    rule: field === "ipAddress" ? "network_change" : "system_change",
  };
}

function classifyMetric(
  metricKey: string,
  metric?: AnalyticsMetric
): ChangeClassification {
  const category = metric?.category ?? "";
  if (category === "cpu") {
    return /^cpu_(name|cores|logical_processors|max_mhz|l2_cache_kb|l3_cache_kb|virtualization)$/i.test(
      metricKey
    )
      ? { configuration: true, rule: "hardware_cpu" }
      : { configuration: false, rule: null };
  }
  if (category === "memory") {
    return /^memory_module_/i.test(metricKey) || metricKey === "memory_total_gb"
      ? { configuration: true, rule: "hardware_memory" }
      : { configuration: false, rule: null };
  }
  if (category === "storage") {
    return /^physical_disk_.+_(size_gb|state)$/i.test(metricKey)
      ? { configuration: true, rule: "hardware_storage" }
      : { configuration: false, rule: null };
  }
  if (category === "gpu") return { configuration: true, rule: "hardware_gpu" };
  if (category === "motherboard" || category === "bios") {
    return { configuration: true, rule: "hardware_board" };
  }
  if (category === "security")
    return { configuration: true, rule: "security_windows" };
  if (category === "network") {
    return /^(network_(active_ip|active_interface|gateway|connection_type)|network_interface_\d+_(name|mac|ipv4|gateway|dns))$/i.test(
      metricKey
    )
      ? { configuration: true, rule: "network_change" }
      : { configuration: false, rule: null };
  }
  if (category === "system") {
    return /^os_/i.test(metricKey) ||
      /^computer_(manufacturer|model|serial)$/i.test(metricKey)
      ? { configuration: true, rule: "system_change" }
      : { configuration: false, rule: null };
  }
  if (
    !dynamicMetricCategories.has(category) &&
    configurationMetricPattern.test(metricKey)
  ) {
    if (/motherboard|bios|firmware/i.test(metricKey))
      return { configuration: true, rule: "hardware_board" };
    if (/mac|network_/i.test(metricKey))
      return { configuration: true, rule: "network_change" };
    if (/tpm|secure_boot|bitlocker|defender|firewall/i.test(metricKey))
      return { configuration: true, rule: "security_windows" };
    return { configuration: true, rule: "system_change" };
  }
  return { configuration: false, rule: null };
}

function classifyChange(
  key: string,
  metric?: AnalyticsMetric
): ChangeClassification {
  if (key.startsWith("config."))
    return classifyConfigKey(key.slice("config.".length));
  if (key.startsWith("metric."))
    return classifyMetric(key.slice("metric.".length), metric);
  return { configuration: false, rule: null };
}

export function buildComputerAnalytics(input: AnalyticsSnapshot[]) {
  const samples = toSamples(input);
  const changes: Array<{
    key: string;
    label: string;
    before: Value;
    after: Value;
    observedAt: string;
    kind: "configuration" | "normal_usage";
    rule: ComputerAlertCheckId | null;
  }> = [];
  const allKeys = new Set(samples.flatMap(sample => [...sample.values.keys()]));
  for (const key of allKeys) {
    for (let index = 1; index < samples.length; index += 1) {
      const before = samples[index - 1].values.get(key) ?? null;
      const after = samples[index].values.get(key) ?? null;
      if (!sameValue(before, after) && (before !== null || after !== null)) {
        const metric = key.startsWith("metric.")
          ? (samples[index].metrics.get(key.slice("metric.".length)) ??
            samples[index - 1].metrics.get(key.slice("metric.".length)))
          : undefined;
        const classification = classifyChange(key, metric);
        changes.push({
          key,
          label: metric?.label || labelForKey(key),
          before,
          after,
          observedAt: samples[index].observedAt,
          kind: classification.configuration ? "configuration" : "normal_usage",
          rule: classification.rule,
        });
      }
    }
  }

  const unchangedColumns = [...allKeys]
    .filter(key => !changes.some(change => change.key === key))
    .map(key => ({
      key,
      label: labelForKey(key),
      value: samples.at(-1)?.values.get(key) ?? null,
    }))
    .sort((left, right) => left.label.localeCompare(right.label, "pt-BR"));
  const configurationChanges = changes
    .filter(change => change.kind === "configuration")
    .sort((left, right) => right.observedAt.localeCompare(left.observedAt));
  const usageChanges = changes
    .filter(change => change.kind === "normal_usage")
    .sort((left, right) => right.observedAt.localeCompare(left.observedAt));

  const reboots: Array<{
    observedAt: string;
    estimatedBootAt: string;
    previousUptimeSeconds: number;
    currentUptimeSeconds: number;
  }> = [];
  const userTimeline: Array<{
    observedAt: string;
    previousUser: string | null;
    currentUser: string | null;
    lastUser: string | null;
  }> = [];
  const intervals: number[] = [];
  for (let index = 0; index < samples.length; index += 1) {
    const current = samples[index];
    const previous = samples[index - 1];
    if (previous) {
      const interval =
        (Date.parse(current.observedAt) - Date.parse(previous.observedAt)) /
        1000;
      if (interval > 0) intervals.push(interval);
      const previousUptime = numericMetric(previous, "uptime_seconds");
      const currentUptime = numericMetric(current, "uptime_seconds");
      if (
        previousUptime !== null &&
        currentUptime !== null &&
        currentUptime + 60 < previousUptime * 0.8
      ) {
        reboots.push({
          observedAt: current.observedAt,
          estimatedBootAt: new Date(
            Date.parse(current.observedAt) - currentUptime * 1000
          ).toISOString(),
          previousUptimeSeconds: previousUptime,
          currentUptimeSeconds: currentUptime,
        });
      }
      if (previous.currentUser !== current.currentUser)
        userTimeline.push({
          observedAt: current.observedAt,
          previousUser: previous.currentUser,
          currentUser: current.currentUser,
          lastUser: current.lastUser,
        });
    } else if (current.currentUser) {
      userTimeline.push({
        observedAt: current.observedAt,
        previousUser: null,
        currentUser: current.currentUser,
        lastUser: current.lastUser,
      });
    }
  }
  const normalIntervalSeconds = median(intervals);
  const gapThresholdSeconds =
    normalIntervalSeconds === null
      ? null
      : Math.max(normalIntervalSeconds * 2, 600);
  const collectionGaps =
    gapThresholdSeconds === null
      ? []
      : intervals.flatMap((interval, index) =>
          interval > gapThresholdSeconds
            ? [
                {
                  from: samples[index].observedAt,
                  to: samples[index + 1].observedAt,
                  intervalSeconds: interval,
                  normalIntervalSeconds,
                },
              ]
            : []
        );

  const cpuValues = samples.map(sample =>
    numericMetric(sample, "cpu_usage_percent")
  );
  const memoryValues = samples.map(sample =>
    numericMetric(sample, "memory_used_percent")
  );
  const diskValues = samples.map(sample => maxDiskUsed(sample));
  const processValues = samples.map(sample =>
    numericMetric(sample, "process_count")
  );
  const freeDiskValues = samples.map(sample =>
    numericMetric(sample, "disk_C_free_gb")
  );
  const peaks = samples.flatMap(sample => {
    const cpu = numericMetric(sample, "cpu_usage_percent");
    const disk = maxDiskUsed(sample);
    return (cpu !== null && cpu >= 80) || (disk !== null && disk >= 80)
      ? [{ observedAt: sample.observedAt, cpu, disk }]
      : [];
  });

  const securityFindings: Array<{
    key: string;
    title: string;
    detail: string;
    severity: "warning" | "critical";
    rule: ComputerAlertCheckId;
  }> = [];
  const latest = samples.at(-1);
  if (latest) {
    const securityMetric = (key: string) =>
      valueText(metricValue(latest.metrics.get(key)))?.toLocaleLowerCase(
        "pt-BR"
      ) ?? "";
    const checks: Array<[string, string, string, "warning" | "critical"]> = [
      [
        "secure_boot",
        "Secure Boot desativado",
        securityMetric("secure_boot"),
        "warning",
      ],
      [
        "bitlocker_status",
        "BitLocker não está protegido",
        `${securityMetric("bitlocker_status")} ${securityMetric("bitlocker_protection")}`,
        "warning",
      ],
      [
        "defender_status",
        "Proteção em tempo real do Defender desativada",
        securityMetric("defender_status"),
        "critical",
      ],
      [
        "firewall_status",
        "Firewall do Windows sem todos os perfis ativos",
        securityMetric("firewall_status"),
        "warning",
      ],
    ];
    for (const [key, title, value, severity] of checks) {
      if (
        (key === "secure_boot" &&
          value &&
          /desativ|disabled|false|não/.test(value)) ||
        (key === "bitlocker_status" &&
          value &&
          /off|desativ|não|protection.*off|unknown/.test(value)) ||
        (key === "defender_status" &&
          value &&
          /desativ|disabled|false/.test(value)) ||
        (key === "firewall_status" && value && /0\//.test(value))
      )
        securityFindings.push({
          key,
          title,
          detail: value,
          severity,
          rule: "security_windows",
        });
    }
    for (const metric of latest.metrics.values()) {
      const text =
        `${metric.metricKey} ${metric.label ?? ""} ${valueText(metricValue(metric)) ?? ""}`.toLocaleLowerCase(
          "pt-BR"
        );
      if (
        metric.category === "storage" &&
        /health|saúde|wear|desgaste/.test(text) &&
        /unhealthy|degraded|warning|critical|falha|ruim/.test(text)
      )
        securityFindings.push({
          key: metric.metricKey,
          title: "Saúde ou desgaste do disco requer atenção",
          detail: valueText(metricValue(metric)) ?? "Sem valor",
          severity: /critical|falha|unhealthy|ruim/.test(text)
            ? "critical"
            : "warning",
          rule: "security_disk_health",
        });
    }
    const diagnostics: Array<[string, string, "warning" | "critical"]> = [
      [
        "critical_event_count_24h",
        "Eventos críticos no Windows nas últimas 24h",
        "warning",
      ],
      [
        "unexpected_shutdown_count_7d",
        "Desligamentos ou reinicializações inesperadas nos últimos 7 dias",
        "critical",
      ],
      ["problem_device_count", "Dispositivos do Windows com erro", "warning"],
    ];
    for (const [key, title, severity] of diagnostics) {
      const value = numericMetric(latest, key);
      if (value !== null && value > 0)
        securityFindings.push({
          key,
          title,
          detail: `${value}`,
          severity,
          rule: "security_diagnostics",
        });
    }
  }

  return {
    sampleCount: samples.length,
    period: {
      from: samples[0]?.observedAt ?? null,
      to: latest?.observedAt ?? null,
    },
    unchangedColumns,
    configurationChanges,
    usageChanges,
    reboots,
    userTimeline,
    collection: {
      normalIntervalSeconds,
      gapThresholdSeconds,
      gaps: collectionGaps,
    },
    resources: {
      cpu: statistics(cpuValues),
      memory: statistics(memoryValues),
      diskUsedPercent: statistics(diskValues),
      diskFreeGb: statistics(freeDiskValues),
      processes: statistics(processValues),
      peaks,
    },
    securityFindings,
  };
}

export type ComputerAnalytics = ReturnType<typeof buildComputerAnalytics>;
