import { useEffect, useState, useSyncExternalStore } from "react";
import { SKIN_IDS, readSkinChoice, resolveSkin, subscribeSkin, type SkinId } from "@/lib/skins";
import { subscribeTheme } from "@/lib/theme/runtime";

export type BuiTheme = "light" | "dark" | "system";
export type ResolvedBuiTheme = "light" | "dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";

const DARK_SKINS: ReadonlySet<SkinId> = new Set<SkinId>([
  "midnight",
  "foundry",
  "graphite",
  "dusk",
  "halloween",
  "diwali",
  "aurora",
]);

export function skinToBuiTheme(skin: SkinId): ResolvedBuiTheme {
  return DARK_SKINS.has(skin) ? "dark" : "light";
}

export function getSystemTheme(): ResolvedBuiTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

export function subscribeSystemTheme(onChange: (resolved: ResolvedBuiTheme) => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mql = window.matchMedia(DARK_QUERY);
  const handler = (event: MediaQueryListEvent) => onChange(event.matches ? "dark" : "light");
  mql.addEventListener("change", handler);
  return () => mql.removeEventListener("change", handler);
}

function readDocumentSkin(): SkinId | null {
  if (typeof document === "undefined") return null;
  const worn = document.documentElement.dataset.skin;
  return worn && SKIN_IDS.includes(worn as SkinId) ? (worn as SkinId) : null;
}

function subscribeActiveSkin(onChange: () => void): () => void {
  const offSkin = subscribeSkin(onChange);
  const offTheme = subscribeTheme(onChange);
  return () => {
    offSkin();
    offTheme();
  };
}

export function useSettingsBuiTheme(): ResolvedBuiTheme {
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemTheme() === "dark");

  useEffect(() => subscribeSystemTheme((resolved) => setSystemDark(resolved === "dark")), []);

  const activeSkin = useSyncExternalStore(
    subscribeActiveSkin,
    () => readDocumentSkin() ?? resolveSkin(readSkinChoice(), systemDark),
    () => resolveSkin(readSkinChoice(), systemDark),
  );

  return skinToBuiTheme(activeSkin);
}
