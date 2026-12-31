export type SnmpProfileMode = "automatic" | "manual";
export type SnmpProfileDeviceType =
  | "printer"
  | "network"
  | "router"
  | "access_point"
  | "ups"
  | "server"
  | "hyper_v"
  | "vmware"
  | "desktop"
  | "notebook"
  | "qemu"
  | "docking_station"
  | "rack_mount_chassis"
  | "facial"
  | "thermostat"
  | "other";

export type SnmpProfile = {
  key: string;
  name: string;
  manufacturer: string;
  model: string;
  deviceType: SnmpProfileDeviceType;
  sysObjectIds: string[];
  modelPatterns?: RegExp[];
  /** OIDs adicionais reservados para as próximas fases do coletor. */
  oidOverrides: Record<string, string>;
  builtIn: true;
};

export const GENERIC_NETWORK_PROFILE: SnmpProfile = {
  key: "generic-network",
  name: "Rede genérica (RFC/IF-MIB)",
  manufacturer: "Genérico",
  model: "Dispositivo de rede",
  deviceType: "network",
  sysObjectIds: [],
  oidOverrides: {},
  builtIn: true,
};

export const GENERIC_PRINTER_PROFILE: SnmpProfile = {
  key: "generic-printer-mib",
  name: "Impressora genérica (Printer-MIB)",
  manufacturer: "Genérico",
  model: "Impressora SNMP",
  deviceType: "printer",
  sysObjectIds: [],
  oidOverrides: {},
  builtIn: true,
};

export const GENERIC_UPS_PROFILE: SnmpProfile = {
  key: "generic-ups-mib",
  name: "Nobreak genérico (UPS-MIB)",
  manufacturer: "Genérico",
  model: "Nobreak SNMP",
  deviceType: "ups",
  sysObjectIds: [],
  oidOverrides: {},
  builtIn: true,
};

export const DCM_SE10_PROFILE: SnmpProfile = {
  key: "dcm-se10",
  name: "DCM Tecnologia SE-10",
  manufacturer: "DCM Tecnologia",
  model: "SE-10",
  deviceType: "thermostat",
  sysObjectIds: ["1.3.6.1.4.1.49542"],
  modelPatterns: [/se[- ]?10/i],
  oidOverrides: {
    enterpriseRoot: "1.3.6.1.4.1.49542",
    temperature: "1.3.6.1.4.1.49542.1.1.0",
    humidity: "1.3.6.1.4.1.49542.1.2.0",
  },
  builtIn: true,
};

export const GENERIC_FACIAL_PROFILE: SnmpProfile = {
  key: "generic-idface",
  name: "iDFace Facial genérico",
  manufacturer: "iDFace",
  model: "Controlador facial",
  deviceType: "facial",
  sysObjectIds: [],
  modelPatterns: [/idface|facial|cid-0m/i],
  oidOverrides: {},
  builtIn: true,
};

function dellProfile(
  key: string,
  name: string,
  model: string,
  sysObjectId: string,
  modelPatterns: RegExp[]
): SnmpProfile {
  return {
    key,
    name,
    manufacturer: "Dell EMC",
    model,
    deviceType: "network",
    sysObjectIds: [sysObjectId],
    modelPatterns,
    oidOverrides: { enterpriseRoot: "1.3.6.1.4.1.674.10895" },
    builtIn: true,
  };
}

export const DELL_EMC_N2048_PROFILE = dellProfile(
  "dell-emc-networking-n2048",
  "Dell EMC Networking N2048",
  "N2048",
  "1.3.6.1.4.1.674.10895.3054",
  [/\bn\s*-?\s*2048\b/i]
);

export const DELL_EMC_N2024_PROFILE = dellProfile(
  "dell-emc-networking-n2024",
  "Dell EMC Networking N2024",
  "N2024",
  "1.3.6.1.4.1.674.10895.3053",
  [/\bn\s*-?\s*2024\b/i]
);

export const DELL_EMC_N1524_PROFILE = dellProfile(
  "dell-emc-networking-n1524",
  "Dell EMC Networking N1524",
  "N1524",
  "1.3.6.1.4.1.674.10895.3063",
  [/\bn\s*-?\s*1524\b/i]
);

export const DELL_EMC_N1548P_PROFILE = dellProfile(
  "dell-emc-networking-n1548p",
  "Dell EMC Networking N1548P",
  "N1548P",
  "1.3.6.1.4.1.674.10895.3066",
  [/\bn\s*-?\s*1548p\b/i]
);

export const DELL_EMC_N1524P_PROFILE: SnmpProfile = {
  key: "dell-emc-networking-n1524p",
  name: "Dell EMC Networking N1524P",
  manufacturer: "Dell EMC",
  model: "N1524P",
  deviceType: "network",
  // The legacy backup has model text but no sysObjectID; keep detection safe.
  sysObjectIds: [],
  modelPatterns: [/\bn\s*-?\s*1524p\b/i],
  oidOverrides: { enterpriseRoot: "1.3.6.1.4.1.674.10895" },
  builtIn: true,
};

export const INTELBRAS_S2352G_PROFILE: SnmpProfile = {
  key: "intelbras-s2352g-pb",
  name: "Intelbras S2352G-PB",
  manufacturer: "Intelbras",
  model: "S2352G-PB",
  deviceType: "network",
  sysObjectIds: [],
  modelPatterns: [/s2352g[- ]?pb/i],
  oidOverrides: {},
  builtIn: true,
};

export const CISCO_CATALYST_1300_PROFILE: SnmpProfile = {
  key: "cisco-catalyst-1300",
  name: "Cisco Catalyst 1300",
  manufacturer: "Cisco",
  model: "Catalyst 1300",
  deviceType: "network",
  sysObjectIds: [],
  modelPatterns: [/catalyst\s+1300/i, /c1300[- ]/i],
  oidOverrides: {},
  builtIn: true,
};

export const GENERIC_SG1002_PROFILE: SnmpProfile = {
  key: "generic-sg-1002",
  name: "Intelbras SG 1002",
  manufacturer: "Intelbras",
  model: "SG 1002",
  deviceType: "network",
  sysObjectIds: ["1.3.6.1.4.1.26138.10.1.47.101"],
  modelPatterns: [/sg\s*1002/i],
  oidOverrides: {},
  builtIn: true,
};

export const BUILTIN_SNMP_PROFILES = [
  DELL_EMC_N2048_PROFILE,
  DELL_EMC_N2024_PROFILE,
  DELL_EMC_N1524_PROFILE,
  DELL_EMC_N1548P_PROFILE,
  DELL_EMC_N1524P_PROFILE,
  INTELBRAS_S2352G_PROFILE,
  CISCO_CATALYST_1300_PROFILE,
  GENERIC_SG1002_PROFILE,
  DCM_SE10_PROFILE,
  GENERIC_FACIAL_PROFILE,
  GENERIC_PRINTER_PROFILE,
  GENERIC_UPS_PROFILE,
  GENERIC_NETWORK_PROFILE,
] as const;

function normalizeOid(value: string | null | undefined) {
  return (value ?? "").replace(/^\.+/, "");
}

export type SnmpProfileResolutionInput = {
  mode?: SnmpProfileMode | null;
  manualProfileKey?: string | null;
  deviceType?: SnmpProfileDeviceType | null;
  sysObjectID?: string | null;
  sysDescr?: string | null;
  sysName?: string | null;
  manufacturer?: string | null;
  model?: string | null;
};

export type ResolvedSnmpProfile = {
  profile: SnmpProfile;
  source: "manual" | "automatic" | "default";
};

export function findBuiltinSnmpProfile(key: string | null | undefined) {
  return BUILTIN_SNMP_PROFILES.find(profile => profile.key === key) ?? null;
}

export function detectAutomaticSnmpProfile(
  input: Omit<SnmpProfileResolutionInput, "mode" | "manualProfileKey">
) {
  const objectId = normalizeOid(input.sysObjectID);
  const text = [input.sysDescr, input.sysName, input.manufacturer, input.model]
    .filter(Boolean)
    .join(" ");

  const matched = BUILTIN_SNMP_PROFILES.find(profile => {
    if (
      profile.key === GENERIC_NETWORK_PROFILE.key ||
      profile.key === GENERIC_PRINTER_PROFILE.key ||
      profile.key === GENERIC_UPS_PROFILE.key
    )
      return false;
    const objectIdMatch = profile.sysObjectIds.some(candidate => {
      const normalized = normalizeOid(candidate);
      return objectId === normalized || objectId.startsWith(`${normalized}.`);
    });
    const textMatch = profile.modelPatterns?.some(pattern =>
      pattern.test(text)
    );
    return objectIdMatch || textMatch;
  });
  return matched ?? null;
}

function defaultProfileForDeviceType(
  deviceType?: SnmpProfileDeviceType | null
) {
  if (deviceType === "printer") return GENERIC_PRINTER_PROFILE;
  if (deviceType === "ups") return GENERIC_UPS_PROFILE;
  if (deviceType === "facial") return GENERIC_FACIAL_PROFILE;
  if (deviceType === "thermostat") return DCM_SE10_PROFILE;
  return GENERIC_NETWORK_PROFILE;
}

/**
 * Manual selection always wins. Automatic detection is attempted only when
 * no valid manual profile was selected; a collector-specific generic profile
 * is the safe final fallback and preserves the pre-profile behavior.
 */
export function resolveSnmpProfile(
  input: SnmpProfileResolutionInput
): ResolvedSnmpProfile {
  if (input.mode === "manual") {
    const manual = findBuiltinSnmpProfile(input.manualProfileKey);
    if (manual) return { profile: manual, source: "manual" };
  }

  const automatic = detectAutomaticSnmpProfile(input);
  if (automatic) return { profile: automatic, source: "automatic" };
  return {
    profile: defaultProfileForDeviceType(input.deviceType),
    source: "default",
  };
}
