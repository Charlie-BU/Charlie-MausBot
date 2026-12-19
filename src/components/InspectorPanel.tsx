import { BuiAction, BuiAlert, BuiBadge, BuiEmpty, BuiIconButton, BuiSkeleton } from "@/beautiful";
import { RightSidePanel, RightSidePanelHeader, useRightSidePanelEscape, useSidePanelFocus } from "./RightSidePanel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bug, ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { useStore, visibleMessages, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { useCaptionChrome } from "@/components/DesktopCapabilities";
import { formatTime, toRows, type InspectorPage, type InspectorRow } from "@/lib/inspector";
import { listenLiveFrames } from "@/lib/live-events";
import type { RuntimeEvent } from "../../shared/runtime-events";
import { RunLog } from "./RunLog";
import { timelineEvents } from "@/lib/taskTimeline";
import { activeLocale, t } from "@/lib/i18n";
import { capital } from "@/lib/automations";
import type { LocaleKey } from "@/locales";
import { appendInspectorRuntime, mergeInspectorSnapshot, INSPECTOR_WINDOW_LIMIT } from "@/lib/inspector-window";

const tabLabel = (key: LocaleKey) => (activeLocale() === "en" ? t(key) : capital(t(key)));

type Lens = "run" | "events" | "raw";

/**
 * Disk persistence can lag behind live delivery, even for equal-time events.
 * Native expansion resets on a loaded snapshot: its positional keys are not identities.
 */
export function InspectorPanel({ bot, closing = false }: { bot: Bot; closing?: boolean }) {
  const { dispatch } = useStore();
  const { dragProps } = useCaptionChrome();
  const close = () => dispatch({ type: "toggleInspector", open: false });
  const panel = useSidePanelFocus(!closing, 'button:has([data-testid="chat-more"])');
  useRightSidePanelEscape("inspector", !closing, close);
  const threadId = bot.threadId;
  const [lens, setLens] = useState<Lens>("run");
  const activity = useMemo(() => timelineEvents(visibleMessages(bot), bot), [bot]);
  const [page, setPage] = useState<InspectorPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const loadAbort = useRef<AbortController | null>(null);
  const managedRefresh = useRef<() => void>(() => {});

  const load = useCallback(async () => {
    loadAbort.current?.abort();
    const controller = new AbortController();
    loadAbort.current = controller;
    try {
      const res = await fetch(`/api/threads/${threadId}/events?limit=${INSPECTOR_WINDOW_LIMIT}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`${res.status}`);
      // SAFETY: the same-version harness's typed inspector endpoint; malformed transport data is handled by catch.
      const next = (await res.json()) as InspectorPage;
      if (controller.signal.aborted) return;
      setPage((previous) => mergeInspectorSnapshot(previous, next));
      setExpanded((previous) => new Set([...previous].filter((key) => key.startsWith("runtime:"))));
      setError(null);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (loadAbort.current === controller) loadAbort.current = null;
    }
  }, [threadId]);

  useEffect(() => {
    setPage(null);
    setExpanded(new Set());
    stickToBottom.current = true;
    return () => loadAbort.current?.abort();
  }, [load]);

  useEffect(() => {
    let alive = true;
    let settle: ReturnType<typeof setTimeout> | null = null;
    let refreshGeneration = 0;
    let refreshing = false;
    const pendingRuntime: RuntimeEvent[] = [];
    let batch: RuntimeEvent[] = [];
    let batchTimer: ReturnType<typeof setTimeout> | null = null;

    const flushBatch = () => {
      if (batchTimer) clearTimeout(batchTimer);
      batchTimer = null;
      const events = batch;
      batch = [];
      if (events.length) setPage((prev) => appendInspectorRuntime(prev, events));
    };
    const appendRuntime = (runtime: RuntimeEvent) => {
      batch.push(runtime);
      if (batch.length >= INSPECTOR_WINDOW_LIMIT) flushBatch();
      else batchTimer ??= setTimeout(flushBatch, 16);
    };

    const flushPendingRuntime = () => {
      for (const runtime of pendingRuntime.splice(0)) appendRuntime(runtime);
    };

    const refresh = async () => {
      flushBatch();
      const generation = ++refreshGeneration;
      refreshing = true;
      await load();
      // A later refresh aborts the earlier fetch, and only its completion owns the buffered live tail.
      if (!alive || generation !== refreshGeneration) return;
      refreshing = false;
      flushPendingRuntime();
    };
    const requestRefresh = () => void refresh();
    managedRefresh.current = requestRefresh;

    const stopLive = listenLiveFrames({
      onMissedFrames: requestRefresh,
      onFrame: (frame) => {
        if (frame.kind !== "runtime") return;
        const runtime = frame.event;
        if (runtime.threadId !== threadId) return;
        if (refreshing) pendingRuntime.push(runtime);
        else appendRuntime(runtime);
        if (runtime.type === "turn.completed" || runtime.type === "runtime.error") {
          if (settle) clearTimeout(settle);
          settle = setTimeout(requestRefresh, 400);
        }
      },
    });
    requestRefresh();
    return () => {
      alive = false;
      if (managedRefresh.current === requestRefresh) managedRefresh.current = () => {};
      stopLive();
      if (settle) clearTimeout(settle);
      if (batchTimer) clearTimeout(batchTimer);
      batch = [];
    };
  }, [threadId, load]);

  const entries = useMemo(
    () => (page ? page.entries.filter((e) => (lens === "raw" ? e.kind === "native" : e.kind === "runtime")) : []),
    [page, lens],
  );
  const rows = useMemo(() => toRows(entries), [entries]);

  useEffect(() => {
    const retained = new Set(["runtime", "native"].flatMap((kind) =>
      toRows(page?.entries.filter((entry) => entry.kind === kind) ?? []).map((row) => `${row.kind}:${row.key}`)));
    setExpanded((previous) => {
      const next = new Set([...previous].filter((key) => retained.has(key)));
      return next.size === previous.size ? previous : next;
    });
  }, [page]);

  useEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [page, rows.length, lens]);
  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const shown = entries.length;
  const total = lens === "raw" ? (page?.total.native ?? 0) : (page?.total.runtime ?? 0);

  return (
    <RightSidePanel ref={panel} data-right-side-panel="inspector" data-drawer-motion={closing ? "out" : "in"} inert={closing} aria-hidden={closing || undefined} aria-label={t("inspector.title")} className="[--drawer-width:min(460px,45vw)] absolute inset-0 z-40 min-w-0 md:static md:z-auto md:w-[min(460px,45vw)] md:shrink-0">
      <RightSidePanelHeader {...dragProps} label={t("inspector.close")} onClose={close}>
        <h2 className="flex min-h-8 min-w-0 flex-1 items-center gap-2 text-[16px] font-semibold text-bui-ink">
          <Bug size={16} aria-hidden className="shrink-0 text-bui-muted" /> {t("inspector.title")}
        </h2>
      </RightSidePanelHeader>
      <div className="flex flex-wrap items-center gap-2 border-b border-dashed border-bui-line px-4 pb-3">
        <div role="tablist" aria-label={t("inspector.views")} className="flex max-w-full items-center overflow-auto rounded-bui-control bg-bui-inset p-0.5" onKeyDown={(event) => {
          const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
          const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === "ArrowRight" ? (current + 1) % tabs.length
            : event.key === "ArrowLeft" ? (current + tabs.length - 1) % tabs.length
              : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
          if (next < 0) return;
          event.preventDefault();
          tabs[next].focus();
          tabs[next].click();
        }}>
          {(["run", "events", "raw"] as const).map((l) => (
            <BuiAction kind="tab"
              key={l}
              role="tab"
              id={`inspector-tab-${l}`}
              aria-selected={lens === l}
              data-autofocus={lens === l ? "" : undefined}
              className={cn("shrink-0", activeLocale() === "en" && "capitalize")}
              aria-controls="inspector-panel"
              tabIndex={lens === l ? 0 : -1}
              onClick={() => setLens(l)}
            >
              {tabLabel(l === "run" ? "inspector.run.title" : l === "events" ? "inspector.tab.events" : "inspector.tab.raw")}
            </BuiAction>
          ))}
        </div>
        {lens !== "run" && <span className="ms-auto text-[12px] tabular-nums text-bui-muted">
          {page ? (shown < total ? t("inspector.entries.lastOf", { shown, total }) : t("inspector.entries.count", { count: shown })) : t("inspector.entries.loading")}
        </span>}
        {lens !== "run" && <BuiIconButton onClick={() => managedRefresh.current()} label={t("inspector.reload")} icon={<RefreshCw size={15} />} />}
      </div>

      <div role="tabpanel" id="inspector-panel" aria-labelledby={`inspector-tab-${lens}`} tabIndex={0} className="flex min-h-0 flex-1 flex-col outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-bui-brand/60">
      {lens === "run" ? <RunLog key={threadId} events={activity} /> : <div ref={listRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain font-mono text-[12px]">
        {error && <div className="p-3"><BuiAlert type="error" content={t("inspector.loadFailed", { error })} /></div>}
        {!page && !error && <div className="p-4"><BuiSkeleton label={t("inspector.entries.loading")} /></div>}
        {page && !rows.length && !error && <BuiEmpty description={t(lens === "raw" ? "inspector.emptyRaw" : "inspector.emptyEvents")} />}
        {rows.map((row) => (
          <Row key={row.key} row={row} open={expanded.has(`${row.kind}:${row.key}`)} onToggle={() => toggle(`${row.kind}:${row.key}`)} />
        ))}
      </div>}
      </div>
    </RightSidePanel>
  );
}

function Row({ row, open, onToggle }: { row: InspectorRow; open: boolean; onToggle: () => void }) {
  return (
    <div
      className={cn(
        "border-b border-bui-soft",
        row.tone === "boundary" && "bg-bui-hover",
        row.tone === "error" && "bg-bui-red-tint",
      )}
    >
      <BuiAction kind="row" aria-expanded={open} onClick={onToggle} className="gap-1.5 rounded-none px-3 py-2 font-mono text-[12px]">
        <span className="mt-[1px] shrink-0 text-bui-muted">{open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
        <span className="shrink-0 tabular-nums text-bui-muted">{formatTime(row.at)}</span>
        <BuiBadge tone={row.tone === "error" ? "red" : row.kind === "native" ? "brand" : "neutral"} className="max-w-[35%] shrink-0 truncate">
          {row.tag}
          {row.count > 1 ? ` ×${row.count}` : ""}
        </BuiBadge>
        <span className={cn("min-w-0 flex-1 truncate", row.tone === "error" ? "text-bui-danger" : "text-bui-ink")}>{row.summary}</span>
      </BuiAction>
      {open && (
        <pre tabIndex={0} className="max-h-[50dvh] overflow-auto whitespace-pre-wrap break-all border-t border-dashed border-bui-line bg-bui-inset px-3 py-2 text-[12px] leading-relaxed text-bui-ink">
          {JSON.stringify(row.data, null, 2)}
        </pre>
      )}
    </div>
  );
}
