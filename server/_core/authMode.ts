const requestedAuthMode = process.env.AUTH_MODE;

// O login local é o padrão da instalação. Manus continua disponível apenas
// quando explicitamente selecionado para ambientes que já usam OAuth.
export const authMode = requestedAuthMode === "manus" ? "manus" : "local";
export const isAuthDisabled = false;
