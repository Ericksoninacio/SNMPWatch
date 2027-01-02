import { describe, expect, it } from "vitest";
import {
  fetchGlpiHardwareInventory,
  parseGlpiHardwareJson,
  summarizeGlpiHardware,
} from "./glpiHardware";

const rowsByPath: Record<string, unknown> = {
  "/Manufacturer": [
    { id: 10, name: "BYD" },
    { id: 11, name: "Dell Inc." },
    { id: 15, name: "Intel(R) Corporation" },
  ],
  "/DeviceProcessor": [
    {
      id: 2,
      designation: "11th Gen Intel Core i5-1135G7 @ 2.40GHz",
      frequence: 2400,
      manufacturers_id: 15,
    },
  ],
  "/DeviceMemory": [
    {
      id: 2,
      designation: "DDR4 - SODIMM",
      frequence: "3200",
      devicememorytypes_id: 5,
      manufacturers_id: 0,
    },
  ],
  "/DeviceMemoryType": [{ id: 5, name: "DDR4" }],
  "/DeviceHardDrive": [
    {
      id: 2,
      designation: "BC711 NVMe SK hynix 256GB",
      interfacetypes_id: 32,
      manufacturers_id: 0,
    },
  ],
  "/InterfaceType": [{ id: 32, name: "NVME" }],
  "/DeviceMotherboard": [
    {
      id: 1,
      designation: "Placa-mãe Dell",
      chipset: "Intel Tiger Lake",
      manufacturers_id: 11,
    },
  ],
  "/DeviceFirmware": [
    {
      id: 74,
      designation: "Dell Inc. BIOS",
      version: "1.46.0",
      date: "2025-12-26",
      manufacturers_id: 11,
      devicefirmwaretypes_id: 1,
    },
  ],
  "/DeviceFirmwareType": [{ id: 1, name: "BIOS" }],
  "/DeviceGraphicCard": [
    {
      id: 2,
      designation: "Intel(R) Iris(R) Xe Graphics",
      chipset: "Intel(R) Iris(R) Xe Graphics Family",
    },
  ],
  "/DeviceBattery": [
    {
      id: 1,
      designation: "DELL PG8YJ18",
      manufacturers_id: 10,
      capacity: 41006,
      devicebatterytypes_id: 1,
      voltage: 0,
    },
  ],
  "/DeviceBatteryType": [{ id: 1, name: "NCM" }],
  "/Item_DeviceProcessor": [
    {
      id: 3,
      items_id: 3,
      itemtype: "Computer",
      deviceprocessors_id: 2,
      frequency: 2400,
      nbcores: 4,
      nbthreads: 8,
      is_deleted: 0,
    },
  ],
  "/Item_DeviceMemory": [
    {
      id: 412,
      items_id: 3,
      itemtype: "Computer",
      devicememories_id: 2,
      size: 8192,
      serial: "073B0C6E",
      busID: "1",
      is_deleted: 0,
    },
    {
      id: 413,
      items_id: 3,
      itemtype: "Computer",
      devicememories_id: 2,
      size: 8192,
      serial: "000000A7",
      busID: "2",
      is_deleted: 0,
    },
    {
      id: 999,
      items_id: 3,
      itemtype: "Computer",
      devicememories_id: 2,
      size: 8192,
      is_deleted: 1,
    },
    {
      id: 1000,
      items_id: 99,
      itemtype: "Phone",
      devicememories_id: 2,
      size: 2048,
      is_deleted: 0,
    },
  ],
  "/Item_DeviceHardDrive": [
    {
      id: 3,
      items_id: 3,
      itemtype: "Computer",
      deviceharddrives_id: 2,
      capacity: 256060,
      serial: "FNABN45981170B608_0001",
      is_deleted: 0,
    },
  ],
  "/Item_DeviceMotherboard": [
    {
      id: 1,
      items_id: 3,
      itemtype: "Computer",
      devicemotherboards_id: 1,
      serial: "MB123",
      is_deleted: 0,
    },
  ],
  "/Item_DeviceFirmware": [
    {
      id: 504,
      items_id: 3,
      itemtype: "Computer",
      devicefirmwares_id: 74,
      is_deleted: 0,
    },
  ],
  "/Item_DeviceGraphicCard": [
    {
      id: 3,
      items_id: 3,
      itemtype: "Computer",
      devicegraphiccards_id: 2,
      memory: 2047,
      is_deleted: 0,
    },
  ],
  "/Item_DeviceBattery": [
    {
      id: 1,
      items_id: 3,
      itemtype: "Computer",
      devicebatteries_id: 1,
      serial: "43607",
      real_capacity: 22961,
      is_deleted: 0,
    },
  ],
};

async function fakeRequest(path: string) {
  return rowsByPath[path.split("?")[0]] ?? [];
}

describe("inventário de hardware do GLPI", () => {
  it("monta o inventário completo a partir dos endpoints em lote", async () => {
    const inventory = await fetchGlpiHardwareInventory(fakeRequest);

    expect(inventory.size).toBe(1);
    const hardware = inventory.get(3);
    expect(hardware).toBeDefined();

    expect(hardware?.processors).toEqual([
      {
        designation: "11th Gen Intel Core i5-1135G7 @ 2.40GHz",
        manufacturer: "Intel(R) Corporation",
        frequencyMhz: 2400,
        cores: 4,
        threads: 8,
        serial: null,
      },
    ]);

    expect(hardware?.memories).toHaveLength(2);
    expect(hardware?.memories[0]).toMatchObject({
      designation: "DDR4 - SODIMM",
      type: "DDR4",
      sizeMb: 8192,
      frequencyMhz: 3200,
      serial: "073B0C6E",
    });

    expect(hardware?.disks[0]).toMatchObject({
      designation: "BC711 NVMe SK hynix 256GB",
      interfaceType: "NVME",
      capacityGb: 250.1,
      serial: "FNABN45981170B608_0001",
    });

    expect(hardware?.motherboards[0]).toMatchObject({
      designation: "Placa-mãe Dell",
      manufacturer: "Dell Inc.",
      chipset: "Intel Tiger Lake",
      serial: "MB123",
    });

    expect(hardware?.firmwares[0]).toMatchObject({
      designation: "Dell Inc. BIOS",
      manufacturer: "Dell Inc.",
      type: "BIOS",
      version: "1.46.0",
      date: "2025-12-26",
    });

    expect(hardware?.graphicCards[0]).toMatchObject({
      designation: "Intel(R) Iris(R) Xe Graphics",
      chipset: "Intel(R) Iris(R) Xe Graphics Family",
      memoryMb: 2047,
    });

    expect(hardware?.batteries[0]).toMatchObject({
      designation: "DELL PG8YJ18",
      manufacturer: "BYD",
      type: "NCM",
      serial: "43607",
      designCapacityMwh: 41006,
      realCapacityMwh: 22961,
      healthPercent: 56,
    });
  });

  it("gera resumo compacto para a listagem de computadores", async () => {
    const inventory = await fetchGlpiHardwareInventory(fakeRequest);
    const summary = summarizeGlpiHardware(inventory.get(3)!);
    expect(summary).toMatchObject({
      cpu: "11th Gen Intel Core i5-1135G7 @ 2.40GHz",
      memoryTotalMb: 16384,
      memoryModules: 2,
      memoryTypes: ["DDR4"],
      memoryFrequencyMhz: 3200,
      disks: [{ model: "BC711 NVMe SK hynix 256GB", capacityGb: 250.1 }],
      gpus: [
        {
          model: "Intel(R) Iris(R) Xe Graphics",
          memoryMb: 2047,
        },
      ],
      batteries: [
        {
          healthPercent: 56,
          designCapacityMwh: 41006,
          realCapacityMwh: 22961,
        },
      ],
    });
  });

  it("ignora computadores sem componentes e itens excluídos", async () => {
    const inventory = await fetchGlpiHardwareInventory(async path => {
      if (path.startsWith("/Item_DeviceMemory"))
        return [
          {
            items_id: 7,
            itemtype: "Computer",
            devicememories_id: 2,
            size: 8192,
            is_deleted: 1,
          },
        ];
      return [];
    });
    expect(inventory.size).toBe(0);
  });

  it("lê e valida o JSON salvo no banco", () => {
    expect(parseGlpiHardwareJson(null)).toBeNull();
    expect(parseGlpiHardwareJson("não é json")).toBeNull();
    expect(
      parseGlpiHardwareJson(JSON.stringify({ processors: [{ cores: 4 }] }))
    ).toMatchObject({
      processors: [{ cores: 4 }],
      memories: [],
      disks: [],
    });
  });
});
