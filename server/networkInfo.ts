import os from "node:os";

/**
 * Informações de rede do próprio servidor SNMPWatch: IP público (visto pela
 * internet, consultado em serviço externo) e IPs privados das interfaces de
 * rede. Usado na tela de Configurações para consulta rápida.
 *
 * Toda a consulta é feita no servidor, de forma assíncrona e não-bloqueante:
 * o cache em memória devolve o último IP conhecido imediatamente e dispara a
 * reconsulta em background quando o TTL expira, sem travar a resposta.
 */

const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/;

/** Timeout curto da chamada externa ao serviço de IP público. */
const PUBLIC_IP_TIMEOUT_MS = 3_000;
/** TTL do cache do IP público (5 minutos). */
const PUBLIC_IP_CACHE_TTL_MS = 5 * 60_000;

export type LocalAddressInfo = {
  /** Nome da interface no sistema (ex.: Ethernet, Wi-Fi, vEthernet). */
  interface: string;
  address: string;
  netmask: string;
  mac: string;
};

/**
 * Lista os endereços IPv4 não-loopback das interfaces de rede, ignorando
 * link-local (169.254.x.x, endereço de falha/APIPA).
 */
export function listLocalIpv4Addresses(): LocalAddressInfo[] {
  const result: LocalAddressInfo[] = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== "IPv4") continue;
      if (entry.internal) continue;
      if (entry.address.startsWith("169.254.")) continue;
      result.push({
        interface: name,
        address: entry.address,
        netmask: entry.netmask,
        mac: entry.mac,
      });
    }
  }
  return result;
}

export type PublicIpResult =
  | { ip: string; source: string }
  | { ip: null; error: string };

type ResponseLike = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
};

const PUBLIC_IP_SERVICES: Array<{
  source: string;
  url: string;
  parse: (response: ResponseLike) => Promise<string>;
}> = [
  {
    source: "api.ipify.org",
    url: "https://api.ipify.org?format=json",
    parse: async response => {
      const data = (await response.json()) as { ip?: string };
      return data.ip ?? "";
    },
  },
  {
    source: "ipv4.icanhazip.com",
    url: "https://ipv4.icanhazip.com",
    parse: async response => (await response.text()).trim(),
  },
];

/**
 * Consulta o IP público IPv4 em serviços externos (com fallback para o
 * segundo quando o primeiro falha ou não retorna IPv4). Nunca lança: o
 * resultado indica o motivo da indisponibilidade.
 */
export async function fetchPublicIpv4(
  fetcher: (
    url: string,
    init?: { signal?: AbortSignal }
  ) => Promise<ResponseLike>,
  timeoutMs = PUBLIC_IP_TIMEOUT_MS
): Promise<PublicIpResult> {
  let lastError = "serviço indisponível";
  for (const service of PUBLIC_IP_SERVICES) {
    try {
      const response = await fetcher(service.url, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        lastError = `${service.source} respondeu HTTP ${response.status}`;
        continue;
      }
      const ip = (await service.parse(response)).trim();
      if (!IPV4_REGEX.test(ip)) {
        lastError = `${service.source} não retornou um IPv4 válido`;
        continue;
      }
      return { ip, source: service.source };
    } catch (error) {
      lastError =
        error instanceof Error && error.message
          ? error.message
          : "falha na consulta externa";
    }
  }
  return { ip: null, error: lastError };
}

/**
 * Estado do cache do IP público:
 * - `result`: último resultado conhecido (mantido mesmo após falhas, para
 *   não perder o IP válido já consultado);
 * - `at`: data/hora da última consulta bem-sucedida;
 * - `inFlight`: promise da atualização em andamento (evita disparar consultas
 *   simultâneas ao serviço externo).
 */
type PublicIpCache = {
  result: PublicIpResult | null;
  at: number | null;
  inFlight: Promise<void> | null;
};

const publicIpCache: PublicIpCache = {
  result: null,
  at: null,
  inFlight: null,
};

function isCacheValid(): boolean {
  return (
    publicIpCache.at !== null &&
    Date.now() - publicIpCache.at < PUBLIC_IP_CACHE_TTL_MS
  );
}

/**
 * Dispara (ou reaproveita) a atualização em background do IP público. Nunca
 * rejeita: falhas de rede/timeout mantêm o último resultado válido em cache.
 */
export function ensurePublicIpRefresh(
  fetcher?: (
    url: string,
    init?: { signal?: AbortSignal }
  ) => Promise<ResponseLike>
): Promise<void> {
  if (publicIpCache.inFlight) return publicIpCache.inFlight;
  const refresh = (async () => {
    try {
      const result = await fetchPublicIpv4(fetcher ?? fetch);
      if (result.ip !== null) {
        // Sucesso: armazena e renova o TTL.
        publicIpCache.result = result;
        publicIpCache.at = Date.now();
      } else if (publicIpCache.result === null) {
        // Sem cache ainda: registra o motivo da falha (o IP permanece null).
        publicIpCache.result = result;
      }
      // Falha com cache anterior presente: mantém o último IP válido.
    } catch (error) {
      console.warn("[NetworkInfo] Falha ao atualizar o IP público:", error);
    } finally {
      publicIpCache.inFlight = null;
    }
  })();
  publicIpCache.inFlight = refresh;
  return refresh;
}

export type ServerNetworkInfo = {
  /** Último IP público conhecido (null enquanto a primeira consulta não conclui). */
  publicIp: string | null;
  /** Fonte da última consulta bem-sucedida (ex.: "api.ipify.org"). */
  publicIpSource: string | null;
  /** Data/hora (epoch ms) da última consulta bem-sucedida. */
  publicIpCheckedAt: number | null;
  /** Indica se uma atualização está em andamento. */
  updating: boolean;
  /** IPs privados (não-loopback, sem link-local) das interfaces locais. */
  localAddresses: LocalAddressInfo[];
};

/**
 * Retorna imediatamente o estado atual do cache (IP, fonte, horário, `updating`
 * e IPs privados) sem efetuar nenhuma chamada externa. Se o cache estiver
 * ausente ou expirado (TTL > 5 min), dispara a atualização em background SEM
 * bloquear a resposta.
 */
export function getServerNetworkInfo(): ServerNetworkInfo {
  if (!isCacheValid()) void ensurePublicIpRefresh();
  const result = publicIpCache.result;
  return {
    publicIp: result?.ip ?? null,
    publicIpSource: result && "source" in result ? result.source : null,
    publicIpCheckedAt: publicIpCache.at,
    updating: publicIpCache.inFlight !== null,
    localAddresses: listLocalIpv4Addresses(),
  };
}

/**
 * Força uma reconsulta imediata do IP público (com o mesmo timeout curto) e
 * devolve os dados atualizados. Falhas mantêm o último IP válido em cache e
 * não quebram a resposta.
 */
export async function refreshServerNetworkInfo(): Promise<ServerNetworkInfo> {
  await ensurePublicIpRefresh();
  return getServerNetworkInfo();
}

/**
 * Pré-aquece o cache do IP público ao iniciar o servidor (não bloqueante).
 */
export function warmUpPublicIpCache(): void {
  if (isCacheValid() || publicIpCache.inFlight) return;
  void ensurePublicIpRefresh();
}

/** Testes: limpa o cache do IP público. */
export function resetPublicIpCache() {
  publicIpCache.result = null;
  publicIpCache.at = null;
  publicIpCache.inFlight = null;
}
