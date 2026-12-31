/**
 * Barrel de compatibilidade: reexporta todas as funções de acesso a dados
 * (antes concentradas neste arquivo) a partir dos repositórios por domínio em
 * `server/infrastructure/repositories/`.
 *
 * Mantido para não quebrar os ~28 call-sites que ainda importam de `./db`.
 * Novos módulos devem importar diretamente do repositório correspondente.
 */
export { getDb, closeDb, getOverview, getWindowsComputerOverview } from "./infrastructure/repositories/core";
export {
  migrateGroqAiSettingsToProviders,
  listAiProviders,
  getAiProvider,
  getDefaultActiveAiProvider,
  getDefaultAiProvider,
  saveAiProvider,
  setDefaultAiProvider,
  setAiProviderActive,
  removeAiProviderToken,
  deleteAiProvider,
  recordAiProviderRequest,
} from "./infrastructure/repositories/ai";
export type { AiProviderRecord } from "./infrastructure/repositories/ai";
export {
  resetWhatsAppData,
  listWhatsAppGroupConversationIds,
  createWhatsAppMessage,
  createIncomingWhatsAppMessage,
  getWhatsAppMessageById,
  findWhatsAppMessageByWaId,
  updateWhatsAppMessageMediaByWaId,
  updateWhatsAppMessageReactionsByWaId,
  markWhatsAppMessageDeletedByWaId,
  updateWhatsAppMessage,
  updateWhatsAppMessageStatusById,
  listWhatsAppMessages,
  listWhatsAppContacts,
  getWhatsAppContactByPhone,
  upsertWhatsAppContacts,
  getWhatsAppContactSyncState,
  recordWhatsAppContactSync,
  canNotifyConversation,
  upsertConversationParticipant,
  getConversationParticipant,
} from "./infrastructure/repositories/whatsapp";
export type { WhatsAppContactUpsert } from "./infrastructure/repositories/whatsapp";
export {
  upsertUser,
  getUserByOpenId,
  getUserByUsername,
  ensureLocalAdmin,
  createLocalUser,
  getUserById,
  listUsers,
  updateUserRole,
  updateLocalUser,
} from "./infrastructure/repositories/users";
export {
  listDevices,
  listDevicesForPolling,
  getDeviceById,
  createDevice,
  updateDevice,
  deleteDevice,
  getDeviceForPolling,
  listDeviceMetrics,
  recordInterfaceMetricHistory,
  listInterfaceMetricHistory,
  recordEnvironmentMetricHistory,
  listEnvironmentMetricHistory,
  upsertPrinterCollectionState,
  getPrinterCollectionState,
  getDeviceIdentitySettings,
  saveDeviceIdentitySettings,
  setDeviceLastReachableAt,
  replaceDeviceMetrics,
  getStpSnapshot,
  replaceTopology,
  listTopologyGraph,
  recordDeviceCheck,
  expireStaleAgentDevices,
} from "./infrastructure/repositories/devices";
export {
  ipInCidr,
  matchIpRangeScope,
  listActiveNetworkScopes,
  listNetworkRanges,
  createNetworkRange,
  updateNetworkRange,
  deleteNetworkRange,
  listNetworkTrafficSummaries,
  updateNetworkRangeDiscovery,
} from "./infrastructure/repositories/network";
export type { NetworkRangeScope } from "./infrastructure/repositories/network";
export {
  classifyGlpiConnectivity,
  countGlpiConnectivity,
  getGlpiSettings,
  saveGlpiSettings,
  markGlpiSync,
  listGlpiComputerTypes,
  upsertGlpiComputerType,
  upsertGlpiComputer,
} from "./infrastructure/repositories/glpi";
export type { GlpiConnectivitySummary } from "./infrastructure/repositories/glpi";
export {
  listAlerts,
  getAlertById,
  listAlertOccurrences,
  openOperationalAlert,
  resolveOperationalAlert,
  acknowledgeAlert,
  resolveAlertById,
  countRecentAlerts,
} from "./infrastructure/repositories/alerts";
export type { OperationalAlertSeverity } from "./infrastructure/repositories/alerts";
export {
  getEmailNotificationConfig,
  saveEmailNotificationSettings,
  addEmailNotificationRecipient,
  removeEmailNotificationRecipient,
} from "./infrastructure/repositories/email";
export { getWeatherSettings, saveWeatherSettings } from "./infrastructure/repositories/weather";
export {
  getEnvironmentAlertSettings,
  saveEnvironmentAlertSettings,
  updateEnvironmentAlertDeliveryState,
  listEnvironmentReadings,
} from "./infrastructure/repositories/environment";
export type { EnvironmentReadingSnapshot } from "./infrastructure/repositories/environment";
export { exportApplicationBackup, restoreApplicationBackup } from "./infrastructure/repositories/backup";