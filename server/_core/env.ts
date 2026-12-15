// Platform values are read at use time. See the Webdev service/authentication skills.
export const ENV = {
  get appId() {
    return process.env.MANUS_PROJECT_ID ?? "";
  },
  get cookieSecret() {
    return process.env.MANUS_JWT_SECRET ?? "";
  },
  get oAuthServerUrl() {
    return process.env.MANUS_OAUTH_API_URL ?? "";
  },
  // Preserve the legacy hint when supplied; otherwise roles remain application data.
  get ownerOpenId() {
    return process.env.OWNER_OPEN_ID ?? "";
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
  get forgeApiUrl() {
    return process.env.MANUS_API_URL ?? "";
  },
  get forgeApiKey() {
    return process.env.MANUS_API_KEY ?? "";
  },
  get smtpEncryptionKey() {
    return (
      process.env.SNMPWATCH_SMTP_ENCRYPTION_KEY ??
      process.env.MANUS_JWT_SECRET ??
      ""
    );
  },
  get aiEncryptionKey() {
    return (
      process.env.SNMPWATCH_AI_ENCRYPTION_KEY ??
      process.env.SNMPWATCH_SMTP_ENCRYPTION_KEY ??
      process.env.MANUS_JWT_SECRET ??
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
