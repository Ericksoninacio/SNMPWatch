// Valores de configuração lidos em tempo de uso.
export const ENV = {
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
  get smtpEncryptionKey() {
    return process.env.SNMPWATCH_SMTP_ENCRYPTION_KEY ?? "";
  },
  get aiEncryptionKey() {
    return (
      process.env.SNMPWATCH_AI_ENCRYPTION_KEY ??
      process.env.SNMPWATCH_SMTP_ENCRYPTION_KEY ??
      ""
    );
  },
  get idfaceApiUsername() {
    return process.env.IDFACE_API_USERNAME ?? "admin";
  },
  get idfaceApiPassword() {
    return process.env.IDFACE_API_PASSWORD ?? "admin";
  },
  get idfaceApiProtocol() {
    return process.env.IDFACE_API_PROTOCOL ?? "http";
  },
  get idfaceApiPort() {
    return process.env.IDFACE_API_PORT ?? "80";
  },
  get idfaceApiTimeoutMs() {
    const timeout = Number(process.env.IDFACE_API_TIMEOUT_MS ?? 5000);
    return Number.isFinite(timeout) && timeout > 0 ? timeout : 5000;
  },
  get agentEnrollmentToken() {
    return process.env.SNMPWATCH_AGENT_ENROLLMENT_TOKEN ?? "";
  },
};
