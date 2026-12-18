import { useEffect, useId, useState } from "react";
import { Plus } from "lucide-react";
import { BuiBadge, BuiButton, BuiCollapse } from "@/beautiful";
import {
  APP_NAME,
  APP_REPOSITORY,
  DOCS_URL,
  FEEDBACK_URL,
  LICENSE_URL,
  RELEASES_URL,
  appVersion,
  desktopAppVersion,
  openExternalLink,
  platformLabel,
} from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { useOtherServerName } from "@/lib/other-server";
import { resolveSkin, SKINS } from "@/lib/skins";
import { useStore } from "@/state/store";
import { aboutVersionLines } from "../../AboutDialog";
import { ChatWidthRow, FontRow } from "../../AppearanceSelectRows";
import {
  ColorUserBubblesRow,
  LanguageRow,
  PinnedCirclesRow,
  ReplayTourRow,
  RunCardRow,
  SendKeyRow,
  ToolCallsRow,
  UniversalPinsRow,
  UpdatesRow,
} from "../../AppSettingsRows";
import { AwayEmailsSetting } from "../../AwayEmailsSetting";
import { ChromeRailRow } from "../../ChromeRailToggle";
import { CustomThemesSettings } from "../../CustomThemesSettings";
import { DefaultBotSidebarRow } from "../../DefaultBotControls";
import { DiagnosticsRow } from "../../DiagnosticsRow";
import { NotificationRows } from "../../NotificationSettingsRows";
import { OpenAtLoginRow } from "../../OpenAtLoginRow";
import { PinnedPanelsSettings } from "../../PinnedPanelsSettings";
import { PlaceLookRows } from "../../PlaceLookCard";
import { SettingRow, SettingsGroup, SettingsLinkRow, SettingsRows, Switch } from "../../SettingsPrimitives";
import { SkinPicker } from "../../SkinPicker";
import { TalkShortcutRow } from "../../TalkShortcutRow";
import { ThemeRow, useSkinChoice } from "../../ThemeRow";
import { WindowFrameRow } from "../../WindowFrameRow";
import { InertRow, useSwitchToComputer } from "../inert";
import { PlaceBadge } from "../SettingsNav";
import { useOtherPlaces, versionLine } from "../settings-context";
import { useSettingsShell } from "../settings-shell";

const elsewhere = (bridge: unknown, ctx: { desktop: boolean; here: boolean; home: boolean; client: boolean }) =>
  ctx.desktop && !ctx.client && !ctx.here && !ctx.home && !bridge;

export function AppPage() {
  const { ctx } = useSettingsShell();
  const { dispatch } = useStore();
  const desk = ctx.desktop && !ctx.client;
  const computer = useSwitchToComputer();
  const appVersionLine = versionLine(desktopAppVersion());
  const server = useOtherServerName(true);
  const [version, connected] = aboutVersionLines({
    app: window.ogb?.app,
    bundle: appVersion(),
    platform: platformLabel(window.ogb?.platform),
    server,
  });

  return (
    <>
      {ctx.desktop && (
        <SettingsGroup label={t("settings.updates.title")} block="updates">
          <SettingsRows>
            {window.ogb?.updater ? (
              <UpdatesRow title={appVersionLine} />
            ) : ctx.home || ctx.client ? (
              <SettingRow title={appVersionLine} subtitle={t("settings.updates.fromPackage")}>
                {null}
              </SettingRow>
            ) : computer.open ? (
              <SettingRow
                title={appVersionLine}
                subtitle={t("settings.updates.switchToComputer", { place: computer.name })}
              >
                <BuiButton size="sm" onClick={computer.open}>
                  {t("settings.updates.switchToComputerAction", { place: computer.name })}
                </BuiButton>
              </SettingRow>
            ) : (
              <InertRow
                title={appVersionLine}
                reason={t("settings.inert.checkFromHere", { place: computer.name })}
                control={
                  <BuiButton size="sm" tabIndex={-1}>
                    {t("settings.updates.check")}
                  </BuiButton>
                }
              />
            )}
          </SettingsRows>
        </SettingsGroup>
      )}

      {desk && (
        <SettingsGroup label={t("settings.app.diagnostics")} block="diagnostics">
          <SettingsRows>
            {window.ogb?.exportDiagnostics ? (
              <DiagnosticsRow simple />
            ) : (
              <InertRow
                title={t("settings.app.diagnostics")}
                control={
                  <BuiButton size="sm" tabIndex={-1}>
                    {t("settings.diagnostics.export")}
                  </BuiButton>
                }
              />
            )}
          </SettingsRows>
        </SettingsGroup>
      )}

      <SettingsGroup label={t("sidebar.menu.helpShort")} block="help">
        <SettingsRows>
          <SettingsLinkRow
            title={t("sidebar.menu.help")}
            external
            onClick={() => void openExternalLink(DOCS_URL)}
          />
          <SettingsLinkRow
            title={t("sidebar.menu.shortcuts")}
            onClick={() => {
              dispatch({ type: "toggleAppSettings", open: false });
              dispatch({ type: "toggleShortcuts", open: true });
            }}
          />
          {!ctx.client && <ReplayTourRow />}
        </SettingsRows>
      </SettingsGroup>

      <SettingsGroup label={t("settings.app.about", { app: productName() })} block="about">
        <SettingsRows icons>
          <SettingRow
            title={productName()}
            leading={<img src="/app-icon.svg" alt="" width={28} height={28} className="size-7 rounded-md" />}
            subtitle={t("about.tagline", { app: APP_NAME })}
            message={connected}
          >
            <BuiBadge tone="neutral">{version}</BuiBadge>
          </SettingRow>
          <SettingsLinkRow
            title={t("settings.bui.about.repository")}
            value="Charlie-BU/Charlie-MausBot"
            external
            onClick={() => void openExternalLink(APP_REPOSITORY)}
          />
          <SettingsLinkRow
            title={t("settings.bui.about.releases")}
            external
            onClick={() => void openExternalLink(RELEASES_URL)}
          />
          <SettingsLinkRow
            title={t("settings.bui.about.issues")}
            external
            onClick={() => void openExternalLink(FEEDBACK_URL)}
          />
          <SettingsLinkRow
            title={t("settings.bui.about.license")}
            external
            onClick={() => void openExternalLink(LICENSE_URL)}
          />
        </SettingsRows>
      </SettingsGroup>
    </>
  );
}

export function PlacesFromHere() {
  const { place } = useSettingsShell();
  const others = useOtherPlaces("phone");
  const workspaces = window.ogb?.workspaces;
  if (!workspaces) return null;
  return (
    <>
      <SettingsGroup
        label={t("settings.bui.devices.servers")}
        description={t("settings.app.computersLine")}
        block="your-computers"
      >
        <SettingsRows icons>
          <SettingRow
            title={place.name}
            leading={<PlaceBadge place={place} size={24} />}
            subtitle={t("servers.managed")}
          >
            <BuiBadge tone="neutral">{t("servers.current")}</BuiBadge>
          </SettingRow>
          {others.map((other) => (
            <SettingRow
              key={other.key}
              title={other.name}
              leading={
                <PlaceBadge
                  place={{
                    kind: other.kind === "computer" ? "computer" : "cloud",
                    name: other.name,
                    color: other.color,
                  }}
                  size={24}
                />
              }
              subtitle={other.kind === "computer" ? t("servers.localHint") : undefined}
            >
              <BuiButton size="sm" data-place-switch={other.key} onClick={other.open}>
                {t("servers.switch")}
              </BuiButton>
            </SettingRow>
          ))}
          {workspaces.add && (
            <SettingsLinkRow
              title={t("connect.title")}
              leading={
                <span className="bui-setting-mark">
                  <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                </span>
              }
              onClick={() => void workspaces.add?.("address")}
              data={{ "data-server-connect": "" }}
            />
          )}
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={t("connectedWorkspaces.localTitle")} block="environments">
        <SettingsRows>
          <InertRow title={t("connectedWorkspaces.newEnvironment")} />
        </SettingsRows>
      </SettingsGroup>
    </>
  );
}

export function GeneralPage() {
  const { ctx } = useSettingsShell();
  return (
    <>
      <SettingsGroup label={t("settings.simple.group.typing")} block="typing">
        <SettingsRows selectWidth={208}>
          <LanguageRow simple />
          <SendKeyRow simple />
          {window.ogb?.talkShortcut ? (
            <TalkShortcutRow />
          ) : elsewhere(window.ogb?.talkShortcut, ctx) && ctx.cloud ? (
            <InertRow
              title={t("settings.search.talk")}
              control={<span className="text-[12.5px] text-ink-secondary">{t("settings.general.talkOff")}</span>}
            />
          ) : null}
        </SettingsRows>
      </SettingsGroup>

      <SettingsGroup label={t("notifications.title")} block="notifications">
        <SettingsRows>
          <NotificationRows simple />
          {!ctx.client && <AwayEmailsSetting row />}
        </SettingsRows>
      </SettingsGroup>

      {ctx.desktop && !ctx.client && (
        <SettingsGroup label={t("settings.general.startup")} block="startup">
          <SettingsRows>
            {window.ogb?.openAtLogin ? (
              <OpenAtLoginRow simple />
            ) : (
              <InertRow
                title={t("settings.openAtLogin.title")}
                control={<Switch checked={false} tabIndex={-1} aria-label={t("settings.openAtLogin.title")} />}
              />
            )}
          </SettingsRows>
        </SettingsGroup>
      )}
    </>
  );
}

function ThemePickerRow({
  open,
  controlsId,
  onToggle,
}: {
  open: boolean;
  controlsId: string;
  onToggle: () => void;
}) {
  const choice = useSkinChoice();
  const current = SKINS.find((skin) => skin.id === resolveSkin(choice))?.name;
  return (
    <SettingRow
      title={t("settings.theme.title")}
      subtitle={choice === "system" ? t("settings.simple.themes.followHint") : current}
    >
      <BuiButton
        size="sm"
        aria-expanded={open}
        aria-controls={open ? controlsId : undefined}
        data-settings-themes=""
        onClick={onToggle}
      >
        {t(open ? "settings.appearance.hideThemes" : "settings.simple.themes.browse")}
      </BuiButton>
    </SettingRow>
  );
}

export function AppearancePage() {
  const { ctx, anchor } = useSettingsShell();
  const [themes, setThemes] = useState(anchor === "themes");
  const themesId = useId();
  useEffect(() => {
    if (anchor === "themes") setThemes(true);
  }, [anchor]);
  return (
    <>
      <SettingsGroup label={t("settings.appearance.look")} block="look">
        <SettingsRows>
          <ThemeRow simple />
          <ThemePickerRow open={themes} controlsId={themesId} onToggle={() => setThemes((open) => !open)} />
          <BuiCollapse open={themes} id={themesId} lazy>
            <div data-settings-block="themes" className="p-4">
              <SkinPicker />
            </div>
          </BuiCollapse>
          <ColorUserBubblesRow simple />
        </SettingsRows>
      </SettingsGroup>

      {!ctx.client && (
        <SettingsGroup label={t("settings.bui.appearance.placeSidebar")} block="sidebar">
          <SettingsRows>
            <PlaceLookRows />
            <DefaultBotSidebarRow simple />
          </SettingsRows>
        </SettingsGroup>
      )}

      <CustomThemesSettings />

      <SettingsGroup label={t("settings.appearance.chat")} block="chat">
        <SettingsRows>
          {!ctx.client && <ToolCallsRow />}
          <RunCardRow />
          <ChatWidthRow />
          <FontRow />
        </SettingsRows>
      </SettingsGroup>

      <SettingsGroup label={t("settings.appearance.layout")} block="appearance">
        <SettingsRows>
          <ChromeRailRow />
          <WindowFrameRow />
          <PinnedCirclesRow />
          <UniversalPinsRow />
        </SettingsRows>
      </SettingsGroup>

      <PinnedPanelsSettings />
    </>
  );
}
