import { BuiButton, BuiIconButton, BuiInput, BuiModal, GlideMenu } from "@/beautiful";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, MessageSquare, Search, Settings, Users, X } from "lucide-react";
import { intlLocale, t } from "@/lib/i18n";
import { COMMAND_PALETTE_OPEN_EVENT } from "@/lib/command-palette";
import { cn } from "@/lib/cn";
import { api, openBot, openRoomThread, openThread, useStore, visibleMessages } from "@/state/store";
import { rankByName } from "@/lib/palette-rank";
import { useShowThreads } from "@/lib/thread-preferences";
import type { SearchHit } from "@/lib/search-hit";
import { landOnSearchHit } from "@/lib/focus-message";
import { imeComposing } from "@/lib/send-key";
import { localizedRelativeTime } from "@/lib/relative-time";
import { BotAvatar } from "./Avatar";
import { botPreview } from "./sidebar-preview";
import { openSettingsSearchHit } from "./settings/settings-search-navigation";
import { useSettingsContext } from "./settings/settings-context";
import { searchSettings } from "./settings/settings-index";

export { openCommandPalette } from "@/lib/command-palette";

type Entry = { id: string; icon: ReactNode; title: ReactNode; detail?: string; run: () => void };

export function CommandPalette({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();

  const settingsContext = useSettingsContext();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ query: string; hits: SearchHit[] } | null>(null);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const q = query.trim().toLowerCase();
  const loading = Boolean(q && results?.query !== q);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || event.shiftKey || event.altKey || imeComposing(event)) return;
      event.preventDefault();
      setOpen((wasOpen) => !wasOpen);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpen);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    setQuery("");
    setResults(null);
    setCursor(0);
    inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => onOpenChange?.(open), [onOpenChange, open]);

  useEffect(() => {
    if (!open || !q) return;
    let alive = true;
    const timer = setTimeout(() => {
      api(`/api/search?q=${encodeURIComponent(q)}&limit=12`)
        .then((result: { hits?: SearchHit[] }) => { if (alive) setResults({ query: q, hits: result.hits ?? [] }); })
        .catch(() => { if (alive) setResults({ query: q, hits: [] }); });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, q]);

  useEffect(() => {
    if (open) selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [open, cursor, results]);

  const avatar = (bot: Parameters<typeof BotAvatar>[0]["bot"]) => <BotAvatar bot={bot} state="happy" size={26} animated={false} />;
  const bots = open ? state.bots.filter((bot) => !bot.hidden) : [];
  const matchingBots = open ? rankByName(bots, q) : [];
  const settings = open
    ? searchSettings(q, settingsContext, (entry) => t(entry.labelKey), (page) => t(page.labelKey))
      .filter((hit) => !hit.elsewhere && (hit.entry.jump !== "bot" || bots.some((bot) => bot.id === state.selectedId)))
      .slice(0, 6)
    : [];
  const matchingRooms = open ? rankByName(state.groups, q) : [];
  const rooms: Entry[] = matchingRooms.map((group) => ({
    id: `room:${group.id}`, icon: <Users size={17} strokeWidth={1.75} />, title: group.name,
    run: () => dispatch({ type: "select", id: group.id }),
  }));

  const sections: { heading: string; entries: Entry[] }[] = open ? [
    {
      heading: t("palette.bots"),
      entries: matchingBots.map((bot) => ({
        id: `bot:${bot.id}`, icon: avatar(bot), title: bot.name,
        detail: botPreview(bot, visibleMessages(bot), state.instances, true) || bot.title,
        run: () => openBot(dispatch, bot, showThreads),
      })),
    },
    { heading: t("palette.groups"), entries: rooms },
    {
      heading: t("palette.threads"),
      entries: q ? [
        ...bots.flatMap((bot) => (bot.tasks ?? [])
          .filter((task) => !task.routineRunId && (task.title.toLowerCase().includes(q) ||
            bot.projects?.some((project) => project.id === task.projectId && project.name.toLowerCase().includes(q))))
          .map((task): Entry => ({
            id: `bot-thread:${bot.id}:${task.threadId}`, icon: avatar(bot), title: task.title, detail: bot.name,
            run: () => openThread(dispatch, { botId: bot.id, threadId: task.threadId }, state, showThreads),
          }))),
        ...state.groups.flatMap((group) => (group.tasks ?? [])
          .filter((task) => task.title.toLowerCase().includes(q))
          .map((task): Entry => ({
            id: `room-thread:${group.id}:${task.threadId}`, icon: <Users size={17} strokeWidth={1.75} />, title: task.title, detail: group.name,
            run: () => openRoomThread(dispatch, { groupId: group.id, threadId: task.threadId }, state.groups),
          }))),
      ].slice(0, 12) : [],
    },
    {
      heading: t("palette.actions"),
      entries: [
        ...(t("settings.title").toLowerCase().includes(q) ? [{
          id: "settings", icon: <Settings size={17} strokeWidth={1.75} />, title: t("settings.title"),
          run: () => dispatch({ type: "toggleAppSettings", open: true }),
        }] : []),
        ...settings.map((hit): Entry => ({
          id: `setting:${hit.entry.id}`, icon: <Settings size={17} strokeWidth={1.75} />, title: t(hit.entry.labelKey),
          run: () => openSettingsSearchHit(hit, dispatch),
        })),
      ],
    },
    {
      heading: t("palette.messages"),
      entries: q && results?.query === q ? results.hits.map((hit) => {
        const bot = bots.find((candidate) => candidate.id === hit.botId);
        const end = hit.matchStart + hit.matchLength;
        return {
          id: `msg:${hit.threadId}:${hit.messageId}`, icon: bot ? avatar(bot) : <MessageSquare size={17} strokeWidth={1.75} />,
          title: <>{hit.snippet.slice(0, hit.matchStart)}<mark className="bg-transparent font-semibold text-bui-ink">{hit.snippet.slice(hit.matchStart, end)}</mark>{hit.snippet.slice(end)}</>,
          detail: [hit.name, hit.task, localizedRelativeTime(hit.at, intlLocale())].filter(Boolean).join(" · "),
          run: () => {
            void landOnSearchHit(hit, state, dispatch, showThreads).catch((error: unknown) => {
              dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) });
            });
          },
        };
      }) : [],
    },
  ] : [];

  const entries = sections.flatMap((section) => section.entries);
  const selected = Math.max(0, Math.min(cursor, entries.length - 1));
  const activate = (entry: Entry | undefined) => {
    if (!entry) return;
    setOpen(false);
    entry.run();
  };
  const modifier = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

  return (
    <BuiModal
      topLayer
      keepMounted
      composed
      closable={false}
      open={open}
      ariaLabel={t("palette.label")}
      onClose={() => setOpen(false)}
      width="min(600px, calc(100vw - 2rem))"
      dataAttributes={{ "data-command-palette": "", "data-look": "dialog" }}
      className="max-h-[82dvh] overflow-hidden p-0"
    >
      <div
        role="dialog"
        aria-label={t("palette.label")}
        className="flex max-h-[min(35rem,82dvh)] flex-col bg-bui-surface text-bui-ink"
        onKeyDown={(event) => {
          if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") return;
          if (event.key === "Escape") return;
          event.stopPropagation();
          if ((event.metaKey || event.ctrlKey) && /^[1-9]$/.test(event.key)) {
            const entry = entries[Number(event.key) - 1];
            if (entry) { event.preventDefault(); activate(entry); }
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (entries.length) setCursor((selected + (event.key === "ArrowDown" ? 1 : entries.length - 1)) % entries.length);
          } else if (event.key === "Enter") {
            event.preventDefault();
            activate(entries[selected]);
          }
        }}
      >
        <div className="flex h-12 shrink-0 items-center gap-3 border-b border-bui-line px-4">
          {loading
            ? <Loader2 size={16} className="shrink-0 text-bui-faint motion-safe:animate-spin" aria-hidden />
            : <Search size={16} strokeWidth={1.85} className="shrink-0 text-bui-faint" aria-hidden />}
          <BuiInput
            ref={inputRef}
            dataAttributes={{ "data-autofocus": "true" }}
            value={query}
            onChange={(next) => {
              if (next.trim().toLowerCase() !== q) setResults(null);
              setQuery(next);
              setCursor(0);
            }}
            aria-busy={loading}
            aria-label={t("commandPalette.searchLabel")}
            placeholder={t("commandPalette.searchPlaceholder")}
            className="h-9 flex-1 border-0 bg-transparent px-0 text-[15px] font-normal shadow-none focus-visible:shadow-none"
          />
          {query && (
            <BuiIconButton
              size="xs"
              label={t("settings.search.clear")}
              icon={<X size={13} />}
              onClick={() => {
                setQuery("");
                setResults(null);
                setCursor(0);
                inputRef.current?.focus({ preventScroll: true });
              }}
            />
          )}
          <kbd aria-hidden className="bui-kbd hidden sm:inline-flex">Esc</kbd>
        </div>
        <div className="bui-scroll min-h-0 overflow-y-auto p-1.5">
          {!loading && entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1 px-4 py-10 text-center">
              <span className="mb-1.5 flex size-8 items-center justify-center rounded-bui-control bg-bui-inset text-bui-faint shadow-bui-hairline">
                <Search size={15} strokeWidth={1.8} aria-hidden />
              </span>
              <span className="text-[13px] font-medium text-bui-ink">
                {q ? t("sidebar.noMatch", { query }) : t("palette.empty")}
              </span>
            </div>
          ) : (
            <GlideMenu className="flex flex-col gap-1" activeId={entries[selected] ? `palette-entry-${entries[selected].id}` : undefined}>
              {sections.map(({ heading, entries: rows }) => rows.length > 0 && (
                <section key={heading} aria-label={heading} className="pt-1.5 first:pt-0.5">
                  <div className="px-2.5 pb-1 text-[11.5px] font-medium text-bui-faint">{heading}</div>
                  <div className="flex flex-col gap-px">
                    {rows.map((entry) => {
                      const index = entries.indexOf(entry);
                      const active = index === selected;
                      return (
                        <BuiButton
                          key={entry.id}
                          id={`palette-entry-${entry.id}`}
                          variant="ghost"
                          data-glide-row=""
                          ref={active ? selectedRef : undefined}
                          onClick={() => activate(entry)}
                          onMouseMove={() => setCursor(index)}
                          onFocus={() => setCursor(index)}
                          className={cn(
                            "relative z-10 flex h-auto min-h-10 w-full items-center justify-start gap-2.5 rounded-[8px] px-2.5 py-1.5 text-start font-normal whitespace-normal",
                            active && "bg-bui-hover",
                          )}
                        >
                          <span className="grid size-7 shrink-0 place-items-center text-bui-muted">{entry.icon}</span>
                          <span className="min-w-0 flex-1">
                            <span dir="auto" className="block truncate text-[13.5px] font-medium text-bui-ink">{entry.title}</span>
                            {entry.detail && <span dir="auto" className="block truncate text-[12px] text-bui-muted">{entry.detail}</span>}
                          </span>
                          {index < 9 && <kbd aria-hidden className="bui-kbd shrink-0">{modifier}{index + 1}</kbd>}
                        </BuiButton>
                      );
                    })}
                  </div>
                </section>
              ))}
            </GlideMenu>
          )}
        </div>
      </div>
    </BuiModal>
  );
}
