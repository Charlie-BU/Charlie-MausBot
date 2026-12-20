import { BuiButton, IconLoader } from "@/beautiful";
import { useRef, useState, type ReactNode } from "react";
import {
  CheckCircle2,
  CircleAlert,
  Cloud,
  ExternalLink,
  FileText,
  Laptop,
  Pause,
  Play,
  Trash2,
  UsersRound,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { BotAvatar } from "@/components/Avatar";
import { CronSchedulePreview } from "@/components/routines/CronScheduleFields";
import { partlyDone, routineRunLabel, routineRunsOn, routineRunText, routineRunTime, routineScheduleState } from "@/lib/routine-display";
import { useShowThreads } from "@/lib/thread-preferences";
import { intlLocale, t } from "@/lib/i18n";
import { requestRoutineDeletion } from "../automations/actions";
import { useConfirmation } from "@/components/useConfirmation";
import { cn } from "@/lib/cn";
import { durationLabel, niceDate, niceTime, scheduleLabel } from "@/lib/schedule-label";
import { isRoutineProblemRun, type RoutineRun, ROUTINE_GOAL_RUN_LIMIT_MINUTES, ROUTINE_RUN_LIMIT_MINUTES } from "@/lib/routines";
import { api, openBotThread, openThread, useStore, type Bot } from "@/state/store";
import { statusState } from "./CalendarEventCard";
import { AttachmentChips } from "./AttachmentChips";
import type { CalendarEventItem } from "../RoutineCalendarPage";

export function EventDetails({
  item,
  bots,
  onClose,
  onEdit,
  onCallChanged,
  onOpenRoom,
  onOpenRun,
}: {
  item: CalendarEventItem;
  bots: Bot[];
  onClose: () => void;
  onEdit: () => void;
  onCallChanged: (id: string | null) => void;
  onOpenRoom: (id: string) => void;
  onOpenRun?: (run: RoutineRun) => void;
}) {
  const { state, dispatch } = useStore();

  const showThreads = useShowThreads();
  const [working, setWorking] = useState(false);
  const runNowPending = useRef(false);
  const [starting, setStarting] = useState(false);
  const [submittedRun, setSubmittedRun] = useState<RoutineRun | null | undefined>(undefined);
  const [error, setError] = useState("");
  const isCall = item.kind === "call";
  const routine = item.kind === "routine" ? item.routine : null;
  const run = submittedRun === undefined
    ? item.kind === "routine" ? item.run : null
    : submittedRun && (state.routineRuns.find((candidate) => candidate.id === submittedRun.id) ?? submittedRun);
  const call = item.kind === "call" ? item.call : null;
  const isRoomGoal = !isCall && (run?.target ?? routine?.target) === "room-goal";
  const goalGroupId = isRoomGoal ? (run ? run.groupId : routine?.groupId) : undefined;
  const goalGroup = state.groups.find((group) => group.id === goalGroupId);
  const executionThreadId = run?.executionThreadId ?? run?.threadId;
  const botIds = call?.botIds ?? [run?.botId ?? routine?.botId ?? ""];
  const invited = botIds.flatMap((id) => bots.find((bot) => bot.id === id) ?? []);
  const primary = invited[0];
  const executionOwner = isRoomGoal && goalGroupId ? goalGroup : primary;
  const canOpenExecution = Boolean(executionThreadId && (executionOwner?.threadId === executionThreadId || executionOwner?.tasks?.some((task) => task.threadId === executionThreadId)));
  const resultsThreadId = run ? run.resultsThreadId ?? run.sourceThreadId : routine?.resultsThreadId;
  const openResultsId = resultsThreadId ?? (!run && routine?.target === "bot" ? primary?.mainThreadId : undefined);
  const canOpenResults = openResultsId && [...state.bots, ...state.groups].some((owner) => owner.threadId === openResultsId || owner.tasks?.some((task) => task.threadId === openResultsId));
  const title = call?.name ?? run?.routineName ?? routine?.name ?? "Routine";
  const description = call?.description ?? run?.prompt ?? routine?.prompt ?? "";
  const attachments = call?.attachments ?? run?.attachments ?? routine?.attachments ?? [];
  const roomId = call?.botIds.length === 1 ? primary?.id : undefined;
  const safetyLimit = run ? run.timeoutMinutes : routine?.timeoutMinutes;

  const openRunTask = () => {
    if (!executionThreadId) return;
    if (isRoomGoal && goalGroupId) {
      dispatch({ type: "switchGroupTask", groupId: goalGroupId, threadId: executionThreadId });
      onOpenRoom(goalGroupId);
    } else if (primary) {
      openBotThread(dispatch, primary, executionThreadId, showThreads);
    }
    onClose();
  };

  const invoke = async (path: string, method = "POST", body?: unknown) => {
    setWorking(true);
    setError("");
    try {
      const response = await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      if (response.routine) dispatch({ type: "routinePatched", routine: response.routine });
      if (response.run) dispatch({ type: "routineRunPatched", run: response.run });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setWorking(false);
    }
  };

  const runRoutineNow = () => {
    if (!routine || working || runNowPending.current) return;
    runNowPending.current = true;
    setStarting(true);
    setSubmittedRun(null);
    setWorking(true);
    setError("");
    // Stays pending through the store's settings flush and the POST, so a double-click cannot create two runs.
    dispatch({
      type: "runRoutine",
      routineId: routine.id,
      // Prefer later SSE records over this response, which may already be stale.
      onStarted: setSubmittedRun,
      onError: (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
      onSettled: () => {
        runNowPending.current = false;
        setStarting(false);
        setWorking(false);
      },
    });
  };

  const joinRoom = async () => {
    if (!call) return;
    setWorking(true);
    setError("");
    try {
      const { group: created } = await api(`/api/calendar-calls/${call.id}/room`, { method: "POST" });
      dispatch({ type: "groupPatched", group: created });
      onOpenRoom(created.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setWorking(false);
    }
  };

  const { ask, confirmation } = useConfirmation();
  const deleteEvent = async () => {
    if (!await ask({ title: t("routines.delete"), body: t("routines.event.deleteConfirm", { title }), confirmLabel: t("routines.delete") })) return;
    setWorking(true);
    setError("");
    try {
      if (call) {
        await api(`/api/calendar-calls/${call.id}`, { method: "DELETE" });
        onCallChanged(call.id);
      } else if (routine) {
        await requestRoutineDeletion(dispatch, routine.id);
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setWorking(false);
    }
  };

  const routineId = routine?.id ?? run?.routineId;
  const recentRuns = routineId
    ? state.routineRuns.filter((candidate) => candidate.routineId === routineId)
      .sort((left, right) => routineRunTime(right) - routineRunTime(left))
      .slice(0, 3)
    : [];
  const runOn = run?.runOn ?? routine?.runOn;
  const runsOn = routineRunsOn({ roomGoal: isRoomGoal, runOn, computer: primary?.computer, cloudHome: state.config?.cloudHome === true });
  const resultsOwner = resultsThreadId
    ? [...state.bots, ...state.groups].find((owner) => owner.threadId === resultsThreadId || owner.tasks?.some((task) => task.threadId === resultsThreadId))
    : undefined;
  const resultsTitle = !resultsThreadId
    ? t("routines.results.main")
    : resultsOwner?.tasks?.find((task) => task.threadId === resultsThreadId)?.title ?? resultsOwner?.name ?? t("routines.results.missing");

  return (
    <aside aria-label={t("routines.drawer.label")} className="flex h-full w-[min(310px,100vw)] shrink-0 flex-col border-l border-bui-line bg-bui-surface">
      <div className="flex items-start gap-3 border-b border-bui-line px-4 py-3.5">
        {isCall
          ? <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-bui-tint text-bui-link"><Video size={16} /></span>
          : isRoomGoal
            ? <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-bui-tint text-bui-link"><UsersRound size={16} /></span>
            : primary && <BotAvatar bot={primary} state={run ? statusState(run.status) : routine?.enabled === false ? "sleeping" : "idle"} size={36} animated={false} />}
        <div className="min-w-0 flex-1">
          <div className="break-words text-[15px] font-semibold leading-snug text-bui-ink">{title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {routine && <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-medium", routine.enabled ? "bg-bui-green-tint text-bui-success" : "bg-bui-inset text-bui-muted")}>{routineScheduleState(routine)}</span>}
            <span className="text-[12px] text-bui-muted">{niceDate(item.at)} · {niceTime(item.at)}{isCall ? ` – ${niceTime(item.at + item.durationMinutes * 60_000)}` : ""}</span>
          </div>
        </div>
        <BuiButton variant="ghost" size="sm" onClick={onClose} aria-label={t("routines.drawer.close")} icon={<X size={16} />} />
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {run && <div role="status" aria-live="polite" className="rounded-bui-card border border-bui-line bg-bui-inset p-3"><div className="flex items-center gap-2 text-[12px] font-medium text-bui-ink">{run.status === "running" && <IconLoader size={13} className="text-bui-link" />}{routineRunLabel(run)}</div>{run.output && <div className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-[12px] leading-relaxed text-bui-muted">{routineRunText(run, "output")}</div>}{run.error && <div className={cn("mt-2 text-[12px]", partlyDone(run) ? "text-bui-warning" : "text-bui-danger")}>{routineRunText(run, "error")}</div>}</div>}
        {run?.attention && <div className="flex items-start gap-2 rounded-bui-card border border-bui-orange/30 bg-bui-orange-tint px-3 py-2.5 text-bui-warning"><CircleAlert size={15} className="mt-0.5 shrink-0" /><div className="min-w-0 whitespace-pre-wrap text-[12px] leading-relaxed">{routineRunText(run, "attention")}</div></div>}
        {run?.status === "waiting" && !run.attention && <div className="rounded-bui-card border border-bui-orange/30 bg-bui-orange-tint px-3 py-2.5 text-[12px] text-bui-warning">{t("routines.drawer.runWaiting")}</div>}

        <DrawerField label={isCall ? t("routines.drawer.guests") : isRoomGoal ? t("routines.drawer.lead") : t("routines.drawer.bot")}>
          <div className="flex flex-wrap gap-1.5">
            {invited.map((bot) => <div key={bot.id} className="flex items-center gap-1.5 rounded-full border border-bui-line bg-bui-inset py-0.5 pl-0.5 pr-2.5"><BotAvatar bot={bot} state="idle" size={22} animated={false} /><span className="text-[12px] text-bui-ink">{bot.name}</span></div>)}
            {invited.length === 0 && <span className="text-[13px] text-bui-muted">{t("routines.unavailableBot")}</span>}
          </div>
        </DrawerField>
        {isRoomGoal && goalGroupId && <DrawerField label={t("routines.drawer.group")}><div className="text-[13px] text-bui-ink">{goalGroup?.name ?? t("routines.drawer.groupUnavailable")}</div></DrawerField>}
        {(routine || call) && (
          <DrawerField label={t("routines.drawer.schedule")}>
            <div className="text-[13px] text-bui-ink">{scheduleLabel((routine ?? call)!.schedule)}</div>
            {routine?.schedule.type === "cron" && <div className="mt-2"><CronSchedulePreview schedule={routine.schedule} paused={!routine.enabled} /></div>}
          </DrawerField>
        )}
        {description && <DrawerField label={isCall ? t("routines.drawer.agenda") : t("routines.drawer.what")}><div className="whitespace-pre-wrap text-[13px] leading-relaxed text-bui-ink">{description}</div></DrawerField>}
        {!isCall && (
          <DrawerField label={t("routines.drawer.runsOn")}>
            <div className="flex items-start gap-2 text-[13px] text-bui-ink">{runOn === "cloud" ? <Cloud size={14} className="mt-0.5 shrink-0 text-bui-muted" /> : <Laptop size={14} className="mt-0.5 shrink-0 text-bui-muted" />}<span>{runsOn.label}</span></div>
            <div className="mt-0.5 text-[12px] leading-relaxed text-bui-muted">{runsOn.hint}</div>
          </DrawerField>
        )}
        {!isCall && !isRoomGoal && <DrawerField label={t("routines.results.label")}><div className="text-[13px] text-bui-ink">{resultsTitle}</div></DrawerField>}
        {attachments.length > 0 && <DrawerField label={t("routines.drawer.attachments")}><AttachmentChips attachments={attachments} />{call && <div className="mt-1.5 text-[12px] leading-relaxed text-bui-muted">{t(call.botIds.length > 1 ? "routines.drawer.callSharedHelp" : "routines.drawer.callKeptHelp")}</div>}</DrawerField>}
        {!isCall && <DrawerField label={t("routines.drawer.runLimit")}><div className="text-[13px] text-bui-ink">{safetyLimit == null ? t("routines.drawer.noTimeLimit", { duration: durationLabel(isRoomGoal ? ROUTINE_GOAL_RUN_LIMIT_MINUTES : ROUTINE_RUN_LIMIT_MINUTES) }) : t("routines.drawer.stopsAfter", { duration: durationLabel(safetyLimit) })}</div></DrawerField>}
        {!isCall && (
          <DrawerField label={t("routines.logs")} action={routine && <BuiButton variant="link" onClick={() => { dispatch({ type: "showRoutines", section: "logs", routineId: routine.id, botId: routine.botId }); onClose(); }}><FileText size={11} />{t("routines.drawer.allRuns")}</BuiButton>}>
            {recentRuns.length === 0
              ? <div className="text-[12px] text-bui-muted">{t("routines.drawer.noRuns")}</div>
              : <div className="space-y-1">{recentRuns.map((recent) => <RecentRunRow key={recent.id} run={recent} current={recent.id === run?.id} onOpen={() => onOpenRun?.(recent)} />)}</div>}
          </DrawerField>
        )}
        {error && <div role="alert" className="rounded-bui-control bg-bui-red-tint px-3 py-2 text-[12px] text-bui-danger">{error}</div>}
      </div>

      <div className="space-y-2 border-t border-bui-line px-4 py-3">
        {routine && (
          <div className="flex items-center gap-2">
            <BuiButton icon={<Play size={13} />} loading={Boolean(starting)} size="sm" onClick={runRoutineNow} disabled={working} className="flex-1">{starting ? t("routines.starting") : t("routines.runNow")}</BuiButton>
            <BuiButton size="sm" disabled={working} onClick={() => void invoke(`/api/routines/${routine.id}`, "PATCH", { enabled: !routine.enabled })} title={t(routine.enabled ? "routines.drawer.pauseRoutine" : "routines.drawer.resumeRoutine")} className="flex-1">{routine.enabled ? <Pause size={13} /> : <Play size={13} />}{routine.enabled ? t("routines.pause") : t("routines.resume")}</BuiButton>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1">
          {roomId && <BuiButton size="sm" onClick={() => onOpenRoom(roomId)}><ExternalLink size={13} />{t("routines.drawer.joinGroup")}</BuiButton>}
          {call && call.botIds.length > 1 && <BuiButton size="sm" onClick={joinRoom} disabled={working}><ExternalLink size={13} />{t("routines.drawer.joinGroup")}</BuiButton>}
          {isRoomGoal && goalGroup && !executionThreadId && <BuiButton size="sm" onClick={() => { onOpenRoom(goalGroup.id); onClose(); }}><ExternalLink size={13} />{t("routines.drawer.openGroup")}</BuiButton>}
          {canOpenExecution && <BuiButton size="sm" onClick={openRunTask}><ExternalLink size={13} />{t(isRoomGoal && goalGroupId ? "routines.drawer.openGroupThread" : "routines.drawer.openThread")}</BuiButton>}
          {canOpenResults && openResultsId && <BuiButton size="sm" onClick={() => { openThread(dispatch, { botId: botIds[0], threadId: openResultsId }, state, showThreads); onClose(); }}><ExternalLink size={13} />{t("routines.results.open")}</BuiButton>}
          {run && ["queued", "running", "waiting"].includes(run.status) && <BuiButton size="sm" onClick={() => void invoke(`/api/routine-runs/${run.id}/cancel`)} disabled={working}><X size={13} />{t("routines.drawer.cancelRun")}</BuiButton>}
          <div className="ml-auto flex items-center gap-1">
            {(routine || call) && <BuiButton variant="ghost" size="sm" disabled={working} onClick={onEdit}>{t("routines.edit")}</BuiButton>}
            {(routine || call) && <BuiButton variant="ghost" size="sm" disabled={working} onClick={() => void deleteEvent()} className="hover:text-bui-danger" data-bui-hint={t("routines.delete")} aria-label={t("routines.delete")} icon={<Trash2 size={14} />} />}
          </div>
        </div>
      </div>
      {confirmation}
    </aside>
  );
}

function DrawerField({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-semibold uppercase tracking-wider text-bui-muted">{label}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function runDurationLabel(run: RoutineRun): string | null {
  if (run.startedAt == null || run.finishedAt == null || run.finishedAt < run.startedAt) return null;
  const seconds = Math.round((run.finishedAt - run.startedAt) / 1_000);
  if (seconds < 60) return `${seconds}s`;
  return durationLabel(Math.round(seconds / 60));
}

function RecentRunRow({ run, current, onOpen }: { run: RoutineRun; current: boolean; onOpen: () => void }) {
  const at = run.startedAt ?? run.scheduledFor;
  const duration = runDurationLabel(run);
  const ok = run.status === "completed" && (!run.goalStatus || run.goalStatus === "completed");
  const problem = isRoutineProblemRun(run) || run.goalStatus === "failed" || run.goalStatus === "blocked";
  const active = ["queued", "running", "waiting"].includes(run.status);
  return (
    <BuiButton data-glide-row="" variant="ghost"
      onClick={onOpen}
      aria-label={t("routines.openRun", { name: run.routineName, status: routineRunLabel(run) })}
      aria-current={current || undefined}
      className={cn("bui-menu-item", "flex w-full items-center gap-2 rounded-bui-control px-2 py-1.5 text-left interaction:bg-bui-hover", current && "bg-bui-canvas")}
    >
      {ok
        ? <CheckCircle2 size={14} className="shrink-0 text-bui-success" aria-hidden="true" />
        : problem
          ? partlyDone(run) ? <CircleAlert size={14} className="shrink-0 text-bui-warning" aria-hidden="true" /> : <XCircle size={14} className="shrink-0 text-bui-danger" aria-hidden="true" />
          : active
            ? <IconLoader size={14} className="shrink-0 text-bui-link" aria-hidden="true" />
            : <CircleAlert size={14} className="shrink-0 text-bui-muted" aria-hidden="true" />}
      <span className="min-w-0 flex-1 truncate text-[12px] text-bui-ink">{new Date(at).toLocaleDateString(intlLocale(), { month: "short", day: "numeric" })}</span>
      <span className="shrink-0 text-[12px] tabular-nums text-bui-muted">{niceTime(at)}{duration ? ` · ${duration}` : ""}</span>
    </BuiButton>
  );
}
