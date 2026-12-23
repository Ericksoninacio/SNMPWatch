import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type Theme = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "snmpwatch-theme";
const GLASS_STORAGE_KEY = "snmpwatch-glass-intensity";
export const DEFAULT_GLASS_INTENSITY = 45;

interface ThemeContextType {
  theme: Theme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  switchable: boolean;
  glassIntensity: number;
  setGlassIntensity: (value: number) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

interface ThemeProviderProps {
  children: React.ReactNode;
  defaultTheme?: Theme;
  switchable?: boolean;
}

function getSystemTheme(): ResolvedTheme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function readStoredTheme(defaultTheme: Theme): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === "light" || stored === "dark" || stored === "system"
      ? stored
      : defaultTheme;
  } catch {
    return defaultTheme;
  }
}

function clampGlassIntensity(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_GLASS_INTENSITY;
  return Math.min(100, Math.max(0, Math.round(value)));
}

function readStoredGlassIntensity(): number {
  try {
    const raw = localStorage.getItem(GLASS_STORAGE_KEY);
    if (raw === null) return DEFAULT_GLASS_INTENSITY;
    return clampGlassIntensity(Number(raw));
  } catch {
    return DEFAULT_GLASS_INTENSITY;
  }
}

export function ThemeProvider({
  children,
  defaultTheme = "light",
  switchable = false,
}: ThemeProviderProps) {
  const [theme, setThemeState] = useState<Theme>(() =>
    switchable ? readStoredTheme(defaultTheme) : defaultTheme
  );
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() =>
    typeof window === "undefined" ? "light" : getSystemTheme()
  );
  const [glassIntensity, setGlassIntensityState] = useState<number>(() =>
    typeof window === "undefined"
      ? DEFAULT_GLASS_INTENSITY
      : readStoredGlassIntensity()
  );
  const resolvedTheme: ResolvedTheme = theme === "system" ? systemTheme : theme;

  const applyTheme = useCallback((resolved: ResolvedTheme) => {
    document.documentElement.classList.toggle("dark", resolved === "dark");
    document.documentElement.style.colorScheme = resolved;
  }, []);

  const applyGlassIntensity = useCallback((intensity: number) => {
    const level = clampGlassIntensity(intensity);
    const root = document.documentElement;
    root.style.setProperty("--glass-level", String(level / 100));
    root.dataset.liquidGlass = level > 0 ? "on" : "off";
  }, []);

  useEffect(() => {
    applyTheme(resolvedTheme);
  }, [applyTheme, resolvedTheme]);

  useEffect(() => {
    applyGlassIntensity(glassIntensity);
  }, [applyGlassIntensity, glassIntensity]);

  useEffect(() => {
    if (theme !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemTheme(media.matches ? "dark" : "light");
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, [theme]);

  const setTheme = useCallback((nextTheme: Theme) => {
    document.documentElement.classList.add("theme-transition");
    setThemeState(nextTheme);
    try {
      localStorage.setItem(STORAGE_KEY, nextTheme);
    } catch {
      // Preferência permanece em memória quando o armazenamento está indisponível.
    }
    window.setTimeout(() => {
      document.documentElement.classList.remove("theme-transition");
    }, 220);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }, [resolvedTheme, setTheme]);

  const setGlassIntensity = useCallback((nextValue: number) => {
    const clamped = clampGlassIntensity(nextValue);
    setGlassIntensityState(clamped);
    try {
      localStorage.setItem(GLASS_STORAGE_KEY, String(clamped));
    } catch {
      // Preferência permanece em memória quando o armazenamento está indisponível.
    }
  }, []);

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
      toggleTheme,
      switchable,
      glassIntensity,
      setGlassIntensity,
    }),
    [
      theme,
      resolvedTheme,
      setTheme,
      toggleTheme,
      switchable,
      glassIntensity,
      setGlassIntensity,
    ]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used within ThemeProvider");
  return context;
}
