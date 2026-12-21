import { BuiButton } from "@/beautiful";
import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { setChromeRailHidden, useChromeRail } from "@/lib/chrome-rail";
import { t } from "@/lib/i18n";
import { SettingRow, Switch } from "./SettingsPrimitives";
import { SIMPLE_TOP_TOGGLE } from "./SidebarSimpleTop";

/** The window's rail of places, drawn small: a window with the rail at its left edge and three places on it. */
export function RailStripIcon({ size }: { size: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M9 3v18" />
    <circle cx="6" cy="7.5" r="0.75" fill="currentColor" />
    <circle cx="6" cy="12" r="0.75" fill="currentColor" />
    <circle cx="6" cy="16.5" r="0.75" fill="currentColor" />
  </svg>;
}

/** The button that hides and shows the window's rail of places, while this window has one: in the window frame's top
 * bar (`bar`: that bar's button look), or else in the sidebar's top row, in the look of its other buttons: Simple's,
 * Advanced's, or Advanced's column when the sidebar shows only avatars. */
export function ChromeRailToggle({ advanced = false, icons = false, bar, style }: { advanced?: boolean; icons?: boolean; bar?: string; style?: CSSProperties }) {
  const rail = useChromeRail();
  if (!rail?.available) return null;
  const label = t(rail.hidden ? "rail.show" : "rail.hide");
  return <BuiButton variant="ghost" size="xs" data-rail-toggle aria-label={label} title={label} aria-expanded={!rail.hidden} style={style}
    onClick={() => setChromeRailHidden(!rail.hidden)}
    className={bar ?? (advanced ? cn("flex shrink-0 items-center justify-center p-0 text-bui-muted transition-colors hover:bg-bui-hover hover:text-bui-ink",
      icons ? "size-[46px] rounded-xl" : "size-8 rounded-full") : SIMPLE_TOP_TOGGLE)}>
    <RailStripIcon size={bar ? 15 : advanced && icons ? 20 : 18} />
  </BuiButton>;
}

/** Settings' switch for the same rail, while this window has one. */
export function ChromeRailRow() {
  const rail = useChromeRail();
  if (!rail?.available) return null;
  return <div data-rail-switch>
    <SettingRow title={t("rail.show")} subtitle={t("rail.showSub")}>
      <Switch checked={!rail.hidden} aria-label={t("rail.show")} onClick={() => setChromeRailHidden(!rail.hidden)} />
    </SettingRow>
  </div>;
}
