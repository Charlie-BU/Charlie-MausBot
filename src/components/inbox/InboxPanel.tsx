import { useMenuMotion } from "../MenuMotion";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { overlayPortal as createPortal } from "@/components/ModalPresence";
import { Check, ChevronDown, Inbox } from "lucide-react";
import type { InboxRow } from "../../../shared/inbox";
import { BuiBadge, BuiButton, BuiCollapse, BuiSearch, useBuiScope, useModalFocus } from "@/beautiful";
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
  const motion = useMenuMotion(shown);
  const view = useInboxView();
  const { state, dispatch } = useStore();
  const panel = useInboxPanel();
  const markingAll = useInboxMarkingAll();
  const phone = useMediaQuery(PHONE_LAYOUT);

  const sheet = useModalFocus<HTMLElement>(shown && phone, returnFocusRef);
  const side = useSidePanelFocus(shown && !phone, "[data-sidebar-inbox]");
  const scope = useBuiScope("bui-sheet-backdrop");
  const list = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const lastRead = useRef<string | null>(null);
  const doneId = useId();
  const [drafts] = useState<FailedDrafts>(() => new Map());
  const { run, openInChat } = useInboxActions(view);
  const now = useSharedClock(30_000);
  const [query, setQuery] = useState("");
  const [showDone, setShowDone] = useState(false);
  useRightSidePanelEscape("inbox", shown && panel.open, () => {
    if (panel.reading) readInboxLine(null);
    else closeInbox();
  });
  const reading = panel.reading ? view?.rows.find((row) => row.id === panel.reading) : undefined;
  /** An ask waits for an answer here and a message waits for a reply, so those open in the panel; finished work opens
   * the conversation it came from, at the message it is about. */
  const open = useCallback((row: InboxRow) => {
    if (row.tab === "needs-you" || row.replies) {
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
    if (row) readInboxRow(row);
    readInboxLine(row ? row.id : null);
  }, [reading, ids, view, panel.reading, shown]);

  const step = (by: -1 | 1) => {
    const row = rows[at + by];
    if (row) open(row);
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
            position={at >= 0 ? { index: at, count: rows.length } : null} onStep={step} />
        </FailedAnswers.Provider>
      ) : (
        <>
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
          <div ref={list} tabIndex={-1} className="bui-feed-scroll bui-scroll" onScroll={(event) => { scroll.current = event.currentTarget.scrollTop; }}>
            <PinnedThreads rows={pins} now={now} current={openThread} onOpen={jumpToThread} onUnpin={(row) => dispatch(attentionUnpinAction(row))} />
            <div role="list" data-inbox-list aria-label={t("inbox.panel.title")} className="bui-feed-section">
              <InboxRows rows={rows} now={now} onOpen={open} onAction={run} />
            </div>
            {empty && (searching
              ? !done.length && !finished.length && <p role="status" className="bui-empty-search">{t("inbox.noMatch")}</p>
              : <div data-inbox-empty className="bui-feed-empty">
                  <Inbox size={20} strokeWidth={1.6} aria-hidden />
                  <div><p>{t("inbox.empty")}</p><p className="bui-meta">{t("inbox.emptyHint")}</p></div>
                </div>)}
            <InboxActive onJump={jumpToThread} entries={entries} fixes={fixes} searching={searching} current={openThread} />
            <FinishedThreads rows={finished} now={now} current={openThread} onOpen={jumpToThread} />
            {done.length > 0 && (
              <section data-inbox-done className="bui-feed-section">
                <button type="button" data-inbox-done-toggle aria-expanded={expanded} aria-controls={expanded ? doneId : undefined}
                  className="bui-feed-label bui-feed-toggle" disabled={searching} onClick={() => setShowDone(!showDone)}>
                  <Check size={14} aria-hidden />{t("common.done")}<span className="bui-count">{done.length}</span>
                  {!searching && <ChevronDown size={14} aria-hidden />}
                </button>
                <BuiCollapse key={searching && !showDone ? "results" : "history"} id={doneId} open={expanded} lazy>
                  <div role="list" aria-label={t("common.done")}>
                    <InboxRows rows={done} now={now} onOpen={open} onAction={run} />
                  </div>
                </BuiCollapse>
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
  if (phone) {
    return createPortal(
      <div {...scope} {...motion.exitProps} data-overlay-fade={motion.closing ? "out" : "in"}
        onMouseDown={(event) => { if (event.target === event.currentTarget) closeInbox(); }}>
        <section ref={sheet} className="bui-sheet bui-feed" tabIndex={-1} role="dialog" aria-modal="true"
          aria-label={t("inbox.panel.title")} data-inbox-panel="sheet" data-right-side-panel="inbox">
          {body}
        </section>
      </div>,
      document.body,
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
