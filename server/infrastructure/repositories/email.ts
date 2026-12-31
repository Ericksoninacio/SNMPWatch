import { eq } from "drizzle-orm";
import {
  emailNotificationRecipients,
  emailNotificationSettings,
} from "../../../drizzle/schema";
import { getDb } from "./core";

export async function getEmailNotificationConfig() {
  const db = await getDb();
  if (!db) return { settings: undefined, recipients: [] };
  const settingsRows = await db
    .select()
    .from(emailNotificationSettings)
    .limit(1);
  const recipients = await db
    .select()
    .from(emailNotificationRecipients)
    .orderBy(emailNotificationRecipients.email);
  return { settings: settingsRows[0], recipients };
}

export async function saveEmailNotificationSettings(input: {
  smtpHost: string;
  smtpPort: number;
  security: "ssl" | "starttls";
  senderEmail: string;
  appPasswordEncrypted?: string;
  enabled: boolean;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await db.select().from(emailNotificationSettings).limit(1);
  const values = {
    smtpHost: input.smtpHost,
    smtpPort: input.smtpPort,
    security: input.security,
    senderEmail: input.senderEmail,
    enabled: input.enabled ? 1 : 0,
  } as const;
  if (current[0]) {
    await db
      .update(emailNotificationSettings)
      .set({
        ...values,
        ...(input.appPasswordEncrypted
          ? { appPasswordEncrypted: input.appPasswordEncrypted }
          : {}),
      })
      .where(eq(emailNotificationSettings.id, current[0].id));
    return { id: current[0].id };
  }
  if (!input.appPasswordEncrypted)
    throw new Error(
      "A senha de aplicativo é obrigatória na primeira configuração"
    );
  const result = await db.insert(emailNotificationSettings).values({
    ...values,
    appPasswordEncrypted: input.appPasswordEncrypted,
  });
  return { id: Number(result.lastInsertRowid) };
}

export async function addEmailNotificationRecipient(email: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const result = await db.insert(emailNotificationRecipients).values({ email });
  return { id: Number(result.lastInsertRowid), email };
}

export async function removeEmailNotificationRecipient(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db
    .delete(emailNotificationRecipients)
    .where(eq(emailNotificationRecipients.id, id));
  return { id };
}
