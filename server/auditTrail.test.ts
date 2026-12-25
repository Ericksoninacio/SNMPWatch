import { describe, expect, it } from "vitest";
import { auditInfo } from "./auditTrail";

describe("auditInfo", () => {
  it("mapeia mutações administrativas para eventos legíveis", () => {
    expect(auditInfo("shifts.addVacation")).toEqual({
      eventType: "VACATION_ADDED",
      description: "Férias cadastradas",
    });
    expect(auditInfo("networkRanges.update")).toEqual({
      eventType: "NETWORK_RANGE_UPDATED",
      description: "Faixa de rede atualizada",
    });
    expect(auditInfo("backup.restore")).toEqual({
      eventType: "BACKUP_RESTORED",
      description: "Backup da aplicação restaurado",
    });
    expect(auditInfo("devices.delete")).toEqual({
      eventType: "DEVICE_DELETED",
      description: "Dispositivo excluído",
    });
  });

  it("cobre as páginas principais (usuários, alertas, escala, descoberta)", () => {
    expect(auditInfo("users.create").eventType).toBe("USER_CREATED");
    expect(auditInfo("users.setRole").eventType).toBe("USER_ROLE_CHANGED");
    expect(auditInfo("alerts.acknowledge").eventType).toBe(
      "ALERT_ACKNOWLEDGED"
    );
    expect(auditInfo("shifts.setDayStatus").eventType).toBe(
      "SHIFT_DAY_STATUS_CHANGED"
    );
    expect(auditInfo("discovery.register").eventType).toBe(
      "DISCOVERY_REGISTER"
    );
  });

  it("caminhos fora do mapa caem em ADMIN_ACTION indicando a rota", () => {
    expect(auditInfo("alguma.coisaNova")).toEqual({
      eventType: "ADMIN_ACTION",
      description: "Ação administrativa em alguma.coisaNova",
    });
  });
});
