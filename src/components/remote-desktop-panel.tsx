import { BuiAction, BuiButton, SegmentedControl } from "@/beautiful";
import { OverlayPresence } from "@/components/ModalPresence";
import { RightSidePanel, RightSidePanelHeader, useRightSidePanelEscape } from "./RightSidePanel";
import { boatCapableEngine } from "@/lib/remote-desktop";
import { useEffect, useRef, useState } from "react";
import { CalendarClock, CalendarDays, Globe, ImageOff, Loader2, Monitor, Plus } from "lucide-react";

import { cn } from "@/lib/cn";
import { useCaptionChrome } from "@/components/DesktopCapabilities";
import { usePageVisible } from "@/lib/page-visible";
import { isRemoteScreenshotContention, localVmScreenshotSource, remoteScreenshotSource } from "@/lib/remote-desktop";
import type { Routine } from "@/lib/routines";
import { dayName, scheduleLabel } from "@/lib/schedule-label";
import { intlLocale, t } from "@/lib/i18n";
import { api, ApiError, useStore, type Bot } from "@/state/store";
import { releaseComputerPanelFocus, takeComputerPanelBrowserView, useComputerPanelEntry } from "@/lib/computer-panel-focus";
import { RoutineEditor } from "./RoutinesPage";
import { BrowserPanel, type BrowserSignIn } from "./BrowserPanel";
import { SignInBanner } from "./SignInBanner";
import { openProviderDesktop } from "./computer-takeover";
import { LocalizedPanelError, panelErrorText } from "@/lib/computer-messages";

function viewerAddress(raw: unknown): string {
  if (typeof raw !== "string" || !raw) throw new Error(t("remoteDesktop.noLink"));
  if (raw.startsWith("/vps-viewer/")) return new URL(raw, window.location.origin).toString();
  return raw;
}

function routineScheduleLabel(routine: Routine) {
  if (routine.schedule.type === "cron" || routine.schedule.type === "limit_reset") return scheduleLabel(routine.schedule);
  if (routine.schedule.type === "once") {
    return new Date(routine.schedule.at).toLocaleString(intlLocale(), {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }
  if (routine.schedule.type === "interval") {
    const cadence = routine.schedule.everyMinutes % 60 === 0
      ? t("routines.interval.hours", { hours: routine.schedule.everyMinutes / 60 })
      : t("routines.interval.minutes", { minutes: routine.schedule.everyMinutes });
    return t("remoteDesktop.startingAt", { cadence, date: new Date(routine.schedule.anchorAt).toLocaleString(intlLocale(), {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }) });
  }
  const days = routine.schedule.weekdays;
  const cadence =
    days.length === 7
      ? t("routines.repeat.daily")
      : days.join(",") === "1,2,3,4,5"
        ? t("routines.repeat.weekdays")
        : days.map(dayName).join(", ");
  const [hour, minute] = routine.schedule.time.split(":").map(Number);
  return `${cadence} · ${new Date(2000, 0, 1, hour, minute).toLocaleTimeString(intlLocale(), { hour: "numeric", minute: "2-digit" })}`;
}

function nextRunLabel(at: number | null) {
  if (at == null) return t("routines.pausedSchedule");
  const date = new Date(at);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return `${sameDay ? t("routines.today") : date.toLocaleDateString(intlLocale(), { month: "short", day: "numeric" })}, ${date.toLocaleTimeString(intlLocale(), { hour: "numeric", minute: "2-digit" })}`;
}

export function RemoteDesktopPanel({ bot, closing = false }: { bot: Bot; closing?: boolean }) {
  const { state, dispatch } = useStore();
  const { dragProps } = useCaptionChrome();
  const panelRef = useComputerPanelEntry(bot.id);
  const closePanel = () => {
    releaseComputerPanelFocus(panelRef.current, bot.id);
    dispatch({ type: "toggleComputer", open: false });
  };
  useRightSidePanelEscape("computer", !closing, closePanel);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [frame, setFrame] = useState<string | null>(null);
  const [previewPending, setPreviewPending] = useState(true);
  const [previewUnavailable, setPreviewUnavailable] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const pageVisible = usePageVisible();
  const previewBusy = useRef(bot.busy);
  useEffect(() => { previewBusy.current = bot.busy; }, [bot.busy]);
  const [creatingRoutine, setCreatingRoutine] = useState(false);
  // The host runs this bot on its Local VM: preview, control and viewer all go to that desktop, not the cloud computer.
  const localVm = bot.computer === "vm";
  const [view, setView] = useState<"desktop" | "browser">(() => takeComputerPanelBrowserView(bot.id) ? "browser" : "desktop");
  const [signIn, setSignIn] = useState<BrowserSignIn>();
  const help = state.computerControl[bot.id]?.help ?? null;
  const asker = help ? state.bots.find((candidate) => candidate.id === help.botId)?.name ?? bot.name : bot.name;
  const requestedSignIn = state.signInFocus?.botId === bot.id ? state.signInFocus : undefined;
  useEffect(() => {
    if (!requestedSignIn || requestedSignIn.consumed) return;
    setView(requestedSignIn.place === "browser" ? "browser" : "desktop");
    if (requestedSignIn.place === "browser") setSignIn({ url: requestedSignIn.url, site: requestedSignIn.site, nonce: requestedSignIn.requestId });
    dispatch({ type: "signInFocusConsumed", requestId: requestedSignIn.requestId });
  }, [dispatch, requestedSignIn]);
  const botRoutines = state.routines
    .filter((routine) => routine.botId === bot.id)
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity));
  const activeRoutineRun = state.routineRuns.find(
    (run) => run.botId === bot.id && ["queued", "running", "waiting"].includes(run.status),
  );
  const cloudRoutineReady = Boolean(
    state.config?.box.configured &&
      boatCapableEngine(state.instances, bot.modelSelection.instanceId)?.snapshot.state === "available",
  );

  useEffect(() => {
    setFrame(null);
    setPreviewPending(true);
    setPreviewUnavailable(false);
  }, [bot.id, localVm]);

  useEffect(() => {
    const viewer = window.ogb?.desktopViewer;
    if (!viewer) return;
    let alive = true;
    void viewer.currentState().then((state) => {
      if (alive) setViewerOpen(state.open && state.contextId === bot.id);
    }).catch(() => {});
    const dispose = viewer.onState((state) => {
      if (state.contextId === bot.id || !state.open) setViewerOpen(state.open && state.contextId === bot.id);
    });
    return () => {
      alive = false;
      dispose();
    };
  }, [bot.id]);

  useEffect(() => {
    if (view !== "desktop" || !pageVisible || viewerOpen || pending) return;
    const controller = new AbortController();
    let requestRunning = false;
    let lastAttemptAt = -Infinity;
    let retryDelay: number | null = null;
    let contentionSince: number | null = null;
    const shoot = async () => {
      if (requestRunning || controller.signal.aborted) return;
      if (Date.now() - lastAttemptAt < (retryDelay ?? (previewBusy.current ? 4000 : 30_000))) return;
      requestRunning = true;
      retryDelay = null;
      try {
        const shot = await api(`/api/bots/${bot.id}/${localVm ? "local-computer" : "computer"}/screenshot`, {
          method: "POST",
          body: "{}",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]),
        });
        const source = localVm ? localVmScreenshotSource(shot) : remoteScreenshotSource(shot);
        if (!controller.signal.aborted && source) {
          setFrame(source);
          setPreviewUnavailable(false);
          contentionSince = null;
        } else if (!controller.signal.aborted) {
          setPreviewUnavailable(true);
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          if (cause instanceof ApiError && isRemoteScreenshotContention(cause)) {
            retryDelay = 1000;
            contentionSince ??= Date.now();
            const prolonged = Date.now() - contentionSince >= 10_000;
            setPreviewUnavailable(prolonged);
            setPreviewPending(!prolonged);
          } else {
            contentionSince = null;
            setPreviewUnavailable(true);
          }
        }
      } finally {
        if (!controller.signal.aborted && retryDelay === null) setPreviewPending(false);
        requestRunning = false;
        lastAttemptAt = Date.now();
      }
    };
    void shoot();
    const timer = window.setInterval(shoot, 1000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [bot.id, localVm, pageVisible, viewerOpen, pending, view]);

  const open = async () => {
    setPending(true);
    setError(null);
    // Set when another view holds the Local VM: this attempt opened nothing, so it must not close that view's viewer.
    let heldElsewhere = false;
    try {
      if (!window.ogb?.desktopViewer) throw new Error(t("remoteDesktop.viewerUnavailable"));
      // A take with no target holds the desktop the host runs this bot on, its Local VM included, as a phone's does.
      const target = !localVm && bot.cloudBackend === "vps" ? `vps/${bot.id}` : undefined;
      await openProviderDesktop({
        botId: bot.id, title: t("computer.viewerTitle", { name: bot.name }), current: () => true,
        request: (action, controlLeaseId) => api(`/api/bots/${bot.id}/computer/control`, {
          method: "POST", body: JSON.stringify({ action, controlLeaseId, ...(target ? { target } : {}) }),
        }),
        join: async (signal, controlLeaseId) => {
          // The host binds a Local VM viewer to the lease holding it; a hold another view owns can't be joined from here.
          let path = "computer/join";
          if (localVm) {
            if (!controlLeaseId) {
              heldElsewhere = true;
              throw new LocalizedPanelError("vm.workspace.alreadyControlled");
            }
            path = `local-computer/join?${new URLSearchParams({ controlLeaseId })}`;
          }
          return { joinUrl: viewerAddress((await api(`/api/bots/${bot.id}/${path}`, { method: "POST", body: "{}", signal })).joinUrl) };
        },
      });
    } catch (cause) {
      if (!heldElsewhere) {
        await api(`/api/bots/${bot.id}/computer/viewer-close`, {
          method: "POST",
          body: "{}",
        }).catch(() => {});
      }
      setError(panelErrorText(cause instanceof Error ? cause : String(cause)));
    } finally {
      setPending(false);
    }
  };

  return (
    <RightSidePanel className="z-20 [--side-panel-width:400px] max-md:absolute max-md:inset-0 max-md:z-40 max-md:w-full!"
      ref={panelRef} data-computer-panel data-right-side-panel="computer" data-side-panel-motion={closing ? "out" : "in"} inert={closing} aria-hidden={closing || undefined}>
      <RightSidePanelHeader {...dragProps} label={t("remoteDesktop.close")} onClose={closePanel}>
        <div className="min-w-0 flex-1 truncate">
          <div className="truncate text-[14px] font-medium text-bui-ink">{t("remoteDesktop.title", { name: bot.name })}</div>
          <div className="mt-0.5 text-[11px] text-bui-muted">
            {t(localVm ? "vm.dest.vm" : bot.cloudBackend === "vps" ? "botAccess.cloud.selfHostedVps" : "remoteDesktop.cloudDesktop")}
          </div>
        </div>
      </RightSidePanelHeader>
      <SegmentedControl
        className="mx-4 my-3" label={t("computer.tabsAria")} value={view}
        onChange={setView} options={[
          { value: "desktop", label: <><Monitor size={14} aria-hidden />{t("remoteDesktop.desktop")}</> },
          { value: "browser", label: <><Globe size={14} aria-hidden />{t("place.browser")}</> },
        ]}
      />

      {view === "browser" ? (
        <div className="flex min-h-0 flex-1 flex-col px-4 pb-4 pt-1">
          {help?.place === "browser" && <div className="-mt-2 mb-3"><SignInBanner help={help} askerName={asker} onError={setError} /></div>}
          <BrowserPanel bot={bot} signIn={signIn} />
          {error && <div role="alert" className="mt-2 rounded-bui-control border border-bui-red/30 bg-bui-red-tint px-3 py-2 text-[12px] text-bui-danger">{error}</div>}
          <p className="mt-2 text-[11px] leading-relaxed text-bui-muted">
            {t("remoteDesktop.browserHint")}
          </p>
        </div>
      ) : (
      <div className="flex flex-1 flex-col items-center gap-3 overflow-y-auto px-4 pb-5 pt-1 text-center">
        {help && help.place !== "browser" && <div className="-mt-3 w-full"><SignInBanner help={help} askerName={asker} onError={setError} /></div>}
        <BuiAction kind="custom"
          onClick={() => void open()}
          disabled={pending || !frame}
          className={cn(frame ? "aspect-video" : "min-h-28", "group relative flex w-full shrink-0 items-center justify-center overflow-hidden rounded-bui-card border border-bui-line bg-bui-inset disabled:cursor-default disabled:opacity-100")}
          aria-label={frame ? t("computer.openLiveDesktopAria", { name: bot.name }) : t("remoteDesktop.previewUnavailableLabel")}
        >
          {frame ? (
            <img src={frame} alt={t("remoteDesktop.previewAlt", { name: bot.name })} className="h-full w-full object-contain" />
          ) : previewPending ? (
            <Loader2 size={22} className="animate-spin text-bui-muted" />
          ) : (
            <div className="flex flex-col items-center gap-2 text-bui-muted">
              <ImageOff size={24} />
              <span className="text-[11px]">{t(previewUnavailable ? "remoteDesktop.previewUnavailable" : "remoteDesktop.previewWaiting")}</span>
            </div>
          )}
          {frame && (
            <span className="absolute inset-x-0 bottom-0 bg-bui-media/75 py-2 text-[11px] font-medium text-bui-paper opacity-0 transition-opacity touch:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100">
              {t("computer.openLiveDesktop")}
            </span>
          )}
        </BuiAction>
        <div>
          <div className="text-[14px] font-medium text-bui-ink">{t("remoteDesktop.openLive")}</div>
          <p className="mt-2 text-[12px] leading-relaxed text-bui-muted">
            {t("remoteDesktop.relayHint")}
          </p>
        </div>
        <BuiButton variant="primary" block
          onClick={() => void open()}
          disabled={pending}
        >
          {pending ? <Loader2 size={15} className="animate-spin" /> : <Monitor size={15} />}
          {t(pending ? "settings.updates.opening" : "computer.takeControl")}
        </BuiButton>
        {error && (
          <div role="alert" className="w-full rounded-bui-control border border-bui-red/30 bg-bui-red-tint px-3 py-2 text-left text-[12px] text-bui-danger">
            {error}
          </div>
        )}
        <p className="text-[11px] leading-relaxed text-bui-muted">
          {t("remoteDesktop.accessHint")}
        </p>

        <div className="w-full rounded-bui-card bg-bui-surface p-3 text-start shadow-bui-card">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[15px] font-medium text-bui-ink">
              <CalendarClock size={16} className="text-bui-link" />
              {t("computer.routines.title")}
            </div>
            {botRoutines.length > 0 && (
              <span className="rounded-full bg-bui-canvas px-2 py-0.5 text-[10px] font-medium text-bui-muted">
                {botRoutines.length}
              </span>
            )}
          </div>
          {activeRoutineRun && (
            <BuiAction kind="row"
              onClick={() => dispatch({ type: "showRoutines" })}
              className="mt-3 bg-bui-tint text-bui-link"
            >
              <Loader2 size={13} className={activeRoutineRun.status === "queued" ? "" : "animate-spin"} />
              <span className="min-w-0 flex-1 truncate">
                {activeRoutineRun.routineName} · {t(activeRoutineRun.status === "waiting" ? "computer.routines.needsYou" : activeRoutineRun.status === "queued" ? "computer.runStatus.queued" : "computer.runStatus.running")}
              </span>
            </BuiAction>
          )}
          {botRoutines.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {botRoutines.slice(0, 3).map((routine) => (
                <BuiAction kind="row"
                  key={routine.id}
                  onClick={() => dispatch({ type: "showRoutines" })}
                  className="py-2"
                >
                  <span className={cn("size-1.5 shrink-0 rounded-full", routine.enabled ? "bg-bui-green" : "bg-bui-muted/40")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-bui-ink">{routine.name}</span>
                    <span className="block truncate text-[11px] text-bui-muted">
                      {routineScheduleLabel(routine)}{routine.runOn === "cloud" ? ` · ${t("remoteDesktop.runsOnVm")}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-[10px] text-bui-muted">{nextRunLabel(routine.nextRunAt)}</span>
                </BuiAction>
              ))}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <BuiButton variant="primary" size="sm"
              onClick={() => setCreatingRoutine(true)}
              className="flex-1"
            >
              <Plus size={14} />
              {t("computer.routines.create")}
            </BuiButton>
            <BuiButton size="sm"
              onClick={() => dispatch({ type: "showRoutines" })}
              title={t("computer.routines.openTitle")}
            >
              <CalendarDays size={14} />
              {t("computer.routines.schedules")}
            </BuiButton>
          </div>
        </div>
      </div>
      )}
      <OverlayPresence>{creatingRoutine && (
        <RoutineEditor
          bots={[bot]}
          lockedBotId={bot.id}
          defaultRunOn={cloudRoutineReady ? "cloud" : "maus"}
          onClose={() => setCreatingRoutine(false)}
        />
      )}</OverlayPresence>
    </RightSidePanel>
  );
}
