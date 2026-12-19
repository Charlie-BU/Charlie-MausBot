import { BuiAction } from "@/beautiful";
import { ArrowRight, Loader2, Zap } from "lucide-react";

import { cn } from "@/lib/cn";
import { routineDateTime } from "@/lib/routine-display";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useShowThreads } from "@/lib/thread-preferences";
import { liveCardKind } from "../../shared/live-approval";
import type { AutomationLine, RoutineRunCardData } from "../../shared/routine-run";
import { formatTime, openThread, useStore, type Message } from "@/state/store";

const DETAIL_LIMIT = 280;

const COPY = {
  queued: { label: "routines.status.queued", tone: "text-bui-muted" },
  running: { label: "routines.status.running", tone: "text-bui-link" },
  waiting: { label: "routines.status.waiting", tone: "text-bui-warning" },
  completed: { label: "routines.status.completed", tone: "text-bui-muted" },
  failed: { label: "routines.status.failed", tone: "text-bui-danger" },
  cancelled: { label: "routines.status.cancelled", tone: "text-bui-muted" },
  missed: { label: "routines.status.missed", tone: "text-bui-danger" },
} satisfies Record<
  RoutineRunCardData["status"],
  { label: LocaleKey; tone: string }
>;

const GOAL_COPY = {
  completed: COPY.completed,
  "needs-input": { label: "routines.goal.needs-input", tone: "text-bui-warning" },
  blocked: { label: "routines.goal.blocked", tone: "text-bui-danger" },
  "limit-reached": { label: "routines.goal.limit-reached", tone: "text-bui-warning" },
  paused: { label: "routines.goal.paused", tone: "text-bui-warning" },
  stopped: { label: "routines.goal.stopped", tone: "text-bui-muted" },
  failed: COPY.failed,
} satisfies Record<
  NonNullable<RoutineRunCardData["goalStatus"]>,
  { label: LocaleKey; tone: string }
>;

function compactDetail(value: string | undefined): string {
  const clean = value?.replace(/\s+/g, " ").trim() ?? "";
  return clean.length > DETAIL_LIMIT ? `${clean.slice(0, DETAIL_LIMIT - 1).trimEnd()}…` : clean;
}

export function hasRoutineExecutionTask(
  tasks: ReadonlyArray<{ threadId: string }> | undefined,
  executionThreadId: string | undefined,
): executionThreadId is string {
  return Boolean(
    executionThreadId && tasks?.some((task) => task.threadId === executionThreadId),
  );
}

export function RoutineRunCard({
  message,
  onOpen,
}: {
  message: Message;
  onOpen?: () => void;
}) {
  const run = message.routineRun;
  if (!run) {
    const fallback = compactDetail(message.text);
    return fallback ? (
      <div className="w-fit max-w-[min(var(--chat-bubble-max),var(--chat-card-pct))] rounded-bui-window bg-bui-surface px-4 py-2.5 text-[14px] leading-relaxed text-bui-ink">
        {fallback}
      </div>
    ) : null;
  }

  const copy = run.goalStatus
    ? GOAL_COPY[run.goalStatus]
    : run.status === "queued" && run.deferredAt != null
      ? { label: "routines.status.deferred" as const, tone: "text-bui-warning" }
      : COPY[run.status];
  const detail = compactDetail(
    run.status === "failed" || run.status === "missed"
      ? (run.error ?? run.summary)
      : (run.summary ?? run.error),
  );
  const actionLabel = t(run.goalStatus === "needs-input" ? "routines.run.review" : "routines.run.open");

  return (
    <section
      aria-label={t("routines.run.cardLabel", { name: run.routineName, status: t(copy.label) })}
      className="w-full max-w-[680px] rounded-bui-card border border-bui-line/45 bg-bui-surface px-4 py-3"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="truncate text-[14px] font-semibold text-bui-ink">{run.routineName}</h3>
            <span aria-live="polite" className={cn("inline-flex items-center gap-1 text-[12px] font-semibold", copy.tone)}>
              {run.status === "running" && !run.goalStatus && <Loader2 aria-hidden="true" className="size-3 animate-spin" />}
              {t(copy.label)}
            </span>
          </div>
          <time dateTime={new Date(run.scheduledFor ?? message.at).toISOString()} className="mt-0.5 block text-[12px] text-bui-muted">
            {routineDateTime(run.scheduledFor ?? message.at)}
          </time>
          {detail && <p className="mt-1.5 text-[13px] leading-relaxed text-bui-muted">{detail}</p>}
          {run.status === "completed" && run.summary && run.summary.length > DETAIL_LIMIT && <details className="mt-2 text-[12px] text-bui-muted">
            <summary className="cursor-pointer font-medium text-bui-muted hover:text-bui-ink">{t("routines.results.showReport")}</summary>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed">{run.summary}</p>
          </details>}
        </div>
        {onOpen && run.executionThreadId && (
          <BuiAction kind="custom"
            onClick={onOpen}
            aria-label={t("routines.run.actionFor", { action: actionLabel, name: run.routineName })}
            className={cn(
              "flex shrink-0 items-center gap-1 rounded-bui-chip px-2 py-1 text-[12px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-bui-brand",
              run.goalStatus === "needs-input"
                ? "bg-bui-orange-tint text-bui-warning interaction:bg-bui-orange-tint"
                : "text-bui-muted interaction:bg-bui-hover hover:text-bui-ink",
            )}
          >
            {actionLabel}
            <ArrowRight aria-hidden="true" size={13} />
          </BuiAction>
        )}
      </div>
    </section>
  );
}

export function RoutineRunRow({ message, botId }: { message: Message; botId: string }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const executionThreadId = message.routineRun?.executionThreadId;
  const canOpen = executionThreadId && state.bots.some((candidate) =>
    candidate.threadId === executionThreadId || hasRoutineExecutionTask(candidate.tasks, executionThreadId)
  );
  return (
    <RoutineRunCard
      message={message}
      onOpen={canOpen && executionThreadId
        ? () => openThread(dispatch, { botId, threadId: executionThreadId }, state, showThreads)
        : undefined}
    />
  );
}

const captionClass = "-mb-2 flex min-w-0 items-center gap-1.5 pl-0.5 text-[11px] text-bui-muted";

function CaptionHeading({ name, at, tone }: { name: string; at: number; tone: string }) {
  return <>
    <Zap aria-hidden="true" size={12} className={cn("shrink-0", tone)} />
    <span className="truncate font-medium text-bui-muted">{name}</span>
    <time className="shrink-0" dateTime={new Date(at).toISOString()}>· {formatTime(at)}</time>
  </>;
}

export function ProactiveCaption({ at }: { at: number }) {
  return <div className={captionClass}>
    <CaptionHeading name={t("chat.proactive.caption")} at={at} tone="text-[var(--identity-pink)]" />
  </div>;
}

/** Above a line an automation run wrote in a chat: which automation, when, and the way to its full run. */
export function AutomationCaption({ message, line, botId }: { message: Message; line: AutomationLine; botId: string }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const canOpen = state.bots.some((bot) => bot.threadId === line.executionThreadId || hasRoutineExecutionTask(bot.tasks, line.executionThreadId));
  const asking = line.needsYou === true && (message.card ? liveCardKind(message.card) !== null : line.copyOf !== undefined ||
    !state.bots.find((bot) => bot.id === botId)?.messages.some((later) => later.role === "user" && later.at > message.at));
  const tone = line.partial ? "text-bui-warning" : line.failed ? "text-bui-danger" : asking ? "text-bui-warning" : "text-bui-link";
  return (
    <div data-automation-caption={line.runId} className={captionClass}>
      <CaptionHeading name={line.name} at={line.scheduledFor} tone={tone} />
      {(line.failed || asking) && <span className={cn("shrink-0", tone)}>· {t(line.partial ? "chat.automation.partial" : line.failed ? "chat.automation.failed" : "chat.automation.needsYou")}</span>}
      {canOpen && (
        <BuiAction kind="inline"
          onClick={() => openThread(dispatch, { botId, threadId: line.executionThreadId }, state, showThreads)}
          aria-label={t("chat.automation.openRunFor", { name: line.name })}
          className="shrink-0 rounded px-1 interaction:bg-bui-hover hover:text-bui-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-bui-brand"
        >
          {t("chat.automation.openRun")}
        </BuiAction>
      )}
    </div>
  );
}
