import { useEffect, useId, useRef, useState } from "react";
import { Folder, FolderPlus } from "lucide-react";
import { BuiAlert, BuiBadge, BuiButton, BuiCollapse, IconChevronRight, IconClose } from "@/beautiful";
import { cn } from "@/lib/cn";
import {
  SettingRow,
  SettingsEmptyRow,
  SettingsFormFoot,
  SettingsMark,
  StatusDot,
  Switch,
} from "./SettingsPrimitives";
import { useStore } from "@/state/store";
import { sharedComputersEnabled } from "@/lib/feature-flags";
import { LendingActivityList } from "./LendingActivity";
import { t } from "@/lib/i18n";

/** Security: grants are edited locally and confirmed by a native dialog, never by the hosted page. */
/** `own`: a server of the person's own (this desktop is its admin), lent without the maintainer flag once they allowed it. */
export function ComputerSharingSettings({
  workspace,
  own = false,
  onChanged,
}: {
  workspace: { id: string; name: string; origin: string };
  own?: boolean;
  onChanged?: () => void;
}) {
  const { state: appState } = useStore();
  const offered = own || sharedComputersEnabled(appState.config);
  const bridge = offered ? window.ogb?.computerSharing : undefined;
  const [state, setState] = useState<DesktopComputerSharing | null>(null);
  const [folders, setFolders] = useState<DesktopSharedFolder[]>([]);
  const [terminal, setTerminal] = useState(false);
  const [computer, setComputer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [activity, setActivity] = useState<DesktopLendingActivity[] | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const activityId = useId();
  const mounted = useRef(false);
  const pending = useRef(false);

  const apply = (next: DesktopComputerSharing) => {
    setState(next);
    setFolders(next.folders);
    setTerminal(next.terminal);
    setComputer(next.computer);
  };

  useEffect(() => {
    mounted.current = true;
    let initialized = false;
    const refresh = () => {
      void bridge?.state(workspace.id)
        .then((next) => {
          if (!mounted.current) return;
          if (!initialized) {
            initialized = true;
            apply(next);
          } else {
            setState(next);
          }
        })
        .catch(() => {
          if (mounted.current && !initialized) setError(t("computerSharing.loadFailed"));
        });
      void bridge?.activity?.(workspace.id).then((next) => { if (mounted.current) setActivity(next); }).catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, 3_000);
    return () => { mounted.current = false; clearInterval(timer); };
  }, [bridge, workspace.id]);

  const perform = async (action: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      if (mounted.current) {
        setError(String((failure as Error)?.message ?? failure).replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, ""));
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  if (!bridge) return null;

  const statusTone: "success" | "warning" | null = !state?.enabled ? null : state.connected && !state.paused ? "success" : "warning";
  const statusText = !state
    ? t("computerSharing.loading")
    : !state.enabled
      ? t("computerSharing.notShared")
      : state.paused
        ? t("computerUse.lend.statusPaused")
        : state.connected
          ? t("computerSharing.sharing")
          : t("computerSharing.waiting");

  return (
    <div data-sharing-panel={workspace.id} className="flex flex-col gap-3 px-4 py-3 text-[13px]">
      <p role="status" className="text-[12px] text-ink-secondary">
        <StatusDot tone={statusTone} />
        {statusText}
      </p>
      <p className="text-[12px] leading-4 text-ink-secondary">
        {own
          ? t("computerSharing.ownIntro", { name: workspace.name })
          : t("computerSharing.otherIntro")}
      </p>

      <fieldset disabled={busy || !state} className="flex flex-col gap-2 disabled:opacity-50">
        <legend className="mb-1 text-[13px] font-medium text-ink">{t("computerSharing.folders")}</legend>
        <div
          className="-mx-4 flex flex-col"
          style={{ borderTop: "1px solid var(--b-line-soft)", borderBottom: "1px solid var(--b-line-soft)" }}
        >
          {folders.length === 0 ? (
            <SettingsEmptyRow>{t("computerSharing.noFolders")}</SettingsEmptyRow>
          ) : (
            folders.map((folder) => (
              <SettingRow
                key={folder.id}
                title={folder.name}
                leading={<SettingsMark><Folder /></SettingsMark>}
                subtitle={<span className="break-all">{folder.path}</span>}
              >
                <span className="text-[12px] text-ink-secondary">{t("computerSharing.allowEdits")}</span>
                <Switch
                  compact
                  checked={folder.write}
                  aria-label={`${t("computerSharing.allowEdits")} · ${folder.name}`}
                  onClick={() =>
                    setFolders((current) =>
                      current.map((entry) => (entry.id === folder.id ? { ...entry, write: !entry.write } : entry)),
                    )
                  }
                />
                <BuiButton
                  variant="ghost"
                  size="xs"
                  icon={<IconClose size={13} />}
                  aria-label={t("lending.removeFolder", { name: folder.name })}
                  onClick={() => setFolders((current) => current.filter((entry) => entry.id !== folder.id))}
                />
              </SettingRow>
            ))
          )}
          <SettingsFormFoot status={t("computerSharing.smallFiles")}>
            <BuiButton
              size="sm"
              disabled={folders.length >= 20}
              icon={<FolderPlus size={14} aria-hidden="true" />}
              onClick={() => void perform(async () => {
                const folder = await bridge.chooseFolder();
                if (mounted.current && folder) {
                  setFolders((current) => (current.some((entry) => entry.path === folder.path) ? current : [...current, folder]));
                }
              })}
            >
              {t("computerSharing.chooseFolder")}
            </BuiButton>
          </SettingsFormFoot>
        </div>
      </fieldset>

      <fieldset disabled={busy || !state} className="flex flex-col gap-2 disabled:opacity-50">
        <legend className="mb-1 text-[13px] font-medium text-ink">{t("computerSharing.broader")}</legend>
        <div
          className="-mx-4 flex flex-col"
          style={{ borderTop: "1px solid var(--b-line-soft)", borderBottom: "1px solid var(--b-line-soft)" }}
        >
          <SettingRow
            title={t("computerSharing.terminal")}
            subtitle={t("computerSharing.terminalHint")}
          >
            <Switch
              data-sharing-terminal=""
              checked={terminal}
              aria-label={t("computerSharing.terminal")}
              onClick={() => setTerminal((on) => !on)}
            />
          </SettingRow>
          <SettingRow
            title={t("computerSharing.control")}
            subtitle={t("computerSharing.controlHint")}
          >
            <Switch
              data-sharing-computer=""
              checked={computer}
              aria-label={t("computerSharing.control")}
              onClick={() => setComputer((on) => !on)}
            />
          </SettingRow>
        </div>
      </fieldset>

      {(error || state?.error) && (
        <BuiAlert type="error" content={error || state?.error} />
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <BuiButton
          variant="primary"
          size="sm"
          data-sharing-save=""
          loading={busy}
          disabled={busy || !state || (!folders.length && !terminal && !computer)}
          onClick={() => void perform(async () => {
            const next = await bridge.save(workspace.id, { folders, terminal, computer });
            if (mounted.current && next) apply(next);
            onChanged?.();
          })}
        >
          {t(state?.enabled ? "computerSharing.save" : "computerSharing.share")}
        </BuiButton>
        {state?.enabled && (
          <BuiButton
            size="sm"
            danger
            data-sharing-revoke=""
            disabled={busy}
            onClick={() => void perform(async () => {
              const next = await bridge.revoke(workspace.id);
              if (mounted.current) apply(next);
              onChanged?.();
            })}
          >
            {t("computerSharing.stop")}
          </BuiButton>
        )}
      </div>
      {state?.enabled && <p className="text-[12px] leading-4 text-ink-secondary">{t("computerSharing.stopHint")}</p>}

      <div className="-mx-4" style={{ borderTop: "1px solid var(--b-line-soft)" }}>
        <button
          type="button"
          aria-expanded={activityOpen}
          aria-controls={activityOpen ? activityId : undefined}
          onClick={() => setActivityOpen((open) => !open)}
          className="bui-setting-row-btn"
        >
          <span className="bui-setting-copy">
            <span className="bui-setting-title">{t("lending.activity.title")}</span>
            <span className="bui-setting-subtitle">
              {t("computerUse.lend.activitySubtitle", { name: workspace.name })}
            </span>
          </span>
          <span className="bui-setting-trailing tabular-nums">
            {activity && <BuiBadge tone="neutral">{activity.length}</BuiBadge>}
            <IconChevronRight
              size={14}
              className={cn("bui-setting-chevron rtl:-scale-x-100", activityOpen && "is-open")}
            />
          </span>
        </button>
        <BuiCollapse open={activityOpen} id={activityId} lazy>
          <div className="px-4 py-3" style={{ borderTop: "1px solid var(--b-line-soft)" }}>
            <LendingActivityList entries={activity} showTitle={false} />
          </div>
        </BuiCollapse>
      </div>
    </div>
  );
}
