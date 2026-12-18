import { useCallback, useEffect, useRef, useState } from "react";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { LendingSection } from "../../computer-use/LendingSection";
import { PermissionsSection } from "../../computer-use/PermissionsSection";
import { PreferencesSections } from "../../computer-use/PreferencesSections";
import { SettingRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { useSwitchToComputer } from "../inert";
import { revealAnchor, useSettingsShell } from "../settings-shell";
import { SettingsSkeletonCard, SettingsUnreachable } from "../SettingsStates";

const POLL_INTERVAL_MS = 2_000;
const POLL_MAX_MS = 2 * 60_000;

export function ComputerUsePage() {
  const { place, anchor } = useSettingsShell();
  const computer = useSwitchToComputer();
  const bridge = window.ogb?.remoteClient?.active ? undefined : window.ogb?.computerUse;

  const [settings, setSettings] = useState<ComputerUseSettings | null>(null);
  const [probe, setProbe] = useState<ComputerUseProbeResult | null>(null);
  const [driver, setDriver] = useState<ComputerUseDriverStatus | null>(null);
  const [loading, setLoading] = useState(Boolean(bridge));
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [restarting, setRestarting] = useState(false);

  const mounted = useRef(true);
  const pollTimer = useRef<number | null>(null);
  const pollDeadline = useRef(0);
  const refreshInFlight = useRef(false);
  const saveSeq = useRef(0);
  const requestedPerm = useRef<ComputerUsePermissionId | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimer.current !== null) {
      window.clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  }, []);

  const refreshLive = useCallback(async () => {
    if (!bridge || refreshInFlight.current) return;
    refreshInFlight.current = true;
    try {
      const [nextProbe, nextDriver] = await Promise.all([bridge.probe(), bridge.status()]);
      if (!mounted.current) return;
      setProbe(nextProbe);
      setDriver(nextDriver);
      const requestedId = requestedPerm.current;
      const requestedItem = requestedId ? nextProbe.items.find((item) => item.id === requestedId) : null;
      const allRequiredGranted = nextProbe.items
        .filter((item) => item.required)
        .every((item) => item.status === "granted");
      const done = requestedItem
        ? requestedItem.status === "granted" && (!requestedItem.required || (allRequiredGranted && nextDriver.running))
        : allRequiredGranted && nextDriver.running;
      if (done || Date.now() >= pollDeadline.current) {
        requestedPerm.current = null;
        stopPolling();
      }
    } catch {
      // Keep last known snapshot on transient poll errors.
    } finally {
      refreshInFlight.current = false;
    }
  }, [bridge, stopPolling]);

  const loadAll = useCallback(async () => {
    if (!bridge) return;
    setLoading(true);
    setLoadError(false);
    try {
      const [nextSettings, nextProbe, nextDriver] = await Promise.all([
        bridge.get(),
        bridge.probe(),
        bridge.status(),
      ]);
      if (!mounted.current) return;
      setSettings(nextSettings);
      setProbe(nextProbe);
      setDriver(nextDriver);
    } catch {
      if (mounted.current) setLoadError(true);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [bridge]);

  useEffect(() => {
    mounted.current = true;
    void loadAll();
    const onFocus = () => void refreshLive();
    window.addEventListener("focus", onFocus);
    return () => {
      mounted.current = false;
      window.removeEventListener("focus", onFocus);
      stopPolling();
    };
  }, [loadAll, refreshLive, stopPolling]);

  const ready = !loading && Boolean(settings && probe && driver);
  useEffect(() => {
    if (!ready || !anchor) return;
    const frame = window.requestAnimationFrame(() => {
      revealAnchor(document.querySelector<HTMLElement>("[data-settings-scroll]"), anchor);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [anchor, ready]);

  const startPolling = useCallback(() => {
    stopPolling();
    pollDeadline.current = Date.now() + POLL_MAX_MS;
    pollTimer.current = window.setInterval(() => {
      if (Date.now() >= pollDeadline.current) {
        requestedPerm.current = null;
        stopPolling();
        return;
      }
      void refreshLive();
    }, POLL_INTERVAL_MS);
  }, [refreshLive, stopPolling]);

  const handleRequest = async (id: ComputerUsePermissionId) => {
    if (!bridge || busyId !== null) return;
    setBusyId(id);
    setSaveError("");
    try {
      const nextProbe = await bridge.request(id);
      const nextDriver = await bridge.status();
      if (!mounted.current) return;
      setProbe(nextProbe);
      setDriver(nextDriver);
      const requestedStatus = nextProbe.items.find((item) => item.id === id)?.status;
      if (requestedStatus !== "on-demand" && requestedStatus !== "not-needed") {
        requestedPerm.current = id;
        startPolling();
      }
    } catch {
      if (mounted.current) setSaveError(t("computerUse.saveError"));
    } finally {
      if (mounted.current) setBusyId(null);
    }
  };

  const handleRestart = async () => {
    if (!bridge || restarting) return;
    setRestarting(true);
    setSaveError("");
    try {
      const nextDriver = await bridge.restart();
      const nextProbe = await bridge.probe();
      if (!mounted.current) return;
      setDriver(nextDriver);
      setProbe(nextProbe);
    } catch {
      if (mounted.current) setSaveError(t("computerUse.saveError"));
    } finally {
      if (mounted.current) setRestarting(false);
    }
  };

  const handleSave = async (patch: ComputerUseSettingsPatch) => {
    if (!bridge) return;
    const seq = ++saveSeq.current;
    setSaving(true);
    setSaveError("");
    try {
      const next = await bridge.save(patch);
      if (mounted.current && seq === saveSeq.current) setSettings(next);
    } catch {
      if (mounted.current && seq === saveSeq.current) setSaveError(t("computerUse.saveError"));
    } finally {
      if (mounted.current && seq === saveSeq.current) setSaving(false);
    }
  };

  const handleCopyDiagnostics = async (): Promise<boolean> => {
    if (!bridge) return false;
    try {
      const diag = await bridge.diagnostics();
      return (await copyText(JSON.stringify(diag, null, 2))) === "copied";
    } catch {
      return false;
    }
  };

  const handleRelaunch = () => {
    void window.ogb?.relaunch?.();
  };

  if (!bridge) {
    return (
      <SettingsGroup block="status">
        <SettingsRows>
          <SettingRow
            title={t("computerUse.elsewhere.title")}
            subtitle={t("computerUse.elsewhere.subtitle", { place: computer.name })}
          >
            {computer.open && (
              <button type="button" className="ui-button" onClick={computer.open}>
                {t("computerUse.elsewhere.action", { place: computer.name })}
              </button>
            )}
          </SettingRow>
        </SettingsRows>
      </SettingsGroup>
    );
  }

  if (loading && (!settings || !probe || !driver)) {
    return <SettingsSkeletonCard place={place.name} />;
  }

  if (loadError || !settings || !probe || !driver) {
    return <SettingsUnreachable place={place.name} onRetry={() => void loadAll()} />;
  }

  return (
    <>
      {saveError && (
        <p role="alert" className="px-4 text-[12px] leading-4 text-danger">
          {saveError}
        </p>
      )}
      <PermissionsSection
        probe={probe}
        driver={driver}
        busyId={busyId}
        restarting={restarting}
        onRequest={(id) => void handleRequest(id)}
        onRestart={() => void handleRestart()}
        onRecheck={() => void refreshLive()}
        onRelaunch={handleRelaunch}
      />
      <PreferencesSections
        settings={settings}
        driver={driver}
        saving={saving}
        restarting={restarting}
        onSave={(patch) => void handleSave(patch)}
        onRestart={() => void handleRestart()}
        onCopyDiagnostics={handleCopyDiagnostics}
      />
      <LendingSection />
    </>
  );
}
