import { router } from "../_core/trpc";
import { getWeatherSettings, saveWeatherSettings } from "../infrastructure/repositories/weather";

import { DEFAULT_WEATHER_SETTINGS, getLocalWeatherForecast } from "../infrastructure/integrations/weather";
import { z } from "zod";
import { auditMiddleware, localAdminProcedure, localProcedure } from "./shared";

export const weatherRouter = router({
  config: localProcedure.query(async () => {
    const settings = await getWeatherSettings();
    return {
      ...(settings ?? DEFAULT_WEATHER_SETTINGS),
      enabled: settings ? settings.enabled === 1 : true,
      displayName: settings?.displayName ?? "",
    };
  }),
  save: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        enabled: z.boolean(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        locationName: z.string().trim().min(1).max(200),
        displayName: z.string().trim().max(200).optional(),
        timezone: z.string().trim().min(1).max(80),
        refreshIntervalMinutes: z.union([
          z.literal(15),
          z.literal(30),
          z.literal(60),
        ]),
      })
    )
    .mutation(async ({ input }) => {
      await saveWeatherSettings(input);
      return { success: true } as const;
    }),
  geocode: localProcedure
    .input(z.object({ query: z.string().trim().min(2).max(100) }))
    .query(async ({ input }) => {
      const params = new URLSearchParams({
        name: input.query,
        count: "8",
        language: "pt",
        format: "json",
      });
      const response = await fetch(
        `https://geocoding-api.open-meteo.com/v1/search?${params}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!response.ok)
        throw new Error(`Geocoding respondeu HTTP ${response.status}`);
      const data = (await response.json()) as {
        results?: Array<{
          id: number;
          name: string;
          latitude: number;
          longitude: number;
          timezone: string;
          admin1?: string;
          country?: string;
        }>;
      };
      return (data.results ?? []).map(item => ({
        id: item.id,
        name: item.name,
        region: item.admin1 ?? "",
        country: item.country ?? "",
        latitude: item.latitude,
        longitude: item.longitude,
        timezone: item.timezone,
      }));
    }),
  forecast: localProcedure.query(async () => {
    const settings = await getWeatherSettings();
    return getLocalWeatherForecast({
      ...(settings ?? DEFAULT_WEATHER_SETTINGS),
      enabled: settings ? settings.enabled === 1 : true,
      displayName: settings?.displayName ?? "",
    });
  }),
});
