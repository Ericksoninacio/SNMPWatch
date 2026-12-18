import { jwtVerify, SignJWT } from "jose";
import { getUserByUsername } from "../db";
import { verifyPassword } from "../passwords";

export const LOCAL_COOKIE_NAME = "snmpwatch_local_session";
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const activeSessions = new Map<string, { username: string; expiresAt: number }>();

function secret() {
  return new TextEncoder().encode(
    process.env.SNMPWATCH_AUTH_SECRET ||
      process.env.MANUS_JWT_SECRET ||
      "snmpwatch-local-development-secret"
  );
}

export async function authenticateLocalUser(
  username: string,
  password: string
) {
  const user = await getUserByUsername(username);
  if (
    !user ||
    user.isActive !== 1 ||
    !(await verifyPassword(password, user.passwordHash))
  )
    return null;
  return user;
}

export async function createLocalSession(username: string) {
  const token = await new SignJWT({ username })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime(Math.floor((Date.now() + ONE_YEAR_MS) / 1000))
    .sign(secret());
  activeSessions.set(token, { username, expiresAt: Date.now() + ONE_YEAR_MS });
  return token;
}

export async function verifyLocalSession(token?: string | null) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), {
      algorithms: ["HS256"],
    });
    if (typeof payload.username !== "string") return null;
    const expiresAt = Number(payload.exp ?? 0) * 1000;
    if (!expiresAt || expiresAt <= Date.now()) return null;
    activeSessions.set(token, { username: payload.username, expiresAt });
    return payload.username;
  } catch {
    return null;
  }
}

export function revokeLocalSession(token: string | null | undefined) {
  if (token) activeSessions.delete(token);
}

export function isLocalUserLoggedIn(username: string | null | undefined): boolean {
  if (!username) return false;
  const now = Date.now();
  for (const [token, session] of activeSessions) {
    if (session.expiresAt <= now) activeSessions.delete(token);
  }
  return [...activeSessions.values()].some(session => session.username === username);
}
