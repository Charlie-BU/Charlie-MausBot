import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { BuiButton, BuiInput } from "@/beautiful";

import { landOnSearchHit } from "@/lib/focus-message";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import type { SearchHit } from "@/lib/search-hit";
import { useShowThreads } from "@/lib/thread-preferences";
import { api, useStore } from "@/state/store";

export function ChatFindBar({ threadId, onClose, inForkPanel = false, open = true }: { threadId: string; onClose: () => void; inForkPanel?: boolean; open?: boolean }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const inputRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const requestRef = useRef(0);
  const navigation = useRef<AbortController | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);

  useLayoutEffect(() => {
    const previouslyOpen = wasOpen.current;
    wasOpen.current = open;
    if (open) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== inputRef.current && !inputRef.current?.closest(".bui-collapse")?.contains(active)) {
        openerRef.current = active;
      }
      inputRef.current?.focus();
      inputRef.current?.select();
      return;
    }
    navigation.current?.abort();
    if (!previouslyOpen) return;
    const container = inputRef.current?.closest(".bui-collapse") ?? inputRef.current?.parentElement;
    const active = document.activeElement;
    const focusLost = active === null || active === document.body || active === inputRef.current || Boolean(container?.contains(active));
    if (focusLost && openerRef.current?.isConnected && !openerRef.current.closest("[inert]")) {
      openerRef.current.focus({ preventScroll: true });
    }
  }, [open]);

  useEffect(() => {
    navigation.current?.abort();
    setHits(previous => previous.length ? [] : previous);
    setIndex(0);
    const trimmed = query.trim();
    const request = ++requestRef.current;
    if (!open || !trimmed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = window.setTimeout(() => {
      void api(`/api/search?q=${encodeURIComponent(trimmed)}&limit=100&threadId=${encodeURIComponent(threadId)}`)
        .then((body) => {
          if (request !== requestRef.current) return;
          setHits(Array.isArray(body?.hits) ? body.hits : []);
          setIndex(0);
        })
        .catch((error) => {
          if (request !== requestRef.current) return;
          setHits([]);
          dispatch({ type: "error", message: error instanceof Error ? error.message : t("chat.find.failed") });
        })
        .finally(() => {
          if (request === requestRef.current) setLoading(false);
        });
    }, 180);
    return () => {
      requestRef.current++;
      window.clearTimeout(timer);
      navigation.current?.abort();
    };
  }, [dispatch, open, query, threadId]);

  const land = (next: number) => {
    const hit = hits[next];
    if (!hit) return;
    navigation.current?.abort();
    const controller = new AbortController();
    navigation.current = controller;
    setIndex(next);
    const panel = state.forkPanel;
    const landing = inForkPanel
      ? (async () => {
        if (panel?.threadId !== hit.threadId) throw new Error(t("chat.find.unavailable"));
        dispatch({ type: "focusMessage", threadId: hit.threadId, messageId: hit.messageId,
          matchText: hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength) });
      })()
      : landOnSearchHit(hit, state, dispatch, showThreads, controller.signal);
    void landing.catch((error) => {
      if (!controller.signal.aborted) dispatch({ type: "error", message: error instanceof Error ? error.message : t("chat.find.unavailable") });
    });
  };
  const move = (delta: number) => {
    if (!hits.length) return;
    land((index + delta + hits.length) % hits.length);
  };

  useEffect(() => {
    if (hits[0]) land(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hits]);

  return (
    <div className="w-full px-5 pb-2">
      <div className="flex items-center gap-1.5 rounded-xl bg-bui-surface px-2.5 py-1.5 shadow-bui-card">
        <Search size={15} className="shrink-0 text-bui-muted" />
        <BuiInput
          unstyled
          ref={inputRef}
          dir="auto"
          value={query}
          onChange={(value) => setQuery(value)}
          onKeyDown={(event) => {
            if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
            if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            } else if (event.key === "Enter") {
              event.preventDefault();
              move(event.shiftKey ? -1 : 1);
            }
          }}
          placeholder={t("chat.find.placeholder")}
          aria-label={t("chat.find.placeholder")}
          className="min-w-0 flex-1 bg-transparent px-1 text-[13px] text-bui-ink outline-none placeholder:text-bui-faint"
        />
        <span className="min-w-[58px] text-end text-[12px] tabular-nums text-bui-muted">
          {loading
            ? t("chat.find.searching")
            : query.trim()
              ? hits.length
                ? t("chat.find.position", { index: index + 1, count: hits.length })
                : t("chat.find.noResults")
              : ""}
        </span>
        <BuiButton
          variant="ghost"
          size="xs"
          onClick={() => move(-1)}
          disabled={!hits.length}
          aria-label={t("chat.find.previous")}
          icon={<ChevronUp size={15} />}
          className="rounded-md"
        />
        <BuiButton
          variant="ghost"
          size="xs"
          onClick={() => move(1)}
          disabled={!hits.length}
          aria-label={t("chat.find.next")}
          icon={<ChevronDown size={15} />}
          className="rounded-md"
        />
        <BuiButton
          variant="ghost"
          size="xs"
          onClick={onClose}
          aria-label={t("chat.find.close")}
          icon={<X size={15} />}
          className="rounded-md"
        />
      </div>
    </div>
  );
}
