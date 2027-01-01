import { sql } from "drizzle-orm";
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const now = sql`(unixepoch() * 1000)`;

/**
 * Turno de trabalho da equipe (ex.: Turno A 07:00-16:00). Horários nulos
 * indicam turno de horário variável (ex.: Folguista). Definido antes de
 * `users` para permitir a referência `users.shiftId`.
 */
export const workShifts = sqliteTable("workShifts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  /** Formato "HH:MM" (24h); nulo quando o turno é de horário variável. */
  startTime: text("startTime"),
  /** Formato "HH:MM" (24h); pode ser menor que o início (turno noturno). */
  endTime: text("endTime"),
  isActive: integer("isActive").default(1).notNull(),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  openId: text("openId").notNull().unique(),
  username: text("username").unique(),
  passwordHash: text("passwordHash"),
  twoFactorEnabled: integer("twoFactorEnabled", { mode: "boolean" })
    .default(false)
    .notNull(),
  // These values store AES-GCM ciphertext only, never plaintext TOTP secrets.
  twoFactorSecret: text("twoFactorSecret"),
  twoFactorPendingSecret: text("twoFactorPendingSecret"),
  twoFactorConfirmedAt: timestamp("twoFactorConfirmedAt"),
  name: text("name"),
  email: text("email"),
  loginMethod: text("loginMethod"),
  role: text("role", { enum: ["user", "admin"] })
    .default("user")
    .notNull(),
  isActive: integer("isActive").default(1).notNull(),
  phone: text("phone"),
  whatsappAlerts: integer("whatsappAlerts").default(0).notNull(),
  /** ID do usuário no GLPI vinculado a este cadastro (filtra chamados observados). */
  glpiUserId: integer("glpiUserId"),
  /** User-Token individual do GLPI, cifrado AES-GCM; nunca exposto em texto. */
  glpiUserTokenEncrypted: text("glpiUserTokenEncrypted"),
  /** Turno atribuído ao funcionário; nulo quando não está na escala. */
  shiftId: integer("shiftId").references(() => workShifts.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
  lastSignedIn: timestamp("lastSignedIn").default(now).notNull(),
});

export const devices = sqliteTable("devices", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  ipAddress: text("ipAddress").notNull(),
  source: text("source").default("manual").notNull(),
  glpiId: integer("glpiId"),
  glpiTypeId: integer("glpiTypeId"),
  glpiTypeName: text("glpiTypeName"),
  serialNumber: text("serialNumber"),
  osName: text("osName"),
  osVersion: text("osVersion"),
  domainName: text("domainName"),
  agentTokenHash: text("agentTokenHash"),
  agentLastSeenAt: timestamp("agentLastSeenAt"),
  port: integer("port").default(161).notNull(),
  /** Credenciais SSH para backup de configuração (cifradas). */
  sshUsername: text("sshUsername"),
  sshPasswordEncrypted: text("sshPasswordEncrypted"),
  /** Intervalo de backup em minutos (0 = desabilitado). Mantido para compatibilidade. */
  backupIntervalMinutes: integer("backupIntervalMinutes").default(0),
  /** Backup automático habilitado. */
  backupAutoEnabled: integer("backupAutoEnabled", { mode: "boolean" }).default(false),
  /** Frequência do agendamento: "daily", "weekly", "hourly" ou "days". */
  backupFrequency: text("backupFrequency", { enum: ["daily", "weekly", "hourly", "days"] }).default("daily"),
  /** Intervalo em horas para frequência "hourly" (1-168). */
  backupHourlyInterval: integer("backupHourlyInterval").default(24),
  /** Intervalo em dias para frequência "days" (15, 30, 60, 90). */
  backupDaysInterval: integer("backupDaysInterval").default(30),
  /** Horário de execução para daily/weekly no formato "HH:MM" (fuso America/Cuiaba). */
  backupScheduleTime: text("backupScheduleTime").default("02:00"),
  /** Dia da semana para frequência "weekly" (0=Dom … 6=Sáb). */
  backupWeeklyWeekday: integer("backupWeeklyWeekday").default(1),
  /** Retenção: manter os últimos N backups (0 = sem limite por quantidade). */
  backupRetentionCount: integer("backupRetentionCount").default(10),
  /** Retenção: manter backups dos últimos X dias (0 = sem limite por idade). */
  backupRetentionDays: integer("backupRetentionDays").default(0),
  /** Timestamp do último backup realizado. */
  lastBackupAt: timestamp("lastBackupAt"),
  /** Caminho do último arquivo de backup. */
  lastBackupPath: text("lastBackupPath"),
  /** Status da última execução agendada: "success" | "error" | null. */
  lastBackupStatus: text("lastBackupStatus"),
  /** Mensagem de erro da última execução (quando status = "error"). */
  lastBackupError: text("lastBackupError"),
  /** Próxima execução agendada (timestamp). */
  nextBackupAt: timestamp("nextBackupAt"),
  deviceType: text("deviceType", {
    enum: [
      "printer",
      "network",
      "router",
      "access_point",
      "ups",
      "server",
      "hyper_v",
      "vmware",
      "desktop",
      "notebook",
      "qemu",
      "docking_station",
      "rack_mount_chassis",
      "facial",
      "thermostat",
      "other",
    ],
  })
    .default("other")
    .notNull(),
  manufacturer: text("manufacturer"),
  model: text("model"),
  location: text("location"),
  department: text("department"),
  groupName: text("groupName"),
  topologyRole: text("topologyRole", {
    enum: ["automatic", "core", "access_point", "wireless_client"],
  })
    .default("automatic")
    .notNull(),
  snmpVersion: text("snmpVersion", { enum: ["v1", "v2c", "v3"] })
    .default("v2c")
    .notNull(),
  snmpCommunity: text("snmpCommunity").default("public").notNull(),
  snmpProfileMode: text("snmpProfileMode", { enum: ["automatic", "manual"] })
    .default("automatic")
    .notNull(),
  manualSnmpProfileKey: text("manualSnmpProfileKey"),
  ignoreAlerts: integer("ignoreAlerts", { mode: "boolean" })
    .default(false)
    .notNull(),
  monitoringIntervalSec: integer("monitoringIntervalSec")
    .default(300)
    .notNull(),
  status: text("status", { enum: ["unknown", "online", "offline"] })
    .default("unknown")
    .notNull(),
  lastSeenAt: timestamp("lastSeenAt"),
  lastCheckedAt: timestamp("lastCheckedAt"),
  /** Início do período offline ativo; nulo quando o dispositivo não está offline. */
  offlineSince: timestamp("offlineSince"),
  /** Última confirmação de alcançabilidade via ping (host up, SNMP falhou). */
  lastReachableAt: timestamp("lastReachableAt"),
  lastError: text("lastError"),
  // Campos sincronizados do GLPI
  glpiDateMod: text("glpiDateMod"),
  glpiLastInventoryUpdate: text("glpiLastInventoryUpdate"),
  glpiLastBoot: text("glpiLastBoot"),
  glpiState: text("glpiState"),
  glpiContact: text("glpiContact"),
  glpiUser: text("glpiUser"),
  glpiUuid: text("glpiUuid"),
  glpiDateCreation: text("glpiDateCreation"),
  glpiIsDynamic: integer("glpiIsDynamic"),
  // Campos adicionais do GLPI
  glpiComment: text("glpiComment"),
  glpiSoftwareCount: integer("glpiSoftwareCount"),
  glpiNetworkPortsCount: integer("glpiNetworkPortsCount"),
  glpiIpAddresses: text("glpiIpAddresses"), // JSON array de IPs
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

/**
 * Softwares instalados em cada computador (sincronizados do GLPI).
 * Cada linha representa um software instalado em um dispositivo.
 */
export const computerSoftware = sqliteTable("computerSoftware", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  deviceId: integer("deviceId")
    .notNull()
    .references(() => devices.id, { onDelete: "cascade" }),
  glpiSoftwareId: integer("glpiSoftwareId"),
  name: text("name").notNull(),
  manufacturer: text("manufacturer"),
  version: text("version"),
  installDate: text("installDate"),
  comment: text("comment"),
  isDynamic: integer("isDynamic").default(1),
  dateMod: text("dateMod"),
  dateCreation: text("dateCreation"),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

/**
 * Exceção semanal de escala por funcionário: status de um dia da semana
 * (0 = domingo … 6 = sábado, mesmo convenção de `Date.getDay()`). Ausência de
 * linha usa o padrão 5x2: dias úteis presenciais, fins de semana de folga.
 */
export const userShiftDays = sqliteTable(
  "userShiftDays",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekday: integer("weekday").notNull(),
    status: text("status", { enum: ["work", "home", "off"] }).notNull(),
    createdAt: timestamp("createdAt").default(now).notNull(),
    updatedAt: timestamp("updatedAt")
      .default(now)
      .notNull()
      .$onUpdate(() => new Date()),
  },
  table => ({
    userShiftDayUnique: uniqueIndex("userShiftDays_user_weekday").on(
      table.userId,
      table.weekday
    ),
  })
);

/**
 * Cobertura recorrente por dia da semana: `coverUserId` cobre o posto de
 * `coveredUserId`. Exemplo: Diego cobre Erickson às quartas.
 * 
 * Tipos de cobertura:
 * - "replace": substitui a pessoa que está folgando (comportamento padrão atual)
 * - "accompany": trabalha junto no mesmo turno quando os turnos coincidem
 */
export const shiftCoverages = sqliteTable(
  "shiftCoverages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    coverUserId: integer("coverUserId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    coveredUserId: integer("coveredUserId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekday: integer("weekday").notNull(),
    /** Tipo de cobertura: "replace" (substitui) ou "accompany" (trabalha junto). */
    coverageType: text("coverageType", { enum: ["replace", "accompany"] })
      .default("replace")
      .notNull(),
    createdAt: timestamp("createdAt").default(now).notNull(),
  },
  table => ({
    shiftCoverageUnique: uniqueIndex("shiftCoverages_cover_covered_weekday").on(
      table.coverUserId,
      table.coveredUserId,
      table.weekday
    ),
  })
);

/**
 * Períodos de férias de um funcionário. Datas ISO "YYYY-MM-DD" inclusivas.
 * As férias são um recorte por data: não alteram a grade semanal (5x2,
 * folgas e home office) nem os demais dias do ano.
 */
export const userVacations = sqliteTable(
  "userVacations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startDate: text("startDate").notNull(),
    endDate: text("endDate").notNull(),
    createdAt: timestamp("createdAt").default(now).notNull(),
  },
  table => ({
    userVacationUserIdx: index("userVacations_user_idx").on(table.userId),
  })
);

export const snmpProfiles = sqliteTable("snmpProfiles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  manufacturer: text("manufacturer"),
  model: text("model"),
  deviceType: text("deviceType"),
  builtIn: integer("builtIn").default(0).notNull(),
  definitionJson: text("definitionJson").notNull(),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

export const deviceMetrics = sqliteTable(
  "deviceMetrics",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    deviceId: integer("deviceId").notNull(),
    category: text("category").notNull(),
    metricKey: text("metricKey").notNull(),
    label: text("label").notNull(),
    valueNumeric: real("valueNumeric"),
    valueText: text("valueText"),
    unit: text("unit"),
    observedAt: timestamp("observedAt").default(now).notNull(),
  },
  table => ({
    deviceMetricKey: uniqueIndex("deviceMetrics_device_metric_key").on(
      table.deviceId,
      table.metricKey
    ),
  })
);

export const interfaceMetricHistory = sqliteTable(
  "interfaceMetricHistory",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    deviceId: integer("deviceId").notNull(),
    metricKey: text("metricKey").notNull(),
    label: text("label").notNull(),
    category: text("category").notNull(),
    valueNumeric: real("valueNumeric"),
    valueText: text("valueText"),
    unit: text("unit"),
    observedAt: timestamp("observedAt").default(now).notNull(),
  },
  table => ({
    interfaceMetricHistoryObserved: uniqueIndex(
      "interfaceMetricHistory_device_metric_observed"
    ).on(table.deviceId, table.metricKey, table.observedAt),
  })
);

export const deviceMetricSnapshots = sqliteTable(
  "deviceMetricSnapshots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    deviceId: integer("deviceId").notNull(),
    currentUser: text("currentUser"),
    lastUser: text("lastUser"),
    snapshotJson: text("snapshotJson").notNull(),
    observedAt: timestamp("observedAt").default(now).notNull(),
  },
  table => ({
    deviceSnapshotObserved: uniqueIndex(
      "deviceMetricSnapshots_device_observed"
    ).on(table.deviceId, table.observedAt),
  })
);

export const deviceAuditSnapshots = sqliteTable("deviceAuditSnapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  deviceId: integer("deviceId").notNull(),
  snapshotId: integer("snapshotId"),
  eventType: text("eventType").notNull().default("user_change"),
  previousUser: text("previousUser"),
  newUser: text("newUser"),
  snapshotJson: text("snapshotJson").notNull(),
  observedAt: timestamp("observedAt").default(now).notNull(),
  createdAt: timestamp("createdAt").default(now).notNull(),
});

export const printerCollectionStates = sqliteTable("printerCollectionStates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  deviceId: integer("deviceId").notNull().unique(),
  status: text("status", {
    enum: ["ok", "not_reported", "unsupported", "communication_error", "stale"],
  }).notNull(),
  lastAttemptAt: timestamp("lastAttemptAt").default(now).notNull(),
  lastSuccessAt: timestamp("lastSuccessAt"),
  errorCode: text("errorCode"),
  errorMessage: text("errorMessage"),
  durationMs: integer("durationMs"),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

export const alerts = sqliteTable("alerts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  deviceId: integer("deviceId").notNull(),
  type: text("type").notNull(),
  severity: text("severity", { enum: ["info", "warning", "critical"] })
    .default("warning")
    .notNull(),
  description: text("description").notNull(),
  status: text("status", { enum: ["open", "acknowledged", "resolved"] })
    .default("open")
    .notNull(),
  openedAt: timestamp("openedAt").default(now).notNull(),
  firstSeenAt: timestamp("firstSeenAt").default(now).notNull(),
  lastSeenAt: timestamp("lastSeenAt").default(now).notNull(),
  occurrenceCount: integer("occurrenceCount").default(1).notNull(),
  detailsJson: text("detailsJson"),
  acknowledgedAt: timestamp("acknowledgedAt"),
  resolvedAt: timestamp("resolvedAt"),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

export const alertOccurrences = sqliteTable("alertOccurrences", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  alertId: integer("alertId").notNull(),
  deviceId: integer("deviceId").notNull(),
  type: text("type").notNull(),
  severity: text("severity", {
    enum: ["info", "warning", "critical"],
  }).notNull(),
  description: text("description").notNull(),
  detailsJson: text("detailsJson"),
  observedAt: timestamp("observedAt").default(now).notNull(),
});

export const emailNotificationSettings = sqliteTable(
  "emailNotificationSettings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    smtpHost: text("smtpHost").default("smtp.gmail.com").notNull(),
    smtpPort: integer("smtpPort").default(465).notNull(),
    security: text("security", { enum: ["ssl", "starttls"] })
      .default("ssl")
      .notNull(),
    senderEmail: text("senderEmail").notNull(),
    appPasswordEncrypted: text("appPasswordEncrypted").notNull(),
    enabled: integer("enabled").default(0).notNull(),
    createdAt: timestamp("createdAt").default(now).notNull(),
    updatedAt: timestamp("updatedAt")
      .default(now)
      .notNull()
      .$onUpdate(() => new Date()),
  },
  table => ({
    senderEmailUnique: uniqueIndex(
      "emailNotificationSettings_sender_email_unique"
    ).on(table.senderEmail),
  })
);

export const emailNotificationRecipients = sqliteTable(
  "emailNotificationRecipients",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    email: text("email").notNull(),
    enabled: integer("enabled").default(1).notNull(),
    createdAt: timestamp("createdAt").default(now).notNull(),
    updatedAt: timestamp("updatedAt")
      .default(now)
      .notNull()
      .$onUpdate(() => new Date()),
  },
  table => ({
    emailUnique: uniqueIndex("emailNotificationRecipients_email_unique").on(
      table.email
    ),
  })
);

export const weatherSettings = sqliteTable("weatherSettings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  enabled: integer("enabled").default(1).notNull(),
  latitude: real("latitude").notNull(),
  longitude: real("longitude").notNull(),
  locationName: text("locationName").notNull(),
  displayName: text("displayName"),
  timezone: text("timezone").notNull(),
  refreshIntervalMinutes: integer("refreshIntervalMinutes")
    .default(30)
    .notNull(),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

export const environmentAlertSettings = sqliteTable(
  "environmentAlertSettings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    enabled: integer("enabled").default(0).notNull(),
    targetConversationId: text("targetConversationId").notNull().default(""),
    targetLabel: text("targetLabel"),
    temperatureHigh: real("temperatureHigh").notNull().default(29),
    humidityHigh: real("humidityHigh").notNull().default(70),
    repeatIntervalMinutes: integer("repeatIntervalMinutes")
      .default(10)
      .notNull(),
    alertActive: integer("alertActive").default(0).notNull(),
    lastAlertAt: timestamp("lastAlertAt"),
    lastNormalizedAt: timestamp("lastNormalizedAt"),
    createdAt: timestamp("createdAt").default(now).notNull(),
    updatedAt: timestamp("updatedAt")
      .default(now)
      .notNull()
      .$onUpdate(() => new Date()),
  }
);

/** Verificações do agente Windows que devem gerar alarmes (globais). */
export const computerAlertSettings = sqliteTable("computerAlertSettings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  checksJson: text("checksJson").default("{}").notNull(),
  updatedBy: text("updatedBy"),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

export const networkRanges = sqliteTable("networkRanges", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  cidr: text("cidr").notNull().unique(),
  name: text("name"),
  description: text("description"),
  /**
   * Escopo da faixa para a classificação de computadores: faixas "local"
   * contam em "Rede local" e "remoto" em "Remoto / VPN". Definição dinâmica
   * feita nesta tela — sem faixas fixas no código.
   */
  scope: text("scope", { enum: ["local", "remoto"] })
    .default("local")
    .notNull(),
  enabled: integer("enabled").default(1).notNull(),
  lastDiscoveryAt: timestamp("lastDiscoveryAt"),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

export const deviceIdentitySettings = sqliteTable("deviceIdentitySettings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  autoUpdate: integer("autoUpdate", { mode: "boolean" })
    .default(true)
    .notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

export const glpiSettings = sqliteTable("glpiSettings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  baseUrl: text("baseUrl").notNull(),
  appTokenEncrypted: text("appTokenEncrypted").notNull(),
  userTokenEncrypted: text("userTokenEncrypted").notNull(),
  enabled: integer("enabled").default(0).notNull(),
  syncIntervalMinutes: integer("syncIntervalMinutes").default(30).notNull(),
  lastSyncAt: timestamp("lastSyncAt"),
  lastError: text("lastError"),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt")
    .default(now)
    .notNull()
    .$onUpdate(() => new Date()),
});

/**
 * Provedores de IA cadastrados (Groq, NVIDIA e demais APIs compatíveis com
 * chat/completions). Um registro por provedor: o campo `isActive` indica se o
 * provedor está habilitado e `isDefault` marca qual deles explica os alertas.
 * O token é cifrado (AES-GCM) e nunca sai do servidor em texto.
 */
export const aiProviders = sqliteTable(
  "aiProviders",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    provider: text("provider").notNull(),
    apiBaseUrl: text("apiBaseUrl").notNull(),
    model: text("model").notNull(),
    apiTokenEncrypted: text("apiTokenEncrypted"),
    temperature: real("temperature").default(0.3).notNull(),
    maxCompletionTokens: integer("maxCompletionTokens")
      .default(2048)
      .notNull(),
    topP: real("topP").default(1).notNull(),
    extraPayloadJson: text("extraPayloadJson"),
    isActive: integer("isActive", { mode: "boolean" }).default(false).notNull(),
    isDefault: integer("isDefault", { mode: "boolean" }).default(false).notNull(),
    requestCount: integer("requestCount").default(0).notNull(),
    lastRequestAt: timestamp("lastRequestAt"),
    lastError: text("lastError"),
    createdAt: timestamp("createdAt").default(now).notNull(),
    updatedAt: timestamp("updatedAt")
      .default(now)
      .notNull()
      .$onUpdate(() => new Date()),
  },
  table => ({
    aiProviderNameUnique: uniqueIndex("aiProviders_name_unique").on(
      table.name
    ),
  })
);

export const glpiComputerTypes = sqliteTable(
  "glpiComputerTypes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    glpiId: integer("glpiId"),
    name: text("name").notNull(),
    normalizedName: text("normalizedName").notNull(),
    deviceType: text("deviceType", {
      enum: [
        "server",
        "hyper_v",
        "vmware",
        "desktop",
        "notebook",
        "qemu",
        "docking_station",
        "rack_mount_chassis",
        "other",
      ],
    })
      .default("other")
      .notNull(),
    createdAt: timestamp("createdAt").default(now).notNull(),
    updatedAt: timestamp("updatedAt")
      .default(now)
      .notNull()
      .$onUpdate(() => new Date()),
  },
  table => ({
    glpiComputerTypeGlpiIdUnique: uniqueIndex(
      "glpiComputerTypes_glpi_id_unique"
    ).on(table.glpiId),
    glpiComputerTypeNameUnique: uniqueIndex(
      "glpiComputerTypes_normalized_name_unique"
    ).on(table.normalizedName),
  })
);

export const stpSnapshots = sqliteTable("stpSnapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  deviceId: integer("deviceId").notNull().unique(),
  protocol: text("protocol").notNull(),
  rootBridgeId: text("rootBridgeId"),
  bridgeId: text("bridgeId"),
  bridgePriority: integer("bridgePriority"),
  bridgeMac: text("bridgeMac"),
  rootPort: integer("rootPort"),
  rootPathCost: integer("rootPathCost"),
  topologyChanges: integer("topologyChanges"),
  lastTopologyChange: text("lastTopologyChange"),
  observedAt: timestamp("observedAt").default(now).notNull(),
});

export const stpPorts = sqliteTable(
  "stpPorts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    deviceId: integer("deviceId").notNull(),
    portIndex: integer("portIndex").notNull(),
    portName: text("portName"),
    priority: integer("priority"),
    state: text("state").notNull(),
    role: text("role"),
    pathCost: integer("pathCost"),
    designatedBridge: text("designatedBridge"),
    observedAt: timestamp("observedAt").default(now).notNull(),
  },
  table => ({
    stpPortUnique: uniqueIndex("stpPorts_device_port").on(
      table.deviceId,
      table.portIndex
    ),
  })
);

export const topologyLinks = sqliteTable(
  "topologyLinks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    deviceId: integer("deviceId").notNull(),
    localPort: integer("localPort").notNull(),
    localPortName: text("localPortName"),
    remoteChassisId: text("remoteChassisId"),
    remotePortId: text("remotePortId"),
    remoteSystemName: text("remoteSystemName"),
    remoteManagementAddress: text("remoteManagementAddress"),
    capabilities: text("capabilities"),
    source: text("source").notNull().default("lldp"),
    observedAt: timestamp("observedAt").default(now).notNull(),
  },
  table => ({
    topologyLinkUnique: uniqueIndex("topologyLinks_device_port").on(
      table.deviceId,
      table.localPort
    ),
  })
);

export const whatsappMessages = sqliteTable(
  "whatsappMessages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    waMessageId: text("waMessageId"),
    direction: text("direction", { enum: ["inbound", "outbound"] }).notNull(),
    remotePhone: text("remotePhone").notNull(),
    conversationId: text("conversationId").notNull().default(""),
    snmpUserId: integer("snmpUserId").references(() => users.id, {
      onDelete: "set null",
    }),
    snmpUserName: text("snmpUserName"),
    contactName: text("contactName"),
    senderName: text("senderName"),
    content: text("content").notNull(),
    mediaType: text("mediaType", {
      enum: ["image", "sticker", "audio", "document", "video", "link_preview"],
    }),
    mediaMimeType: text("mediaMimeType"),
    mediaFileName: text("mediaFileName"),
    mediaOriginalName: text("mediaOriginalName"),
    mediaSizeBytes: integer("mediaSizeBytes"),
    reactions: text("reactions"),
    replyToWaMessageId: text("replyToWaMessageId"),
    replyToContent: text("replyToContent"),
    replyToSenderName: text("replyToSenderName"),
    deletedAt: timestamp("deletedAt"),
    status: text("status", {
      enum: ["received", "pending", "sent", "failed", "delivered", "read"],
    }).notNull(),
    failureReason: text("failureReason"),
    createdAt: timestamp("createdAt").default(now).notNull(),
  },
  table => ({
    waMessageIdUnique: uniqueIndex("whatsappMessages_wa_id_unique").on(
      table.waMessageId
    ),
    remotePhoneCreatedAt: index("whatsappMessages_phone_created_idx").on(
      table.remotePhone,
      table.createdAt
    ),
    conversationCreatedAt: index(
      "whatsappMessages_conversation_created_idx"
    ).on(table.conversationId, table.createdAt),
  })
);

export const whatsappContacts = sqliteTable(
  "whatsappContacts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    phone: text("phone").notNull(),
    lid: text("lid"),
    name: text("name"),
    notify: text("notify"),
    username: text("username"),
    createdAt: timestamp("createdAt").default(now).notNull(),
    updatedAt: timestamp("updatedAt").default(now).notNull(),
  },
  table => ({
    phoneUnique: uniqueIndex("whatsappContacts_phone_unique").on(table.phone),
  })
);

export const whatsappContactSyncState = sqliteTable(
  "whatsappContactSyncState",
  {
    id: integer("id").primaryKey(),
    initialSnapshotCompletedAt: timestamp("initialSnapshotCompletedAt"),
    lastSyncAt: timestamp("lastSyncAt"),
    lastError: text("lastError"),
  }
);

/**
 * Configurações de conversa por usuário: permite silenciar (muted) ou arquivar
 * (archived) conversas específicas. Usado para filtrar notificações popup.
 */
export const conversationParticipants = sqliteTable(
  "conversation_participants",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    conversationId: text("conversationId").notNull(),
    userId: integer("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    muted: integer("muted", { mode: "boolean" }).default(false).notNull(),
    archived: integer("archived", { mode: "boolean" }).default(false).notNull(),
    createdAt: timestamp("createdAt").default(now).notNull(),
    updatedAt: timestamp("updatedAt").default(now).notNull(),
  },
  table => ({
    convParticipantUnique: uniqueIndex("conversation_participants_conv_user").on(
      table.conversationId,
      table.userId
    ),
    convParticipantIdx: index("idx_conv_participants").on(
      table.conversationId,
      table.userId
    ),
  })
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type WorkShift = typeof workShifts.$inferSelect;
export type InsertWorkShift = typeof workShifts.$inferInsert;
export type UserShiftDay = typeof userShiftDays.$inferSelect;
export type ShiftCoverage = typeof shiftCoverages.$inferSelect;
export type UserVacation = typeof userVacations.$inferSelect;
export type Device = typeof devices.$inferSelect;
export type InsertDevice = typeof devices.$inferInsert;
export type SnmpProfile = typeof snmpProfiles.$inferSelect;
export type InsertSnmpProfile = typeof snmpProfiles.$inferInsert;
export type DeviceMetric = typeof deviceMetrics.$inferSelect;
export type InsertDeviceMetric = typeof deviceMetrics.$inferInsert;
export type DeviceMetricSnapshot = typeof deviceMetricSnapshots.$inferSelect;
export type DeviceAuditSnapshot = typeof deviceAuditSnapshots.$inferSelect;
export type PrinterCollectionState =
  typeof printerCollectionStates.$inferSelect;
export type InsertPrinterCollectionState =
  typeof printerCollectionStates.$inferInsert;
export type Alert = typeof alerts.$inferSelect;
export type EmailNotificationSetting =
  typeof emailNotificationSettings.$inferSelect;
export type EmailNotificationRecipient =
  typeof emailNotificationRecipients.$inferSelect;
export type NetworkRange = typeof networkRanges.$inferSelect;
export type InsertNetworkRange = typeof networkRanges.$inferInsert;
export type WeatherSetting = typeof weatherSettings.$inferSelect;
export type EnvironmentAlertSetting =
  typeof environmentAlertSettings.$inferSelect;
export type ComputerAlertSetting = typeof computerAlertSettings.$inferSelect;
export type DeviceIdentitySetting = typeof deviceIdentitySettings.$inferSelect;
export type GlpiSetting = typeof glpiSettings.$inferSelect;
export type GlpiComputerType = typeof glpiComputerTypes.$inferSelect;
export type InsertGlpiComputerType = typeof glpiComputerTypes.$inferInsert;
export type AiProvider = typeof aiProviders.$inferSelect;
export type InsertAiProvider = typeof aiProviders.$inferInsert;
export type StpSnapshot = typeof stpSnapshots.$inferSelect;
export type StpPort = typeof stpPorts.$inferSelect;
export type TopologyLink = typeof topologyLinks.$inferSelect;
export type WhatsAppMessage = typeof whatsappMessages.$inferSelect;
export type InsertWhatsAppMessage = typeof whatsappMessages.$inferInsert;
export type WhatsAppContact = typeof whatsappContacts.$inferSelect;
export type InsertWhatsAppContact = typeof whatsappContacts.$inferInsert;
export type ConversationParticipant =
  typeof conversationParticipants.$inferSelect;
export type InsertConversationParticipant =
  typeof conversationParticipants.$inferInsert;
export type WhatsAppContactSyncState =
  typeof whatsappContactSyncState.$inferSelect;

export const authSessions = sqliteTable(
  "authSessions",
  {
    id: text("id").primaryKey(),
    userId: integer("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("tokenHash").notNull().unique(),
    ipAddress: text("ipAddress"),
    userAgent: text("userAgent"),
    createdAt: timestamp("createdAt").default(now).notNull(),
    lastSeenAt: timestamp("lastSeenAt").default(now).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    revokedAt: timestamp("revokedAt"),
  },
  table => ({ userIdx: index("authSessions_user_idx").on(table.userId) })
);

export const loginAttempts = sqliteTable(
  "loginAttempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    usernameKey: text("usernameKey").notNull(),
    ipAddress: text("ipAddress").notNull(),
    failedCount: integer("failedCount").default(0).notNull(),
    firstFailedAt: timestamp("firstFailedAt"),
    lastFailedAt: timestamp("lastFailedAt"),
    blockedUntil: timestamp("blockedUntil"),
  },
  table => ({
    keyIdx: uniqueIndex("loginAttempts_username_ip_unique").on(
      table.usernameKey,
      table.ipAddress
    ),
  })
);

export const userTwoFactor = sqliteTable("userTwoFactor", {
  userId: integer("userId")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  secretEncrypted: text("secretEncrypted"),
  enabled: integer("enabled", { mode: "boolean" }).default(false).notNull(),
  lastUsedStep: integer("lastUsedStep"),
  createdAt: timestamp("createdAt").default(now).notNull(),
  updatedAt: timestamp("updatedAt").default(now).notNull(),
});

export const recoveryCodes = sqliteTable(
  "recoveryCodes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("codeHash").notNull(),
    usedAt: timestamp("usedAt"),
    createdAt: timestamp("createdAt").default(now).notNull(),
  },
  table => ({ userIdx: index("recoveryCodes_user_idx").on(table.userId) })
);

export const securityAuditLogs = sqliteTable(
  "securityAuditLogs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    occurredAt: timestamp("occurredAt").default(now).notNull(),
    userId: integer("userId").references(() => users.id, {
      onDelete: "set null",
    }),
    username: text("username"),
    ipAddress: text("ipAddress"),
    userAgent: text("userAgent"),
    sessionId: text("sessionId"),
    eventType: text("eventType").notNull(),
    result: text("result").notNull(),
    description: text("description").notNull(),
    integrityHash: text("integrityHash"),
  },
  table => ({
    occurredIdx: index("securityAuditLogs_occurred_idx").on(table.occurredAt),
    eventIdx: index("securityAuditLogs_event_idx").on(table.eventType),
  })
);

export type AuthSession = typeof authSessions.$inferSelect;
export type SecurityAuditLog = typeof securityAuditLogs.$inferSelect;
