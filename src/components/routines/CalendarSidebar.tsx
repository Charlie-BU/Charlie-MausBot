import { BuiSearch } from "@/beautiful";
import { useMemo, useState, type DragEvent } from "react";
import { GripVertical, UsersRound } from "lucide-react";
import { BotAvatar } from "@/components/Avatar";
import type { Bot } from "@/state/store";
import { MiniMonth } from "./MiniMonth";
import { t } from "@/lib/i18n";

export const BOT_CALENDAR_DRAG_TYPE = "application/x-openmaus-bot";

export interface CalendarSidebarProps {
  bots: Bot[];
  anchor: number;
  onSelectDate: (at: number) => void;
}

export function CalendarSidebar({ bots, anchor, onSelectDate }: CalendarSidebarProps) {
  const [query, setQuery] = useState("");
  const filteredBots = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return bots;
    return bots.filter((bot) =>
      `${bot.name} ${bot.title} ${bot.description}`.toLocaleLowerCase().includes(normalized),
    );
  }, [bots, query]);

  const beginBotDrag = (event: DragEvent<HTMLDivElement>, bot: Bot) => {
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData(BOT_CALENDAR_DRAG_TYPE, bot.id);
    event.dataTransfer.setData("text/plain", bot.id);
  };

  return (
    <aside
      aria-label={t("routines.sidebar.label")}
      className="flex h-full w-[280px] shrink-0 flex-col overflow-hidden border-e border-dashed border-bui-line bg-bui-surface"
    >
      <div className="bui-mini-month p-3"><MiniMonth anchor={anchor} onSelect={onSelectDate} /></div>

      <div className="mx-4 border-t border-bui-line" />

      <section aria-labelledby="calendar-bots-heading" className="flex min-h-0 flex-1 flex-col px-3 pb-3 pt-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <div id="calendar-bots-heading" className="flex items-center gap-2 text-[12px] font-semibold text-bui-muted">
            <UsersRound size={13} aria-hidden="true" />
            {t("routines.sidebar.myBots")}
          </div>
          <span className="rounded-full bg-bui-canvas px-1.5 py-0.5 text-[11px] tabular-nums text-bui-muted">
            {bots.length}
          </span>
        </div>

        <div className="mb-2">
          <BuiSearch label={t("routines.sidebar.searchBots")} value={query} onChange={setQuery} />
        </div>
        <div role="list" aria-label={t("routines.sidebar.availableBots")} className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-0.5">
          {filteredBots.map((bot) => (
            <div
              key={bot.id}
              draggable
              onDragStart={(event) => beginBotDrag(event, bot)}
              role="listitem"
              className="group flex cursor-grab items-center gap-2 rounded-bui-card px-2 py-2 transition-colors interaction:bg-bui-hover active:cursor-grabbing"
              aria-label={t("routines.sidebar.dragBot", { name: bot.name })}
              title={t("routines.sidebar.dragBot", { name: bot.name })}
            >
              <GripVertical
                size={13}
                className="shrink-0 text-bui-muted/35 transition-colors group-hover:text-bui-muted"
                aria-hidden="true"
              />
              <BotAvatar bot={bot} size={27} animated={false} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] font-medium text-bui-ink">{bot.name}</div>
                <div className="truncate text-[10px] text-bui-muted">
                  {bot.title || t("routines.sidebar.botFallback")}
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-bui-line px-1.5 py-0.5 text-[11px] text-bui-muted opacity-0 transition-opacity group-hover:opacity-100">
                {t("routines.sidebar.drag")}
              </span>
            </div>
          ))}

          {filteredBots.length === 0 && (
            <div className="px-3 py-8 text-center text-[11px] leading-relaxed text-bui-muted">
              {bots.length === 0 ? t("routines.sidebar.noBots") : t("routines.sidebar.noMatch")}
            </div>
          )}
        </div>

        <p className="mt-2 px-2 text-[10px] leading-relaxed text-bui-muted">
          {t("routines.sidebar.dragHint")}
        </p>
      </section>
    </aside>
  );
}
