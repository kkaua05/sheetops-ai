"use client";

/**
 * Theme provider: manages light/dark mode with a class on <html>.
 *
 * - Respects the system preference on first load.
 * - Persists only the user's EXPLICIT choice (made via the toggle) in
 *   localStorage, so users who never toggled keep following the OS setting.
 * - Storage can throw (private mode, blocked cookies); every access is guarded.
 * - The initial class is set synchronously by an inline script in the root
 *   layout (`THEME_INIT_SCRIPT`, before React hydrates) to avoid a flash of
 *   the wrong theme; this provider only takes over for subsequent toggles.
 */

import * as React from "react";

type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

/**
 * Inline script injected into <head> to set the `dark` class before the
 * first paint, preventing a flash of the wrong theme. Must stay in sync
 * with `getInitialTheme` below.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var s=localStorage.getItem("sheetops-theme");var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})();`;

const STORAGE_KEY = "sheetops-theme";

function readStoredTheme(): Theme | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : null;
  } catch {
    return null;
  }
}

function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  const stored = readStoredTheme();
  if (stored) return stored;
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = React.useState<Theme>(getInitialTheme);

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  // Persisting happens here, in the event handler, so only an explicit user
  // choice is stored (never the initial value, even under StrictMode's
  // double-invoked effects).
  const toggleTheme = React.useCallback(() => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage unavailable: the choice just won't persist */
    }
  }, [theme]);

  const value = React.useMemo(
    () => ({ theme, toggleTheme }),
    [theme, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within a ThemeProvider");
  return ctx;
}