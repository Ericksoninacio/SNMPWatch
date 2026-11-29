export type SnmpProfileMode = "automatic" | "manual";

export type SnmpProfile = {
  key: string;
  name: string;
  manufacturer: string;
  model: string;
  deviceType: "network" | "router" | "access_point" | "other";
  sysObjectIds: string[];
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

export const DELL_EMC_N2048_PROFILE: SnmpProfile = {
  key: "dell-emc-networking-n2048",
  name: "Dell EMC Networking N2048",
  manufacturer: "Dell EMC",
  model: "N2048",
  deviceType: "network",
  // Dell N-Series User Guide and public SNMP catalogs identify this value.
  sysObjectIds: ["1.3.6.1.4.1.674.10895.3054"],
  oidOverrides: {
    enterpriseRoot: "1.3.6.1.4.1.674.10895",
    switchingMib: "1.3.6.1.4.1.674.10895.2",
  },
  builtIn: true,
};

export const BUILTIN_SNMP_PROFILES = [
  DELL_EMC_N2048_PROFILE,
  GENERIC_NETWORK_PROFILE,
] as const;

function normalizeOid(value: string | null | undefined) {
  return (value ?? "").replace(/^\.+/, "");
}

function containsInsensitive(value: string | null | undefined, term: string) {
  return (value ?? "").toLocaleLowerCase().includes(term.toLocaleLowerCase());
}

export type SnmpProfileResolutionInput = {
  mode?: SnmpProfileMode | null;
  manualProfileKey?: string | null;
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

  const dellN2048 = DELL_EMC_N2048_PROFILE.sysObjectIds.some(
    candidate => objectId === normalizeOid(candidate)
  );
  if (
    dellN2048 ||
    (containsInsensitive(text, "dell") && /(?:n\s*-?\s*2048|n2048)/i.test(text))
  )
    return DELL_EMC_N2048_PROFILE;

  return null;
}

/**
 * Manual selection always wins. Automatic detection is attempted only when
 * no valid manual profile was selected; the generic profile is the safe final
 * fallback and preserves the pre-profile collector behavior.
 */
export function resolveSnmpProfile(
  input: SnmpProfileResolutionInput
): ResolvedSnmpProfile {
  if (input.mode === "manual") {
    const manual = findBuiltinSnmpProfile(input.manualProfileKey);
    if (manual && manual.key !== GENERIC_NETWORK_PROFILE.key)
      return { profile: manual, source: "manual" };
    if (manual) return { profile: manual, source: "manual" };
  }

  const automatic = detectAutomaticSnmpProfile(input);
  if (automatic) return { profile: automatic, source: "automatic" };
  return { profile: GENERIC_NETWORK_PROFILE, source: "default" };
}
