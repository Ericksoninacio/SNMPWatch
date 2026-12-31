import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

describe("WhatsApp data reset", () => {
  let temporaryDirectory: string;
  let databasePath: string;

  beforeAll(() => {
    temporaryDirectory = mkdtempSync(join(tmpdir(), "snmpwatch-reset-test-"));
    databasePath = join(temporaryDirectory, "snmpwatch.sqlite");
    process.env.SQLITE_DATABASE_PATH = databasePath;
  });

  afterAll(async () => {
    const { closeDb } = await import("./infrastructure/repositories/core");
    closeDb();
    delete process.env.SQLITE_DATABASE_PATH;
    rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  it("removes only WhatsApp data and preserves other app data", async () => {
    const { closeDb, getDb } = await import(
      "./infrastructure/repositories/core"
    );
    const {
      addEmailNotificationRecipient,
      getEmailNotificationConfig,
    } = await import("./infrastructure/repositories/email");
    const { createNetworkRange, listNetworkRanges } = await import(
      "./infrastructure/repositories/network"
    );
    const { ensureLocalAdmin, getUserByUsername } = await import(
      "./infrastructure/repositories/users"
    );
    const {
      createWhatsAppMessage,
      getWhatsAppContactSyncState,
      listWhatsAppContacts,
      listWhatsAppMessages,
      recordWhatsAppContactSync,
      resetWhatsAppData,
      upsertWhatsAppContacts,
    } = await import("./infrastructure/repositories/whatsapp");

    closeDb();
    const db = await getDb();
    if (!db) throw new Error("Banco de teste indisponível");
    migrate(db, {
      migrationsFolder: resolve(process.cwd(), "drizzle-sqlite"),
    });
    await ensureLocalAdmin();
    await addEmailNotificationRecipient("alertas@example.com");
    await createNetworkRange({ cidr: "192.168.50.0/24", name: "Rede teste" });
    await createWhatsAppMessage({
      waMessageId: "wa-reset-1",
      direction: "inbound",
      remotePhone: "5511999990000",
      conversationId: "5511999990000",
      snmpUserId: null,
      snmpUserName: null,
      contactName: "Contato",
      senderName: "Contato",
      content: "Mensagem de teste",
      status: "received",
      failureReason: null,
      createdAt: new Date(),
    });
    await upsertWhatsAppContacts([
      { phone: "5511999990000", name: "Contato" },
    ]);
    await recordWhatsAppContactSync({ success: true, snapshotCompleted: true });

    expect(await listWhatsAppMessages({})).toHaveLength(1);
    expect(await listWhatsAppContacts()).toHaveLength(1);
    expect(await getWhatsAppContactSyncState()).toBeTruthy();

    const result = await resetWhatsAppData();

    expect(result).toEqual({ success: true });
    expect(await listWhatsAppMessages({})).toEqual([]);
    expect(await listWhatsAppContacts()).toEqual([]);
    expect(await getWhatsAppContactSyncState()).toBeUndefined();

    const emailConfig = await getEmailNotificationConfig();
    expect(emailConfig.recipients.map(item => item.email)).toEqual([
      "alertas@example.com",
    ]);
    expect(await listNetworkRanges()).toHaveLength(1);
    expect(await getUserByUsername("admin")).toMatchObject({ role: "admin" });
  });
});
