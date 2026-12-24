import { describe, expect, it } from "vitest";
import { checkHostReachable } from "./reachability";

describe("checkHostReachable", () => {
  it("rejeita endereços inválidos ou suspeitos sem executar o ping", async () => {
    expect(await checkHostReachable("")).toEqual({
      reachable: false,
      latencyMs: null,
    });
    expect(await checkHostReachable("   ")).toEqual({
      reachable: false,
      latencyMs: null,
    });
    expect(await checkHostReachable("not an ip")).toEqual({
      reachable: false,
      latencyMs: null,
    });
    // Tentativas de injeção de argumentos no comando ping.
    expect(await checkHostReachable("-n 1 127.0.0.1")).toEqual({
      reachable: false,
      latencyMs: null,
    });
    expect(await checkHostReachable("127.0.0.1; echo oi")).toEqual({
      reachable: false,
      latencyMs: null,
    });
  });

  it("confirma a alcançabilidade do próprio host (loopback)", async () => {
    const result = await checkHostReachable("127.0.0.1", 1500);
    expect(result.reachable).toBe(true);
  }, 10_000);
});
