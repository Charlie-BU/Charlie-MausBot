import { useContext, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MonitorCog,
  Power,
  RotateCcw,
} from "lucide-react";
import { BuiAlert, BuiBadge, BuiButton, IconExternalLink } from "@/beautiful";
import { APP_REPOSITORY, openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { SettingRow, SettingsGroup, SettingsLook, SettingsMark, SettingsRows } from "./SettingsPrimitives";

const LINUX_GUIDE_URL = `${APP_REPOSITORY}/blob/main/docs/linux-desktop.md#enable-local-control`;
const OMARCHY_DOCS_URL = `${APP_REPOSITORY}/blob/main/docs/linux-desktop.md#omarchy-hyprland-experimental`;
const CUA_OMARCHY_GUIDE_URL = "https://cua.ai/docs/cua-sdk/guides/omarchy";

export function LinuxLocalControl() {
  const inSettings = useContext(SettingsLook);
  const { capabilities } = useDesktopCapabilities();
  const local = capabilities.localComputer;
  const [pending, setPending] = useState<"enable" | "disable" | "retry" | null>(null);
  const [error, setError] = useState<string | { key: "computer.linux.stopFailed" } | null>(null);

  if (capabilities.host.platform !== "linux") return null;
  const busy = pending !== null || local.status === "checking" || local.status === "starting";
  const ready = local.available;
  const waylandSafetyBlocked = local.reasonCode === "linux-wayland-seat-safety-blocked";
  const pluginRequired = local.reasonCode === "linux-hyprland-plugin-required";
  const hyprland = local.compositor === "hyprland";
  const wayland = capabilities.host.session === "wayland";
  const bundledDriver = local.driverSource === "bundled";

  const run = async (action: "enable" | "disable" | "retry") => {
    if (!window.ogb?.localControl) return;
    setPending(action);
    setError(null);
    try {
      if (action === "disable" || action === "retry") {
        const response = await fetch("/api/local-computer/interrupt", { method: "POST" });
        if (!response.ok) {
          setError({ key: "computer.linux.stopFailed" });
          return;
        }
      }
      await window.ogb.localControl[action]();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPending(null);
    }
  };

  const badgeLabel = ready
    ? t("computer.linux.ready")
    : waylandSafetyBlocked
      ? t("computer.linux.waylandBadge")
      : pluginRequired
        ? t("computer.linux.pluginBadge")
        : local.enabled
          ? t("vm.state.attention")
          : t("vm.dest.off");

  if (inSettings) {
    const tone = ready ? "green" : waylandSafetyBlocked ? "red" : pluginRequired || local.enabled ? "orange" : "neutral";
    return (
      <SettingsGroup label={t("computer.linux.title")} block="linux-local">
        <SettingsRows icons>
          <SettingRow
            title={t("computer.linux.title")}
            leading={<SettingsMark><MonitorCog /></SettingsMark>}
            subtitle={hyprland ? t("computer.linux.metaOmarchy") : t("computer.linux.meta", { session: wayland ? "Wayland" : "Xorg" })}
            message={
              local.driverPath ? (
                <span className="break-all font-mono text-[11px]">
                  {bundledDriver ? t("computer.linux.bundledDriver") : local.driverPath}
                  {local.driverVersion ? ` · ${local.driverVersion}` : ""}
                </span>
              ) : undefined
            }
          >
            <BuiBadge tone={tone}>{badgeLabel}</BuiBadge>
            {!waylandSafetyBlocked && (
              pluginRequired ? (
                <BuiButton size="sm" loading={pending === "enable"} disabled={busy} onClick={() => void run("enable")}>
                  {t("computer.linux.tryAgain")}
                </BuiButton>
              ) : !local.enabled ? (
                <BuiButton variant="primary" size="sm" loading={pending === "enable"} disabled={busy} onClick={() => void run("enable")}>
                  {t("computer.linux.enable")}
                </BuiButton>
              ) : (
                <>
                  {!ready && (
                    <BuiButton size="sm" loading={pending === "retry"} disabled={busy} onClick={() => void run("retry")}>
                      {t("computer.linux.tryAgain")}
                    </BuiButton>
                  )}
                  <BuiButton size="sm" loading={pending === "disable"} disabled={pending !== null} onClick={() => void run("disable")}>
                    {t("computer.linux.disable")}
                  </BuiButton>
                </>
              )
            )}
          </SettingRow>
        </SettingsRows>
        {waylandSafetyBlocked ? (
          <BuiAlert
            type="error"
            content={
              <>
                {t("computer.linux.waylandBefore")} <strong>{t("computer.linux.waylandXorg")}</strong> {t("computer.linux.waylandAfter")}
              </>
            }
          />
        ) : pluginRequired ? (
          <div data-linux-hyprland-plugin-required>
            <BuiAlert
              type="warning"
              content={t("computer.linux.hyprlandPlugin")}
              action={
                <BuiButton size="xs" icon={<IconExternalLink size={11} />} onClick={() => void openExternalLink(CUA_OMARCHY_GUIDE_URL)}>
                  {t("computer.linux.omarchyGuide")}
                </BuiButton>
              }
            />
          </div>
        ) : !local.enabled ? (
          <BuiAlert
            type="warning"
            content={
              <>
                {t("computer.linux.enableBefore")} <strong>{t("vm.dest.local")}</strong> {t("computer.linux.enableAfter")}
                {wayland && !hyprland && ` ${t("computer.linux.waylandInput")}`}
              </>
            }
          />
        ) : (
          <BuiAlert
            type={ready ? "success" : "info"}
            content={ready ? t(hyprland ? "computer.linux.hyprlandReady" : "computer.linux.readyMsg") : local.message ?? t("computer.linux.checking")}
          />
        )}
        {error && <BuiAlert type="error" content={typeof error === "string" ? error : t(error.key)} />}
        <div>
          <BuiButton
            variant="ghost"
            size="xs"
            icon={<IconExternalLink size={11} />}
            onClick={() => void openExternalLink(hyprland ? OMARCHY_DOCS_URL : LINUX_GUIDE_URL)}
          >
            {capabilities.host.packaged ? t("computer.linux.guide") : t("computer.linux.driverSetup")}
          </BuiButton>
        </div>
      </SettingsGroup>
    );
  }

  return (
    <section className="mt-3 rounded-bui-card bg-bui-surface p-4 shadow-bui-card" aria-labelledby="linux-local-control-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div id="linux-local-control-title" className="flex items-center gap-2 text-[15px] font-medium text-bui-ink">
            <MonitorCog size={16} className={ready ? "text-bui-success" : "text-bui-muted"} />
            {t("computer.linux.title")}
          </div>
          <div className="mt-1 text-[12px] leading-relaxed text-bui-muted">
            {hyprland
              ? t("computer.linux.metaOmarchy")
              : t("computer.linux.meta", { session: wayland ? "Wayland" : "Xorg" })}
          </div>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-1 text-[10px] font-medium",
            ready
              ? "bg-bui-green-tint text-bui-success"
              : waylandSafetyBlocked
                ? "bg-bui-red-tint text-bui-danger"
                : pluginRequired
                  ? "bg-bui-orange-tint text-bui-warning"
                  : local.enabled
                  ? "bg-bui-orange-tint text-bui-warning"
                  : "bg-bui-canvas text-bui-muted",
          )}
        >
          {ready
            ? t("computer.linux.ready")
            : waylandSafetyBlocked
              ? t("computer.linux.waylandBadge")
              : pluginRequired
                ? t("computer.linux.pluginBadge")
                : local.enabled
                ? t("vm.state.attention")
                : t("vm.dest.off")}
        </span>
      </div>

      {waylandSafetyBlocked ? (
        <div className="mt-3 rounded-bui-control border border-bui-red/20 bg-bui-red-tint p-3">
          <div className="flex gap-2 text-[12px] leading-relaxed text-bui-muted">
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-bui-danger" />
            <span>
              {t("computer.linux.waylandBefore")}{" "}
              <strong className="font-medium text-bui-ink">{t("computer.linux.waylandXorg")}</strong>
              {" "}{t("computer.linux.waylandAfter")}
            </span>
          </div>
        </div>
      ) : pluginRequired ? (
        <div className="mt-3 rounded-bui-control border border-bui-orange/20 bg-bui-orange-tint p-3" data-linux-hyprland-plugin-required>
          <div className="flex gap-2 text-[12px] leading-relaxed text-bui-muted">
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-bui-warning" />
            <span>{t("computer.linux.hyprlandPlugin")}</span>
          </div>
          <BuiButton size="sm" variant="ghost" className="mt-2"
            onClick={() => window.open(CUA_OMARCHY_GUIDE_URL, "_blank", "noopener,noreferrer")}>
            {t("computer.linux.omarchyGuide")} <ExternalLink size={11} />
          </BuiButton>
        </div>
      ) : !local.enabled ? (
        <div className="mt-3 rounded-bui-control border border-bui-orange/20 bg-bui-orange-tint p-3">
          <div className="flex gap-2 text-[12px] leading-relaxed text-bui-muted">
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-bui-warning" />
            <span>
              {t("computer.linux.enableBefore")}{" "}
              <strong className="font-medium text-bui-ink">{t("vm.dest.local")}</strong>{" "}
              {t("computer.linux.enableAfter")}
              {wayland && !hyprland && ` ${t("computer.linux.waylandInput")}`}
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-3 rounded-bui-control bg-bui-surface p-3 text-[12px] text-bui-muted">
          <div className="flex items-start gap-2">
            {ready ? (
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-bui-success" />
            ) : busy ? (
              <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin" />
            ) : (
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-bui-warning" />
            )}
            <span aria-live="polite">
              {ready
                ? t(hyprland ? "computer.linux.hyprlandReady" : "computer.linux.readyMsg")
                : local.message ?? t("computer.linux.checking")}
            </span>
          </div>
          {local.driverPath && (
            <div className="mt-2 break-all font-mono text-[10px] text-bui-muted" title={local.driverPath}>
              {bundledDriver ? t("computer.linux.bundledDriver") : local.driverPath}
              {local.driverVersion ? ` · ${local.driverVersion}` : ""}
            </div>
          )}
        </div>
      )}

      {error && <div className="mt-2 text-[12px] text-bui-danger">{typeof error === "string" ? error : t(error.key)}</div>}

      {!waylandSafetyBlocked && <div className="mt-3 flex gap-2">
        {pluginRequired ? (
          <BuiButton className="flex-1" size="sm"
            disabled={busy}
            onClick={() => void run("enable")}>
            {pending === "enable" ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
            {t("computer.linux.tryAgain")}
          </BuiButton>
        ) : !local.enabled ? (
          <BuiButton variant="primary" className="flex-1" size="sm"
            disabled={busy}
            onClick={() => void run("enable")}>
            {pending === "enable" ? <Loader2 size={14} className="animate-spin" /> : <Power size={14} />}
            {t("computer.linux.enable")}
          </BuiButton>
        ) : (
          <>
            {!ready && (
              <BuiButton className="flex-1" size="sm"
                disabled={busy}
                onClick={() => void run("retry")}>
                {pending === "retry" ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                {t("computer.linux.tryAgain")}
              </BuiButton>
            )}
            <BuiButton className="flex-1" size="sm"
              disabled={pending !== null}
              onClick={() => void run("disable")}>
              {pending === "disable" ? <Loader2 size={14} className="animate-spin" /> : <Power size={14} />}
              {t("computer.linux.disable")}
            </BuiButton>
          </>
        )}
      </div>}

      <BuiButton variant="ghost" size="sm" block className="mt-2"
        onClick={() => window.open(hyprland ? OMARCHY_DOCS_URL : LINUX_GUIDE_URL, "_blank", "noopener,noreferrer")}>
        {capabilities.host.packaged ? t("computer.linux.guide") : t("computer.linux.driverSetup")}{" "}
        <ExternalLink size={11} />
      </BuiButton>
    </section>
  );
}
