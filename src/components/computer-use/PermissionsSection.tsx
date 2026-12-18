import {
  Accessibility,
  Cpu,
  HardDrive,
  Keyboard,
  Mic,
  Monitor,
  MousePointerClick,
  RotateCcw,
  ShieldAlert,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import {
  SettingRow,
  SettingsEmptyRow,
  SettingsGroup,
  SettingsMark,
  SettingsRows,
  StatusDot,
} from "../SettingsPrimitives";

interface PermMeta {
  anchor: string;
  titleKey: LocaleKey;
  descKey: LocaleKey;
  icon: LucideIcon;
  actionable: boolean;
}

const PERM_META: Record<ComputerUsePermissionId, PermMeta> = {
  accessibility: {
    anchor: "accessibility",
    titleKey: "computerUse.perm.accessibility.title",
    descKey: "computerUse.perm.accessibility.desc",
    icon: Accessibility,
    actionable: true,
  },
  screen: {
    anchor: "screen-recording",
    titleKey: "computerUse.perm.screen.title",
    descKey: "computerUse.perm.screen.desc",
    icon: Monitor,
    actionable: true,
  },
  automation: {
    anchor: "automation",
    titleKey: "computerUse.perm.automation.title",
    descKey: "computerUse.perm.automation.desc",
    icon: Workflow,
    actionable: true,
  },
  fullDisk: {
    anchor: "full-disk",
    titleKey: "computerUse.perm.fullDisk.title",
    descKey: "computerUse.perm.fullDisk.desc",
    icon: HardDrive,
    actionable: true,
  },
  microphone: {
    anchor: "microphone",
    titleKey: "computerUse.perm.microphone.title",
    descKey: "computerUse.perm.microphone.desc",
    icon: Mic,
    actionable: true,
  },
  inputMonitoring: {
    anchor: "input-monitoring",
    titleKey: "computerUse.perm.inputMonitoring.title",
    descKey: "computerUse.perm.inputMonitoring.desc",
    icon: Keyboard,
    actionable: false,
  },
  helper: {
    anchor: "permissions",
    titleKey: "computerUse.perm.helper.title",
    descKey: "computerUse.perm.helper.desc",
    icon: ShieldAlert,
    actionable: true,
  },
  running: {
    anchor: "permissions",
    titleKey: "computerUse.perm.running.title",
    descKey: "computerUse.perm.running.desc",
    icon: Cpu,
    actionable: true,
  },
  elevated: {
    anchor: "permissions",
    titleKey: "computerUse.perm.elevated.title",
    descKey: "computerUse.perm.elevated.desc",
    icon: ShieldAlert,
    actionable: false,
  },
};

const STATUS_LABEL: Record<ComputerUsePermissionStatus, LocaleKey> = {
  granted: "computerUse.perm.status.granted",
  denied: "computerUse.perm.status.denied",
  "not-determined": "computerUse.perm.status.notDetermined",
  "on-demand": "computerUse.perm.status.onDemand",
  "not-needed": "computerUse.perm.status.notNeeded",
  unknown: "computerUse.perm.status.unknown",
};

function PermissionStatusChip({ status, required }: { status: ComputerUsePermissionStatus; required: boolean }) {
  const tone =
    status === "granted"
      ? "text-success"
      : (status === "denied" || status === "not-determined") && required
        ? "text-warning"
        : "text-ink-secondary";
  return (
    <span
      data-perm-status={status}
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full bg-ink/[0.05] px-2 text-[12px] font-medium leading-4",
        tone,
      )}
    >
      {status === "granted" && <StatusDot tone="success" />}
      {(status === "denied" || status === "not-determined") && required && <StatusDot tone="warning" />}
      {t(STATUS_LABEL[status])}
    </span>
  );
}

export function needsScreenRelaunch(probe: ComputerUseProbeResult | null, driver: ComputerUseDriverStatus | null): boolean {
  if (!probe || !driver || probe.platform !== "darwin" || driver.running) return false;
  const screenItem = probe.items.find((item) => item.id === "screen");
  if (screenItem?.status !== "granted") return false;
  return driver.missingPermissions.includes("screen");
}

export function PermissionsSection({
  probe,
  driver,
  busyId,
  restarting,
  onRequest,
  onRestart,
  onRecheck,
  onRelaunch,
}: {
  probe: ComputerUseProbeResult;
  driver: ComputerUseDriverStatus;
  busyId: string | null;
  restarting: boolean;
  onRequest: (id: ComputerUsePermissionId) => void;
  onRestart: () => void;
  onRecheck: () => void;
  onRelaunch: () => void;
}) {
  const appName = productName();
  const isMac = probe.platform === "darwin";
  const isWin = probe.platform === "win32";
  const missingRequired = probe.items.filter(
    (item) => item.required && item.status !== "granted",
  );
  const relaunchNeeded = needsScreenRelaunch(probe, driver);
  const showRelaunchRow = isMac && !driver.running && driver.missingPermissions.includes("screen");

  let statusTitle = t("computerUse.status.ready");
  let statusReason = t("computerUse.status.readyReason");
  let statusTone: "success" | "warning" | null = "success";
  let primaryAction: { label: string; onClick: () => void; primary: boolean; disabled: boolean } | null = {
    label: t("computerUse.status.recheckAction"),
    onClick: onRecheck,
    primary: false,
    disabled: busyId !== null || restarting,
  };

  if (!isMac && !isWin) {
    statusTitle = t("computerUse.status.unsupported");
    statusReason = t("computerUse.status.unsupportedReason");
    statusTone = null;
    primaryAction = null;
  } else if (isMac && missingRequired.length > 0) {
    const firstMissing = missingRequired[0]!.id;
    statusTitle = t("computerUse.status.needsPermissions");
    statusReason = t("computerUse.status.needsPermissionsReason");
    statusTone = "warning";
    primaryAction = {
      label: t("computerUse.status.grantAction"),
      onClick: () => onRequest(firstMissing),
      primary: true,
      disabled: busyId !== null,
    };
  } else if (relaunchNeeded) {
    statusTitle = t("computerUse.status.needsPermissions");
    statusReason = t("computerUse.status.relaunchReason", { app: appName });
    statusTone = "warning";
    primaryAction = {
      label: t("computerUse.status.relaunchAction"),
      onClick: onRelaunch,
      primary: true,
      disabled: false,
    };
  } else if (driver.reason === "blocked") {
    statusTitle = t("computerUse.status.blocked");
    statusReason = t("computerUse.status.blockedReason");
    statusTone = "warning";
    primaryAction = {
      label: t("computerUse.status.restartAction"),
      onClick: onRestart,
      primary: true,
      disabled: restarting,
    };
  } else if (driver.reason === "starting") {
    statusTitle = t("computerUse.status.starting");
    statusReason = t("computerUse.status.startingReason");
    statusTone = "warning";
    primaryAction = {
      label: t("computerUse.status.recheckAction"),
      onClick: onRecheck,
      primary: false,
      disabled: busyId !== null || restarting,
    };
  } else if (!driver.running) {
    statusTitle = t("computerUse.status.notRunning");
    statusReason = t("computerUse.status.notRunningReason");
    statusTone = "warning";
    primaryAction = {
      label: t("computerUse.status.restartAction"),
      onClick: onRestart,
      primary: true,
      disabled: restarting,
    };
  }

  return (
    <>
      <SettingsGroup block="status">
        <SettingsRows icons>
          <SettingRow
            title={statusTitle}
            leading={<SettingsMark><MousePointerClick /></SettingsMark>}
            subtitle={
              <span role="status">
                <StatusDot tone={statusTone} />
                {statusReason}
              </span>
            }
          >
            {primaryAction && (
              <button
                type="button"
                data-cu-primary-action=""
                disabled={primaryAction.disabled}
                onClick={primaryAction.onClick}
                className={cn("ui-button", primaryAction.primary && "ui-button-primary")}
              >
                {primaryAction.label}
              </button>
            )}
          </SettingRow>
          {isMac && (
            <SettingRow
              title={t("computerUse.status.identityTitle")}
              leading={<span className="size-8" aria-hidden="true" />}
            >
              <span data-cu-identity={probe.identity} className="text-[13px] leading-5 text-ink-secondary">
                {probe.identity === "driver"
                  ? t("computerUse.status.identityDriver")
                  : t("computerUse.status.identityApp", { app: appName })}
              </span>
            </SettingRow>
          )}
        </SettingsRows>
      </SettingsGroup>

      <SettingsGroup
        label={t("computerUse.permissions.title")}
        description={
          isMac
            ? t("computerUse.permissions.descriptionMac")
            : isWin
              ? t("computerUse.permissions.descriptionWin")
              : undefined
        }
        block="permissions"
      >
        <SettingsRows icons>
          {probe.items.length === 0 ? (
            <SettingsEmptyRow>{t("computerUse.permissions.unsupported")}</SettingsEmptyRow>
          ) : (
            probe.items.map((item) => {
              const meta = PERM_META[item.id];
              const Icon = meta.icon;
              const actionLabel = isWin
                ? t("computerUse.perm.retry")
                : item.status === "granted" || item.id === "fullDisk" || item.id === "automation"
                  ? t("computerUse.perm.openSettings")
                  : t("computerUse.perm.grant");
              const showButton =
                meta.actionable && (!isWin || item.status !== "granted");
              return (
                <div
                  key={item.id}
                  data-settings-block={meta.anchor === "permissions" ? undefined : meta.anchor}
                  data-perm-row={item.id}
                  className="contents"
                >
                  <SettingRow
                    title={t(meta.titleKey)}
                    tag={item.required ? t("computerUse.perm.required") : undefined}
                    leading={<SettingsMark><Icon /></SettingsMark>}
                    subtitle={t(meta.descKey)}
                  >
                    <PermissionStatusChip status={item.status} required={item.required} />
                    {showButton && (
                      <button
                        type="button"
                        data-perm-action={item.id}
                        disabled={busyId !== null}
                        onClick={() => onRequest(item.id)}
                        className="ui-button"
                      >
                        {actionLabel}
                      </button>
                    )}
                  </SettingRow>
                </div>
              );
            })
          )}
          {showRelaunchRow && (
            <SettingRow
              title={t("computerUse.permissions.relaunchTitle")}
              leading={<SettingsMark><RotateCcw /></SettingsMark>}
              subtitle={t("computerUse.permissions.relaunchSubtitle", { app: appName })}
            >
              <button
                type="button"
                data-cu-relaunch=""
                onClick={onRelaunch}
                className="ui-button"
              >
                {t("computerUse.status.relaunchAction")}
              </button>
            </SettingRow>
          )}
        </SettingsRows>
      </SettingsGroup>
    </>
  );
}
