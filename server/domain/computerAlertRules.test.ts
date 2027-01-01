import { describe, expect, it } from "vitest";
import {
  computerAlertChecks,
  defaultComputerAlertChecks,
  normalizeComputerAlertChecks,
  parseComputerAlertChecksJson,
} from "./computerAlertRules";

describe("computer alert rules", () => {
  it("ativa todas as verificações por padrão", () => {
    const defaults = defaultComputerAlertChecks();
    expect(Object.keys(defaults)).toHaveLength(computerAlertChecks.length);
    expect(Object.values(defaults).every(Boolean)).toBe(true);
  });

  it("mantém padrões e respeita apenas valores booleanos conhecidos", () => {
    const checks = normalizeComputerAlertChecks({
      hardware_memory: false,
      security_windows: "não",
      unknown_check: false,
    });
    expect(checks.hardware_memory).toBe(false);
    expect(checks.security_windows).toBe(true);
    expect(checks.hardware_gpu).toBe(true);
    expect("unknown_check" in checks).toBe(false);
  });

  it("lida com JSON inválido sem quebrar", () => {
    expect(parseComputerAlertChecksJson("{invalido")).toEqual(
      defaultComputerAlertChecks()
    );
    expect(parseComputerAlertChecksJson(JSON.stringify({ reboot: false })).reboot).toBe(
      false
    );
  });
});
