import { useEffect, useLayoutEffect, useState } from "react";
import { Icon } from "./System";
export type Appearance = "system" | "light" | "dark";
const key = "syntropic.appearance";
function read(): Appearance {
  try {
    const value = localStorage.getItem(key);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}
export function useAppearance() {
  const [mode, setMode] = useState<Appearance>(read);
  const [system, setSystem] = useState(() =>
    window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light",
  );
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystem(media.matches ? "dark" : "light");
    media.addEventListener("change", onChange);
    const storage = (e: StorageEvent) => {
      if (e.key === key || e.key === null) setMode(read());
    };
    window.addEventListener("storage", storage);
    return () => {
      media.removeEventListener("change", onChange);
      window.removeEventListener("storage", storage);
    };
  }, []);
  const resolved = mode === "system" ? system : mode;
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = resolved;
  }, [resolved]);
  return {
    mode,
    resolved,
    change: (next: Appearance) => {
      try {
        localStorage.setItem(key, next);
      } catch {
        /* Session still uses chosen appearance. */
      }
      setMode(next);
    },
  };
}
export function AppearanceControl({
  mode,
  change,
}: {
  mode: Appearance;
  change: (m: Appearance) => void;
}) {
  return (
    <label className="setting-line">
      <span>
        <Icon name="sun" />
        <strong>Appearance</strong>
      </span>
      <select
        aria-label="Appearance"
        value={mode}
        onChange={(e) => change(e.target.value as Appearance)}
      >
        <option value="system">Match system</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
