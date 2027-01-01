export const computerAlertGroups = [
  {
    id: "hardware",
    label: "Mudança de hardware",
    description:
      "Detecta peças adicionadas, removidas ou trocadas no inventário do computador.",
  },
  {
    id: "security",
    label: "Saúde e segurança",
    description:
      "Verificações de segurança do Windows, saúde dos discos e instabilidade do sistema.",
  },
  {
    id: "resources",
    label: "Recursos e coleta",
    description:
      "Picos de uso, lacunas de coleta do agente e reinicializações do computador.",
  },
  {
    id: "network",
    label: "Rede e usuários",
    description:
      "Mudanças de rede, identificação do sistema e trocas de usuário interativo.",
  },
] as const;

export type ComputerAlertGroupId =
  (typeof computerAlertGroups)[number]["id"];

export const computerAlertChecks = [
  {
    id: "hardware_memory",
    group: "hardware",
    label: "Memória RAM",
    description: "Módulos adicionados, removidos ou trocados.",
  },
  {
    id: "hardware_storage",
    group: "hardware",
    label: "Discos físicos",
    description: "Discos adicionados, removidos ou substituídos.",
  },
  {
    id: "hardware_gpu",
    group: "hardware",
    label: "Placa de vídeo",
    description: "GPU adicionada, removida, trocada ou com novo driver.",
  },
  {
    id: "hardware_cpu",
    group: "hardware",
    label: "Processador",
    description: "Modelo, núcleos, cache ou frequência máxima alterados.",
  },
  {
    id: "hardware_board",
    group: "hardware",
    label: "Placa-mãe e BIOS",
    description: "Fabricante, modelo, série, versão da BIOS ou firmware.",
  },
  {
    id: "security_windows",
    group: "security",
    label: "Segurança do Windows",
    description: "Secure Boot, BitLocker, Defender, Firewall e TPM.",
  },
  {
    id: "security_disk_health",
    group: "security",
    label: "Saúde SMART dos discos",
    description: "Saúde ou desgaste do disco exigindo atenção.",
  },
  {
    id: "security_diagnostics",
    group: "security",
    label: "Diagnóstico e estabilidade",
    description:
      "Dispositivos com erro, eventos críticos e desligamentos inesperados.",
  },
  {
    id: "resource_peak",
    group: "resources",
    label: "Pico de CPU ou disco",
    description: "Uso de CPU ou disco igual ou superior a 80%.",
  },
  {
    id: "collection_gap",
    group: "resources",
    label: "Lacuna na coleta",
    description: "Agente ficou tempo acima do normal sem enviar dados.",
  },
  {
    id: "reboot",
    group: "resources",
    label: "Reinicialização",
    description: "Queda do uptime indica que o computador reiniciou.",
  },
  {
    id: "network_change",
    group: "network",
    label: "Rede e interfaces",
    description: "IP, MAC, gateway, DNS ou adaptadores de rede alterados.",
  },
  {
    id: "user_change",
    group: "network",
    label: "Troca de usuário",
    description: "Mudança do usuário interativo conectado ao computador.",
  },
  {
    id: "system_change",
    group: "network",
    label: "Identificação do sistema",
    description: "Hostname, domínio, SO, fabricante, modelo ou número de série.",
  },
] as const satisfies ReadonlyArray<{
  id: string;
  group: ComputerAlertGroupId;
  label: string;
  description: string;
}>;

export type ComputerAlertCheckId = (typeof computerAlertChecks)[number]["id"];

export type ComputerAlertChecks = Record<ComputerAlertCheckId, boolean>;

export function defaultComputerAlertChecks(): ComputerAlertChecks {
  return Object.fromEntries(
    computerAlertChecks.map(check => [check.id, true])
  ) as ComputerAlertChecks;
}

export function normalizeComputerAlertChecks(input: unknown): ComputerAlertChecks {
  const normalized = defaultComputerAlertChecks();
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return normalized;
  }
  const record = input as Record<string, unknown>;
  for (const check of computerAlertChecks) {
    const value = record[check.id];
    if (typeof value === "boolean") normalized[check.id] = value;
  }
  return normalized;
}

export function parseComputerAlertChecksJson(
  value: string | null | undefined
): ComputerAlertChecks {
  if (!value) return defaultComputerAlertChecks();
  try {
    return normalizeComputerAlertChecks(JSON.parse(value));
  } catch {
    return defaultComputerAlertChecks();
  }
}

export function serializeComputerAlertChecks(input: unknown) {
  return JSON.stringify(normalizeComputerAlertChecks(input));
}
