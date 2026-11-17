export const authMode = process.env.AUTH_MODE === "none" ? "none" : "manus";
export const isAuthDisabled = authMode === "none";
