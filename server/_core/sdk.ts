import { ForbiddenError } from "@shared/_core/errors";
import { parse as parseCookieHeader } from "cookie";
import type { Request } from "express";
import type { User } from "../../drizzle/schema";
import { getUserByUsername, upsertUser } from "../infrastructure/repositories/users";
import { LOCAL_COOKIE_NAME, verifyLocalSession } from "./localAuth";

export type AuthenticatedUser = User;

class SDKServer {
  private parseCookies(cookieHeader: string | undefined) {
    if (!cookieHeader) {
      return new Map<string, string>();
    }

    const parsed = parseCookieHeader(cookieHeader);
    return new Map(Object.entries(parsed));
  }

  async authenticateRequest(req: Request): Promise<AuthenticatedUser> {
    const cookies = this.parseCookies(req.headers.cookie);
    const username = await verifyLocalSession(cookies.get(LOCAL_COOKIE_NAME));
    if (!username) throw ForbiddenError("Invalid local session");
    const user = await getUserByUsername(username);
    if (!user || user.isActive !== 1)
      throw ForbiddenError("Local user is inactive or not found");
    await upsertUser({ openId: user.openId, lastSignedIn: new Date() });
    return (await getUserByUsername(username)) as AuthenticatedUser;
  }
}

export const sdk = new SDKServer();
