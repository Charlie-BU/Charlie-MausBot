import { useEffect, useState } from "react";
import { Blocks, Coins, Smartphone, Sparkles } from "lucide-react";
import { BuiAlert, BuiButton, IconChevronRight, IconExternalLink } from "@/beautiful";
import { productName } from "@/lib/brand";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { t } from "@/lib/i18n";
import { formatCost, usagePeriodRange } from "@/lib/usage-trace";
import { api, useStore } from "@/state/store";
import { AdminOnly } from "../../AdminOnly";
import { BrowserProfilesRow, ExperimentalFeaturesRow, NewBotEffortRow } from "../../AppSettingsRows";
import { AutomaticRecoverySettings } from "../../AutomaticRecoverySettings";
import { PausedBotsButton } from "../../AwakeBotsPicker";
import { BrowserIdleTimeoutRow, BrowserProxyRow, BuiltInBrowserRow, NewBrowserSettings, ServerSitesRow } from "../../BrowserSettingsRows";
import { CacheKeepWarmSettings } from "../../CacheKeepWarmSettings";
import { CustomDomainSettings } from "../../CustomDomainSettings";
import { DecisionModelSettings } from "../../DecisionModelSettings";
import { DisplayNameSetting } from "../../DisplayNameSetting";
import { EnginesSettings } from "../../EnginesSettings";
import { ImageGenerationSettings } from "../../ImageGenerationSettings";
import { KeysPage } from "../../keys/KeysPage";
import { LocalComputerSection } from "../../LocalComputerSection";
import { McpCallTimeoutSettings } from "../../McpCallTimeoutSettings";
import { OverlayPresence } from "../../ModalPresence";
import { DefaultBotSettings } from "../../NewBotDialog";
import { ProfileFields } from "../../ProfileSettings";
import { RoomTurnTimeoutSettings } from "../../RoomTurnTimeoutSettings";
import { SavedStepsRow } from "../../SavedStepsRow";
import { ServerUpdateRow } from "../../ServerUpdateRow";
import { Card, SettingRow, SettingsDisclosureRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { SkillsSection } from "../../SkillsSection";
import { useYou } from "../account-summary";
import { DesktopKinds } from "../DesktopKinds";
import { usePhonePlaceState } from "../phone-status";
import { versionLine } from "../settings-context";
import { useSettingsShell } from "../settings-shell";
import { SignOutConfirm } from "../SignOutConfirm";

function useConnectedAppCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void preloadConnectedApps()
      .then((inventory) => {
        if (alive) {
          setCount(Object.values(inventory.services).filter((status) => status.connected).length);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return count;
}

function useMonthlySpend(enabled: boolean): string {
  const [text, setText] = useState("—");
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const range = usagePeriodRange("month");
    void api<{ groups?: Array<{ costUsd: number | null }> }>(
      `/api/usage?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}&groupBy=bot`,
    )
      .then((summary) => {
        if (!alive) return;
        const groups = summary?.groups ?? [];
        const total = groups.reduce(
          (sum, group) => sum + (typeof group.costUsd === "number" && Number.isFinite(group.costUsd) ? group.costUsd : 0),
          0,
        );
        setText(formatCost(total));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [enabled]);
  return text;
}

export function OverviewPage() {
  const { ctx, place, go } = useSettingsShell();
  const { state, dispatch } = useStore();
  const { profile, session } = useYou();
  const [signingOut, setSigningOut] = useState(false);
  const phone = usePhonePlaceState(!ctx.client);
  const engines = state.instances.filter((instance) => instance.snapshot.state === "available").length;
  const apps = useConnectedAppCount();
  const canSeeUsage = !ctx.client && !(ctx.team && !ctx.admin);
  const monthlySpend = useMonthlySpend(canSeeUsage);

  const phoneValue =
    phone.kind === "paired" || phone.kind === "attention"
      ? t("settings.glance.phonePaired", { count: phone.count })
      : t("settings.glance.notSetUp");

  const aiValue = ctx.admin
    ? engines > 0
      ? t("settings.glance.aiReady", { count: engines })
      : t("settings.glance.aiStart")
    : t("settings.glance.aiAdmin");

  const appsValue =
    apps === null
      ? "—"
      : apps > 0
        ? t("settings.glance.appsConnected", { count: apps })
        : t("settings.glance.appsNone");

  return (
    <>
      <SettingsGroup label={t("settings.bui.overview.stats")} block="glance">
        <div className="bui-stat-grid">
          {!ctx.client && !(ctx.team && !ctx.admin) && (
            <BuiButton
              variant="ghost"
              data-glance="ai"
              className="bui-stat-card-btn"
              onClick={() => go("ai", "providers")}
            >
              <span className="bui-stat-card-head">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles size={13} aria-hidden="true" />
                  {t("settings.bui.overview.providers")}
                </span>
                <IconChevronRight size={13} className="rtl:-scale-x-100" />
              </span>
              <span className="bui-stat-card-value">{aiValue}</span>
              <span className="bui-stat-card-sub">{t("settings.bui.overview.viewDetails")}</span>
            </BuiButton>
          )}
          {(ctx.desktop || !ctx.client) && (
            <BuiButton
              variant="ghost"
              data-glance="phone"
              className="bui-stat-card-btn"
              onClick={() => go("phone")}
            >
              <span className="bui-stat-card-head">
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone size={13} aria-hidden="true" />
                  {t("settings.bui.overview.devices")}
                </span>
                <IconChevronRight size={13} className="rtl:-scale-x-100" />
              </span>
              <span className="bui-stat-card-value">{phoneValue}</span>
              <span className="bui-stat-card-sub">{t("settings.bui.overview.viewDetails")}</span>
            </BuiButton>
          )}
          <BuiButton
            variant="ghost"
            data-glance="apps"
            className="bui-stat-card-btn"
            onClick={() => {
              dispatch({ type: "toggleAppSettings", open: false });
              dispatch({ type: "togglePlugins", open: true });
            }}
          >
            <span className="bui-stat-card-head">
              <span className="inline-flex items-center gap-1.5">
                <Blocks size={13} aria-hidden="true" />
                {t("settings.bui.overview.apps")}
              </span>
              <IconExternalLink size={12} />
            </span>
            <span className="bui-stat-card-value">{appsValue}</span>
            <span className="bui-stat-card-sub">{t("settings.glance.apps")}</span>
          </BuiButton>
          {canSeeUsage && (
            <BuiButton
              variant="ghost"
              data-glance="usage"
              className="bui-stat-card-btn"
              onClick={() => go("usage")}
            >
              <span className="bui-stat-card-head">
                <span className="inline-flex items-center gap-1.5">
                  <Coins size={13} aria-hidden="true" />
                  {t("settings.bui.overview.spending")}
                </span>
                <IconChevronRight size={13} className="rtl:-scale-x-100" />
              </span>
              <span className="bui-stat-card-value">{monthlySpend}</span>
              <span className="bui-stat-card-sub">{t("usage.history.thisMonth")}</span>
            </BuiButton>
          )}
        </div>
      </SettingsGroup>

      {place.kind === "server" && !ctx.client && !ctx.desktop && !window.ogb?.updater && (
        <SettingsGroup label={t("settings.updates.title")} block="version">
          <SettingsRows>
            <ServerUpdateRow title={versionLine()} />
          </SettingsRows>
        </SettingsGroup>
      )}

      {place.kind === "server" && !ctx.client && <CustomDomainSettings />}

      {!ctx.desktop && (
        <SettingsGroup label={t("settings.bui.overview.session")} block="session">
          <SettingsRows>
            <SettingRow
              title={t("settings.account.signedInTo", { place: place.name })}
              subtitle={profile?.email}
            >
              {session?.kind === "session" ? (
                <BuiButton variant="ghost" size="sm" danger onClick={() => setSigningOut(true)}>
                  {t("settings.account.signOutShort")}
                </BuiButton>
              ) : null}
            </SettingRow>
          </SettingsRows>
          <OverlayPresence>
            {signingOut && (
              <SignOutConfirm
                browser
                here={place.name}
                onConfirm={() => api("/api/auth/logout", { method: "POST" }).finally(() => location.reload())}
                onClose={() => setSigningOut(false)}
              />
            )}
          </OverlayPresence>
        </SettingsGroup>
      )}
    </>
  );
}

export function AiPage() {
  const { anchor } = useSettingsShell();
  const [more, setMore] = useState(false);

  return (
    <AdminOnly>
      <div data-settings-block="providers" className="flex scroll-mt-4 flex-col gap-[22px]">
        <EnginesSettings simple more={{ id: "ai-more", open: more, onToggle: () => setMore((open) => !open) }} />
      </div>

      <SettingsGroup label={t("settings.bui.ai.strategy")} block="backup-model">
        <div className="flex flex-col gap-3">
          <AutomaticRecoverySettings />
          <SettingsRows selectWidth={200}>
            <div data-settings-block="cache-warm" className="contents">
              <CacheKeepWarmSettings />
            </div>
          </SettingsRows>
        </div>
      </SettingsGroup>

      <DecisionModelSettings />
      <ImageGenerationSettings />

      <SettingsGroup label={t("settings.bui.ai.voice")} block="voice">
        <KeysPage bare only={["voice"]} />
      </SettingsGroup>

      <SettingsGroup label={t("settings.ai.otherServices")} block="ai-keys">
        <KeysPage
          bare
          exclude={anchor === "ai-keys" ? ["voice"] : ["ai", "voice"]}
          omitIds={["box", "onePassword"]}
        />
      </SettingsGroup>
    </AdminOnly>
  );
}

export function BotsPage() {
  const { ctx } = useSettingsShell();
  const { state } = useStore();
  const paused = (state.config?.pausedBots?.length ?? 0) > 0;
  return (
    <>
      {paused && (
        <div data-settings-block="awake">
          <BuiAlert
            type="warning"
            title={t("settings.bots.awakeTitle")}
            content={t("settings.bots.awakeLine")}
            action={<PausedBotsButton />}
          />
        </div>
      )}
      <SettingsGroup
        label={t("settings.bots.aboutYou")}
        block="about-you"
        footnote={ctx.here || !ctx.desktop ? t("settings.bots.aboutYouHome", { app: productName() }) : undefined}
      >
        <div className="flex flex-col gap-3">
          <Card>
            <ProfileFields />
          </Card>
          <SettingsRows>
            <DisplayNameSetting />
          </SettingsRows>
        </div>
      </SettingsGroup>
      <SettingsGroup label={t("settings.bots.newBots")} block="new-bots">
        <SettingsRows>
          <NewBotEffortRow />
          <DefaultBotSettings simple />
        </SettingsRows>
      </SettingsGroup>
      <div data-settings-block="early">
        <ExperimentalFeaturesRow />
      </div>
      {!(ctx.team && !ctx.admin) && (
        <SettingsGroup label={t("settings.simple.more.limits")} block="limits">
          <SettingsRows selectWidth={160}>
            <div data-settings-block="group-turns" className="contents">
              <RoomTurnTimeoutSettings />
            </div>
            <div data-settings-block="tool-time" className="contents">
              <McpCallTimeoutSettings />
            </div>
          </SettingsRows>
        </SettingsGroup>
      )}
    </>
  );
}

export function SkillsPage() {
  return (
    <AdminOnly>
      <div data-settings-block="skills">
        <SkillsSection />
      </div>
    </AdminOnly>
  );
}

export function DesktopsPage() {
  const { anchor } = useSettingsShell();
  const [details, setDetails] = useState(anchor === "desktop-details");
  useEffect(() => {
    if (anchor === "desktop-details") setDetails(true);
  }, [anchor]);
  return (
    <>
      <SettingsGroup label={t("settings.desktops.browserSection")} block="browser">
        <SettingsRows>
          <BuiltInBrowserRow />
          <BrowserIdleTimeoutRow />
          <ServerSitesRow />
          <BrowserProxyRow />
          <div data-settings-block="new-browser" className="contents">
            <NewBrowserSettings />
          </div>
        </SettingsRows>
      </SettingsGroup>
      <BrowserProfilesRow />
      <AdminOnly>
        <DesktopKinds />
      </AdminOnly>
      <AdminOnly>
        <SettingsDisclosureRow
          id="desktop-details"
          block="desktop-details"
          title={t("settings.desktops.detailsTitle")}
          subtitle={t("settings.desktops.detailsLine")}
          open={details}
          onToggle={() => setDetails((open) => !open)}
        >
          <div className="flex flex-col gap-5 px-4 py-4">
            <LocalComputerSection />
          </div>
        </SettingsDisclosureRow>
      </AdminOnly>
      <SettingsGroup label={t("settings.desktops.automation")} block="automation">
        <SettingsRows>
          <SavedStepsRow />
        </SettingsRows>
      </SettingsGroup>
    </>
  );
}
