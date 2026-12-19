import { BuiAction } from "@/beautiful";
import { FileText, Loader2, Repeat2 } from "lucide-react";
import { showBotLimit } from "@/lib/bot-limit";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Routine, RoutineRun } from "@/lib/routines";
import { scheduleLabel } from "@/lib/schedule-label";
import { latestRoutineRun, routineDateTime, routineFinished, routineHeldNote, routineNextLabel, routineRunLabel, routineRunText, routineRunTone, routineScheduleState } from "@/lib/routine-display";
import type { Bot } from "@/state/store";
import { Switch } from "../SettingsPrimitives";

export function RoutineList({ routines, runs, bots, pausedBots, heldBots, loading, error, unreadable, onOpen, onLogs, onToggle }: {
  routines: Routine[];
  runs: RoutineRun[];
  bots?: Bot[];
  /** Bots a Starter Cloud has paused: a routine on one runs nothing until it is swapped in. */
  pausedBots?: readonly string[];
  /** Bots the person paused, by themselves or with their department. */
  heldBots?: readonly string[];
  loading?: boolean;
  error?: boolean;
  /** The server cannot read its saved routines. */
  unreadable?: boolean;
  onOpen: (routine: Routine) => void;
  onLogs: (routine: Routine) => void;
  onToggle?: (routine: Routine) => void;
}) {
  const sorted = [...routines].sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity) || a.name.localeCompare(b.name));
  return <div className="space-y-3" aria-label={t("routines.list")}>
    {error && <div role="alert" className="rounded-bui-control bg-bui-red-tint p-3 text-[12px] text-bui-danger">{t("routines.loadError")}</div>}
    {unreadable && <div role="alert" className="rounded-bui-control bg-bui-red-tint p-3 text-[12px] leading-relaxed text-bui-danger" data-routines-unreadable="">{t("routines.unreadable")}</div>}
    {loading && <p role="status" className="flex items-center gap-2 p-3 text-[12px] text-bui-muted"><Loader2 size={14} className="animate-spin" />{t("routines.loading")}</p>}
    {!loading && !error && !unreadable && sorted.length === 0 && <div className="rounded-bui-card border border-dashed border-bui-line p-5 text-center text-[13px] text-bui-muted"><Repeat2 size={20} className="mx-auto mb-2 opacity-60" />{t("routines.empty")}</div>}
    {sorted.map((routine) => {
      const latest = latestRoutineRun(routine.id, runs);
      const said = latest && (latest.attention ? "attention" : latest.error ? "error" : latest.output ? "output" : null);
      const bot = bots?.find((candidate) => candidate.id === routine.botId);
      const switched = onToggle !== undefined && !routineFinished(routine);
      return <article key={routine.id} className="rounded-bui-card border border-bui-line bg-bui-surface p-3.5" aria-label={routine.name}>
        <div className="flex items-start gap-2">
          <BuiAction kind="custom" onClick={() => onOpen(routine)} className="min-w-0 flex-1 text-left hover:text-bui-link">
            <span className="block truncate text-[13px] font-semibold text-bui-ink">{routine.name}</span>
            <span className="mt-1 block text-[12px] leading-relaxed text-bui-muted">{bot && `${bot.name} · `}{scheduleLabel(routine.schedule)}</span>
          </BuiAction>
          {switched
            ? <Switch checked={routine.enabled} aria-label={t("routines.toggle", { name: routine.name })} onClick={() => onToggle(routine)} />
            : <span className={cn("shrink-0 rounded-full bg-bui-inset px-2 py-0.5 text-[10px]", routine.enabled && routine.nextRunAt != null ? "text-bui-link" : "text-bui-muted")}>{routineScheduleState(routine)}</span>}
        </div>
        {(switched || routineNextLabel(routine) !== routineScheduleState(routine)) && <div className="mt-2 text-[12px] text-bui-muted">{routineNextLabel(routine)}</div>}
        <div className="mt-1 flex items-start justify-between gap-2">
          <div className="min-w-0 text-[12px]">
            {latest ? <><span className={routineRunTone(latest)}>{t("routines.latestRun", { status: routineRunLabel(latest) })}</span><span className="block text-[11px] text-bui-muted">{routineDateTime(latest.finishedAt ?? latest.startedAt ?? latest.scheduledFor)}</span></> : <span className="text-bui-muted">{t("routines.neverRun")}</span>}
          </div>
          <BuiAction kind="inline" onClick={() => onLogs(routine)} aria-label={t("routines.logsFor", { name: routine.name })} className="flex shrink-0 items-center gap-1 rounded-bui-chip px-2 py-1 text-[11px] text-bui-muted interaction:bg-bui-hover hover:text-bui-ink"><FileText size={12} />{t("routines.logs")}</BuiAction>
        </div>
        {latest && said && <p className={cn("mt-2 line-clamp-2 whitespace-pre-wrap text-[12px] leading-relaxed", latest.error ? "text-bui-danger" : "text-bui-muted")}>{routineRunText(latest, said)}</p>}
        {!!routine.failureStreak && <p className="mt-2 text-[12px] text-bui-danger">{t("routines.failureStreak", { count: routine.failureStreak })}</p>}
        {!!routine.noStartStreak && <p className="mt-2 text-[12px] leading-relaxed text-bui-warning" data-routine-no-start="">{t("routines.noStartStreak", { count: routine.noStartStreak })}</p>}
        {routine.weekRuns && <p className="mt-2 text-[12px] text-bui-muted">{t(routine.weekRuns.total === 1 ? "routines.weekRunsOne" : "routines.weekRuns", routine.weekRuns)}</p>}
        {routine.warning && <p className="mt-2 text-[12px] leading-relaxed text-bui-warning">{routine.warning}</p>}
        {routine.enabled && pausedBots?.includes(routine.botId) && <p className="mt-2 text-[12px] leading-relaxed text-bui-warning" data-routine-bot-paused="">
          {t("routines.botPaused")}{" "}
          <BuiAction kind="link" onClick={() => showBotLimit("paused")}>{t("routines.botPausedSwap")}</BuiAction>
        </p>}
        {routine.enabled && heldBots?.includes(routine.botId) && <p className="mt-2 text-[12px] leading-relaxed text-bui-warning" data-routine-bot-held="">{t("routines.botHeld")}</p>}
        {routine.heldFor && <p className="mt-2 text-[12px] leading-relaxed text-bui-muted">{routineHeldNote(routine)}</p>}
        {!!routine.skippedRuns && <p className="mt-2 text-[12px] text-bui-muted">
          {t("routines.skippedRuns", { count: routine.skippedRuns })}
          {routine.lastSkippedAt != null && <> · {t("routines.lastSkipped", { date: routineDateTime(routine.lastSkippedAt) })}</>}
        </p>}
      </article>;
    })}
  </div>;
}
