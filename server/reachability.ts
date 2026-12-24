import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type HostReachability = {
  reachable: boolean;
  latencyMs: number | null;
};

/**
 * Apenas caracteres de endereços IPv4/IPv6 — bloqueia injeção de argumentos
 * no comando ping (valores iniciados por "-" ou com espaços/separes).
 */
const SAFE_ADDRESS_PATTERN = /^[0-9a-fA-F.:]+$/;

function parseLatencyMs(stdout: string): number | null {
  // "time=0.45 ms" (Linux/en) ou "tempo<1ms" / "tempo=1 ms" (Windows/pt-BR)
  const match = /(?:time|tempo)\s*[=<]\s*([\d]+(?:[.,]\d+)?)\s*ms/i.exec(
    stdout
  );
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

/**
 * Verificação de alcançabilidade ICMP com timeout curto, usada como fallback
 * diagnóstico quando a consulta SNMP falha: distingue "host fora do ar" de
 * "host alcançável com SNMP indisponível (desativado, comunidade inválida ou
 * porta 161 bloqueada)".
 *
 * Executa o ping do sistema de forma assíncrona com kill garantido, sem
 * travar o ciclo de polling além do próprio timeout.
 */
export async function checkHostReachable(
  ipAddress: string,
  timeoutMs = 1500
): Promise<HostReachability> {
  const target = (ipAddress ?? "").trim();
  if (
    !SAFE_ADDRESS_PATTERN.test(target) ||
    (!target.includes(".") && !target.includes(":"))
  ) {
    return { reachable: false, latencyMs: null };
  }
  const isWindows = process.platform === "win32";
  const args = isWindows
    ? ["-n", "1", "-w", String(Math.max(200, timeoutMs)), target]
    : [
        "-c",
        "1",
        "-W",
        String(Math.max(1, Math.round(timeoutMs / 1000))),
        target,
      ];
  try {
    const { stdout } = await execFileAsync("ping", args, {
      timeout: timeoutMs + 1500,
      windowsHide: true,
    });
    // Exige resposta real (TTL=) — no Windows o ping pode sair com código 0
    // mesmo para "destino inatingível" reportado por roteadores.
    const hasReply = /ttl=/i.test(stdout);
    return {
      reachable: hasReply,
      latencyMs: hasReply ? parseLatencyMs(stdout) : null,
    };
  } catch {
    return { reachable: false, latencyMs: null };
  }
}
