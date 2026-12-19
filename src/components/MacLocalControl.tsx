import { BuiButton } from "@/beautiful";
import { useContext, useEffect, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Shield } from "lucide-react";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { macCuaPermissionMessage, missingMacCuaPermissions } from "@/lib/mac-cua-permissions";
import { MacCuaRecoveryActions } from "./MacCuaRecoveryActions";
import { SettingsLook } from "./SettingsPrimitives";
import { t } from "@/lib/i18n";

let hiddenUntilRelaunch = false;
const hiddenListeners = new Set<() => void>();
const subscribeHidden = (listener: () => void) => { hiddenListeners.add(listener); return () => { hiddenListeners.delete(listener); }; };
const readHidden = () => hiddenUntilRelaunch;

export function hideMacLocalControlUntilRelaunch() {
  hiddenUntilRelaunch = true;
  for (const listener of hiddenListeners) listener();
}

export async function openMacControlSettings(
  open: (pane: "accessibility" | "screen") => Promise<void> | undefined = (pane) => window.ogb?.permOpenSettings?.(pane),
) {
  await open("accessibility");
  if (hiddenUntilRelaunch) return;
  await open("screen");
}

export function MacLocalControl() {
  const { capabilities } = useDesktopCapabilities();
  const hidden = useSyncExternalStore(subscribeHidden, readHidden, readHidden);
  const reason = capabilities.localComputer.available ? null : capabilities.localComputer.message;
  const permissionMessage = macCuaPermissionMessage(missingMacCuaPermissions(reason));
  const [pending, setPending] = useState(false);
  const [awaitingGrant, setAwaitingGrant] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settings = useContext(SettingsLook);

  const retry = async () => {
    setPending(true);
    setError(null);
    try {
      await window.ogb?.localControl?.retry();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPending(false);
    }
  };

  const openSettings = async () => {
    setError(null);
    setAwaitingGrant(true);
    try {
      await openMacControlSettings();
    } catch (reason) {
      setAwaitingGrant(false);
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  useEffect(() => {
    if (!awaitingGrant || hidden) return;
    let used = false;
    const onFocus = () => {
      if (used) return;
      if (document.visibilityState !== "visible") return;
      used = true;
      setAwaitingGrant(false);
      void retry();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [awaitingGrant, hidden]);

  if (capabilities.host.platform !== "darwin" || capabilities.localComputer.reasonCode === "remote-server") return null;
  if (capabilities.localComputer.available || hidden) return null;

  const Icon = settings ? AlertTriangle : Shield;
  return (
    <section data-mac-control="" className={settings ? "flex items-start gap-3" : "bui-permission-note"}>
      <Icon size={16} aria-hidden className="mt-0.5 shrink-0 text-bui-warning" />
      <div className="min-w-0 flex-1">
        <h3 className="text-[13px] font-medium text-bui-ink">{t("computer.mac.allowTitle")}</h3>
        <p className="mt-1 text-[12px] leading-5 text-bui-muted">{permissionMessage ?? t("computer.mac.permission.generic")}</p>
        {!settings && reason && (
          <details className="mt-2 text-[12px] text-bui-muted">
            <summary className="cursor-pointer">{t("computer.mac.permission.driverDetail")}</summary>
            <p className="mt-1 break-words">{reason}</p>
          </details>
        )}
        {error && <p role="alert" className="mt-2 text-[12px] text-bui-danger">{error}</p>}
        {permissionMessage && reason && <MacCuaRecoveryActions reason={reason} />}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {!permissionMessage && (
            <BuiButton variant="primary" size="sm" onClick={() => void openSettings()} disabled={pending}>
              {t("computer.mac.openSystemSettings")}
            </BuiButton>
          )}
          <BuiButton size="sm" onClick={() => void retry()} loading={pending}>{t("commandAllowlist.retry")}</BuiButton>
          {!pending && <BuiButton size="sm" variant="ghost" onClick={hideMacLocalControlUntilRelaunch}>{t("phone.intro.notNow")}</BuiButton>}
        </div>
      </div>
    </section>
  );
}
