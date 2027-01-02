import { describe, expect, it } from "vitest";
import {
  mapGlpiComputer,
  normalizeGlpiComputerType,
  normalizeGlpiComputerTypeName,
  pickPrimaryIp,
} from "./glpi";

describe("GLPI computer types", () => {
  it("resolve uma referência numérica pelo catálogo do GLPI", () => {
    const computer = mapGlpiComputer(
      { id: 10, name: "SRV-01", computertypes_id: 7, ipaddress: "10.0.0.10" },
      new Map([[7, { id: 7, name: "Servidor" }]])
    );

    expect(computer.glpiTypeId).toBe(7);
    expect(computer.glpiTypeName).toBe("Servidor");
    expect(computer.deviceType).toBe("server");
  });

  it.each([
    ["Notebook", "notebook"],
    ["Desktop", "desktop"],
    ["Servidor", "server"],
    ["VMware ESXi", "vmware"],
  ] as const)("classifica o alias %s", (name, expected) => {
    expect(normalizeGlpiComputerType(name)).toBe(expected);
  });

  it("preserva e normaliza um tipo desconhecido", () => {
    const computer = mapGlpiComputer({
      id: 11,
      name: "EQUIP-01",
      computertypes_id: { id: 99, name: "Terminal especial" },
      ipaddress: "10.0.0.11",
    });

    expect(computer.glpiTypeId).toBe(99);
    expect(computer.glpiTypeName).toBe("Terminal especial");
    expect(computer.deviceType).toBe("other");
    expect(normalizeGlpiComputerTypeName("Estação/Especial")).toBe(
      "estacao especial"
    );
  });
});

describe("GLPI primary IP selection", () => {
  it("prioriza IP de faixa cadastrada como local", () => {
    expect(
      pickPrimaryIp(
        ["169.254.93.77", "54.232.189.113", "172.15.20.85"],
        [{ cidr: "172.15.20.0/24", scope: "local" }]
      )
    ).toBe("172.15.20.85");
  });

  it("descarta nomes de rede do IPNetwork e endereços APIPA", () => {
    expect(
      pickPrimaryIp([
        "192.168.100.0/255.255.255.0 - 192.168.100.1",
        "169.254.1.2",
        "192.168.100.14",
      ])
    ).toBe("192.168.100.14");
  });

  it("prefere IPv4 privado a IPv4 público quando não há faixa cadastrada", () => {
    expect(pickPrimaryIp(["54.232.189.113", "10.0.0.5"])).toBe("10.0.0.5");
  });

  it("retorna vazio quando não há IPv4 válido", () => {
    expect(
      pickPrimaryIp([
        "192.168.100.0/255.255.255.0 - 192.168.100.1",
        "fe80::1",
      ])
    ).toBe("");
  });
});
