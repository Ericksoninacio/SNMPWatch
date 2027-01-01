import type { AuditEvent } from "./security";

export type AuditTrailInfo = {
  eventType: AuditEvent;
  description: string;
};

/**
 * Mapeia os caminhos de mutações administrativas (tRPC) para eventos de
 * auditoria com descrição legível em português, dando rastreabilidade das
 * ações feitas nas demais páginas (Escalas, Redes, Dispositivos, Alertas,
 * Configurações e Descoberta).
 */
const AUDIT_TRAIL_LABELS: Record<string, AuditTrailInfo> = {
  "users.create": {
    eventType: "USER_CREATED",
    description: "Usuário cadastrado",
  },
  "users.update": {
    eventType: "USER_UPDATED",
    description: "Usuário atualizado",
  },
  "users.setRole": {
    eventType: "USER_ROLE_CHANGED",
    description: "Perfil de usuário alterado",
  },
  "devices.create": {
    eventType: "DEVICE_CREATED",
    description: "Dispositivo cadastrado",
  },
  "devices.update": {
    eventType: "DEVICE_UPDATED",
    description: "Dispositivo atualizado",
  },
  "devices.delete": {
    eventType: "DEVICE_DELETED",
    description: "Dispositivo excluído",
  },
  "facial.openDoor": {
    eventType: "DOOR_OPENED",
    description: "Porta aberta via comando iDFace",
  },
  "networkRanges.create": {
    eventType: "NETWORK_RANGE_CREATED",
    description: "Faixa de rede cadastrada",
  },
  "networkRanges.update": {
    eventType: "NETWORK_RANGE_UPDATED",
    description: "Faixa de rede atualizada",
  },
  "networkRanges.delete": {
    eventType: "NETWORK_RANGE_DELETED",
    description: "Faixa de rede excluída",
  },
  "shifts.createShift": {
    eventType: "SHIFT_CREATED",
    description: "Turno criado",
  },
  "shifts.updateShift": {
    eventType: "SHIFT_UPDATED",
    description: "Turno atualizado",
  },
  "shifts.deleteShift": {
    eventType: "SHIFT_DELETED",
    description: "Turno excluído",
  },
  "shifts.setEmployeeShift": {
    eventType: "SHIFT_EMPLOYEE_ASSIGNED",
    description: "Turno atribuído a funcionário",
  },
  "shifts.setDayStatus": {
    eventType: "SHIFT_DAY_STATUS_CHANGED",
    description: "Folga ou home office de funcionário alterado",
  },
  "shifts.addCoverage": {
    eventType: "SHIFT_COVERAGE_ADDED",
    description: "Regra de cobertura adicionada",
  },
  "shifts.removeCoverage": {
    eventType: "SHIFT_COVERAGE_REMOVED",
    description: "Regra de cobertura removida",
  },
  "shifts.addVacation": {
    eventType: "VACATION_ADDED",
    description: "Férias cadastradas",
  },
  "shifts.removeVacation": {
    eventType: "VACATION_REMOVED",
    description: "Férias removidas",
  },
  "alerts.acknowledge": {
    eventType: "ALERT_ACKNOWLEDGED",
    description: "Alerta reconhecido",
  },
  "alerts.resolve": {
    eventType: "ALERT_RESOLVED",
    description: "Alerta resolvido",
  },
  "ai.save": {
    eventType: "AI_SETTINGS_SAVED",
    description: "Configurações de IA salvas",
  },
  "ai.setDefault": {
    eventType: "AI_DEFAULT_PROVIDER_CHANGED",
    description: "Provedor padrão de IA alterado",
  },
  "ai.delete": {
    eventType: "AI_PROVIDER_DELETED",
    description: "Provedor de IA excluído",
  },
  "weather.save": {
    eventType: "WEATHER_SETTINGS_SAVED",
    description: "Configurações do clima salvas",
  },
  "glpi.save": {
    eventType: "GLPI_SETTINGS_SAVED",
    description: "Configurações do GLPI salvas",
  },
  "glpi.tickets.create": {
    eventType: "GLPI_TICKET_CREATED",
    description: "Chamado criado no GLPI",
  },
  "deviceIdentitySync.save": {
    eventType: "DEVICE_IDENTITY_SYNC_SAVED",
    description: "Sincronização de identidade de dispositivos salva",
  },
  "emailNotifications.save": {
    eventType: "EMAIL_SETTINGS_SAVED",
    description: "Configurações de e-mail salvas",
  },
  "emailNotifications.addRecipient": {
    eventType: "EMAIL_RECIPIENT_ADDED",
    description: "Destinatário de e-mail adicionado",
  },
  "emailNotifications.removeRecipient": {
    eventType: "EMAIL_RECIPIENT_REMOVED",
    description: "Destinatário de e-mail removido",
  },
  "environmentAlerts.save": {
    eventType: "ENVIRONMENT_ALERT_SETTINGS_SAVED",
    description: "Configurações de alerta ambiental salvas",
  },
  "computerAlerts.save": {
    eventType: "COMPUTER_ALERT_SETTINGS_SAVED",
    description: "Verificações de alertas dos computadores salvas",
  },
  "whatsapp.resetEverything": {
    eventType: "WHATSAPP_DATA_RESET",
    description: "Dados do WhatsApp apagados",
  },
  "backup.restore": {
    eventType: "BACKUP_RESTORED",
    description: "Backup da aplicação restaurado",
  },
  "discovery.scan": {
    eventType: "DISCOVERY_SCAN",
    description: "Descoberta SNMP executada",
  },
  "discovery.register": {
    eventType: "DISCOVERY_REGISTER",
    description: "Dispositivos descobertos cadastrados",
  },
};

/**
 * Evento e descrição de auditoria para um caminho de mutação. Caminhos fora
 * do mapa caem em ADMIN_ACTION indicando a rota, para que nenhuma ação
 * auditada fique sem identificação.
 */
export function auditInfo(path: string): AuditTrailInfo {
  return (
    AUDIT_TRAIL_LABELS[path] ?? {
      eventType: "ADMIN_ACTION",
      description: `Ação administrativa em ${path}`,
    }
  );
}
