/**
 * Agrupamento de métricas repetidas por item (módulos de memória, GPUs,
 * interfaces de rede, unidades de disco) — fonte única usada pela página de
 * detalhes do computador e pelo relatório estruturado (aba visualização).
 * Apenas organiza: não altera, arredonda nem inventa valores.
 */

export type MetricGroupMetric = {
  metricKey: string;
  label?: string | null;
  valueNumeric?: number | null;
  valueText?: string | null;
  unit?: string | null;
};

export type GroupedItemField<
  TMetric extends MetricGroupMetric = MetricGroupMetric,
> = {
  suffix: string;
  fieldLabel: string;
  metric: TMetric;
};

export type GroupedItem<TMetric extends MetricGroupMetric = MetricGroupMetric> =
  {
    id: string;
    index: number | null;
    badge: string;
    fields: GroupedItemField<TMetric>[];
  };

export type GroupedCategory<
  TMetric extends MetricGroupMetric = MetricGroupMetric,
> = {
  general: TMetric[];
  items: GroupedItem<TMetric>[];
};

export const METRIC_FIELD_LABELS: Record<string, string> = {
  model: "Modelo",
  manufacturer: "Fabricante",
  chipset: "Chipset",
  driver: "Driver",
  memory_mb: "Memória de vídeo",
  status: "Estado",
  name: "Nome",
  type: "Tipo",
  designation: "Designação",
  serial: "Serial",
  bus_id: "Banco",
  interface: "Interface",
  capacity_gb: "Capacidade",
  rpm: "Rotação",
  mac: "MAC",
  ipv4: "IPv4",
  ipv6: "IPv6",
  gateway: "Gateway",
  dns: "DNS",
  speed_mbps: "Velocidade",
  dhcp: "DHCP",
  gb: "Capacidade",
  part_number: "Modelo do módulo",
  speed_mhz: "Frequência",
  health: "Saúde SMART",
  state: "Estado operacional",
  media: "Tipo de mídia",
  temperature_c: "Temperatura",
  wear_percent: "Desgaste",
  read_errors: "Erros de leitura",
  used_percent: "Uso",
  free_gb: "Espaço livre",
  total_gb: "Capacidade",
  size_gb: "Capacidade",
  label: "Rótulo do volume",
};

export const GROUP_FIELD_ORDER: Record<string, string[]> = {
  memory: [
    "gb",
    "type",
    "manufacturer",
    "designation",
    "part_number",
    "speed_mhz",
    "serial",
    "bus_id",
  ],
  gpu: ["model", "manufacturer", "chipset", "driver", "memory_mb", "status"],
  network: [
    "name",
    "mac",
    "status",
    "ipv4",
    "ipv6",
    "gateway",
    "dns",
    "speed_mbps",
    "dhcp",
  ],
  storage: [
    "name",
    "model",
    "manufacturer",
    "interface",
    "capacity_gb",
    "rpm",
    "serial",
    "health",
    "state",
    "media",
    "size_gb",
    "temperature_c",
    "wear_percent",
    "read_errors",
  ],
  disk: ["used_percent", "free_gb", "total_gb", "label"],
};

export const GROUP_ID_HEADERS: Record<string, string> = {
  memory: "Módulo",
  gpu: "GPU",
  network: "Interface",
  storage: "Unidade",
  disk: "Unidade",
};

const PHYSICAL_DISK_FIELD_PATTERN =
  "name|health|state|media|size_gb|temperature_c|wear_percent|read_errors";

/**
 * Agrupa métricas repetidas por índice numérico ou nome (módulos de memória,
 * GPUs, interfaces de rede, unidades de disco) em itens identificados;
 * campos únicos permanecem em "general".
 */
export function groupMetricsByItem<TMetric extends MetricGroupMetric>(
  category: string,
  metrics: TMetric[]
): GroupedCategory<TMetric> {
  const general: TMetric[] = [];
  const items: GroupedItem<TMetric>[] = [];
  const byId = new Map<string, GroupedItem<TMetric>>();

  const ensureItem = (
    id: string,
    badge: string,
    index: number | null
  ): GroupedItem<TMetric> => {
    let item = byId.get(id);
    if (!item) {
      item = { id, index, badge, fields: [] };
      byId.set(id, item);
      items.push(item);
    }
    return item;
  };

  for (const metric of metrics) {
    const key = metric.metricKey;
    let match: RegExpMatchArray | null = null;
    let itemId = "";
    let badge = "";
    let index: number | null = null;
    let suffix = "";

    if (
      category === "memory" &&
      (match = key.match(/^memory_module_(\d+)_(.+)$/))
    ) {
      index = Number(match[1]);
      itemId = `memory-module-${match[1]}`;
      badge = match[1];
      suffix = match[2];
    } else if (category === "gpu" && (match = key.match(/^gpu_(\d+)_(.+)$/))) {
      index = Number(match[1]);
      itemId = `gpu-${match[1]}`;
      badge = `GPU ${match[1]}`;
      suffix = match[2];
    } else if (
      category === "network" &&
      (match = key.match(/^network_interface_(\d+)_(.+)$/))
    ) {
      index = Number(match[1]);
      itemId = `network-interface-${match[1]}`;
      badge = `Interface ${match[1]}`;
      suffix = match[2];
    } else if (
      category === "disk" &&
      (match = key.match(/^disk_([A-Za-z])_(.+)$/))
    ) {
      itemId = `disk-drive-${match[1].toUpperCase()}`;
      badge = `Unidade ${match[1].toUpperCase()}:`;
      suffix = match[2];
    } else if (
      category === "storage" &&
      (match = key.match(
        new RegExp(`^physical_disk_(.+)_(${PHYSICAL_DISK_FIELD_PATTERN})$`)
      ))
    ) {
      itemId = `physical-disk-${match[1]}`;
      badge = match[1];
      suffix = match[2];
    } else if (
      category === "storage" &&
      (match = key.match(
        /^glpi_disk_(\d+)_(model|manufacturer|interface|capacity_gb|rpm|serial)$/
      ))
    ) {
      index = Number(match[1]);
      itemId = `glpi-disk-${match[1]}`;
      badge = `Disco ${match[1]}`;
      suffix = match[2];
    }

    if (!match) {
      general.push(metric);
      continue;
    }

    const item = ensureItem(itemId, badge, index);
    item.fields.push({
      suffix,
      fieldLabel: METRIC_FIELD_LABELS[suffix] ?? suffix,
      metric,
    });
  }

  const order = GROUP_FIELD_ORDER[category] ?? [];
  const orderIndex = (suffix: string) => {
    const position = order.indexOf(suffix);
    return position < 0 ? order.length : position;
  };

  let storageCounter = 0;
  for (const item of items) {
    item.fields.sort((a, b) => orderIndex(a.suffix) - orderIndex(b.suffix));
    if (category === "storage") {
      storageCounter += 1;
      item.badge = String(storageCounter);
    }
  }

  items.sort((a, b) =>
    a.index !== null && b.index !== null ? a.index - b.index : 0
  );

  return { general, items };
}

/**
 * União dos campos (sufixos) de todos os itens de uma categoria, na ordem
 * definida em GROUP_FIELD_ORDER — usada para montar as colunas das tabelas.
 */
export function groupedFieldSuffixes(
  category: string,
  items: GroupedItem[]
): string[] {
  const suffixes: string[] = [];
  for (const item of items) {
    for (const field of item.fields) {
      if (!suffixes.includes(field.suffix)) suffixes.push(field.suffix);
    }
  }
  const order = GROUP_FIELD_ORDER[category] ?? [];
  suffixes.sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? order.length : ia) - (ib < 0 ? order.length : ib);
  });
  return suffixes;
}
