import { eq } from "drizzle-orm";
import { computerAlertSettings } from "../../../drizzle/schema";
import {
  parseComputerAlertChecksJson,
  serializeComputerAlertChecks,
  type ComputerAlertChecks,
} from "../../domain/computerAlertRules";
import { getDb } from "./core";

export async function getComputerAlertSettings() {
  const db = await getDb();
  if (!db) {
    return {
      checks: parseComputerAlertChecksJson(null),
      updatedAt: null as Date | null,
      updatedBy: null as string | null,
    };
  }
  const rows = await db.select().from(computerAlertSettings).limit(1);
  const row = rows[0];
  return {
    checks: parseComputerAlertChecksJson(row?.checksJson),
    updatedAt: row?.updatedAt ?? null,
    updatedBy: row?.updatedBy ?? null,
  };
}

export async function saveComputerAlertSettings(
  checks: ComputerAlertChecks,
  updatedBy?: string | null
) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const values = {
    checksJson: serializeComputerAlertChecks(checks),
    updatedBy: updatedBy?.trim() || null,
  };
  const current = await db.select().from(computerAlertSettings).limit(1);
  if (current[0]) {
    await db
      .update(computerAlertSettings)
      .set(values)
      .where(eq(computerAlertSettings.id, current[0].id));
    return { id: current[0].id };
  }
  const result = await db.insert(computerAlertSettings).values(values);
  return { id: Number(result.lastInsertRowid) };
}
