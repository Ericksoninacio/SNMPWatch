import { jwtVerify, SignJWT } from "jose";
import { getUserByUsername } from "../db";
import { verifyPassword } from "../passwords";

export const LOCAL_COOKIE_NAME = "snmpwatch_local_session";
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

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
  return new SignJWT({ username })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt()
    .setExpirationTime(Math.floor((Date.now() + ONE_YEAR_MS) / 1000))
    .sign(secret());
}

export async function verifyLocalSession(token?: string | null) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), {
      algorithms: ["HS256"],
    });
    return typeof payload.username === "string" ? payload.username : null;
  } catch {
    return null;
  }
}
