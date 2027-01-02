/**
 * Inventário de componentes do computador no GLPI (processador, memória, disco,
 * placa-mãe, BIOS/firmware, placa de vídeo e bateria).
 *
 * O GLPI expõe os componentes em dois níveis:
 * - Catálogo: /DeviceProcessor, /DeviceMemory, /DeviceHardDrive,
 *   /DeviceMotherboard, /DeviceFirmware, /DeviceGraphicCard, /DeviceBattery
 * - Vínculo com o computador: /Item_DeviceProcessor, /Item_DeviceMemory, ...
 *
 * As consultas em lote (`range=0-9999`) evitam uma chamada por computador.
 * Cada endpoint falha de forma independente: se um deles não existir na versão
 * do GLPI, os demais continuam sendo importados.
 */

export type GlpiHardwareProcessor = {
  designation: string | null;
  manufacturer: string | null;
  frequencyMhz: number | null;
  cores: number | null;
  threads: number | null;
  serial: string | null;
};

export type GlpiHardwareMemoryModule = {
  designation: string | null;
  manufacturer: string | null;
  type: string | null;
  sizeMb: number | null;
  frequencyMhz: number | null;
  serial: string | null;
  busId: string | null;
};

export type GlpiHardwareDisk = {
  designation: string | null;
  manufacturer: string | null;
  interfaceType: string | null;
  capacityGb: number | null;
  rpm: number | null;
  serial: string | null;
};

export type GlpiHardwareMotherboard = {
  designation: string | null;
  manufacturer: string | null;
  chipset: string | null;
  serial: string | null;
};

export type GlpiHardwareFirmware = {
  designation: string | null;
  manufacturer: string | null;
  type: string | null;
  version: string | null;
  date: string | null;
  serial: string | null;
};

export type GlpiHardwareGraphicCard = {
  designation: string | null;
  manufacturer: string | null;
  chipset: string | null;
  memoryMb: number | null;
};

export type GlpiHardwareBattery = {
  designation: string | null;
  manufacturer: string | null;
  type: string | null;
  serial: string | null;
  designCapacityMwh: number | null;
  realCapacityMwh: number | null;
  healthPercent: number | null;
  manufacturingDate: string | null;
  voltage: number | null;
};

export type GlpiHardwareInventory = {
  processors: GlpiHardwareProcessor[];
  memories: GlpiHardwareMemoryModule[];
  disks: GlpiHardwareDisk[];
  motherboards: GlpiHardwareMotherboard[];
  firmwares: GlpiHardwareFirmware[];
  graphicCards: GlpiHardwareGraphicCard[];
  batteries: GlpiHardwareBattery[];
};

export type GlpiHardwareSummary = {
  cpu: string | null;
  cpuCores: number | null;
  cpuThreads: number | null;
  memoryTotalMb: number | null;
  memoryModules: number;
  memoryTypes: string[];
  memoryFrequencyMhz: number | null;
  disks: Array<{ model: string | null; capacityGb: number | null }>;
  motherboards: Array<{
    model: string | null;
    manufacturer: string | null;
    chipset: string | null;
  }>;
  firmwares: Array<{
    model: string | null;
    version: string | null;
    date: string | null;
  }>;
  gpus: Array<{ model: string | null; memoryMb: number | null }>;
  batteries: Array<{
    model: string | null;
    type: string | null;
    healthPercent: number | null;
    designCapacityMwh: number | null;
    realCapacityMwh: number | null;
  }>;
};

export type GlpiRequestFn = (path: string) => Promise<unknown>;

type RawRow = Record<string, unknown>;

function asText(value: unknown): string | null {
  if (typeof value === "string") {
    const text = value.trim();
    return text && text !== "0" ? text : null;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0)
    return String(value);
  return null;
}

function asPositiveNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0)
    return value;
  if (typeof value === "string") {
    const text = value.trim().replace(",", ".");
    if (!text) return null;
    const parsed = Number(text);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function rowsFrom(value: unknown): RawRow[] {
  if (Array.isArray(value)) return value as RawRow[];
  if (value && typeof value === "object") {
    const data = (value as { data?: unknown }).data;
    if (Array.isArray(data)) return data as RawRow[];
  }
  return [];
}

async function safeRows(
  request: GlpiRequestFn,
  path: string
): Promise<RawRow[]> {
  try {
    return rowsFrom(await request(path));
  } catch {
    return [];
  }
}

function buildCatalog(rows: RawRow[]): Map<number, RawRow> {
  const map = new Map<number, RawRow>();
  for (const row of rows) {
    const id = asPositiveNumber(row.id);
    if (id !== null) map.set(Math.trunc(id), row);
  }
  return map;
}

function catalogName(
  catalog: Map<number, RawRow>,
  id: unknown
): string | null {
  const numericId = asPositiveNumber(id);
  if (numericId === null) return asText(id);
  const row = catalog.get(Math.trunc(numericId));
  return asText(row?.name) ?? asText(row?.designation);
}

function manufacturerName(
  manufacturers: Map<number, RawRow>,
  id: unknown
): string | null {
  const numericId = asPositiveNumber(id);
  if (numericId === null) return asText(id);
  return asText(manufacturers.get(Math.trunc(numericId))?.name);
}

function isDeleted(row: RawRow): boolean {
  return Number(row.is_deleted ?? 0) === 1;
}

function computerIdFromItemRow(row: RawRow): number | null {
  const direct = asPositiveNumber(row.items_id);
  if (direct !== null && Number.isInteger(direct)) return direct;
  const links = Array.isArray(row.links) ? row.links : [];
  for (const link of links) {
    if (!link || typeof link !== "object") continue;
    const record = link as RawRow;
    if (String(record.rel ?? "") !== "Computer") continue;
    const match = /\/Computer\/(\d+)(?:\/|$)/.exec(String(record.href ?? ""));
    if (match) return Number(match[1]);
  }
  return null;
}

function eachComputerItem(
  rows: RawRow[],
  callback: (row: RawRow, computerId: number) => void
) {
  for (const row of rows) {
    if (String(row.itemtype ?? "").toLowerCase() !== "computer") continue;
    if (isDeleted(row)) continue;
    const computerId = computerIdFromItemRow(row);
    if (computerId === null) continue;
    callback(row, computerId);
  }
}

function emptyInventory(): GlpiHardwareInventory {
  return {
    processors: [],
    memories: [],
    disks: [],
    motherboards: [],
    firmwares: [],
    graphicCards: [],
    batteries: [],
  };
}

/**
 * Busca o inventário de hardware de todos os computadores do GLPI. Retorna um
 * mapa por ID do computador no GLPI; computadores sem nenhum componente ficam
 * de fora do mapa.
 */
export async function fetchGlpiHardwareInventory(
  request: GlpiRequestFn
): Promise<Map<number, GlpiHardwareInventory>> {
  const range = "?range=0-9999";
  const [
    manufacturerRows,
    processorCatalogRows,
    memoryCatalogRows,
    memoryTypeRows,
    hardDriveCatalogRows,
    interfaceTypeRows,
    motherboardCatalogRows,
    firmwareCatalogRows,
    firmwareTypeRows,
    graphicCardCatalogRows,
    batteryCatalogRows,
    batteryTypeRows,
    itemProcessorRows,
    itemMemoryRows,
    itemHardDriveRows,
    itemMotherboardRows,
    itemFirmwareRows,
    itemGraphicCardRows,
    itemBatteryRows,
  ] = await Promise.all([
    safeRows(request, `/Manufacturer${range}`),
    safeRows(request, `/DeviceProcessor${range}`),
    safeRows(request, `/DeviceMemory${range}`),
    safeRows(request, `/DeviceMemoryType${range}`),
    safeRows(request, `/DeviceHardDrive${range}`),
    safeRows(request, `/InterfaceType${range}`),
    safeRows(request, `/DeviceMotherboard${range}`),
    safeRows(request, `/DeviceFirmware${range}`),
    safeRows(request, `/DeviceFirmwareType${range}`),
    safeRows(request, `/DeviceGraphicCard${range}`),
    safeRows(request, `/DeviceBattery${range}`),
    safeRows(request, `/DeviceBatteryType${range}`),
    safeRows(request, `/Item_DeviceProcessor${range}`),
    safeRows(request, `/Item_DeviceMemory${range}`),
    safeRows(request, `/Item_DeviceHardDrive${range}`),
    safeRows(request, `/Item_DeviceMotherboard${range}`),
    safeRows(request, `/Item_DeviceFirmware${range}`),
    safeRows(request, `/Item_DeviceGraphicCard${range}`),
    safeRows(request, `/Item_DeviceBattery${range}`),
  ]);

  const manufacturers = buildCatalog(manufacturerRows);
  const processors = buildCatalog(processorCatalogRows);
  const memories = buildCatalog(memoryCatalogRows);
  const memoryTypes = buildCatalog(memoryTypeRows);
  const hardDrives = buildCatalog(hardDriveCatalogRows);
  const interfaceTypes = buildCatalog(interfaceTypeRows);
  const motherboards = buildCatalog(motherboardCatalogRows);
  const firmwares = buildCatalog(firmwareCatalogRows);
  const firmwareTypes = buildCatalog(firmwareTypeRows);
  const graphicCards = buildCatalog(graphicCardCatalogRows);
  const batteries = buildCatalog(batteryCatalogRows);
  const batteryTypes = buildCatalog(batteryTypeRows);

  const inventories = new Map<number, GlpiHardwareInventory>();
  const inventoryFor = (computerId: number) => {
    const current = inventories.get(computerId) ?? emptyInventory();
    inventories.set(computerId, current);
    return current;
  };

  eachComputerItem(itemProcessorRows, (row, computerId) => {
    const catalogRow = processors.get(
      Math.trunc(asPositiveNumber(row.deviceprocessors_id) ?? 0)
    );
    inventoryFor(computerId).processors.push({
      designation:
        asText(catalogRow?.designation) ?? asText(row.designation),
      manufacturer: manufacturerName(
        manufacturers,
        catalogRow?.manufacturers_id ?? row.manufacturers_id
      ),
      frequencyMhz:
        asPositiveNumber(row.frequency) ??
        asPositiveNumber(catalogRow?.frequence),
      cores:
        asPositiveNumber(row.nbcores) ??
        asPositiveNumber(catalogRow?.nbcores_default),
      threads:
        asPositiveNumber(row.nbthreads) ??
        asPositiveNumber(catalogRow?.nbthreads_default),
      serial: asText(row.serial),
    });
  });

  eachComputerItem(itemMemoryRows, (row, computerId) => {
    const catalogRow = memories.get(
      Math.trunc(asPositiveNumber(row.devicememories_id) ?? 0)
    );
    inventoryFor(computerId).memories.push({
      designation: asText(catalogRow?.designation),
      manufacturer: manufacturerName(
        manufacturers,
        catalogRow?.manufacturers_id
      ),
      type: catalogName(memoryTypes, catalogRow?.devicememorytypes_id),
      sizeMb: asPositiveNumber(row.size),
      frequencyMhz: asPositiveNumber(catalogRow?.frequence),
      serial: asText(row.serial),
      busId: asText(row.busID),
    });
  });

  eachComputerItem(itemHardDriveRows, (row, computerId) => {
    const catalogRow = hardDrives.get(
      Math.trunc(asPositiveNumber(row.deviceharddrives_id) ?? 0)
    );
    const capacityRawMb =
      asPositiveNumber(row.capacity) ??
      asPositiveNumber(catalogRow?.capacity_default);
    inventoryFor(computerId).disks.push({
      designation: asText(catalogRow?.designation),
      manufacturer: manufacturerName(
        manufacturers,
        catalogRow?.manufacturers_id
      ),
      interfaceType: catalogName(
        interfaceTypes,
        catalogRow?.interfacetypes_id
      ),
      capacityGb:
        capacityRawMb !== null
          ? Math.round((capacityRawMb / 1024) * 10) / 10
          : null,
      rpm: asPositiveNumber(catalogRow?.rpm),
      serial: asText(row.serial),
    });
  });

  eachComputerItem(itemMotherboardRows, (row, computerId) => {
    const catalogRow = motherboards.get(
      Math.trunc(asPositiveNumber(row.devicemotherboards_id) ?? 0)
    );
    inventoryFor(computerId).motherboards.push({
      designation: asText(catalogRow?.designation),
      manufacturer: manufacturerName(
        manufacturers,
        catalogRow?.manufacturers_id
      ),
      chipset: asText(catalogRow?.chipset),
      serial: asText(row.serial),
    });
  });

  eachComputerItem(itemFirmwareRows, (row, computerId) => {
    const catalogRow = firmwares.get(
      Math.trunc(asPositiveNumber(row.devicefirmwares_id) ?? 0)
    );
    inventoryFor(computerId).firmwares.push({
      designation: asText(catalogRow?.designation),
      manufacturer: manufacturerName(
        manufacturers,
        catalogRow?.manufacturers_id
      ),
      type: catalogName(firmwareTypes, catalogRow?.devicefirmwaretypes_id),
      version: asText(catalogRow?.version),
      date: asText(catalogRow?.date),
      serial: asText(row.serial),
    });
  });

  eachComputerItem(itemGraphicCardRows, (row, computerId) => {
    const catalogRow = graphicCards.get(
      Math.trunc(asPositiveNumber(row.devicegraphiccards_id) ?? 0)
    );
    inventoryFor(computerId).graphicCards.push({
      designation: asText(catalogRow?.designation),
      manufacturer: manufacturerName(
        manufacturers,
        catalogRow?.manufacturers_id
      ),
      chipset: asText(catalogRow?.chipset),
      memoryMb:
        asPositiveNumber(row.memory) ??
        asPositiveNumber(catalogRow?.memory_default),
    });
  });

  eachComputerItem(itemBatteryRows, (row, computerId) => {
    const catalogRow = batteries.get(
      Math.trunc(asPositiveNumber(row.devicebatteries_id) ?? 0)
    );
    const designCapacityMwh = asPositiveNumber(catalogRow?.capacity);
    const realCapacityMwh = asPositiveNumber(row.real_capacity);
    inventoryFor(computerId).batteries.push({
      designation: asText(catalogRow?.designation),
      manufacturer: manufacturerName(
        manufacturers,
        catalogRow?.manufacturers_id
      ),
      type: catalogName(batteryTypes, catalogRow?.devicebatterytypes_id),
      serial: asText(row.serial),
      designCapacityMwh,
      realCapacityMwh,
      healthPercent:
        designCapacityMwh !== null && realCapacityMwh !== null
          ? Math.round((realCapacityMwh / designCapacityMwh) * 100)
          : null,
      manufacturingDate: asText(row.manufacturing_date),
      voltage: asPositiveNumber(catalogRow?.voltage),
    });
  });

  const result = new Map<number, GlpiHardwareInventory>();
  for (const [computerId, inventory] of inventories) {
    if (
      inventory.processors.length > 0 ||
      inventory.memories.length > 0 ||
      inventory.disks.length > 0 ||
      inventory.motherboards.length > 0 ||
      inventory.firmwares.length > 0 ||
      inventory.graphicCards.length > 0 ||
      inventory.batteries.length > 0
    ) {
      result.set(computerId, inventory);
    }
  }
  return result;
}

/**
 * Reduz o inventário a um resumo compacto para a listagem de computadores,
 * evitando trafegar o JSON completo a cada atualização da página.
 */
export function summarizeGlpiHardware(
  inventory: GlpiHardwareInventory
): GlpiHardwareSummary {
  const firstProcessor = inventory.processors[0];
  const totalMemoryMb = inventory.memories.reduce(
    (total, memory) => total + (memory.sizeMb ?? 0),
    0
  );
  const memoryTypes = [
    ...new Set(
      inventory.memories
        .map(memory => memory.type)
        .filter((value): value is string => Boolean(value))
    ),
  ];
  const memoryFrequencyMhz =
    inventory.memories.find(memory => memory.frequencyMhz !== null)
      ?.frequencyMhz ?? null;
  return {
    cpu: firstProcessor?.designation ?? null,
    cpuCores: firstProcessor?.cores ?? null,
    cpuThreads: firstProcessor?.threads ?? null,
    memoryTotalMb: totalMemoryMb > 0 ? totalMemoryMb : null,
    memoryModules: inventory.memories.length,
    memoryTypes,
    memoryFrequencyMhz,
    disks: inventory.disks.map(disk => ({
      model: disk.designation,
      capacityGb: disk.capacityGb,
    })),
    motherboards: inventory.motherboards.map(motherboard => ({
      model: motherboard.designation,
      manufacturer: motherboard.manufacturer,
      chipset: motherboard.chipset,
    })),
    firmwares: inventory.firmwares.map(firmware => ({
      model: firmware.designation,
      version: firmware.version,
      date: firmware.date,
    })),
    gpus: inventory.graphicCards.map(card => ({
      model: card.designation,
      memoryMb: card.memoryMb,
    })),
    batteries: inventory.batteries.map(battery => ({
      model: battery.designation,
      type: battery.type,
      healthPercent: battery.healthPercent,
      designCapacityMwh: battery.designCapacityMwh,
      realCapacityMwh: battery.realCapacityMwh,
    })),
  };
}

/** Valida minimamente o JSON salvo na coluna `glpiHardwareJson`. */
export function parseGlpiHardwareJson(
  value: string | null | undefined
): GlpiHardwareInventory | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<GlpiHardwareInventory> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const collections: Array<keyof GlpiHardwareInventory> = [
      "processors",
      "memories",
      "disks",
      "motherboards",
      "firmwares",
      "graphicCards",
      "batteries",
    ];
    const inventory = emptyInventory();
    for (const key of collections) {
      const items = parsed[key];
      if (Array.isArray(items)) {
        (inventory[key] as unknown[]) = items;
      }
    }
    return inventory;
  } catch {
    return null;
  }
}
