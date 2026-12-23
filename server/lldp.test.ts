import { describe, expect, it } from "vitest";
import {
  decodeLldpCapabilities,
  decodeLldpManagementAddress,
  lldpPortLabel,
} from "./lldp";

describe("decodeLldpManagementAddress", () => {
  it("decodifica IPv4 a partir do índice da tabela LLDP", () => {
    expect(
      decodeLldpManagementAddress([0, 6, 1, 1, 4, 172, 15, 5, 82], 12)
    ).toBe("172.15.5.82");
  });

  it("decodifica IPv6 a partir do índice da tabela LLDP", () => {
    expect(
      decodeLldpManagementAddress([
        0, 6, 1, 2, 16, 0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0, 1,
      ])
    ).toBe("2001:db8:0:0:0:0:0:1");
  });

  it("decodifica endereço IEEE 802/MAC quando o subtipo da tabela é 6", () => {
    expect(
      decodeLldpManagementAddress([0, 1, 1, 6, 6, 0x54, 0xf0, 0xb1, 0xcf, 0x8e, 0x74])
    ).toBe("54:f0:b1:cf:8e:74");
  });

  it("usa um valor que já seja um IP quando não há endereço no índice", () => {
    expect(decodeLldpManagementAddress([], "172.15.5.83")).toBe("172.15.5.83");
    expect(decodeLldpManagementAddress([], "8")).toBeNull();
  });
});

describe("decodeLldpCapabilities", () => {
  it("mapeia os bits de Bridge e WLAN do BITS LLDP", () => {
    expect(decodeLldpCapabilities(Buffer.from([0x30]))).toBe("Bridge, WLAN");
    expect(decodeLldpCapabilities("00110000")).toBe("Bridge, WLAN");
    expect(decodeLldpCapabilities(8)).toBe("WLAN");
  });

  it("preserva rótulos já decodificados pelo agente", () => {
    expect(decodeLldpCapabilities("Bridge")).toBe("Bridge");
  });
});

describe("lldpPortLabel", () => {
  it("usa a descrição quando o Port ID é somente um índice", () => {
    expect(lldpPortLabel("20", "gi20")).toBe("gi20");
    expect(lldpPortLabel("ifIndex 48", "Gi1/0/48")).toBe("Gi1/0/48");
  });

  it("não substitui um Port ID que já contém um nome útil", () => {
    expect(lldpPortLabel("Gi1/0/24", "uplink-sw-core")).toBe("Gi1/0/24");
  });
});
