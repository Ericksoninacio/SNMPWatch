import { isIP } from "node:net";

const SYSTEM_CAPABILITIES: Array<[number, string]> = [
  [0, "Other"],
  [1, "Repeater"],
  [2, "Bridge"],
  [3, "WLAN"],
  [4, "Router"],
  [5, "Telefone"],
  [6, "DOCSIS"],
  [7, "Station"],
  [8, "C-VLAN"],
  [9, "S-VLAN"],
  [10, "MAC Relay"],
];

function formatAddressBytes(bytes: number[]) {
  if (bytes.length === 4 && bytes.every(byte => byte >= 0 && byte <= 255)) {
    return bytes.join(".");
  }
  if (bytes.length === 16 && bytes.every(byte => byte >= 0 && byte <= 255)) {
    return Array.from({ length: 8 }, (_, index) =>
      ((bytes[index * 2] << 8) | bytes[index * 2 + 1]).toString(16)
    ).join(":");
  }
  if (bytes.length === 6 && bytes.every(byte => byte >= 0 && byte <= 255)) {
    return bytes.map(byte => byte.toString(16).padStart(2, "0")).join(":");
  }
  return null;
}

export function isValidLldpManagementAddress(value: string | null) {
  const address = value?.trim() ?? "";
  return Boolean(
    address &&
      (isIP(address) ||
        /^(?:[\da-f]{2}[:-]){5}[\da-f]{2}$/i.test(address) ||
        /^(?:[\da-f]{4}\.){2}[\da-f]{4}$/i.test(address) ||
        /^[\da-f]{12}$/i.test(address))
  );
}

/** Decodifica lldpRemManAddr a partir dos índices da instância da tabela LLDP. */
export function decodeLldpManagementAddress(
  suffix: number[],
  value?: unknown
): string | null {
  const addressSubtype = suffix[3];
  const addressLength = suffix[4];
  const indexedBytes = Number.isInteger(addressLength) && addressLength > 0
    ? suffix.slice(5, 5 + addressLength)
    : [];
  const indexedAddress = formatAddressBytes(indexedBytes);
  if (
    indexedAddress &&
    ((addressSubtype === 1 && indexedBytes.length === 4) ||
      (addressSubtype === 2 && indexedBytes.length === 16) ||
      (addressSubtype === 6 && indexedBytes.length === 6))
  ) {
    return indexedAddress;
  }

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return formatAddressBytes([...value]);
  }
  if (typeof value === "string" && isIP(value.trim())) return value.trim();
  return null;
}

/** Converte o BITS lldpRemSysCapEnabled em rótulos legíveis. */
export function decodeLldpCapabilities(value: unknown): string | null {
  let bytes: number[] | null = null;
  let bitString: string | null = null;
  let numericMask: bigint | null = null;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    bytes = [...value];
  } else if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    numericMask = BigInt(value);
  } else if (typeof value === "string") {
    const directLabels = value.trim();
    if (/^[01]{2,}$/.test(directLabels)) bitString = directLabels;
    else if (/^\d+$/.test(directLabels)) numericMask = BigInt(directLabels);
    else if (
      directLabels &&
      /[a-z]/i.test(directLabels) &&
      !/^(?:0x)?[\da-f:]+$/i.test(directLabels)
    ) {
      return directLabels;
    }
    const hex = directLabels.replace(/^0x/i, "").replace(/:/g, "");
    if (!bitString && numericMask === null && hex && /^[\da-f]+$/i.test(hex)) {
      const padded = hex.length % 2 ? `0${hex}` : hex;
      bytes = padded.match(/.{2}/g)?.map(byte => Number.parseInt(byte, 16)) ?? null;
    }
  }

  const labels = SYSTEM_CAPABILITIES
    .filter(([bit]) => {
      if (bitString) return bitString[bit] === "1";
      if (numericMask !== null) return (numericMask & (1n << BigInt(bit))) !== 0n;
      const byte = bytes![Math.floor(bit / 8)];
      return byte !== undefined && (byte & (0x80 >> (bit % 8))) !== 0;
    })
    .map(([, label]) => label);
  return labels.length ? labels.join(", ") : null;
}

/** Prefere lldpRemPortDesc quando o Port ID remoto é só um índice numérico. */
export function lldpPortLabel(portId: string | null, portDescription: string | null) {
  const id = portId?.trim() ?? "";
  const description = portDescription?.trim() ?? "";
  if (!id) return description || null;
  if (description && /^(?:if\s*index\s*)?\d+$/i.test(id)) return description;
  return id;
}
