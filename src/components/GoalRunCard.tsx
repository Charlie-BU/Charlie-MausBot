import { routineLineText } from "@/lib/activity-text";
import {
  CheckCircle2,
  CircleAlert,
  Hand,
  Loader2,
  Square,
  XCircle,
} from "lucide-react";
import { BuiButton } from "@/beautiful";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Message } from "@/state/store";
import type { GroupGoalRunCardData } from "../../shared/group-goal-run";
import type { LocaleKey } from "@/locales";

const DETAIL_LIMIT = 280;

const COPY = {
  working: { label: "routines.goal.working", pill: "bg-bui-brand-tint text-bui-brand-ink" },
  completed: { label: "routines.goal.completed", pill: "bg-bui-green-tint text-bui-success" },
  "needs-input": { label: "routines.goal.needs-input", pill: "bg-bui-orange-tint text-bui-warning" },
  blocked: { label: "routines.goal.blocked", pill: "bg-bui-orange-tint text-bui-warning" },
  "limit-reached": { label: "routines.goal.limit-reached", pill: "bg-bui-orange-tint text-bui-warning" },
  paused: { label: "routines.goal.paused", pill: "bg-bui-orange-tint text-bui-warning" },
  stopped: { label: "routines.goal.stopped", pill: "bg-bui-inset text-bui-muted" },
  failed: { label: "routines.goal.failed", pill: "bg-bui-danger-tint text-bui-danger" },
} satisfies Record<
  GroupGoalRunCardData["status"],
  { label: LocaleKey; pill: string }
>;

function compact(value: string | undefined, limit: number): string {
  const clean = value?.replace(/\s+/g, " ").trim() ?? "";
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

function StatusIcon({ status }: { status: GroupGoalRunCardData["status"] }) {
  const className = "size-4 shrink-0";
  switch (status) {
    case "working":
      return <Loader2 aria-hidden="true" className={cn(className, "animate-spin text-bui-brand")} />;
    case "completed":
      return <CheckCircle2 aria-hidden="true" className={cn(className, "text-bui-success")} />;
    case "needs-input":
      return <Hand aria-hidden="true" className={cn(className, "text-bui-warning")} />;
    case "blocked":
    case "limit-reached":
    case "paused":
      return <CircleAlert aria-hidden="true" className={cn(className, "text-bui-warning")} />;
    case "stopped":
      return <Square aria-hidden="true" className={cn(className, "text-bui-muted")} />;
    case "failed":
      return <XCircle aria-hidden="true" className={cn(className, "text-bui-danger")} />;
  }
}

/** `solo` is a one-on-one chat's run, where the bot works alone; `onStop` ends a working run from the card. */
export function GoalRunCard({ message, solo = false, onStop }: { message: Message; solo?: boolean; onStop?: () => void }) {
  const run = message.goalRun;
  if (!run) {
    const fallback = compact(message.text, DETAIL_LIMIT);
    return fallback ? (
      <div className="w-fit max-w-[min(var(--chat-bubble-max),var(--chat-card-pct))] py-1 text-[14px] leading-relaxed text-bui-ink">
        {fallback}
      </div>
    ) : null;
  }

  const copy = COPY[run.status];
  const goal = compact(run.goal, 180);
  const detail = compact(routineLineText(run.detailCode, run.detail ?? "", run.detailParams), DETAIL_LIMIT);
  const turns = run.status === "working"
    ? t("routines.goal.turnOf", { turn: Math.min(run.turnCount + 1, run.maxTurns), max: run.maxTurns })
    : run.turnCount === 1 ? t("routines.goal.turnsOne") : t("routines.goal.turnsMany", { count: run.turnCount });

  return (
    <section
      aria-label={t("routines.goal.runLabel", { status: t(copy.label) })}
      className="w-full max-w-[680px] rounded-bui-card bg-bui-surface px-3.5 py-3 shadow-bui-card"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0">
          <StatusIcon status={run.status} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="truncate text-[14px] font-semibold text-bui-ink">{goal || t("routines.goal.groupGoal")}</h3>
            <span aria-live="polite" className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4", copy.pill)}>
              {t(copy.label)}
            </span>
          </div>
          {detail && <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-bui-muted">{detail}</p>}
          <p className="mt-1 text-[12px] text-bui-faint">
            {solo ? `${run.coordinatorName} · ${turns}` : t("routines.goal.coordinating", { name: run.coordinatorName, turns })}
          </p>
        </div>
        {onStop && run.status === "working" && (
          <BuiButton size="sm" onClick={onStop} className="shrink-0">
            {t("chat.stop")}
          </BuiButton>
        )}
      </div>
    </section>
  );
}

export function GoalRunRow({ botId, threadId, message }: { botId: string; threadId?: string; message: Message }) {
  const { dispatch } = useStore();
  return (
    <div className="flex justify-start">
      <GoalRunCard message={message} solo onStop={() => dispatch({ type: "interrupt", botId, threadId })} />
    </div>
  );
}
