export const DEFAULT_WEATHER_SETTINGS = {
  enabled: true,
  latitude: -16.701356,
  longitude: -54.683864,
  locationName: "Rondonópolis, MT",
  displayName: "",
  timezone: "America/Cuiaba",
  refreshIntervalMinutes: 30,
};

type OpenMeteoResponse = {
  latitude: number;
  longitude: number;
  timezone: string;
  elevation: number;
  current: {
    time: string;
    temperature_2m: number;
    weather_code: number;
    precipitation: number;
    wind_speed_10m: number;
    wind_gusts_10m: number;
  };
  hourly: { time: string[]; precipitation_probability: number[] };
  daily: {
    time: string[];
    weather_code: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_probability_max: number[];
    precipitation_sum: number[];
    rain_sum: number[];
    showers_sum: number[];
    wind_speed_10m_max: number[];
    wind_gusts_10m_max: number[];
    sunrise: string[];
    sunset: string[];
  };
};

export type WeatherSettings = typeof DEFAULT_WEATHER_SETTINGS;
export type WeatherForecast = {
  location: {
    latitude: number;
    longitude: number;
    name: string;
    displayName: string;
  };
  gridPoint: { latitude: number; longitude: number; elevation: number };
  timezone: string;
  fetchedAt: string;
  current: {
    time: string;
    temperature: number;
    weatherCode: number;
    precipitationMm: number;
    precipitationProbability: number | null;
    windKmh: number;
    gustKmh: number;
  };
  daily: Array<{
    date: string;
    weatherCode: number;
    maxTemperature: number;
    minTemperature: number;
    precipitationProbability: number;
    precipitationMm: number;
    rainMm: number;
    showersMm: number;
    windKmh: number;
    gustKmh: number;
    sunrise: string;
    sunset: string;
  }>;
};

export async function getLocalWeatherForecast(
  settings: WeatherSettings
): Promise<WeatherForecast> {
  const params = new URLSearchParams({
    latitude: String(settings.latitude),
    longitude: String(settings.longitude),
    timezone: settings.timezone,
    forecast_days: "7",
    current:
      "temperature_2m,weather_code,precipitation,wind_speed_10m,wind_gusts_10m",
    hourly: "precipitation_probability",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,rain_sum,showers_sum,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset",
  });
  const response = await fetch(
    `https://api.open-meteo.com/v1/forecast?${params.toString()}`,
    { signal: AbortSignal.timeout(10_000) }
  );
  if (!response.ok)
    throw new Error(`Open-Meteo respondeu HTTP ${response.status}`);
  const data = (await response.json()) as OpenMeteoResponse;
  const currentHourIndex = data.hourly.time.findIndex(
    time =>
      time === data.current.time ||
      time.slice(0, 13) === data.current.time.slice(0, 13)
  );
  const precipitationProbability =
    currentHourIndex >= 0
      ? (data.hourly.precipitation_probability[currentHourIndex] ?? null)
      : null;
  return {
    location: {
      latitude: settings.latitude,
      longitude: settings.longitude,
      name: settings.locationName,
      displayName: settings.displayName || settings.locationName,
    },
    gridPoint: {
      latitude: data.latitude,
      longitude: data.longitude,
      elevation: data.elevation,
    },
    timezone: data.timezone,
    fetchedAt: new Date().toISOString(),
    current: {
      time: data.current.time,
      temperature: data.current.temperature_2m,
      weatherCode: data.current.weather_code,
      precipitationMm: data.current.precipitation,
      precipitationProbability,
      windKmh: data.current.wind_speed_10m,
      gustKmh: data.current.wind_gusts_10m,
    },
    daily: data.daily.time.map((date, index) => ({
      date,
      weatherCode: data.daily.weather_code[index],
      maxTemperature: data.daily.temperature_2m_max[index],
      minTemperature: data.daily.temperature_2m_min[index],
      precipitationProbability: data.daily.precipitation_probability_max[index],
      precipitationMm: data.daily.precipitation_sum[index],
      rainMm: data.daily.rain_sum[index],
      showersMm: data.daily.showers_sum[index],
      windKmh: data.daily.wind_speed_10m_max[index],
      gustKmh: data.daily.wind_gusts_10m_max[index],
      sunrise: data.daily.sunrise[index],
      sunset: data.daily.sunset[index],
    })),
  };
}
