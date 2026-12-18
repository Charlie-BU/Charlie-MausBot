import { useCallback, useEffect, useRef, useState } from "react";
import { sharedComputersEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { ComputerSharingSettings } from "../ComputerSharingSettings";
import {
  SettingRow,
  SettingsEmptyRow,
  SettingsFoldRow,
  SettingsGroup,
  SettingsRows,
  StatusDot,
} from "../SettingsPrimitives";
import { PlaceBadge } from "../settings/SettingsNav";
import { useSettingsShell } from "../settings/settings-shell";
import { SettingsSkeletonRows } from "../settings/SettingsStates";
import type { OwnServerSharing } from "../ServerList";

type SavedWorkspaces = Awaited<ReturnType<NonNullable<NonNullable<Window["ogb"]>["environments"]>["state"]>>;

export function LendingSection() {
  const { state } = useStore();
  const { go } = useSettingsShell();
  const environments = window.ogb?.environments;
  const sharing = window.ogb?.computerSharing;
  const sharingOffered = sharedComputersEnabled(state.config) && Boolean(sharing);

  const [saved, setSaved] = useState<SavedWorkspaces | null>(null);
  const [ownServers, setOwnServers] = useState<OwnServerSharing[]>([]);
  const [serverStates, setServerStates] = useState<Map<string, DesktopComputerSharing>>(() => new Map());
  const [expandedId, setExpandedId] = useState<string | null>(
    () => new URLSearchParams(window.location?.search ?? "").get("share-computer"),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const inFlight = useRef(false);

  const refreshServers = useCallback(async () => {
    if (!environments || inFlight.current) return;
    inFlight.current = true;
    try {
      const nextSaved = await environments.state();
      const nextOwn = sharing?.servers ? await sharing.servers() : [];
      const ownIds = new Set(nextOwn.map((entry) => entry.id));
      const nonOwnEligible = sharingOffered && sharing
        ? nextSaved.environments.filter(
            (entry) =>
              entry.kind !== "local" &&
              Boolean(entry.origin) &&
              !entry.home &&
              !entry.cloud &&
              !ownIds.has(entry.id),
          )
        : [];
      const fetched = await Promise.all(
        nonOwnEligible.map(async (entry) => [entry.id, await sharing!.state(entry.id).catch(() => null)] as const),
      );
      if (!mounted.current) return;
      const nextStates = new Map<string, DesktopComputerSharing>();
      for (const [id, status] of fetched) {
        if (status) nextStates.set(id, status);
      }
      setSaved(nextSaved);
      setOwnServers(nextOwn);
      setServerStates(nextStates);
      setError("");
    } catch {
      if (mounted.current) setError(t("servers.loadFailed"));
    } finally {
      inFlight.current = false;
    }
  }, [environments, sharing, sharingOffered]);

  useEffect(() => {
    mounted.current = true;
    void refreshServers();
    const timer = window.setInterval(() => void refreshServers(), 5_000);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, [refreshServers]);

  useEffect(() => {
    const consume = (id?: string | null) => {
      if (id) setExpandedId(id);
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      if (url.searchParams.has("share-computer")) {
        const fromUrl = url.searchParams.get("share-computer");
        if (fromUrl && !id) setExpandedId(fromUrl);
        url.searchParams.delete("share-computer");
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
    };
    consume();
    return environments?.onOpenSettings?.(consume);
  }, [environments]);

  if (!environments || !sharing) return null;

  const ownById = new Map(ownServers.map((entry) => [entry.id, entry]));
  const eligible = (saved?.environments ?? []).filter(
    (entry) =>
      entry.kind !== "local" &&
      Boolean(entry.origin) &&
      !entry.home &&
      (ownById.has(entry.id) || (sharingOffered && !entry.cloud)),
  );
  const anyEnabled = ownServers.some((entry) => entry.enabled);
  const anyPaused = ownServers.some((entry) => entry.enabled && entry.paused);

  const togglePauseAll = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await (anyPaused ? sharing.resume?.() : sharing.pause?.());
      await refreshServers();
    } catch (failure) {
      if (mounted.current) {
        setError(
          String((failure as Error)?.message ?? failure).replace(
            /^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/,
            "",
          ),
        );
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <SettingsGroup
      label={t("computerUse.lend.title")}
      description={t("computerUse.lend.description")}
      block="lend"
      actions={
        anyEnabled && (sharing.pause || sharing.resume) ? (
          <button
            type="button"
            data-cu-lend-pause=""
            disabled={busy}
            onClick={() => void togglePauseAll()}
            className="ui-button"
          >
            {t(anyPaused ? "computerUse.lend.resumeAll" : "computerUse.lend.pauseAll")}
          </button>
        ) : undefined
      }
    >
      <SettingsRows icons>
        {anyPaused && (
          <SettingRow
            title={t("computerUse.lend.statusPaused")}
            leading={<span className="size-8" aria-hidden="true" />}
            subtitle={t("computerUse.lend.pausedBanner")}
          >
            {null}
          </SettingRow>
        )}
        {saved === null ? (
          <SettingsSkeletonRows />
        ) : eligible.length === 0 ? (
          <SettingsEmptyRow>
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <span>{t("computerUse.lend.empty")}</span>
              <button
                type="button"
                onClick={() => go("app", "your-computers")}
                className="ui-button"
              >
                {t("computerUse.lend.openServers")}
              </button>
            </div>
          </SettingsEmptyRow>
        ) : (
          eligible.map((entry) => {
            const own = ownById.get(entry.id);
            const status = own ?? serverStates.get(entry.id);
            const open = expandedId === entry.id;
            const statusTone: "success" | "warning" | null = !status?.enabled
              ? null
              : status.paused
                ? "warning"
                : status.connected
                  ? "success"
                  : "warning";
            const statusLabel = !status?.enabled
              ? t("computerUse.lend.statusOff")
              : status.paused
                ? t("computerUse.lend.statusPaused")
                : t("computerUse.lend.statusSharing");
            return (
              <SettingsFoldRow
                key={entry.id}
                id={`lend-${entry.id}`}
                title={entry.name}
                subtitle={entry.origin}
                leading={
                  <PlaceBadge
                    place={{
                      kind: entry.cloud ? "cloud" : "server",
                      name: entry.name,
                      color: entry.color ?? null,
                      named: true,
                    }}
                    size={24}
                  />
                }
                value={
                  <span className="inline-flex items-center text-[12px] text-ink-secondary">
                    <StatusDot tone={statusTone} />
                    {statusLabel}
                  </span>
                }
                open={open}
                onToggle={() => setExpandedId(open ? null : entry.id)}
              >
                <ComputerSharingSettings
                  workspace={{ id: entry.id, name: entry.name, origin: entry.origin! }}
                  own={Boolean(own)}
                  onChanged={() => void refreshServers()}
                />
              </SettingsFoldRow>
            );
          })
        )}
      </SettingsRows>
      {error && (
        <p role="alert" className="px-4 text-[12px] leading-4 text-danger">
          {error}
        </p>
      )}
    </SettingsGroup>
  );
}
