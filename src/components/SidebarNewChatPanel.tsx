import { BuiButton, BuiIconButton, BuiInput, GlideMenu, useBuiScope } from "@/beautiful";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Plus, Users, X } from "lucide-react";
import { openBot, useStore, type Bot } from "@/state/store";
import { rankByName } from "@/lib/palette-rank";
import { imeComposing } from "@/lib/send-key";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { BotAvatar } from "./Avatar";

const MIN_BESIDE_WIDTH = 320;
const PANEL_WIDTH = 360;

const GAP = 8;
export const FLOATING_TOP = 56;
const MAX_HEIGHT = 480;

export function newChatPanelPlacement(
  sidebar: { left: number; right: number } | null,
  viewportWidth: number,
  rtl = false,
): { left: number; width: number; floating: boolean } {
  const sheet = { left: 0, width: viewportWidth, floating: false };
  if (!sidebar) return sheet;
  const room = rtl ? sidebar.left : viewportWidth - sidebar.right;
  if (room < MIN_BESIDE_WIDTH) return sheet;
  const width = Math.min(PANEL_WIDTH, room - 2 * GAP);
  return { left: rtl ? sidebar.left - GAP - width : sidebar.right + GAP, width, floating: true };
}

export function newChatPanelMaxHeight(viewportHeight: number): number {
  return Math.max(160, Math.min(MAX_HEIGHT, viewportHeight - FLOATING_TOP - 2 * GAP));
}

export function newChatSubtext(bot: Pick<Bot, "title" | "description">): string {
  return bot.title?.trim() || bot.description?.trim().split("\n")[0]?.trim() || "";
}

export function SidebarNewChatPanel({
  open = true,
  anchor,
  onClose,
  onNewBot,
  onNewGroup,
  style,
}: {
  open?: boolean;
  anchor: HTMLElement | null;
  onClose: () => void;
  /** Absent for someone who can't make a bot here. */
  onNewBot?: () => void;
  onNewGroup: () => void;
  style?: CSSProperties;
}) {
  const { state, dispatch } = useStore();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(onNewBot ? 2 : 1);
  const [place, setPlace] = useState(() => newChatPanelPlacement(null, typeof window === "undefined" ? 0 : window.innerWidth));
  const [maxHeight, setMaxHeight] = useState(() => newChatPanelMaxHeight(typeof window === "undefined" ? 0 : window.innerHeight));
  const rootRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const scope = useBuiScope(cn(
    "fixed top-0 z-40 flex flex-col",
    !place.floating && "bottom-0 border-e border-bui-line bg-bui-canvas shadow-bui-overlay",
  ));

  usePopoverDismiss(open, rootRef, onClose);

  useLayoutEffect(() => {
    const measure = () => setPlace(newChatPanelPlacement(
      anchor ? anchor.getBoundingClientRect() : null,
      window.innerWidth,
      anchor ? getComputedStyle(anchor).direction === "rtl" : false,
    ));
    const measureAll = () => { measure(); setMaxHeight(newChatPanelMaxHeight(window.innerHeight)); };
    measureAll();
    window.addEventListener("resize", measureAll);
    const observer = anchor && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (anchor) observer?.observe(anchor);
    return () => {
      window.removeEventListener("resize", measureAll);
      observer?.disconnect();
    };
  }, [anchor]);

  useLayoutEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const bots = rankByName(state.bots.filter((bot) => !bot.hidden), query);
  const actions = [
    ...(onNewBot ? [{ key: "bot", icon: <Plus size={16} />, label: t("sidebar.newChat.createBot"), run: onNewBot }] : []),
    { key: "group", icon: <Users size={16} />, label: t("sidebar.newChat.createGroup"), run: onNewGroup },
  ];
  const count = actions.length + bots.length;
  const selected = cursor < actions.length ? cursor : bots.length ? Math.min(cursor, count - 1) : -1;
  const rowLabel = t("sidebar.newChat.open");

  const start = (bot: Bot) => {
    openBot(dispatch, bot, false);
    onClose();
  };
  const activate = (index: number) => {
    if (index < actions.length) actions[index]?.run();
    else {
      const bot = bots[index - actions.length];
      if (bot) start(bot);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setCursor(selected < 0 ? 0 : (selected + 1) % count);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setCursor(selected < 0 ? actions.length - 1 : (selected - 1 + count) % count);
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      if (selected >= 0) activate(selected);
    }
  };

  const rowClass = (index: number) => cn(
    "relative z-10 flex h-12 w-full items-center justify-start gap-3 rounded-[10px] px-3 text-start text-[14px] font-normal text-bui-ink hover:bg-bui-hover",
    index === selected && "bg-bui-hover",
  );
  const activeId = selected >= 0 ? `new-chat-row-${selected}` : undefined;

  return (
    <div
      ref={rootRef}
      {...scope}
      role="dialog"
      aria-modal="false"
      aria-label={t("sidebar.newChat.title")}
      data-new-chat-panel=""
      inert={!open}
      aria-hidden={!open || undefined}
      data-overlay-fade={open ? "in" : "out"}
      data-native-view-overlay=""
      data-floating={place.floating ? "" : undefined}
      onKeyDown={onKeyDown}
      style={{ ...style, left: place.left, width: place.width }}
    >
      <div className={cn(
        "flex h-12 shrink-0 items-center gap-2 px-4",
        place.floating && "rounded-b-2xl bg-bui-surface shadow-bui-card",
      )}>
        <label htmlFor="new-chat-to" className="shrink-0 text-[14px] text-bui-muted">{t("sidebar.newChat.to")}</label>
        <BuiInput
          id="new-chat-to"
          autoFocus
          dir="auto"
          value={query}
          onChange={(next) => { setQuery(next); setCursor(actions.length); }}
          placeholder={t("sidebar.newChat.placeholder")}
          aria-label={t("sidebar.newChat.placeholder")}
          aria-controls="new-chat-bots"
          autoComplete="off"
          spellCheck={false}
          className="h-7 min-w-0 flex-1 border-0 bg-transparent px-0 text-[14px] shadow-none focus-visible:shadow-none"
        />
        <BuiIconButton
          size="xs"
          onClick={onClose}
          label={t("common.close")}
          icon={<X size={16} />}
          className="-me-1.5 rounded-full"
        />
      </div>
      <GlideMenu
        id="new-chat-bots"
        role="list"
        activeId={activeId}
        style={{ maxHeight }}
        className="bui-flyout bui-scroll mx-3 mt-2 min-h-0 overflow-y-auto rounded-[16px] bg-bui-surface p-1.5 shadow-bui-overlay"
      >
        {actions.map((action, index) => (
          <div role="listitem" key={action.key}>
            <BuiButton
              id={`new-chat-row-${index}`}
              variant="ghost"
              data-glide-row=""
              ref={index === selected ? selectedRef : undefined}
              onClick={action.run}
              onMouseMove={() => setCursor(index)}
              className={rowClass(index)}
            >
              <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-bui-inset text-bui-muted shadow-bui-hairline">{action.icon}</span>
              <span className="truncate">{action.label}</span>
            </BuiButton>
          </div>
        ))}
        {state.bots.every((bot) => bot.hidden) ? (
          <div className="px-3 py-4 text-center text-[13px] text-bui-muted">{t("sidebar.newChannel.emptyHint")}</div>
        ) : bots.length === 0 ? (
          <div className="px-3 py-4 text-center text-[13px] text-bui-muted">{t("sidebar.newChat.noMatch", { query: query.trim() })}</div>
        ) : bots.map((bot, i) => {
          const index = actions.length + i;
          const subtext = newChatSubtext(bot);
          return (
            <div role="listitem" key={bot.id}>
              <BuiButton
                id={`new-chat-row-${index}`}
                variant="ghost"
                data-glide-row=""
                ref={index === selected ? selectedRef : undefined}
                onClick={() => start(bot)}
                onMouseMove={() => setCursor(index)}
                aria-label={`${bot.name}${subtext ? `, ${subtext}` : ""}. ${rowLabel}`}
                title={subtext || undefined}
                className={rowClass(index)}
              >
                <BotAvatar bot={bot} state="happy" size={32} animated={false} />
                <span dir="auto" className="min-w-0 flex-1 truncate">{bot.name}</span>
              </BuiButton>
            </div>
          );
        })}
      </GlideMenu>
    </div>
  );
}
