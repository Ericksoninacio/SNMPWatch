import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function createContext(role: "user" | "admin"): TrpcContext {
  const user: NonNullable<TrpcContext["user"]> = {
    id: 1,
    openId: "whatsapp-permissions-user",
    email: "whatsapp@example.com",
    name: "Operador",
    loginMethod: "manus",
    role,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  return {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: () => undefined,
    } as TrpcContext["res"],
  };
}

describe("WhatsApp admin permissions", () => {
  it("forbids non-admin users from deleting messages for everyone", async () => {
    const caller = appRouter.createCaller(createContext("user"));
    await expect(
      caller.whatsapp.deleteMessage({ messageId: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets admins pass the permission check for deleting messages", async () => {
    const caller = appRouter.createCaller(createContext("admin"));
    await expect(
      caller.whatsapp.deleteMessage({ messageId: 1 })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("forbids non-admin users from disconnecting the WhatsApp session", async () => {
    const caller = appRouter.createCaller(createContext("user"));
    await expect(caller.whatsapp.disconnect()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("forbids non-admin users from wiping the database", async () => {
    const caller = appRouter.createCaller(createContext("user"));
    await expect(
      caller.whatsapp.resetEverything({ confirm: "APAGAR TUDO" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("requires the explicit confirmation phrase before wiping the database", async () => {
    const caller = appRouter.createCaller(createContext("admin"));
    await expect(
      caller.whatsapp.resetEverything({ confirm: "APAGAR" as never })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
