import { useEffect, useId, useRef, useState } from "react";
import { ChevronRight, Folder, FolderPlus, X } from "lucide-react";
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
        <div className="-mx-4 flex flex-col divide-y-[0.5px] divide-(--settings-edge) border-y-[0.5px] border-(--settings-edge)">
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
                <button
                  type="button"
                  aria-label={t("lending.removeFolder", { name: folder.name })}
                  onClick={() => setFolders((current) => current.filter((entry) => entry.id !== folder.id))}
                  className="ui-icon-button"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </SettingRow>
            ))
          )}
          <SettingsFormFoot status={t("computerSharing.smallFiles")}>
            <button
              type="button"
              disabled={folders.length >= 20}
              onClick={() => void perform(async () => {
                const folder = await bridge.chooseFolder();
                if (mounted.current && folder) {
                  setFolders((current) => (current.some((entry) => entry.path === folder.path) ? current : [...current, folder]));
                }
              })}
              className="ui-button shrink-0 gap-1.5"
            >
              <FolderPlus size={14} aria-hidden="true" />
              {t("computerSharing.chooseFolder")}
            </button>
          </SettingsFormFoot>
        </div>
      </fieldset>

      <fieldset disabled={busy || !state} className="flex flex-col gap-2 disabled:opacity-50">
        <legend className="mb-1 text-[13px] font-medium text-ink">{t("computerSharing.broader")}</legend>
        <div className="-mx-4 flex flex-col divide-y-[0.5px] divide-(--settings-edge) border-y-[0.5px] border-(--settings-edge)">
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
        <p role="alert" className="text-[12px] text-danger">
          {error || state?.error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          data-sharing-save=""
          disabled={busy || !state || (!folders.length && !terminal && !computer)}
          onClick={() => void perform(async () => {
            const next = await bridge.save(workspace.id, { folders, terminal, computer });
            if (mounted.current && next) apply(next);
            onChanged?.();
          })}
          className="ui-button ui-button-primary"
        >
          {t(state?.enabled ? "computerSharing.save" : "computerSharing.share")}
        </button>
        {state?.enabled && (
          <button
            type="button"
            data-sharing-revoke=""
            disabled={busy}
            onClick={() => void perform(async () => {
              const next = await bridge.revoke(workspace.id);
              if (mounted.current) apply(next);
              onChanged?.();
            })}
            className="ui-button !text-danger"
          >
            {t("computerSharing.stop")}
          </button>
        )}
      </div>
      {state?.enabled && <p className="text-[12px] leading-4 text-ink-secondary">{t("computerSharing.stopHint")}</p>}

      <div className="-mx-4 border-t-[0.5px] border-(--settings-edge)">
        <button
          type="button"
          aria-expanded={activityOpen}
          aria-controls={activityOpen ? activityId : undefined}
          onClick={() => setActivityOpen((open) => !open)}
          className="group flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors interaction:bg-raised/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[14px] leading-5 text-ink">{t("lending.activity.title")}</span>
            <span className="text-[13px] leading-[18px] text-pretty text-ink-secondary">
              {t("computerUse.lend.activitySubtitle", { name: workspace.name })}
            </span>
          </span>
          <span className="ms-3 flex shrink-0 items-center gap-1.5 text-[13px] leading-5 tabular-nums text-ink-secondary">
            {activity ? String(activity.length) : undefined}
            <ChevronRight
              size={14}
              aria-hidden="true"
              className={cn(
                "-me-1 text-ink-tertiary transition-transform duration-150 motion-reduce:transition-none rtl:-scale-x-100",
                activityOpen && "rotate-90",
              )}
            />
          </span>
        </button>
        {activityOpen && (
          <div id={activityId} className="border-t-[0.5px] border-(--settings-edge) px-4 py-3">
            <LendingActivityList entries={activity} showTitle={false} />
          </div>
        )}
      </div>
    </div>
  );
}
