import { describe, expect, it } from "vitest";
import {
  mapGlpiComputer,
  normalizeGlpiComputerType,
  normalizeGlpiComputerTypeName,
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
