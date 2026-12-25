import { describe, expect, it } from "vitest";
import { classifyGlpiConnectivity } from "./db";

const online = new Date("2026-12-25T10:00:00Z");

describe("classifyGlpiConnectivity", () => {
  it("classifica IP da subnet local (172.15.20.x) como rede local", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.20.50",
        status: "online",
        agentLastSeenAt: online,
        connectionType: null,
      })
    ).toBe("local");
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.20.254",
        status: "online",
        agentLastSeenAt: online,
        connectionType: null,
      })
    ).toBe("local");
  });

  it("sem IP, usa o tipo de conexão REDE_LOCAL", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: null,
        status: "online",
        agentLastSeenAt: online,
        connectionType: "REDE_LOCAL",
      })
    ).toBe("local");
  });

  it("IP fora da subnet local com conexão VPN", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "203.0.113.7",
        status: "online",
        agentLastSeenAt: online,
        connectionType: "VPN",
      })
    ).toBe("vpn");
  });

  it("sem tipo de conexão, online e com IP conta como VPN", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.30.14",
        status: "online",
        agentLastSeenAt: online,
        connectionType: null,
      })
    ).toBe("vpn");
  });

  it("sem tipo de conexão e offline não conta como VPN", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.30.14",
        status: "offline",
        agentLastSeenAt: null,
        connectionType: null,
      })
    ).toBe("other");
  });

  it("online sem heartbeat do agente não conta como VPN", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.30.14",
        status: "online",
        agentLastSeenAt: null,
        connectionType: null,
      })
    ).toBe("other");
  });

  it("rede local tem prioridade sobre VPN", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.20.10",
        status: "online",
        agentLastSeenAt: online,
        connectionType: "VPN",
      })
    ).toBe("local");
  });

  it("IP 172.15.20.255 (broadcast) não é rede local por IP", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.20.255",
        status: "online",
        agentLastSeenAt: online,
        connectionType: null,
      })
    ).toBe("vpn");
  });

  it("subnet parecida (172.15.21.x) não é rede local", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.21.5",
        status: "online",
        agentLastSeenAt: online,
        connectionType: null,
      })
    ).toBe("vpn");
  });
});
