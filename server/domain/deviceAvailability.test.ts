import { describe, expect, it } from "vitest";
import {
  AGENT_ONLINE_WINDOW_MS,
  GLPI_ONLINE_WINDOW_MS,
  parseGlpiDateTime,
  resolveGlpiAvailability,
} from "./deviceAvailability";

// 2027-01-01 22:00 (horário local), mesma referência das datas GLPI abaixo.
const NOW = new Date("2027-01-01T22:00:00").getTime();

describe("parseGlpiDateTime", () => {
  it("interpreta a data do GLPI como horário local", () => {
    const parsed = parseGlpiDateTime("2027-01-01 18:55:17");
    expect(parsed).not.toBeNull();
    expect(parsed?.getFullYear()).toBe(2027);
    expect(parsed?.getMonth()).toBe(0);
    expect(parsed?.getDate()).toBe(1);
    expect(parsed?.getHours()).toBe(18);
    expect(parsed?.getMinutes()).toBe(55);
    expect(parsed?.getSeconds()).toBe(17);
  });

  it("ignora datas vazias ou inválidas", () => {
    expect(parseGlpiDateTime(null)).toBeNull();
    expect(parseGlpiDateTime("")).toBeNull();
    expect(parseGlpiDateTime("0000-00-00 00:00:00")).toBeNull();
    expect(parseGlpiDateTime("texto inválido")).toBeNull();
  });
});

describe("resolveGlpiAvailability", () => {
  // Contato do GLPI 30 minutos antes de NOW.
  const glpiRecente = parseGlpiDateTime("2027-01-01 21:30:00")!;

  it("fica online com contato do GLPI dentro de 1 hora, mesmo sem agente", () => {
    const { agentLastSeenAt, statusPatch } = resolveGlpiAvailability(
      undefined,
      glpiRecente,
      NOW
    );
    expect(agentLastSeenAt).toBe(glpiRecente);
    expect(statusPatch.status).toBe("online");
    expect(statusPatch.offlineSince).toBeNull();
    expect(statusPatch.lastError).toBeNull();
  });

  it("volta a ficar online quando o GLPI tem contato recente", () => {
    const { statusPatch } = resolveGlpiAvailability(
      {
        status: "offline",
        agentLastSeenAt: null,
        offlineSince: new Date("2027-01-01T20:00:00"),
      },
      glpiRecente,
      NOW
    );
    expect(statusPatch.status).toBe("online");
    expect(statusPatch.offlineSince).toBeNull();
    expect(statusPatch.lastError).toBeNull();
  });

  it("não marca online quando o contato do GLPI passou de 1 hora", () => {
    const antigo = parseGlpiDateTime("2027-01-01 19:00:00")!;
    const { statusPatch } = resolveGlpiAvailability(undefined, antigo, NOW);
    expect(statusPatch.status).toBeUndefined();
  });

  it("marca offline um computador online que ficou sem contato", () => {
    const antigo = parseGlpiDateTime("2027-01-01 19:00:00")!;
    const { statusPatch } = resolveGlpiAvailability(
      { status: "online", agentLastSeenAt: antigo, offlineSince: null },
      antigo,
      NOW
    );
    expect(statusPatch.status).toBe("offline");
    expect(statusPatch.offlineSince).toEqual(new Date(NOW));
    expect(statusPatch.lastError).toBe("Sem heartbeat do agente Windows");
  });

  it("mantém o status quando não há contato recente e o computador não estava online", () => {
    const antigo = parseGlpiDateTime("2027-01-01 19:00:00")!;
    const { statusPatch } = resolveGlpiAvailability(
      { status: "unknown", agentLastSeenAt: null, offlineSince: null },
      antigo,
      NOW
    );
    expect(statusPatch).toEqual({});
  });

  it("heartbeat do agente mais recente que o contato do GLPI prevalece", () => {
    const heartbeat = new Date(NOW - 5 * 60 * 1000);
    const { agentLastSeenAt, statusPatch } = resolveGlpiAvailability(
      { status: "online", agentLastSeenAt: heartbeat, offlineSince: null },
      glpiRecente,
      NOW
    );
    expect(agentLastSeenAt).toBe(heartbeat);
    expect(statusPatch.status).toBe("online");
  });

  it("contato do GLPI recente cobre um heartbeat antigo", () => {
    const heartbeatAntigo = new Date(NOW - 40 * 60 * 1000);
    const { statusPatch } = resolveGlpiAvailability(
      { status: "online", agentLastSeenAt: heartbeatAntigo, offlineSince: null },
      glpiRecente,
      NOW
    );
    expect(statusPatch.status).toBe("online");
  });

  it("exporta as janelas esperadas", () => {
    expect(AGENT_ONLINE_WINDOW_MS).toBe(15 * 60 * 1000);
    expect(GLPI_ONLINE_WINDOW_MS).toBe(60 * 60 * 1000);
  });
});
