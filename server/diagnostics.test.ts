import { describe, expect, it } from "vitest";
import { validateDiagnosticTarget } from "./diagnostics";

describe("diagnóstico ativo", () => {
  it("aceita IPv4 e IPv6", () => {
    expect(validateDiagnosticTarget("172.15.5.5")).toBe("172.15.5.5");
    expect(validateDiagnosticTarget("2001:db8::1")).toBe("2001:db8::1");
  });
  it("rejeita comandos e nomes arbitrários", () => {
    expect(() => validateDiagnosticTarget("127.0.0.1; rm -rf /")).toThrow();
    expect(() => validateDiagnosticTarget("switch-core.local")).toThrow();
  });
});
