import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DependencyList,
  type PointerEvent,
  type TouchEvent,
  type WheelEvent,
} from "react";
import { BOTTOM_FOLLOW_THRESHOLD, followBottomGrowth, useBottomFollowResize } from "@/lib/bottom-follow";
import { useFocusMessage } from "@/lib/focus-message";
import {
  TRANSCRIPT_WINDOW_SIZE,
  expandWindowStart,
  focusWindowRange,
  followWindowStart,
  resolveTranscriptWindow,
  tailWindowStart,
  withRestingCard,
} from "@/lib/transcript-window";
import { reducedMotion } from "@/lib/onboarding";
import {
  JUMP_TO_LATEST_DELAY_MS,
  FOLLOWING,
  rowScrollTop,
  topRow,
  transitionTranscriptFollow,
  wantsJumpToLatest,
  type TranscriptFollow,
  type TranscriptFollowEvent,
} from "@/lib/transcript-follow";
import { hasLiveReply } from "@/state/live-reply";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";

export const AUTO_EXPAND_TOP_THRESHOLD = 250;

const WIDGETS_WITH_OWN_ARROW_KEYS = '[role="menu"], [role="menubar"], [role="listbox"], [role="tree"], [role="grid"], [role="tablist"], [role="radiogroup"], [role="slider"], select, [contenteditable="true"]';

const atEndOf = (el: HTMLElement | null) => !el || el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM_FOLLOW_THRESHOLD;

export function useTranscriptViewport<T extends { id: string; role?: string }>({
  ownerId,
  threadId,
  messages,
  pinOn,
  transcriptShown = true,
  hasMore = false,
  historyPage,
  rests,
}: {
  ownerId: string;
  threadId: string;
  messages: readonly T[];
  pinOn: DependencyList;
  transcriptShown?: boolean;
  hasMore?: boolean;
  historyPage?: { pending: boolean; load: () => void; switching?: boolean };
  /** A card work rests on until the person answers it; the newest one stays drawn when the window has left it behind. */
  rests?: (row: T) => boolean;
}) {
  const focusMessage = useStoreSelector((state) => state.focusMessage);
  const storePending = useStoreSelector((state) => Boolean(state.loadingOlder[threadId]));
  const olderPending = historyPage?.pending ?? storePending;
  const loadPage = historyPage?.load;
  const switching = historyPage?.switching;
  const dispatch = useStoreDispatch();
  const scrollRef = useRef<HTMLDivElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const touchY = useRef(0);
  const latestJump = useRef<{ key: string; target?: number } | null>(null);

  const transcriptKey = `${ownerId}:${threadId}`;
  if (latestJump.current?.key !== transcriptKey) latestJump.current = null;
  const tailStart = tailWindowStart(messages.length);
  const [transcriptWindow, setTranscriptWindow] = useState<{ key: string; start: number; end: number | null }>(
    () => ({ key: transcriptKey, start: tailStart, end: null }),
  );
  const followNow = useRef<{ key: string; follow: TranscriptFollow }>({ key: transcriptKey, follow: FOLLOWING });
  const followRef = useRef(true);
  const reading = useRef<ReturnType<typeof topRow>>(null);
  const recordReading = useCallback(() => {
    const el = scrollRef.current, list = transcriptRef.current;
    reading.current = el && list ? topRow(el, list) : null;
  }, []);
  const switched = transcriptWindow.key !== transcriptKey;
  if (followNow.current.key !== transcriptKey) {
    followNow.current = { key: transcriptKey, follow: FOLLOWING };
    followRef.current = true;
    reading.current = null;
  }
  const follow = followNow.current.follow;
  const following = follow.mode === "following";
  const oldestId = messages[0]?.id;
  const [previousOldest, setPreviousOldest] = useState(oldestId);
  const shifted = !switched && transcriptWindow.end !== null && previousOldest && previousOldest !== oldestId
    ? Math.max(0, messages.findIndex(message => message.id === previousOldest)) : 0;
  if (previousOldest !== oldestId) setPreviousOldest(oldestId);
  const nextStart = switched
    ? tailStart
    : following && !latestJump.current && transcriptWindow.end === null
      ? followWindowStart(messages, transcriptWindow.start)
      : transcriptWindow.start + shifted;
  if (switched || nextStart !== transcriptWindow.start) {
    setTranscriptWindow({ key: transcriptKey, start: nextStart, end: shifted && transcriptWindow.end !== null ? transcriptWindow.end + shifted : null });
  }
  const {
    visible: windowedMessages,
    hiddenCount,
    laterCount,
    startIndex,
    endIndex,
  } = useMemo(() => {
    const range = resolveTranscriptWindow(messages, transcriptWindow.start, TRANSCRIPT_WINDOW_SIZE, transcriptWindow.end);
    return { ...range, visible: withRestingCard(messages, range.visible, range.startIndex, rests) };
  }, [messages, transcriptWindow.start, transcriptWindow.end, rests]);
  const windowRef = useRef(transcriptWindow);
  windowRef.current = transcriptWindow;

  const [, setFollowShown] = useState(follow);
  // A reply streaming in is followed smoothly; anything else (a switch, history loading, a sent message) lands at once.
  const smoothFollow = useCallback(() => hasLiveReply(threadId) && !reducedMotion(), [threadId]);
  const followEvent = useCallback((event: TranscriptFollowEvent) => {
    const before = followNow.current.follow;
    const after = transitionTranscriptFollow(before, event);
    const interruptedJump = event.type === "navigated" && latestJump.current !== null;
    if (event.type === "navigated") {
      latestJump.current = null;
    }
    if (after === before) return;
    followNow.current = { key: followNow.current.key, follow: after };
    followRef.current = after.mode === "following";
    const el = scrollRef.current;
    if (el && before.mode === "following" && after.mode === "released" && (interruptedJump || smoothFollow())) {
      // A smooth follow scroll keeps running after the reader takes over; an instant scroll to where it is halts it.
      el.scrollTo({ top: el.scrollTop });
    }
    if (after.mode === "following") reading.current = null;
    else if (before.mode === "following") recordReading();
    setFollowShown(after);
  }, [recordReading, smoothFollow]);
  const setBottomFollow = useCallback((next: boolean) => followEvent({ type: next ? "followEnd" : "navigated" }), [followEvent]);

  const nearEnd = () => atEndOf(scrollRef.current);
  const noteEnd = useCallback(() => {
    if (scrollRef.current) followEvent({ type: atEndOf(scrollRef.current) ? "reachedEnd" : "leftEnd" });
  }, [followEvent]);

  // Content growing under a released reader can only take the end away from them; their own scroll brings it back.
  const noteLeftEnd = useCallback(() => {
    if (!atEndOf(scrollRef.current)) followEvent({ type: "leftEnd" });
  }, [followEvent]);
  const scrollLatestJump = useCallback((el: HTMLElement) => {
    const jump = latestJump.current;
    if (!jump || jump.target === el.scrollHeight) return;
    jump.target = el.scrollHeight;
    el.scrollTo({ top: jump.target, behavior: "smooth" });
  }, []);
  const finishLatestJump = () => {
    if (!latestJump.current || latestJump.current.target === undefined || !nearEnd()) return;
    latestJump.current = null;
    setTranscriptWindow({ key: transcriptKey, start: tailStart, end: null });
  };
  const onTranscriptResize = useCallback(() => {
    const el = scrollRef.current;
    if (el && latestJump.current) {
      if (latestJump.current.target !== undefined) scrollLatestJump(el);
      return;
    }
    if (el && !followBottomGrowth(el, followRef.current, smoothFollow())) noteLeftEnd();
  }, [noteLeftEnd, scrollLatestJump, smoothFollow]);
  useBottomFollowResize(scrollRef, transcriptRef, transcriptShown ? transcriptKey : null, onTranscriptResize);

  // The person sent a message: whatever they were reading, the conversation follows its end again.
  const newestId = messages.at(-1)?.id;
  const sentLast = Boolean(newestId?.startsWith("optimistic-"));
  useLayoutEffect(() => {
    if (!sentLast) return;
    latestJump.current = null;
    setBottomFollow(true);
    setTranscriptWindow(window => window.end === null ? window : { key: transcriptKey, start: tailStart, end: null });
  }, [newestId, sentLast, setBottomFollow, transcriptKey, tailStart]);

  const preExpandHeight = useRef<{ key: string; height: number } | null>(null);
  const appliedFocus = useRef<number | null>(null);
  const requestedPage = useRef<{ nonce: number; before: string } | null>(null);
  // Before the follow scroll below: a search jump into the conversation just opened wins over its end.
  useLayoutEffect(() => {
    const focus = focusMessage;
    if (!focus || focus.consumed || focus.threadId !== threadId || switching || appliedFocus.current === focus.nonce) return;
    const targetIndex = messages.findIndex((message) => message.id === focus.messageId);
    if (targetIndex < 0) {
      if (!focus.loadOlder || !hasMore || olderPending || !oldestId) return;
      if (requestedPage.current?.nonce === focus.nonce && requestedPage.current.before === oldestId) return;
      requestedPage.current = { nonce: focus.nonce, before: oldestId };
      if (loadPage) loadPage();
      else dispatch({ type: "loadOlderMessages", threadId });
      return;
    }
    appliedFocus.current = focus.nonce;
    const range = focusWindowRange(messages.length, targetIndex);
    followEvent({ type: "navigated" });
    followEvent({ type: "leftEnd" });
    reading.current = null;
    preExpandHeight.current = null;
    setTranscriptWindow({ key: transcriptKey, start: range.start, end: range.end });
  }, [threadId, messages, followEvent, focusMessage, transcriptKey, hasMore, switching, olderPending, oldestId, loadPage, dispatch]);
  const focusReady = !switching && windowedMessages.some(message => message.id === focusMessage?.messageId);
  useFocusMessage(threadId, focusReady, scrollRef);

  // Before paint, so a conversation opens at its end with no frame elsewhere. `follow` is omitted on purpose: re-arming
  // only arms future content and never scrolls.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (!followRef.current) return noteLeftEnd();
    if (latestJump.current) {
      if (latestJump.current.target !== undefined) scrollLatestJump(el);
      return;
    }
    el.scrollTo({ top: el.scrollHeight });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pinOn is the caller's dependency list
  }, [transcriptKey, messages.length, sentLast ? newestId : null, transcriptWindow.end, ...pinOn]);

  const expandingRef = useRef(false);

  const holdRowForPrepend = () => {
    preExpandHeight.current = scrollRef.current ? { key: transcriptKey, height: scrollRef.current.scrollHeight } : null;
    setBottomFollow(false);
    recordReading();
  };
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const captured = preExpandHeight.current;
    preExpandHeight.current = null;
    expandingRef.current = false;
    if (!el || followRef.current) return;
    const anchor = reading.current, list = transcriptRef.current;
    const target = anchor && list ? rowScrollTop(el, list, anchor.rowId, anchor.offsetWithinRow) : undefined;
    if (target !== undefined) {
      if (target !== el.scrollTop) el.scrollTop = target;
    } else if (captured?.key === transcriptKey) {
      el.scrollTop += el.scrollHeight - captured.height;
    }
  }, [transcriptWindow.start, oldestId, transcriptKey]);

  const showEarlier = () => {
    holdRowForPrepend();
    const start = expandWindowStart(startIndex);
    setTranscriptWindow((w) => ({ ...w, start }));
  };
  const showLater = () => {
    setBottomFollow(false);
    const nextEnd = Math.min(messages.length, endIndex + TRANSCRIPT_WINDOW_SIZE);
    setTranscriptWindow((w) => ({ ...w, end: nextEnd >= messages.length ? null : nextEnd }));
  };
  const loadOlder = () => {
    holdRowForPrepend();
    if (loadPage) loadPage();
    else dispatch({ type: "loadOlderMessages", threadId });
  };

  useEffect(() => {
    if (!olderPending) expandingRef.current = false;
  }, [olderPending]);

  const triggerAutoEarlier = useCallback(() => {
    if (hiddenCount > 0) {
      // A queued observer callback can still carry the previous window after a prepend.
      if (windowRef.current.key !== transcriptKey || windowRef.current.start !== transcriptWindow.start) return;
      holdRowForPrepend();
      const start = expandWindowStart(startIndex);
      setTranscriptWindow((w) => ({ ...w, start }));
    } else if (hasMore && !olderPending && !expandingRef.current) {
      expandingRef.current = true;
      holdRowForPrepend();
      if (loadPage) loadPage();
      else dispatch({ type: "loadOlderMessages", threadId });
    }
  }, [loadPage, hiddenCount, startIndex, hasMore, olderPending, threadId, dispatch, transcriptKey, transcriptWindow.start]);

  useEffect(() => {
    const sentinel = topSentinelRef.current;
    const root = scrollRef.current;
    if (!sentinel || !root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting && !followRef.current) {
          triggerAutoEarlier();
        }
      },
      { root, rootMargin: "250px 0px 0px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [triggerAutoEarlier]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;
      const ownKeys = typeof (e.target as Element | null)?.closest === "function" &&
        Boolean((e.target as Element).closest(WIDGETS_WITH_OWN_ARROW_KEYS));
      if (ownKeys || !canScroll()) return;
      if (e.key === "PageUp" || ((e.key === "Home" || e.key === "ArrowUp") && !typing)) {
        setBottomFollow(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setBottomFollow]);

  const canScroll = () => {
    const el = scrollRef.current;
    return Boolean(el && el.scrollHeight - el.clientHeight >= 1);
  };
  // Rows that draw nothing (hidden tool steps) can leave a window too short to scroll while earlier ones exist.
  const canScrollUp = () => canScroll() || hiddenCount > 0 || Boolean(hasMore);
  const jumpToLatest = () => {
    reading.current = null;
    if (reducedMotion()) {
      latestJump.current = null;
      setBottomFollow(true);
      setTranscriptWindow({ key: transcriptKey, start: tailStart, end: null });
      requestAnimationFrame(() => {
        if (followNow.current.key === transcriptKey && followRef.current && scrollRef.current) {
          scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "auto" });
        }
      });
      return;
    }
    const jump = { key: transcriptKey };
    latestJump.current = jump;
    preExpandHeight.current = null;
    setBottomFollow(true);
    setTranscriptWindow({ key: transcriptKey, start: startIndex, end: null });
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (!el || latestJump.current !== jump) return;
      scrollLatestJump(el);
      finishLatestJump();
    });
  };

  const scrollHandlers = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      // Grabbing the scrollbar is a scroll gesture: its lane lies past clientWidth.
      const el = scrollRef.current;
      if (el && e.target === el && e.nativeEvent.offsetX >= el.clientWidth) setBottomFollow(false);
    },
    onWheel: (e: WheelEvent<HTMLDivElement>) => {
      if (e.deltaY < 0 && canScrollUp()) {
        setBottomFollow(false);
        const el = scrollRef.current;
        if (el && el.scrollTop <= AUTO_EXPAND_TOP_THRESHOLD) {
          triggerAutoEarlier();
        }
      } else if (nearEnd()) {
        setBottomFollow(true);
      }
    },
    onTouchStart: (e: TouchEvent<HTMLDivElement>) => {
      touchY.current = e.touches[0]?.clientY ?? 0;
    },
    onTouchMove: (e: TouchEvent<HTMLDivElement>) => {
      const y = e.touches[0]?.clientY ?? 0;
      if (y > touchY.current + 4 && canScrollUp()) {
        setBottomFollow(false);
        const el = scrollRef.current;
        if (el && el.scrollTop <= AUTO_EXPAND_TOP_THRESHOLD) {
          triggerAutoEarlier();
        }
      } else if (nearEnd()) {
        setBottomFollow(true);
      }
    },
    onScroll: () => {
      const el = scrollRef.current;
      if (!el) return;
      finishLatestJump();
      noteEnd();
      if (!followRef.current) recordReading();
      if (!followRef.current && el.scrollTop <= AUTO_EXPAND_TOP_THRESHOLD) triggerAutoEarlier();
    },
  };

  const wantsJump = wantsJumpToLatest(follow);
  const [jumpShown, setJumpShown] = useState(false);
  useEffect(() => {
    if (!wantsJump) return setJumpShown(false);
    const timer = setTimeout(() => setJumpShown(true), JUMP_TO_LATEST_DELAY_MS);
    return () => clearTimeout(timer);
  }, [wantsJump, transcriptKey]);

  return {
    scrollRef,
    transcriptRef,
    topSentinelRef,
    transcriptKey,
    following,
    /** The reader left the end a moment ago and has not come back: offer the way down. */
    showJumpToLatest: wantsJump && jumpShown,
    windowedMessages,
    hiddenCount,
    laterCount,
    olderPending,
    hasEarlier: hiddenCount > 0 || Boolean(hasMore),
    showEarlier,
    showLater,
    loadOlder,
    jumpToLatest,
    scrollHandlers,
  };
}
