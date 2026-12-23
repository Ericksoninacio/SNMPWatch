import { describe, expect, it } from "vitest";
import { inferReverseNeighbors, portKey, type InferableLink } from "./topologyInference";

const link = (l: Partial<InferableLink> & Pick<InferableLink, "id" | "deviceId" | "localPort">): InferableLink => ({
  remoteChassisId: null,
  remotePortId: null,
  remoteSystemName: null,
  remoteManagementAddress: null,
  remoteDeviceId: null,
  ...l,
});

describe("portKey", () => {
  it("normaliza nomes de porta", () => {
    expect(portKey("gi9")).toBe("9");
    expect(portKey("GigabitEthernet9")).toBe("9");
    expect(portKey("ifIndex 24")).toBe("24");
    expect(portKey("Gi1/0/24")).toBe("1/0/24");
    expect(portKey("eth")).toBe("");
  });
});

describe("inferReverseNeighbors", () => {
  const COMPRESSOR = 266;
  it("resolve vizinho sem identidade pelo switch que cita a porta de volta", () => {
    const links = [
      link({ id: 1, deviceId: 58, localPort: 24, remotePortId: "gi9", remoteDeviceId: COMPRESSOR, remoteSystemName: "SW-COMPRESSOR" }),
      link({ id: 2, deviceId: COMPRESSOR, localPort: 9, remotePortId: "Gi1/0/24" }),
    ];
    expect(inferReverseNeighbors(links).get(2)).toBe(58);
  });
  it("não infere sem par nem quando o vizinho já tem identidade", () => {
    const links = [
      link({ id: 3, deviceId: COMPRESSOR, localPort: 20, remotePortId: "gi0/1" }),
      link({ id: 4, deviceId: COMPRESSOR, localPort: 5, remotePortId: "x", remoteSystemName: "ARUBA-X" }),
    ];
    expect(inferReverseNeighbors(links).size).toBe(0);
  });
  it("não infere quando há ambiguidade", () => {
    const links = [
      link({ id: 1, deviceId: 10, localPort: 24, remotePortId: "gi9", remoteDeviceId: COMPRESSOR }),
      link({ id: 2, deviceId: 11, localPort: 24, remotePortId: "gi9", remoteDeviceId: COMPRESSOR }),
      link({ id: 3, deviceId: COMPRESSOR, localPort: 9, remotePortId: "Gi1/0/1" }),
    ];
    expect(inferReverseNeighbors(links).size).toBe(0);
  });
});

import { mergeLldpLinks, LLDP_STALE_MS } from "./topologyInference";

describe("mergeLldpLinks", () => {
  const t0 = new Date("2026-12-19T10:00:00Z");
  const stored = (over: object = {}) => ({
    localPort: 9, localPortName: null, source: "lldp", observedAt: t0,
    remotePortId: "Gi1/0/24", remoteChassisId: "aa:bb", remoteSystemName: "SW-X",
    remoteManagementAddress: null, capabilities: null, ...over,
  });
  const fresh = (over: object = {}) => ({
    localPort: 9, remotePortId: "Gi1/0/24", remoteChassisId: null,
    remoteSystemName: null, remoteManagementAddress: null, capabilities: null, ...over,
  });
  it("leitura vazia não apaga enlaces recentes", () => {
    const now = new Date(t0.getTime() + 60_000);
    expect(mergeLldpLinks([stored()], [], now)).toHaveLength(1);
  });
  it("enlace antigo expira", () => {
    const now = new Date(t0.getTime() + LLDP_STALE_MS + 1);
    expect(mergeLldpLinks([stored()], [], now)).toHaveLength(0);
  });
  it("herda identidade quando a nova leitura veio sem ela", () => {
    const now = new Date(t0.getTime() + 60_000);
    const [link] = mergeLldpLinks([stored()], [fresh()], now);
    expect(link.remoteSystemName).toBe("SW-X");
  });
  it("não herda identidade se o vizinho mudou de porta", () => {
    const now = new Date(t0.getTime() + 60_000);
    const [link] = mergeLldpLinks([stored()], [fresh({ remotePortId: "Gi1/0/1" })], now);
    expect(link.remoteSystemName).toBeNull();
  });
  it("descarta endereço de gerência inválido herdado da coleta antiga", () => {
    const now = new Date(t0.getTime() + 60_000);
    const [link] = mergeLldpLinks(
      [stored({ remoteManagementAddress: "8" })],
      [fresh()],
      now
    );
    expect(link.remoteManagementAddress).toBeNull();
  });
  it("limpa endereço inválido em vínculo mantido sem leitura nesta coleta", () => {
    const now = new Date(t0.getTime() + 60_000);
    const [link] = mergeLldpLinks(
      [stored({ remoteManagementAddress: "00:10" })],
      [],
      now
    );
    expect(link.remoteManagementAddress).toBeNull();
  });
  it("preserva endereço de gerência MAC válido", () => {
    const now = new Date(t0.getTime() + 60_000);
    const [link] = mergeLldpLinks(
      [stored()],
      [fresh({ remoteManagementAddress: "54:f0:b1:cf:8e:74" })],
      now
    );
    expect(link.remoteManagementAddress).toBe("54:f0:b1:cf:8e:74");
  });
});
