import { useCallback, useEffect, useState } from "react";

export type EnvironmentAlertSettings = {
  temperatureHigh: number;
  humidityHigh: number;
};

export const DEFAULT_ENVIRONMENT_ALERT_SETTINGS: EnvironmentAlertSettings = {
  temperatureHigh: 29,
  humidityHigh: 70,
};

const STORAGE_KEY = "snmpwatch:environment-alert-settings";
const CHANGE_EVENT = "snmpwatch:environment-alert-settings-changed";

function isValidSettings(value: unknown): value is EnvironmentAlertSettings {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<EnvironmentAlertSettings>;
  return (
    typeof candidate.temperatureHigh === "number" &&
    Number.isFinite(candidate.temperatureHigh) &&
    candidate.temperatureHigh >= -50 &&
    candidate.temperatureHigh <= 150 &&
    typeof candidate.humidityHigh === "number" &&
    Number.isFinite(candidate.humidityHigh) &&
    candidate.humidityHigh >= 0 &&
    candidate.humidityHigh <= 100
  );
}

function readSettings(): EnvironmentAlertSettings {
  if (typeof window === "undefined") return DEFAULT_ENVIRONMENT_ALERT_SETTINGS;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_ENVIRONMENT_ALERT_SETTINGS;
    const parsed: unknown = JSON.parse(stored);
    if (!isValidSettings(parsed)) return DEFAULT_ENVIRONMENT_ALERT_SETTINGS;
    if (parsed.temperatureHigh === 30) {
      const migrated = { ...parsed, temperatureHigh: 29 };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      } catch {
        // Ainda usa o valor migrado durante esta sessão se o storage for somente leitura.
      }
      return migrated;
    }
    return parsed;
  } catch {
    return DEFAULT_ENVIRONMENT_ALERT_SETTINGS;
  }
}

export function useEnvironmentAlertSettings() {
  const [settings, setSettings] = useState(readSettings);

  useEffect(() => {
    const refresh = () => setSettings(readSettings());
    window.addEventListener("storage", refresh);
    window.addEventListener(CHANGE_EVENT, refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener(CHANGE_EVENT, refresh);
    };
  }, []);

  const saveSettings = useCallback((next: EnvironmentAlertSettings) => {
    if (!isValidSettings(next)) return false;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSettings(next);
      window.dispatchEvent(new Event(CHANGE_EVENT));
      return true;
    } catch {
      return false;
    }
  }, []);

  return { settings, saveSettings };
}
