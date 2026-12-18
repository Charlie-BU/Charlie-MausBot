import { useEffect, useRef, useState } from "react";
import { BuiButton, buiToast } from "@/beautiful";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { Select } from "../Select";
import {
  Segmented,
  SettingRow,
  SettingsGroup,
  SettingsLinkRow,
  SettingsRows,
  Switch,
} from "../SettingsPrimitives";
import { useSettingsShell } from "../settings/settings-shell";

const APPROVAL_DESC: Record<ComputerUseApprovalMode, LocaleKey> = {
  "background-auto": "computerUse.approval.desc.backgroundAuto",
  "confirm-foreground": "computerUse.approval.desc.confirmForeground",
  "ask-every": "computerUse.approval.desc.askEvery",
};

const AWAY_OPTIONS: readonly ComputerUseAwaySeconds[] = [10, 30, 60, 120];
const QUALITY_OPTIONS: readonly ComputerUseScreenshotQuality[] = [60, 75, 85, 95];

export function PreferencesSections({
  settings,
  driver,
  saving,
  restarting,
  onSave,
  onRestart,
  onCopyDiagnostics,
}: {
  settings: ComputerUseSettings;
  driver: ComputerUseDriverStatus;
  saving: boolean;
  restarting: boolean;
  onSave: (patch: ComputerUseSettingsPatch) => void;
  onRestart: () => void;
  onCopyDiagnostics: () => Promise<boolean>;
}) {
  const { go } = useSettingsShell();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimer = useRef<number | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const modeLabel =
    driver.mode === "embedded"
      ? t("computerUse.driver.modeEmbedded")
      : driver.mode === "standalone"
        ? t("computerUse.driver.modeStandalone")
        : t("computerUse.driver.modeUnavailable");
  const versionLabel = driver.version ? `v${driver.version}` : t("computerUse.driver.versionUnknown");
  const runLabel = driver.running ? t("computerUse.driver.running") : t("computerUse.driver.stopped");

  const copyDiagnostics = async () => {
    const ok = await onCopyDiagnostics();
    if (!mounted.current) return;
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    setCopyState(ok ? "copied" : "failed");
    if (ok) buiToast.success(t("computerUse.driver.copied"));
    else buiToast.error(t("common.copyFailed"));
    copyTimer.current = window.setTimeout(() => {
      copyTimer.current = null;
      if (mounted.current) setCopyState("idle");
    }, 2_000);
  };

  return (
    <>
      <SettingsGroup label={t("computerUse.driver.title")} block="driver">
        <SettingsRows>
          <SettingRow
            title={t("computerUse.driver.statusTitle")}
            subtitle={`${versionLabel} · ${modeLabel} · ${runLabel}`}
            message={driver.detail ?? undefined}
          >
            <BuiButton
              size="sm"
              data-cu-restart=""
              loading={restarting}
              disabled={restarting}
              onClick={onRestart}
            >
              {restarting ? t("computerUse.driver.restarting") : t("computerUse.driver.restart")}
            </BuiButton>
          </SettingRow>
          <SettingRow
            title={t("computerUse.driver.diagnosticsTitle")}
            subtitle={t("computerUse.driver.diagnosticsSubtitle")}
          >
            <BuiButton
              size="sm"
              data-cu-copy-diagnostics=""
              onClick={() => void copyDiagnostics()}
            >
              {copyState === "copied"
                ? t("computerUse.driver.copied")
                : copyState === "failed"
                  ? t("common.copyFailed")
                  : t("computerUse.driver.copyDiagnostics")}
            </BuiButton>
          </SettingRow>
          {Boolean(window.ogb?.exportDiagnostics) && (
            <SettingsLinkRow
              title={t("settings.bui.cu.openAppDiagnostics")}
              subtitle={t("settings.bui.cu.openAppDiagnosticsSub")}
              onClick={() => go("app", "diagnostics")}
            />
          )}
        </SettingsRows>
      </SettingsGroup>

      <SettingsGroup label={t("computerUse.cursor.title")} block="cursor">
        <SettingsRows>
          <SettingRow
            title={t("computerUse.cursor.visibleTitle")}
            subtitle={t("computerUse.cursor.visibleSubtitle")}
          >
            <Switch
              data-cu-cursor-visible=""
              checked={settings.cursor.visible}
              disabled={saving}
              aria-label={t("computerUse.cursor.visibleTitle")}
              onClick={() => onSave({ cursor: { visible: !settings.cursor.visible } })}
            />
          </SettingRow>
          <SettingRow
            title={t("computerUse.cursor.speedTitle")}
            subtitle={t("computerUse.cursor.speedSubtitle")}
          >
            <Segmented
              label={t("computerUse.cursor.speedTitle")}
              disabled={saving}
              value={String(settings.cursor.glideMs)}
              options={[
                { value: "120", label: t("computerUse.cursor.speedFast") },
                { value: "240", label: t("computerUse.cursor.speedStandard") },
                { value: "600", label: t("computerUse.cursor.speedRelaxed") },
              ]}
              onChange={(value) => onSave({ cursor: { glideMs: Number(value) as ComputerUseGlideMs } })}
            />
          </SettingRow>
        </SettingsRows>
      </SettingsGroup>

      <SettingsGroup label={t("computerUse.approval.title")} block="approval">
        <SettingsRows selectWidth={208}>
          <SettingRow
            title={t("computerUse.approval.modeTitle")}
            subtitle={t(APPROVAL_DESC[settings.approval])}
          >
            <Select
              aria-label={t("computerUse.approval.modeTitle")}
              disabled={saving}
              value={settings.approval}
              onChange={(event) => onSave({ approval: event.target.value as ComputerUseApprovalMode })}
            >
              <option value="background-auto">{t("computerUse.approval.mode.backgroundAuto")}</option>
              <option value="confirm-foreground">{t("computerUse.approval.mode.confirmForeground")}</option>
              <option value="ask-every">{t("computerUse.approval.mode.askEvery")}</option>
            </Select>
          </SettingRow>
          <div data-settings-block="away" className="contents">
            <SettingRow
              title={t("computerUse.approval.awayTitle")}
              tag={t("computerUse.scope.lentOnly")}
              subtitle={t("computerUse.approval.awaySubtitle")}
            >
              <Select
                aria-label={t("computerUse.approval.awayTitle")}
                disabled={saving}
                value={String(settings.awaySeconds)}
                onChange={(event) =>
                  onSave({ awaySeconds: Number(event.target.value) as ComputerUseAwaySeconds })
                }
              >
                {AWAY_OPTIONS.map((seconds) => (
                  <option key={seconds} value={String(seconds)}>
                    {t("computerUse.approval.awaySeconds", { seconds })}
                  </option>
                ))}
              </Select>
            </SettingRow>
          </div>
        </SettingsRows>
      </SettingsGroup>

      <SettingsGroup label={t("computerUse.screenshot.title")} block="screenshot">
        <SettingsRows selectWidth={208}>
          <SettingRow
            title={t("computerUse.screenshot.formatTitle")}
            subtitle={t("computerUse.screenshot.formatSubtitle")}
          >
            <Segmented
              label={t("computerUse.screenshot.formatTitle")}
              disabled={saving}
              value={settings.screenshot.format}
              options={[
                { value: "png", label: "PNG" },
                { value: "jpeg", label: "JPEG" },
              ]}
              onChange={(value) => onSave({ screenshot: { format: value as ComputerUseScreenshotFormat } })}
            />
          </SettingRow>
          <SettingRow
            title={t("computerUse.screenshot.qualityTitle")}
            subtitle={t("computerUse.screenshot.qualitySubtitle")}
          >
            <Select
              aria-label={t("computerUse.screenshot.qualityTitle")}
              disabled={saving || settings.screenshot.format !== "jpeg"}
              value={String(settings.screenshot.quality)}
              onChange={(event) =>
                onSave({ screenshot: { quality: Number(event.target.value) as ComputerUseScreenshotQuality } })
              }
            >
              {QUALITY_OPTIONS.map((quality) => (
                <option key={quality} value={String(quality)}>
                  {quality}%
                </option>
              ))}
            </Select>
          </SettingRow>
          <div data-settings-block="observe-after" className="contents">
            <SettingRow
              title={t("computerUse.screenshot.observeAfterTitle")}
              tag={t("computerUse.scope.lentOnly")}
              subtitle={t("computerUse.screenshot.observeAfterSubtitle")}
            >
              <Switch
                data-cu-observe-after=""
                checked={settings.observeAfter}
                disabled={saving}
                aria-label={t("computerUse.screenshot.observeAfterTitle")}
                onClick={() => onSave({ observeAfter: !settings.observeAfter })}
              />
            </SettingRow>
          </div>
        </SettingsRows>
      </SettingsGroup>
    </>
  );
}
