import { useContext, useSyncExternalStore } from "react";
import { SegmentedControl } from "@/beautiful";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { SKINS, THEME_SKINS, applySkinChoice, readSkinChoice, subscribeSkin, type SkinChoice } from "@/lib/skins";
import { SettingRow, SettingsLook } from "./SettingsPrimitives";

const THEMES = [
  { choice: "system", label: "settings.theme.system" },
  { choice: THEME_SKINS.light, label: "settings.theme.light" },
  { choice: THEME_SKINS.dark, label: "settings.theme.dark" },
] as const satisfies readonly { choice: SkinChoice; label: string }[];

export function useSkinChoice(): SkinChoice {
  return useSyncExternalStore(subscribeSkin, readSkinChoice, readSkinChoice);
}

export function ThemeRow({ simple = false }: { simple?: boolean }) {
  const choice = useSkinChoice();
  const inSettings = useContext(SettingsLook);
  const look = THEMES.some((theme) => theme.choice === choice) ? undefined : SKINS.find((skin) => skin.id === choice)?.name;
  const label = t(simple ? "settings.theme.lightOrDark" : "settings.theme.title");
  return (
    <SettingRow
      title={label}
      subtitle={look ? t("settings.theme.look", { name: look }) : simple ? undefined : t("settings.theme.subtitle")}
    >
      {inSettings ? (
        <SegmentedControl
          label={label}
          size="sm"
          roleMode="group"
          value={choice}
          options={THEMES.map((theme) => ({
            value: theme.choice as SkinChoice,
            label: t(simple && theme.choice === "system" ? "settings.simple.theme.system" : theme.label),
          }))}
          onChange={(next) => applySkinChoice(next)}
        />
      ) : (
        <div role="radiogroup" aria-label={label} className={simple ? "inline-flex h-7 rounded-full bg-ink/[0.06] p-0.5" : "inline-flex rounded-full bg-inset p-0.5"}>
          {THEMES.map((theme) => (
            <button
              key={theme.choice}
              type="button"
              role="radio"
              aria-checked={choice === theme.choice}
              onClick={() => applySkinChoice(theme.choice)}
              className={simple
                ? cn("h-6 rounded-full px-2.5 text-[13px] transition-colors", choice === theme.choice ? "bg-ink/[0.12] text-ink" : "text-ink-secondary hover:text-ink")
                : cn("rounded-full px-3 py-1 text-[13px] font-medium transition-colors", choice === theme.choice ? "bg-raised text-ink shadow-sm" : "text-ink-secondary hover:text-ink")}
            >
              {t(simple && theme.choice === "system" ? "settings.simple.theme.system" : theme.label)}
            </button>
          ))}
        </div>
      )}
    </SettingRow>
  );
}
