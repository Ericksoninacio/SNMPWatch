import { eq } from "drizzle-orm";
import { weatherSettings } from "../../../drizzle/schema";
import { getDb } from "./core";

export async function getWeatherSettings() {
  const db = await getDb();
  if (!db) return undefined;
  const rows = await db.select().from(weatherSettings).limit(1);
  return rows[0];
}

export async function saveWeatherSettings(input: {
  enabled: boolean;
  latitude: number;
  longitude: number;
  locationName: string;
  displayName?: string | null;
  timezone: string;
  refreshIntervalMinutes: number;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const current = await db.select().from(weatherSettings).limit(1);
  const values = {
    enabled: input.enabled ? 1 : 0,
    latitude: input.latitude,
    longitude: input.longitude,
    locationName: input.locationName,
    displayName: input.displayName || null,
    timezone: input.timezone,
    refreshIntervalMinutes: input.refreshIntervalMinutes,
  } as const;
  if (current[0]) {
    await db
      .update(weatherSettings)
      .set(values)
      .where(eq(weatherSettings.id, current[0].id));
    return { id: current[0].id };
  }
  const result = await db.insert(weatherSettings).values(values);
  return { id: Number(result.lastInsertRowid) };
}
