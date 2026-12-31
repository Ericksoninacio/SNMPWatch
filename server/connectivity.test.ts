import { describe, expect, it } from "vitest";
import { classifyGlpiConnectivity } from "./infrastructure/repositories/glpi";
import { ipInCidr, matchIpRangeScope } from "./infrastructure/repositories/network";


const online = new Date("2026-12-25T10:00:00Z");

// Faixas como se cadastradas em /redes (a subnet 172.15.20.x era a única
// "local" hardcoded antes; agora vem do cadastro).
const RANGES = [
  { cidr: "172.15.20.0/24", scope: "local" as const },
  { cidr: "172.15.30.0/24", scope: "local" as const },
  { cidr: "10.77.0.0/16", scope: "remoto" as const },
];

describe("ipInCidr", () => {
  it("reconhece pertencimento em /24", () => {
    expect(ipInCidr("172.15.20.10", "172.15.20.0/24")).toBe(true);
    expect(ipInCidr("172.15.20.255", "172.15.20.0/24")).toBe(true);
    expect(ipInCidr("172.15.21.1", "172.15.20.0/24")).toBe(false);
  });

  it("funciona em /16, /25, /32 e /0", () => {
    expect(ipInCidr("10.77.5.9", "10.77.0.0/16")).toBe(true);
    expect(ipInCidr("10.78.5.9", "10.77.0.0/16")).toBe(false);
    expect(ipInCidr("172.15.20.130", "172.15.20.0/25")).toBe(false);
    expect(ipInCidr("172.15.20.100", "172.15.20.0/25")).toBe(true);
    expect(ipInCidr("172.15.20.50", "172.15.20.0/25")).toBe(true);
    expect(ipInCidr("172.15.20.50", "172.15.20.50/32")).toBe(true);
    expect(ipInCidr("172.15.20.51", "172.15.20.50/32")).toBe(false);
    expect(ipInCidr("8.8.8.8", "0.0.0.0/0")).toBe(true);
  });

  it("rejeita entradas inválidas", () => {
    expect(ipInCidr("172.15.20.999", "172.15.20.0/24")).toBe(false);
    expect(ipInCidr("172.15.20", "172.15.20.0/24")).toBe(false);
    expect(ipInCidr("abc", "172.15.20.0/24")).toBe(false);
    expect(ipInCidr("172.15.20.10", "172.15.20.0/33")).toBe(false);
    expect(ipInCidr("172.15.20.10", "172.15.20.0")).toBe(false);
  });
});

describe("matchIpRangeScope", () => {
  it("retorna o escopo da faixa correspondente", () => {
    expect(matchIpRangeScope("172.15.20.10", RANGES)).toBe("local");
    expect(matchIpRangeScope("10.77.1.1", RANGES)).toBe("remoto");
    expect(matchIpRangeScope("203.0.113.9", RANGES)).toBeNull();
  });

  it("prioriza 'local' quando o IP cai em faixas sobrepostas", () => {
    const overlapped = [
      { cidr: "10.77.0.0/16", scope: "remoto" as const },
      { cidr: "10.77.20.0/24", scope: "local" as const },
    ];
    expect(matchIpRangeScope("10.77.20.5", overlapped)).toBe("local");
    expect(matchIpRangeScope("10.77.30.5", overlapped)).toBe("remoto");
  });
});

describe("classifyGlpiConnectivity", () => {
  it("IP em faixa Local cadastrada conta como rede local", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.20.50",
        status: "online",
        agentLastSeenAt: online,
        connectionType: null,
        ranges: RANGES,
      })
    ).toBe("local");
  });

  it("IP em faixa Remoto (VPN) cadastrada conta como VPN", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "10.77.9.9",
        status: "online",
        agentLastSeenAt: online,
        connectionType: null,
        ranges: RANGES,
      })
    ).toBe("vpn");
  });

  it("faixa cadastrada tem prioridade sobre o tipo de conexão do agente", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.20.50",
        status: "online",
        agentLastSeenAt: online,
        connectionType: "VPN",
        ranges: RANGES,
      })
    ).toBe("local");
  });

  it("IP fora das faixas com conexão VPN reportada conta como VPN", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "203.0.113.7",
        status: "online",
        agentLastSeenAt: online,
        connectionType: "VPN",
        ranges: RANGES,
      })
    ).toBe("vpn");
  });

  it("sem IP, usa REDE_LOCAL reportada pelo agente", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: null,
        status: "online",
        agentLastSeenAt: online,
        connectionType: "REDE_LOCAL",
        ranges: RANGES,
      })
    ).toBe("local");
  });

  it("heurística legítima: online com IP fora de qualquer faixa conta como VPN", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "203.0.113.7",
        status: "online",
        agentLastSeenAt: online,
        connectionType: null,
        ranges: RANGES,
      })
    ).toBe("vpn");
  });

  it("offline sem faixa correspondente não conta como VPN", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "203.0.113.7",
        status: "offline",
        agentLastSeenAt: null,
        connectionType: null,
        ranges: RANGES,
      })
    ).toBe("other");
  });

  it("online sem heartbeat do agente não conta pela heurística", () => {
    expect(
      classifyGlpiConnectivity({
        ipAddress: "203.0.113.7",
        status: "online",
        agentLastSeenAt: null,
        connectionType: null,
        ranges: RANGES,
      })
    ).toBe("other");
  });

  it("sem faixas cadastradas, faixas antigas hardcoded deixam de contar como local", () => {
    // Antes do cadastro dinâmico, 172.15.30.x era fixo; agora só depende de /redes.
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.30.14",
        status: "online",
        agentLastSeenAt: online,
        connectionType: null,
        ranges: [],
      })
    ).toBe("vpn"); // heurística online+IP
    expect(
      classifyGlpiConnectivity({
        ipAddress: "172.15.20.50",
        status: "offline",
        agentLastSeenAt: null,
        connectionType: null,
        ranges: [],
      })
    ).toBe("other");
  });

  it("mudar o escopo de uma faixa em /redes muda a classificação na hora", () => {
    const rangesLocal = [{ cidr: "192.168.100.0/24", scope: "local" as const }];
    const rangesRemoto = [
      { cidr: "192.168.100.0/24", scope: "remoto" as const },
    ];
    const device = {
      ipAddress: "192.168.100.25",
      status: "online",
      agentLastSeenAt: online,
      connectionType: null,
    };
    expect(classifyGlpiConnectivity({ ...device, ranges: rangesLocal })).toBe(
      "local"
    );
    expect(classifyGlpiConnectivity({ ...device, ranges: rangesRemoto })).toBe(
      "vpn"
    );
  });
});
