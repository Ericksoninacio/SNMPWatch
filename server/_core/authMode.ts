const requestedAuthMode = process.env.AUTH_MODE;
const isProduction = process.env.NODE_ENV === "production";

// O acesso sem login continua disponível apenas para desenvolvimento/local.
// Uma instalação publicada nunca deve depender de AUTH_MODE=none por acidente.
export const authMode =
  isProduction || requestedAuthMode === "manus" ? "manus" : "none";
export const isAuthDisabled = authMode === "none";
