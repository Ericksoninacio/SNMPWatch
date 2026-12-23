// Associação de vizinhos LLDP "sem identidade" pelo lado oposto do enlace.
//
// Alguns switches (ex.: SW-COMPRESSOR, SW-ARMAZEM-H) devolvem na lldpRemTable
// apenas o Port ID do vizinho (ex.: "Gi1/0/24"), sem Chassis ID, System Name ou
// IP de gerência. Sem esses campos o vizinho nunca casa com o inventário.
// Porém, o switch do outro lado do cabo normalmente nos enxerga e já foi
// resolvido (ex.: SW-CORE ifIndex 20 -> SW-COMPRESSOR "gi24"). Este módulo usa
// essa informação para descobrir quem está do outro lado.
import { isValidLldpManagementAddress } from "./lldp";

export type InferableLink = {
  id: number;
  deviceId: number;
  localPort: number;
  remoteChassisId: string | null;
  remotePortId: string | null;
  remoteSystemName: string | null;
  remoteManagementAddress: string | null;
  remoteDeviceId: number | null;
};

/** "GigabitEthernet9" / "gi9" / "ifIndex 9" -> "9"; "Gi1/0/24" -> "1/0/24". */
export function portKey(value: string | null | undefined): string {
  const key = (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^ifindex\s*/, "")
    .replace(/^[a-z][a-z\s\-_]*/, "")
    .replace(/\s+/g, "");
  return /\d/.test(key) ? key : "";
}

function lastSegment(key: string) {
  return key.split("/").at(-1) ?? "";
}

function hasIdentity(link: InferableLink) {
  return Boolean(
    link.remoteSystemName?.trim() ||
      link.remoteChassisId?.trim() ||
      link.remoteManagementAddress?.trim()
  );
}

/**
 * Retorna linkId -> deviceId do vizinho, apenas para enlaces sem identidade e
 * sem resolução, quando exatamente UM equipamento aponta de volta para aquela
 * porta. Em caso de ambiguidade ou ausência de par, não infere nada.
 */
export function inferReverseNeighbors(links: InferableLink[]) {
  const inferred = new Map<number, number>();
  for (const link of links) {
    if (link.remoteDeviceId !== null || hasIdentity(link)) continue;
    if (!link.remotePortId?.trim()) continue;

    // Quem já me enxerga, citando justamente esta porta minha como porta remota?
    let candidates = links.filter(
      other =>
        other.deviceId !== link.deviceId &&
        other.remoteDeviceId === link.deviceId &&
        lastSegment(portKey(other.remotePortId)) === String(link.localPort)
    );
    // Desempate: a porta que ele diz ter deve ser a porta local do outro lado.
    if (candidates.length > 1) {
      const theirPort = lastSegment(portKey(link.remotePortId));
      candidates = candidates.filter(
        other => String(other.localPort) === theirPort
      );
    }
    const devices = new Set(candidates.map(other => other.deviceId));
    if (devices.size === 1) inferred.set(link.id, [...devices][0]);
  }
  return inferred;
}

// ---------------------------------------------------------------------------
// Estabilidade entre coletas
// ---------------------------------------------------------------------------

/** Enlace some do banco só depois de ficar este tempo sem ser visto. */
export const LLDP_STALE_MS = 30 * 60 * 1000;

type NewLldp = {
  localPort: number;
  remoteChassisId: string | null;
  remotePortId: string | null;
  remoteSystemName: string | null;
  remoteManagementAddress: string | null;
  capabilities: string | null;
};

type StoredLldp = NewLldp & {
  localPortName: string | null;
  source: string;
  observedAt: Date;
};

/**
 * Junta o que acabou de ser lido com o que já estava salvo:
 * - campos de identidade que vieram vazios herdam o valor anterior da mesma
 *   porta (se o Port ID remoto não mudou);
 * - enlaces que não apareceram nesta leitura são mantidos até LLDP_STALE_MS,
 *   preservando o observedAt original, para que expirem de verdade se o cabo
 *   foi retirado.
 */
export function mergeLldpLinks(
  previous: StoredLldp[],
  collected: NewLldp[],
  now: Date
) {
  const previousByPort = new Map(previous.map(link => [link.localPort, link]));
  const seen = new Set<number>();
  const validManagementAddress = (value: string | null) => {
    const address = value?.trim() ?? "";
    return address && isValidLldpManagementAddress(address) ? address : null;
  };
  const merged: StoredLldp[] = collected.map(link => {
    seen.add(link.localPort);
    const old = previousByPort.get(link.localPort);
    const samePeer =
      !!old && (!link.remotePortId || old.remotePortId === link.remotePortId);
    return {
      localPort: link.localPort,
      localPortName: old?.localPortName ?? null,
      remotePortId: link.remotePortId ?? (samePeer ? old!.remotePortId : null),
      remoteChassisId: link.remoteChassisId ?? (samePeer ? old!.remoteChassisId : null),
      remoteSystemName: link.remoteSystemName ?? (samePeer ? old!.remoteSystemName : null),
      remoteManagementAddress:
        validManagementAddress(link.remoteManagementAddress) ??
        (samePeer ? validManagementAddress(old!.remoteManagementAddress) : null),
      capabilities: link.capabilities ?? (samePeer ? old!.capabilities : null),
      source: "lldp",
      observedAt: now,
    };
  });
  for (const old of previous) {
    if (seen.has(old.localPort)) continue;
    if (now.getTime() - old.observedAt.getTime() < LLDP_STALE_MS) {
      merged.push({
        ...old,
        remoteManagementAddress: validManagementAddress(old.remoteManagementAddress),
      });
    }
  }
  return merged;
}
