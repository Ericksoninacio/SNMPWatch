import type { CookieOptions, Request } from "express";

export function getSessionCookieOptions(req: Request): CookieOptions {
  const forwardedProto = req.headers["x-forwarded-proto"];
  const isHttps =
    req.secure ||
    req.protocol === "https" ||
    forwardedProto === "https" ||
    (Array.isArray(forwardedProto) && forwardedProto.includes("https"));

  // Em HTTP local/rede, Secure impede o navegador de armazenar/enviar o cookie.
  // Em HTTPS/Preview, SameSite=None continua permitindo o iframe autenticado.
  return {
    httpOnly: true,
    path: "/",
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
  };
}
