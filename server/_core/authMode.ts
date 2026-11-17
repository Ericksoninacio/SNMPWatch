export const authMode = process.env.AUTH_MODE === "manus" ? "manus" : "none";
export const isAuthDisabled = authMode === "none";
