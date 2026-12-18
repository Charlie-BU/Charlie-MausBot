import type { ReactNode } from "react";
import { BuiBadge, BuiButton, IconClose } from "@/beautiful";
import { desktopAppVersion } from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { shortcutLabel } from "../ShortcutHint";
import { StatusDot } from "../SettingsPrimitives";
import { versionLine, type SettingsPlace } from "./settings-context";
import type { SettingsContext, SettingsPage } from "./settings-index";
import { AppIcon, PlaceBadge, pageLabel } from "./SettingsNav";

function forPlace(place: string): ReactNode {
  const mark = "⁣";
  const [before = "", after = ""] = t("settings.scope.for", { place: mark }).split(mark);
  return (
    <>
      {before && <span>{before}</span>}
      <span>{place}</span>
      {after && <span>{after}</span>}
    </>
  );
}

export function overviewStatus(place: SettingsPlace): string {
  if (place.kind === "computer") return `${versionLine(desktopAppVersion())} · ${t("settings.overview.updatesWithApp")}`;
  return `${place.kind === "server" ? t("settings.place.running") : t("settings.place.alwaysOn")} · ${versionLine()}`;
}

export function ScopeLine({
  page,
  ctx,
  place,
}: {
  page: SettingsPage;
  ctx: SettingsContext;
  place: SettingsPlace;
}) {
  if (page.id === "overview") {
    return (
      <BuiBadge data-settings-scope="" tone={place.kind !== "computer" ? "green" : "neutral"}>
        {place.kind !== "computer" && <StatusDot tone="success" />}
        {overviewStatus(place)}
      </BuiBadge>
    );
  }
  const badge = page.owner === "place" ? <PlaceBadge place={place} size={14} /> : <AppIcon size={14} />;
  const text =
    page.owner === "place"
      ? forPlace(place.name)
      : ctx.desktop
        ? t("settings.scope.app", { app: productName() })
        : t("settings.scope.browser");
  return (
    <BuiBadge data-settings-scope="" tone="neutral">
      {badge}
      <span>{text}</span>
    </BuiBadge>
  );
}

export function SettingsPageHeader({
  page,
  ctx,
  place,
  narrow,
  onClose,
}: {
  page: SettingsPage;
  ctx: SettingsContext;
  place: SettingsPlace;
  narrow: boolean;
  onClose?: () => void;
}) {
  if (narrow) {
    return (
      <div data-settings-header="" className="flex items-center gap-2">
        <ScopeLine page={page} ctx={ctx} place={place} />
      </div>
    );
  }
  const title = pageLabel(page, place, ctx.desktop);
  return (
    <header data-settings-header="" className="bui-settings-topbar">
      <div className="bui-settings-topbar-left">
        <h2 id="settings-page-title" className="bui-settings-topbar-title">
          {title}
        </h2>
        <ScopeLine page={page} ctx={ctx} place={place} />
      </div>
      {onClose && (
        <div className="bui-settings-topbar-right">
          <BuiButton
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label={t("settings.close")}
            title={`${t("settings.close")} (${shortcutLabel("close-panel")})`}
            icon={<IconClose size={16} />}
          />
        </div>
      )}
    </header>
  );
}
