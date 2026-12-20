import { BuiAlert, BuiBadge, BuiButton, BuiCard, BuiEmpty, BuiListRow, BuiSpin, BuiSwitch, GlideMenu } from "@/beautiful";
import { CalendarClock, ChevronRight, FileText } from "lucide-react";
import { showBotLimit } from "@/lib/bot-limit";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Routine, RoutineRun } from "@/lib/routines";
import { scheduleLabel } from "@/lib/schedule-label";
import { latestRoutineRun, routineDateTime, routineFinished, routineHeldNote, routineNextLabel, routineRunLabel, routineRunText, routineRunTone, routineScheduleState } from "@/lib/routine-display";
import type { Bot } from "@/state/store";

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
    {error && <BuiAlert type="error" content={t("routines.loadError")} />}
    {unreadable && <BuiAlert type="error" content={<span data-routines-unreadable="">{t("routines.unreadable")}</span>} />}
    {loading && <BuiSpin label={t("routines.loading")} className="w-full" />}
    {!loading && !error && !unreadable && sorted.length === 0 && <BuiEmpty description={t("routines.empty")} />}
    {sorted.length > 0 && <BuiCard bodyStyle={{ padding: 0 }}>
      <GlideMenu className="[&>article+article]:border-t [&>article]:border-bui-line">
        {sorted.map((routine) => {
          const latest = latestRoutineRun(routine.id, runs);
          const said = latest && (latest.attention ? "attention" : latest.error ? "error" : latest.output ? "output" : null);
          const bot = bots?.find((candidate) => candidate.id === routine.botId);
          const switched = onToggle !== undefined && !routineFinished(routine);
          const next = routineNextLabel(routine);
          const state = routineScheduleState(routine);
          return <article key={routine.id} className="px-1.5 py-2" aria-label={routine.name}>
            <div className="flex items-center gap-2 pe-2.5">
              <BuiListRow className="flex-1" onClick={() => onOpen(routine)}
                title={<span className="line-clamp-2 font-semibold">{routine.name}</span>}
                tooltip={routine.name}
                description={<>
                  <span className="block">{bot && `${bot.name} · `}{scheduleLabel(routine.schedule)}</span>
                  {(switched || next !== state) && <span className={cn("mt-1 flex items-center gap-1.5", routine.enabled && "text-bui-ink")}><CalendarClock size={13} className="shrink-0" aria-hidden />{next}</span>}
                </>}
                trailing={<ChevronRight size={15} className="text-bui-muted rtl:-scale-x-100" aria-hidden />}
              />
              {switched
                ? <BuiSwitch checked={routine.enabled} aria-label={t("routines.toggle", { name: routine.name })} onChange={() => onToggle(routine)} />
                : <BuiBadge tone={routine.enabled && routine.nextRunAt != null ? "blue" : "neutral"}>{state}</BuiBadge>}
            </div>
            <div className="px-2.5 pb-1 text-[12px] text-bui-muted [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                {latest ? <span><span className={routineRunTone(latest)}>{t("routines.latestRun", { status: routineRunLabel(latest) })}</span>{" · "}{routineDateTime(latest.finishedAt ?? latest.startedAt ?? latest.scheduledFor)}</span> : <span>{t("routines.neverRun")}</span>}
                <BuiButton size="xs" variant="ghost" onClick={() => onLogs(routine)} aria-label={t("routines.logsFor", { name: routine.name })}><FileText size={13} />{t("routines.logs")}</BuiButton>
              </div>
              {latest && said && <p className={cn("mt-2 line-clamp-2 whitespace-pre-wrap text-[12px] leading-relaxed", latest.error ? "text-bui-danger" : "text-bui-muted")}>{routineRunText(latest, said)}</p>}
              {!!routine.failureStreak && <p className="mt-2 text-[12px] text-bui-danger">{t("routines.failureStreak", { count: routine.failureStreak })}</p>}
              {!!routine.noStartStreak && <p className="mt-2 text-[12px] leading-relaxed text-bui-warning" data-routine-no-start="">{t("routines.noStartStreak", { count: routine.noStartStreak })}</p>}
              {routine.weekRuns && <p className="mt-2 text-[12px] text-bui-muted">{t(routine.weekRuns.total === 1 ? "routines.weekRunsOne" : "routines.weekRuns", routine.weekRuns)}</p>}
              {routine.warning && <p className="mt-2 text-[12px] leading-relaxed text-bui-warning">{routine.warning}</p>}
              {routine.enabled && pausedBots?.includes(routine.botId) && <p className="mt-2 text-[12px] leading-relaxed text-bui-warning" data-routine-bot-paused="">
                {t("routines.botPaused")}{" "}
                <BuiButton variant="link" onClick={() => showBotLimit("paused")}>{t("routines.botPausedSwap")}</BuiButton>
              </p>}
              {routine.enabled && heldBots?.includes(routine.botId) && <p className="mt-2 text-[12px] leading-relaxed text-bui-warning" data-routine-bot-held="">{t("routines.botHeld")}</p>}
              {routine.heldFor && <p className="mt-2 text-[12px] leading-relaxed text-bui-muted">{routineHeldNote(routine)}</p>}
              {!!routine.skippedRuns && <p className="mt-2 text-[12px] text-bui-muted">
                {t("routines.skippedRuns", { count: routine.skippedRuns })}
                {routine.lastSkippedAt != null && <> · {t("routines.lastSkipped", { date: routineDateTime(routine.lastSkippedAt) })}</>}
              </p>}
            </div>
          </article>;
        })}
      </GlideMenu>
    </BuiCard>}
  </div>;
}
