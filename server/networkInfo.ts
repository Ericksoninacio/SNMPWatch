import os from "node:os";

/**
 * Informações de rede do próprio servidor SNMPWatch: IP público (visto pela
 * internet, consultado em serviço externo) e IPs privados das interfaces de
 * rede. Usado na tela de Configurações para consulta rápida.
 */

const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/;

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
  timeoutMs = 8000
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

const PUBLIC_IP_CACHE_TTL_MS = 5 * 60_000;
let cachedPublicIp: { result: PublicIpResult; at: number } | null = null;

/**
 * IP público com cache de 5 minutos (evita martelar o serviço externo a cada
 * abertura da tela). `refresh: true` força uma nova consulta.
 */
export async function getPublicIpv4(options?: {
  refresh?: boolean;
}): Promise<PublicIpResult> {
  if (
    !options?.refresh &&
    cachedPublicIp &&
    Date.now() - cachedPublicIp.at < PUBLIC_IP_CACHE_TTL_MS
  )
    return cachedPublicIp.result;
  const result = await fetchPublicIpv4(fetch);
  cachedPublicIp = { result, at: Date.now() };
  return result;
}

/** Testes: limpa o cache do IP público. */
export function resetPublicIpCache() {
  cachedPublicIp = null;
}
