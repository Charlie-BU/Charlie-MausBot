import { BuiAlert, BuiBadge, BuiButton, BuiEmpty, BuiIconButton, BuiSkeleton, GlideMenu } from "@/beautiful";
import { RightSidePanel, RightSidePanelHeader, useRightSidePanelEscape, useSidePanelFocus } from "./RightSidePanel";
import { routineLineText } from "@/lib/activity-text";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ListChecks, RefreshCw } from "lucide-react";
import { useStore, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { useCaptionChrome } from "@/components/DesktopCapabilities";
import {
  activityApp,
  activityLabel,
  formatActivityTime,
  groupActivityByDay,
  outcomeChip,
  type ActivityRow,
  type ChipTone,
} from "@/lib/activity";
import { listenLiveFrames } from "@/lib/live-events";
import { useActivityFocus } from "@/lib/activity-focus";
import { t } from "@/lib/i18n";

const LIMIT = 300;

const TONE = {
  ok: "green",
  danger: "red",
  accent: "brand",
  warn: "orange",
} as const satisfies Record<ChipTone, string>;

export function ActivityPanel({ bot, closing = false }: { bot: Bot; closing?: boolean }) {
  const { dispatch } = useStore();
  const { dragProps } = useCaptionChrome();
  const close = () => dispatch({ type: "toggleActivity", open: false });
  const panel = useSidePanelFocus(!closing, 'button:has([data-testid="chat-more"])');
  useRightSidePanelEscape("activity", !closing, close);
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadAbort = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    loadAbort.current?.abort();
    const controller = new AbortController();
    loadAbort.current = controller;
    try {
      const res = await fetch(`/api/bots/${bot.id}/activity?limit=${LIMIT}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`${res.status}`);
      // SAFETY: the same-version harness's typed activity endpoint; malformed transport data is handled by catch.
      const next = (await res.json()) as { rows: ActivityRow[] };
      if (controller.signal.aborted) return;
      setRows(next.rows);
      setError(null);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (loadAbort.current === controller) loadAbort.current = null;
    }
  }, [bot.id]);

  useEffect(() => {
    setRows(null);
    void load();
    return () => loadAbort.current?.abort();
  }, [load]);

  const threadKey = [bot.threadId, ...(bot.tasks ?? []).map((task) => task.threadId)].join("\n");
  const threadIds = useMemo(() => new Set(threadKey.split("\n")), [threadKey]);
  useEffect(() => {
    let settle: ReturnType<typeof setTimeout> | null = null;
    const stopLive = listenLiveFrames({
      onMissedFrames: () => void load(),
      onFrame: (frame) => {
        if (frame.kind !== "runtime") return;
        const runtime = frame.event;
        if (!threadIds.has(runtime.threadId)) return;
        if (
          runtime.type === "turn.completed" ||
          runtime.type === "runtime.error" ||
          runtime.type === "request.opened" ||
          runtime.type === "request.resolved" ||
          runtime.type === "item.completed"
        ) {
          if (settle) clearTimeout(settle);
          settle = setTimeout(() => void load(), 400);
        }
      },
    });
    return () => {
      stopLive();
      if (settle) clearTimeout(settle);
    };
  }, [threadIds, load]);

  const days = useMemo(() => (rows ? groupActivityByDay(rows, new Date()) : []), [rows]);
  const focus = useActivityFocus(bot.id);
  const list = useRef<HTMLDivElement>(null);
  const focused = (row: ActivityRow) => Boolean(focus?.turnId && row.turnId === focus.turnId && row.threadId === focus.threadId);
  useEffect(() => {
    list.current?.querySelector("[data-activity-focused]")?.scrollIntoView({ block: "nearest" });
  }, [rows, focus]);

  const jump = (row: ActivityRow) => {
    if (row.threadId !== bot.threadId && threadIds.has(row.threadId)) {
      dispatch({ type: "switchTask", botId: bot.id, threadId: row.threadId });
    }
  };

  return (
    <RightSidePanel ref={panel} data-right-side-panel="activity" data-drawer-motion={closing ? "out" : "in"} inert={closing} aria-hidden={closing || undefined} aria-label={t("activity.panel.aria", { name: bot.name })} className="[--drawer-width:400px] w-[400px] max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30">
      <RightSidePanelHeader {...dragProps} label={t("activity.panel.close")} onClose={close}>
        <h2 className="flex min-h-8 min-w-0 flex-1 items-center gap-2 text-[16px] font-semibold text-bui-ink">
          <ListChecks size={16} aria-hidden className="shrink-0 text-bui-muted" /> {t("activity.panel.title")}
        </h2>
        <BuiIconButton data-autofocus label={t("activity.panel.reload")} onClick={() => void load()} icon={<RefreshCw size={15} />} />
      </RightSidePanelHeader>
      <p className="border-b border-dashed border-bui-line px-4 pb-3 text-[12px] leading-relaxed text-bui-muted [overflow-wrap:anywhere]">
        {t("activity.panel.subtitle", { name: bot.name })}
      </p>

      <GlideMenu ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {error && <div className="p-3"><BuiAlert type="error" content={t("activity.panel.error", { message: error })} /></div>}
        {rows && !rows.length && !error && <BuiEmpty description={t("activity.panel.empty", { name: bot.name })} />}
        {!rows && !error && <div className="p-4"><BuiSkeleton rows={5} label={t("activity.panel.loading")} /></div>}
        {days.map((day) => (
          <section key={day.key} className="px-1.5">
            <h3 className="sticky top-0 z-[1] bg-bui-page px-2.5 pt-3 pb-2 text-[12px] font-medium text-bui-muted">
              {day.label}
            </h3>
            {day.rows.map((row) => (
              <ActivityLine key={`${row.threadId}:${row.at}:${row.tool}:${row.requestId ?? ""}`} row={row} current={row.threadId === bot.threadId} focused={focused(row)} onJump={() => jump(row)} />
            ))}
          </section>
        ))}
      </GlideMenu>
    </RightSidePanel>
  );
}

function ActivityLine({ row, current, focused, onJump }: { row: ActivityRow; current: boolean; focused: boolean; onJump: () => void }) {
  const chip = outcomeChip(row.outcome);
  return (
    <BuiButton data-glide-row="" variant="ghost"
      className={cn("bui-menu-item", "items-start gap-2.5 px-2.5 py-2.5", focused && "bg-bui-hover")}
      onClick={onJump}
      aria-current={focused || undefined}
      data-activity-focused={focused ? "" : undefined}
      data-bui-hint={current ? row.tool : t("activity.panel.openOtherTask", { tool: row.tool })}
    >
      <span className="mt-[2px] shrink-0 tabular-nums text-[11px] text-bui-muted">{formatActivityTime(row.at)}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[13px] text-bui-ink">
          {row.app && <span className="max-w-[48%] truncate font-medium">{activityApp(row)}</span>}
          {row.app && <span className="text-bui-muted">·</span>}
          <span className="truncate">{activityLabel(row)}</span>
        </span>
        {row.summary && (
          <span className="mt-0.5 block truncate font-mono text-[11px] text-bui-muted">{routineLineText(row.summaryCode, row.summary, row.summaryParams)}</span>
        )}
      </span>
      <BuiBadge className="mt-px max-w-[38%] shrink-0 truncate" tone={TONE[chip.tone]}>{chip.text}</BuiBadge>
    </BuiButton>
  );
}
