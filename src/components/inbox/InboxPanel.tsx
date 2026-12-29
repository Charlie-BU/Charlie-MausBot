import { SIDE_PANEL_EXIT_MS, useMenuMotion } from "../MenuMotion";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Check, ChevronDown, Inbox } from "lucide-react";
import type { InboxRow } from "../../../shared/inbox";
import { BuiBadge, BuiButton, BuiCollapse, BuiDrawer, BuiEmpty, BuiSearch, GlideMenu } from "@/beautiful";
import { isReducedMotion } from "@/beautiful/provider";
import { NotificationBell } from "../NotificationsPanel";
import { t } from "@/lib/i18n";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { closeInbox, markAllInboxRead, readInboxLine, readInboxRow, useInboxMarkingAll, useInboxPanel, useInboxView } from "@/state/inbox";
import { useStore } from "@/state/store";
import { InboxActive, inboxOpenThread, readNewsThreads, useInboxActivity } from "./InboxActive";
import { attentionJumpAction, attentionOwnerName, attentionUnpinAction, type AttentionThread } from "../SidebarBotActivity";
import { needsYouLineDetails } from "../TeamOwner";
import { FailedAnswers, type FailedDrafts } from "./InboxQuestionAnswer";
import { InboxReading } from "./InboxReading";
import { InboxRowItem } from "./InboxRow";
import { FinishedThreads, finishedThreads, FINISHED_LIMIT } from "./FinishedThreads";
import { PinnedThreads, pinnedThreadRows } from "./PinnedThreads";
import { matchesInboxText, matchesSearch, nextAfter } from "./inbox-answer";
import { listedRows, rowsIn } from "./inbox-view";
import { useInboxActions } from "./use-inbox-actions";
import { useSharedClock } from "@/lib/shared-clock";
import { focusWithinPanel, RightSidePanel, RightSidePanelHeader, useRightSidePanelEscape, useSidePanelFocus } from "../RightSidePanel";

const InboxRows = memo(function InboxRows({ rows, now, onOpen, onAction }: {
  rows: InboxRow[];
  now: number;
  onOpen: (row: InboxRow) => void;
  onAction: ReturnType<typeof useInboxActions>["run"];
}) {
  return rows.map((row) => <InboxRowItem key={row.id} row={row} now={now} onOpen={onOpen} onAction={onAction} />);
});

export function InboxPanel({ open: shown = true, notifications, returnFocusRef }: {
  open?: boolean;
  notifications?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const motion = useMenuMotion(shown, SIDE_PANEL_EXIT_MS);
  const view = useInboxView();
  const { state, dispatch } = useStore();
  const panel = useInboxPanel();
  const markingAll = useInboxMarkingAll();
  const phone = useMediaQuery(PHONE_LAYOUT);

  const side = useSidePanelFocus(shown && !phone, "[data-sidebar-inbox]");
  const list = useRef<HTMLDivElement>(null);
  const rowTops = useRef<Map<string, number>>(new Map());
  const scroll = useRef(0);
  const lastRead = useRef<string | null>(null);
  const [navTransition, setNavTransition] = useState<"forward" | "back" | "next" | "prev" | null>(null);
  const doneId = useId();
  const [drafts] = useState<FailedDrafts>(() => new Map());
  const { run, openInChat } = useInboxActions(view);
  const now = useSharedClock(30_000);
  const [query, setQuery] = useState("");
  const [showDone, setShowDone] = useState(false);
  const backToList = useCallback(() => {
    setNavTransition("back");
    readInboxLine(null);
  }, []);
  const dismiss = () => {
    if (panel.reading) backToList();
    else closeInbox();
  };
  useRightSidePanelEscape("inbox", shown && panel.open && !phone, dismiss);
  const reading = panel.reading ? view?.rows.find((row) => row.id === panel.reading) : undefined;
  /** An ask waits for an answer here and a message waits for a reply, so those open in the panel; finished work opens
   * the conversation it came from, at the message it is about. */
  const open = useCallback((row: InboxRow) => {
    if (row.tab === "needs-you" || row.replies) {
      setNavTransition("forward");
      readInboxRow(row);
      readInboxLine(row.id);
      return;
    }
    openInChat(row);
  }, [openInChat]);
  // Finished work the person has read leaves the list for the Done line at the foot; its conversation moves to Finished.
  const searching = !!query.trim();
  const rows = useMemo(() => {
    if (!motion.shown) return [];
    const listed = listedRows(view);
    return searching ? listed.filter((row) => matchesSearch(row, query)) : listed;
  }, [motion.shown, view, searching, query]);
  useLayoutEffect(() => {
    const previous = lastRead.current;
    lastRead.current = reading?.id ?? null;
    if (!previous || reading || !shown || !list.current) return;
    const frame = list.current;
    frame.scrollTop = scroll.current;
    const row = Array.from(frame.querySelectorAll<HTMLElement>("[data-inbox-row]")).find((item) => item.dataset.inboxRow === previous);
    focusWithinPanel(row?.querySelector("button") ?? frame);
  }, [reading?.id, shown]);

  const ids = useMemo(() => rows.map((row) => row.id), [rows]);
  const idsKey = ids.join("\0");
  useLayoutEffect(() => {
    const frame = list.current;
    if (!frame || reading || !shown) {
      rowTops.current.clear();
      return;
    }
    const next = new Map<string, number>();
    const elements = frame.querySelectorAll<HTMLElement>("[data-inbox-row]");
    const prev = rowTops.current;
    const animate = prev.size > 0 && !isReducedMotion();
    for (const el of elements) {
      const id = el.dataset.inboxRow;
      if (!id) continue;
      const top = el.getBoundingClientRect().top;
      next.set(id, top);
      if (!animate || typeof el.animate !== "function") continue;
      const before = prev.get(id);
      if (before === undefined) continue;
      const deltaY = before - top;
      if (Math.abs(deltaY) > 1 && Math.abs(deltaY) < 600) {
        el.animate(
          [{ transform: `translate3d(0, ${deltaY}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
          { duration: 200, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
        );
      }
    }
    rowTops.current = next;
  }, [idsKey, reading, shown]);
  const at = reading ? ids.indexOf(reading.id) : -1;

  const order = useRef<string[]>([]);
  useLayoutEffect(() => {
    if (at >= 0) order.current = ids;
  }, [at, ids]);
  const waited = useRef<string | null>(null);
  useEffect(() => {
    const current = panel.reading;
    if (!current || !view || !shown) {
      waited.current = null;
      return;
    }
    if (reading && reading.tab !== "done") { waited.current = current; return; }
    if (waited.current !== current) return;
    waited.current = null;
    const remaining = new Set(ids);
    const next = nextAfter(order.current.filter((id) => id === current || remaining.has(id)), current);
    const row = next ? view.rows.find((one) => one.id === next) : undefined;
    if (row) {
      setNavTransition("next");
      readInboxRow(row);
    } else {
      setNavTransition("back");
    }
    readInboxLine(row ? row.id : null);
  }, [reading, ids, view, panel.reading, shown]);

  const step = (by: -1 | 1) => {
    const row = rows[at + by];
    if (!row) return;
    setNavTransition(by > 0 ? "next" : "prev");
    if (row.tab === "needs-you" || row.replies) {
      readInboxRow(row);
      readInboxLine(row.id);
      return;
    }
    openInChat(row);
  };
  const activity = useInboxActivity(view);
  const { bots, groups, pendingQueued } = state;
  const listing = motion.shown && !reading;
  const { pinned, recent, active } = useMemo(() => {
    if (!listing) return { pinned: [], recent: [], active: [] };
    const pinned = pinnedThreadRows(bots, groups, pendingQueued);
    const exclude = new Set(pinned.map((row) => row.task.threadId));
    const recent = finishedThreads(bots, groups, pendingQueued, FINISHED_LIMIT, readNewsThreads(view), exclude);
    const active = activity.entries.filter((row) => !exclude.has(row.task.threadId));
    return { pinned, recent, active };
  }, [listing, bots, groups, pendingQueued, view, activity.entries]);
  const expanded = showDone || searching;
  const done = useMemo(() => {
    if (!listing) return [];
    const history = rowsIn(view, "done");
    const matches = searching ? history.filter((row) => matchesSearch(row, query)) : history;
    return matches.sort((a, b) => b.at - a.at);
  }, [listing, view, query, searching]);
  if (!motion.shown) return null;
  const { count } = activity;
  const match = (row: AttentionThread) => matchesInboxText(query, attentionOwnerName(row), row.task.title);
  const entries = searching ? active.filter(match) : active;
  const fixes = searching ? activity.fixes.filter((item) => {
    const { title, text } = needsYouLineDetails(item, state.bots);
    return matchesInboxText(query, title, text);
  }) : activity.fixes;
  const pins = searching ? pinned.filter(match) : pinned;
  const finished = searching ? recent.filter(match) : recent;
  const showSearch = searching || !!(view?.rows.length || pinned.length || recent.length || activity.entries.length || fixes.length);
  const empty = !(rows.length || fixes.length || entries.length || pins.length);
  const jumpToThread = (row: AttentionThread) => {
    dispatch(attentionJumpAction(row));
    if (phone) closeInbox();
  };
  const openThread = inboxOpenThread(state);
  const body = (
    <>
      {reading && view ? (
        <FailedAnswers.Provider value={drafts}>
          <InboxReading key={reading.id} view={view} row={reading} now={now} notifications={notifications && !phone}
            transition={navTransition === "next" || navTransition === "prev" ? navTransition : "forward"}
            onBack={backToList}
            position={at >= 0 ? { index: at, count: rows.length } : null} onStep={step} />
        </FailedAnswers.Provider>
      ) : (
        <div className="contents" data-inbox-list-view={navTransition === "back" ? "back" : undefined}>
          <RightSidePanelHeader label={t("inbox.action.closePanel")} onClose={closeInbox} className="bui-feed-head">
            <h2 data-inbox-tab-chip className="bui-feed-title" tabIndex={-1} data-autofocus="">
              <Inbox size={17} aria-hidden />
              <span>{t("inbox.panel.title")}</span>
              {count > 0 && <BuiBadge data-inbox-tab-count>{count}</BuiBadge>}
            </h2>
            {view?.rows.some((row) => row.unread) && (
              <BuiButton data-inbox-mark-all size="xs" variant="ghost" loading={markingAll} onClick={markAllInboxRead}>
                {t("inbox.markAllRead")}
              </BuiButton>
            )}
            {notifications && !phone && <NotificationBell />}
          </RightSidePanelHeader>
          {showSearch && (
            <div className="bui-feed-search">
              <BuiSearch label={t("inbox.search")} value={query} onChange={setQuery} />
            </div>
          )}
          <GlideMenu ref={list} tabIndex={-1} className="bui-feed-scroll bui-scroll" onScroll={(event) => { scroll.current = event.currentTarget.scrollTop; }}>
            <PinnedThreads rows={pins} now={now} current={openThread} onOpen={jumpToThread} onUnpin={(row) => dispatch(attentionUnpinAction(row))} />
            <div role="list" data-inbox-list aria-label={t("inbox.panel.title")} className="bui-feed-section">
              <InboxRows rows={rows} now={now} onOpen={open} onAction={run} />
            </div>
            {empty && (searching
              ? !done.length && !finished.length && <BuiEmpty role="status" className="text-[13px]" description={t("inbox.noMatch")} />
              : <BuiEmpty data-inbox-empty="" className="bui-feed-empty" icon={<Inbox size={20} strokeWidth={1.6} aria-hidden />}
                  description={<><p>{t("inbox.empty")}</p><p className="bui-meta">{t("inbox.emptyHint")}</p></>} />)}
            <InboxActive onJump={jumpToThread} entries={entries} fixes={fixes} searching={searching} current={openThread} />
            <FinishedThreads rows={finished} now={now} current={openThread} onOpen={jumpToThread} />
            {done.length > 0 && (
              <section data-inbox-done className="bui-feed-section">
                <BuiButton variant="ghost" data-inbox-done-toggle aria-expanded={expanded} aria-controls={expanded ? doneId : undefined}
                  className="bui-feed-label bui-feed-toggle" disabled={searching} onClick={() => setShowDone(!showDone)}>
                  <Check size={14} aria-hidden />{t("common.done")}<span className="bui-count">{done.length}</span>
                  {!searching && <ChevronDown size={14} aria-hidden />}
                </BuiButton>
                <BuiCollapse key={searching && !showDone ? "results" : "history"} id={doneId} open={expanded} lazy>
                  <div role="list" aria-label={t("common.done")}>
                    <InboxRows rows={done} now={now} onOpen={open} onAction={run} />
                  </div>
                </BuiCollapse>
              </section>
            )}
          </GlideMenu>
        </div>
      )}
    </>
  );
  if (phone) {
    return (
      <BuiDrawer side="bottom" open={shown} composed closable={false} backdropLayer="z-50"
        className="bui-feed" ariaLabel={t("inbox.panel.title")} returnFocusRef={returnFocusRef}
        onClose={closeInbox} onEscape={dismiss}
        dataAttributes={{ "data-inbox-panel": "sheet", "data-right-side-panel": "inbox" }}>
        {body}
      </BuiDrawer>
    );
  }
  return (
    <RightSidePanel ref={side} {...motion.exitProps} data-side-panel-motion={motion.closing ? "out" : "in"}
      aria-label={t("inbox.panel.title")} data-inbox-panel="side" data-right-side-panel="inbox" data-look="inbox"
      className="bui-feed max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 [--side-panel-width:380px]">
      {body}
    </RightSidePanel>
  );
}
